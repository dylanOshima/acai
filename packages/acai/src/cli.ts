#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import { encodeWav } from '../../dsp/src/index'
import pkg from '../package.json' with { type: 'json' }
import type { Stereo } from './audio'
import { checkFile, compareSounds, drawPng, readRecording, inspect, recipes, trace, type Checked, type Finding, type Traced } from './index'
import { suggest, type Field } from './options'

const HELP = `acai ${pkg.version}: write sound as code, render it to WAV

  acai init <name> [--kind k]       create <name>.acai.ts: sfx, track (a beat), voice, or hype (a 60 s backing track)
  acai lint <file> [--json]         check a sound file and its audio
  acai render <file> [-o out.wav]   check, then write a WAV
              [--stems] [--mp3]     also one WAV per sound, or an MP3 (needs ffmpeg)
  acai inspect <file> [-o out.png]  draw waveform and spectrogram, print measurements
              [--json]
  acai compare <file> <recording>   how a sound differs from a real one (needs ffmpeg)
              [--json]
  acai trace <recording>            turn one recorded hit into a sound file to edit (needs ffmpeg)
              [--at s] [--length s] which hit, and how much of it, in seconds
              [-o out.acai.ts] [--json]
  acai list [recipe] [--json]       recipes and their options
`

/** A problem with how the command was used. Printed without a stack trace. */
class Usage extends Error {}

const args = <T extends NonNullable<ParseArgsConfig['options']>>(argv: string[], options: T) => {
  try {
    return parseArgs({ args: argv, options, allowPositionals: true })
  } catch (e) {
    throw new Usage((e as Error).message)
  }
}
const one = (positionals: string[], what: string): string => {
  if (positionals.length !== 1) throw new Usage(`Give one ${what}.`)
  return positionals[0]!
}

const recording = (path: string): Stereo => {
  try {
    return readRecording(path)
  } catch (e) {
    throw new Usage((e as Error).message)
  }
}

const shown = (path: string): string => relative(process.cwd(), path) || path
const print = (text: string): void => { process.stdout.write(`${text}\n`) }

const printFindings = (findings: Finding[]): void => {
  for (const f of findings) {
    const where = `${f.file === undefined ? '' : shown(f.file)}${f.line === undefined ? '' : `:${f.line}`}`
    print(`${where}  ${f.severity}  ${f.code}\n    ${f.message}\n    Fix: ${f.fix}`)
  }
}
const count = (findings: Finding[]): string => {
  const n = (severity: string) => findings.filter((f) => f.severity === severity).length
  return `${n('error')} errors, ${n('warning')} warnings`
}
const failed = ({ findings }: Checked): boolean => findings.some((f) => f.severity === 'error')

const outputFor = (file: string, extension: string): string => `${file.replace(/(\.acai)?\.[cm]?[jt]s$/, '')}${extension}`
const writeWav = (path: string, a: Stereo, rate: number): void => writeFileSync(path, encodeWav(a.left, a.right, rate, { bits: 24 }))

/** A sound file for a traced hit, laid out for editing. */
const tracedFile = (t: Traced, recordingName: string): string => {
  const words = recordingName.replace(/\.[^.]*$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean)
  const camel = words.map((w, i) => (i === 0 ? w[0]!.toLowerCase() : w[0]!.toUpperCase()) + w.slice(1)).join('')
  const name = /^[a-z]/.test(camel) ? `${camel}Hit` : `hit${camel}` // never a keyword, nor the timeline's own s
  const row = (o: object): string => `{ ${Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v).replaceAll(',', ', ')}`).join(', ')} }`
  const { tones, noise } = t.sound
  return `import { sfx, struck } from 'acai-audio'

// Traced from ${JSON.stringify(recordingName)}, the hit at ${t.start} s.
const ${name} = struck({
  pitch: 1, // 2 is an octave up, 0.5 an octave down
  length: 1, // 2 rings twice as long
  brightness: 0, // -1 dull to 1 bright
  noiseLevel: 0, // dB: lower is purer, higher is rougher
  // Each tone: pitch, loudness in dB, seconds to fade away. Strongest first.
  tones: [${tones.map((v) => `\n    ${row(v)},`).join('')}${tones.length > 0 ? '\n  ' : ''}],
  // Noise in frequency bands: loudness in dB at each time.
  noise: {
    times: ${JSON.stringify(noise.times).replaceAll(',', ', ')},
    bands: [${noise.bands.map((v) => `\n      ${row(v)},`).join('')}
    ],
  },
})

export default sfx({ seed: 1, room: 0 }, (s) => {
  s.at(0, ${name})
})
`
}
const seconds = (flag: string, value: string | undefined, min: number, max: number): number | undefined => {
  if (value === undefined) return undefined
  const v = Number(value)
  if (value.trim() === '' || !(v >= min && v <= max)) throw new Usage(`${flag} needs seconds from ${min} to ${Number(max.toFixed(2))}, not "${value}".`)
  return v
}

const commands: Record<string, (argv: string[]) => Promise<number> | number> = {
  init(argv) {
    const { positionals, values } = args(argv, { kind: { type: 'string', default: 'sfx' } })
    const name = one(positionals, 'name, for example: acai init my-sound').replace(/\.acai\.ts$/, '')
    if (!['sfx', 'track', 'voice', 'hype'].includes(values.kind)) throw new Usage(`--kind is sfx, track, voice or hype, not "${values.kind}".`)
    const file = `${name}.acai.ts`
    const body = values.kind === 'hype' ? readFileSync(new URL('./templates/hype.acai.ts', import.meta.url), 'utf8') : values.kind === 'voice' ? `import { voice } from 'acai-audio'

// ${basename(name)}: see "acai list voice.say" for every option.
export default voice({ text: 'Hello. This voice is made of code.', preset: 'narrator' })
` : values.kind === 'track' ? `import { track, drums, synths } from 'acai-audio'

// ${basename(name)}: x is a hit, X an accent, o a soft hit, . a rest; 16 steps make a bar.
export default track({ bpm: 100, bars: 4, seed: 1 }, (t) => {
  t.steps('kick', drums.kick(), 'x... x... x... x...')
  t.steps('snare', drums.snare(), '.... x... .... x...')
  t.steps('hat', drums.hat(), 'x.x. x.x. x.x. x.x.')
  t.notes('bass', synths.bass(), '<c2 c2 ab1 bb1>', { rhythm: 'x-.x ..x- x-.x ..x-' })
  t.chords('keys', synths.keys(), '<Cm7 Cm7 Abmaj7 Bb>')
  t.duck('bass', { by: 'kick' })
})
` : `import { sfx, bell, ui } from 'acai-audio'

// ${basename(name)}: times are in seconds. See "acai list" for every sound and its options.
export default sfx({ seed: 1 }, (s) => {
  const click = s.at(0, ui.click())
  s.at(click.end, bell.ding({ brightness: 0.6 }))
})
`
    try {
      writeFileSync(file, body, { flag: 'wx' })
    } catch (e) {
      throw new Usage((e as NodeJS.ErrnoException).code === 'EEXIST' ? `${file} already exists.` : (e as Error).message)
    }
    print(`Created ${file}\nNext: acai render ${file}`)
    return 0
  },

  async lint(argv) {
    const { positionals, values } = args(argv, { json: { type: 'boolean', default: false } })
    const checked = await checkFile(one(positionals, 'file to lint'))
    const findings = checked.findings.map((f) => ({ ...f, ...(f.file === undefined ? {} : { file: shown(f.file) }) }))
    if (values.json) print(JSON.stringify(findings, null, 2))
    else {
      printFindings(findings)
      print(count(findings))
    }
    return failed(checked) ? 1 : 0
  },

  async render(argv) {
    const { positionals, values } = args(argv, {
      output: { type: 'string', short: 'o' }, stems: { type: 'boolean', default: false }, mp3: { type: 'boolean', default: false },
    })
    const file = one(positionals, 'file to render')
    const checked = await checkFile(file)
    printFindings(checked.findings)
    if (failed(checked) || checked.rendered === null) {
      print(`Nothing written: ${count(checked.findings)}.`)
      return 1
    }
    const r = checked.rendered
    const out = values.output ?? outputFor(file, '.wav')
    writeWav(out, r, r.sampleRate)
    print(`Wrote ${out} (${(r.left.length / r.sampleRate).toFixed(2)} s)`)
    if (values.stems) {
      const folder = out.replace(/\.wav$/i, '') + '.stems'
      mkdirSync(folder, { recursive: true })
      const used = new Set<string>()
      for (const stem of r.stems()) {
        const safe = stem.name.replace(/[^\w.-]+/g, '_') || 'sound'
        let name = safe
        for (let i = 2; used.has(name.toLowerCase()); i++) name = `${safe}-${i}`
        used.add(name.toLowerCase())
        writeWav(join(folder, `${name}.wav`), stem.audio, r.sampleRate)
      }
      print(`Wrote ${used.size} stems to ${folder}`)
    }
    if (values.mp3) {
      const mp3 = out.replace(/\.wav$/i, '') + '.mp3'
      const done = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-b:a', '256k', mp3], { encoding: 'utf8' })
      if (done.status !== 0) throw new Usage(`The WAV is written, but the MP3 is not: ${done.error ? 'ffmpeg is not installed.' : done.stderr.trim()}`)
      print(`Wrote ${mp3}`)
    }
    return 0
  },

  async inspect(argv) {
    const { positionals, values } = args(argv, { output: { type: 'string', short: 'o' }, json: { type: 'boolean', default: false } })
    const file = one(positionals, 'file to inspect')
    const checked = await checkFile(file)
    if (checked.rendered === null) {
      if (values.json) print(JSON.stringify({ findings: checked.findings }, null, 2))
      else printFindings(checked.findings)
      return 1
    }
    const picture = values.output ?? outputFor(file, '.png')
    writeFileSync(picture, drawPng(checked.rendered))
    const seen = { picture, ...inspect(checked.rendered), findings: checked.findings }
    if (values.json) {
      print(JSON.stringify(seen, null, 2))
      return 0
    }
    print(`Picture     ${picture}`)
    print(`Length      ${seen.durationSeconds} s`)
    print(`Peak        ${seen.peakDb} dBTP, loudness ${seen.loudnessLufs ?? 'too short to measure'}${seen.loudnessLufs === null ? '' : ' LUFS'}`)
    print(`Brightness  ${seen.brightnessHz} Hz; low ${seen.balance.low}, mid ${seen.balance.mid}, high ${seen.balance.high}`)
    if (checked.score?.type === 'track') print(`Tempo       ${checked.score.bpm} bpm, ${checked.score.bars} bars`)
    else print(`Onsets      ${seen.onsets.map((o) => `${o.time}s (${o.db} dB)`).join(', ')}`)
    for (const l of seen.layers) print(`  ${l.name}: ${l.start} to ${l.end} s, loudest ${l.loudestDb} dB, peak ${l.peakDb} dB`)
    if (seen.sections !== undefined) {
      const wide = Math.max(12, ...seen.layers.map((l) => l.name.length + 2)), column = (v: string) => v.slice(0, 9).padStart(10)
      print(`\nLoudest moment of each layer in each section, in dB\n${' '.repeat(wide)}${seen.sections.map((p) => column(p.name)).join('')}`)
      print(`${'starts at'.padEnd(wide)}${seen.sections.map((p) => column(`${p.start.toFixed(1)}s`)).join('')}`)
      for (const l of seen.layers) print(`${l.name.padEnd(wide)}${seen.sections.map((p) => column(String(p.layers[l.name] ?? '-'))).join('')}`)
      print(`${'whole mix'.padEnd(wide)}${seen.sections.map((p) => column(`${p.loudnessLufs ?? '-'}`)).join('')}  LUFS`)
    }
    printFindings(seen.findings)
    return 0
  },

  async compare(argv) {
    const { positionals, values } = args(argv, { json: { type: 'boolean', default: false } })
    if (positionals.length !== 2) throw new Usage('Give a sound file and a recording: acai compare my.acai.ts real.wav')
    const listen = async (path: string): Promise<Stereo> => {
      if (!/\.[cm]?[jt]s$/.test(path)) return recording(path)
      const checked = await checkFile(path)
      if (checked.rendered !== null) return checked.rendered
      printFindings(checked.findings)
      throw new Usage(`${path} has errors, so there is nothing to compare.`)
    }
    const result = compareSounds(await listen(positionals[0]!), await listen(positionals[1]!))
    if (values.json) print(JSON.stringify(result, null, 2))
    else {
      print(`Average difference ${result.errorDb} dB (under 4 is close, over 10 is a different sound)`)
      if (result.tonesMatched !== null) print(`Tones at the right pitch: ${Math.round(result.tonesMatched * 100)}%`)
      for (const d of result.differences) print(`  ${d.text}`)
    }
    return 0
  },

  async trace(argv) {
    const { positionals, values } = args(argv, {
      output: { type: 'string', short: 'o' }, at: { type: 'string' }, length: { type: 'string' }, json: { type: 'boolean', default: false },
    })
    const source = one(positionals, 'recording, for example: acai trace knock.wav')
    if (/\.[cm]?[jt]s$/.test(source)) throw new Usage(`${source} is code already. Give a recording, such as a WAV or MP3.`)
    const heard = recording(source)
    const at = seconds('--at', values.at, 0, heard.left.length / 48000), length = seconds('--length', values.length, 0.01, 10)
    let t: Traced
    try {
      t = trace(heard, { ...(at === undefined ? {} : { at }), ...(length === undefined ? {} : { length }) })
    } catch (e) {
      throw new Usage((e as Error).message)
    }
    const file = values.output ?? `${basename(source).replace(/\.[^.]*$/, '')}-traced.acai.ts`
    try {
      writeFileSync(file, tracedFile(t, basename(source)), { flag: 'wx' })
    } catch (e) {
      throw new Usage((e as NodeJS.ErrnoException).code === 'EEXIST' ? `${file} already exists. Choose another with -o.` : (e as Error).message)
    }
    const checked = await checkFile(file)
    if (failed(checked) || checked.rendered === null) {
      printFindings(checked.findings)
      return 1
    }
    const { errorDb, tonesMatched } = t.compare(checked.rendered)
    const { tones, noise } = t.sound
    if (values.json) {
      print(JSON.stringify({ file, start: t.start, seconds: t.seconds, tones: tones.length, noiseBands: noise.bands.length, errorDb, tonesMatched, hits: t.hits }, null, 2))
      return 0
    }
    print(`Wrote ${file}`)
    print(`Traced ${t.seconds} s from ${t.start} s: ${tones.length} ${tones.length === 1 ? 'tone' : 'tones'}, ${noise.bands.length} bands of noise`)
    print(`Average difference ${errorDb} dB (under 4 is close)${tonesMatched === null ? '' : `, ${Math.round(tonesMatched * 100)}% of the tones at the right pitch`}`)
    if (errorDb >= 4 || (tonesMatched ?? 1) < 0.8) print('This is not a close copy. Tracing suits things that are hit and ring; speech, slides in pitch and mixed sounds do not fit.')
    const others = t.hits.filter((h) => Math.abs(h.time - t.start) > 0.02)
    if (others.length > 0) print(`Other hits, for --at: ${others.slice(0, 12).map((h) => h.time).join(', ')}${others.length > 12 ? `, and ${others.length - 12} more` : ''}`)
    return 0
  },

  list(argv) {
    const { positionals, values } = args(argv, { json: { type: 'boolean', default: false } })
    const [name] = positionals
    const all = [...recipes.values()].sort((a, b) => a.name.localeCompare(b.name))
    const chosen = name === undefined ? all : all.filter((r) => r.name === name)
    if (chosen.length === 0) throw new Usage(`There is no recipe "${name}". ${suggest(name!, all.map((r) => r.name))}`)
    if (values.json) print(JSON.stringify(chosen, null, 2))
    else if (name === undefined) {
      for (const r of all) print(`${r.name.padEnd(18)}${r.doc}`)
      print('\nRun "acai list <recipe>" for options. For anything else, import "custom" and build it from oscillators and filters,\nor run "acai trace" on a recording, which writes it as "struck".')
    } else {
      const range = (f: Field) => (f.type === 'number' ? `${f.min} to ${f.max}${f.unit === undefined ? '' : ` ${f.unit}`}` : f.type === 'choice' ? f.values.join(' | ') : `text, up to ${f.maxLength} characters`)
      print(`${name}: ${chosen[0]!.doc}${chosen[0]!.plays === 'notes' ? '. Play it with t.notes or t.chords' : ''}`)
      for (const [k, f] of Object.entries(chosen[0]!.schema)) print(`  ${k.padEnd(12)}${f.doc}. ${range(f)}, default ${JSON.stringify(f.default).replaceAll('"', f.type === 'text' ? '"' : '')}`)
    }
    return 0
  },
}

const main = async (): Promise<number> => {
  const [command, ...rest] = process.argv.slice(2)
  if (command === '--version' || command === '-v') { print(pkg.version); return 0 }
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') { print(HELP); return 0 }
  const run = Object.hasOwn(commands, command) ? commands[command] : undefined
  if (run === undefined) throw new Usage(`There is no command "${command}". ${suggest(command, Object.keys(commands))}`)
  return run(rest)
}

try {
  process.exitCode = await main()
} catch (e) {
  const code = (e as NodeJS.ErrnoException).code
  process.stderr.write(`acai: ${e instanceof Usage || code !== undefined ? (e as Error).message : ((e as Error).stack ?? String(e))}\n`)
  process.exitCode = 1
}
