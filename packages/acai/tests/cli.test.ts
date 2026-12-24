import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeWav } from '../../dsp/src/index'
import type { Finding } from '../src/findings'

const CLI = resolve(import.meta.dirname, '../dist/cli.js')
const dir = mkdtempSync(join(tmpdir(), 'acai-cli-'))
const acai = (...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const file = (name: string, body: string) => { writeFileSync(join(dir, name), body); return name }
const lint = (body: string) => {
  const r = acai('lint', file('case.acai.ts', body), '--json')
  return { code: r.code, findings: JSON.parse(r.out) as Finding[] }
}
const wrap = (line: string) => `import { sfx, bell, ui, custom } from 'acai-audio'\n\nexport default sfx({ seed: 1 }, (s) => {\n  ${line}\n})\n`

describe('acai lint, source pass', () => {
  it('passes a good file with exit code 0', () => expect(lint(wrap('s.at(0, bell.ding())'))).toEqual({ code: 0, findings: [] }))
  it.each([
    ['code/unknown-option', 's.at(0, bell.ding({ brightnes: 1 }))', 4],
    ['code/unknown-option', 's.at(0, bell.dng())', 4],
    ['code/out-of-range', 's.at(0, bell.ding({ brightness: 7 }))', 4],
    ['code/nondeterministic', 's.at(Math.random(), bell.ding())', 4],
    ['code/nondeterministic', 's.at(0, bell.ding({ pitch: 440 + (Date.now() % 2) }))', 4],
    ['code/nondeterministic', 's.at(0, bell.ding({ pitch: 440 + (new Date().getTime() % 2) }))', 4],
    ['code/nondeterministic', 's.at(performance.now() * 0, bell.ding())', 4],
    ['code/not-a-sound', 's.at(0, bell.ding as never); s.at(0, ui.click())', 4],
    ['code/load-failed', 's.at(0, nothing.here())', 4],
  ])('%s: %s', (code, line, at) => {
    const r = lint(wrap(line))
    expect(r.code).toBe(1)
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]).toMatchObject({ code, line: at, file: 'case.acai.ts' })
  })
  it('reports a syntax error, a wrong import and a wrong default export as load failures', () => {
    for (const body of ['export default sfx({', "import { drumz } from 'acai-audio'\nexport default 1", "import 'acai-audio'\nexport default 5", 'const a = 1'])
      expect(lint(body).findings).toMatchObject([{ code: 'code/load-failed' }])
  })
  it('finds several mistakes at once', () => {
    const r = lint(wrap('s.at(0, bell.ding({ brightness: 7 }))\n  s.at(1, ui.click({ wait: 1 }))'))
    expect(r.findings.map((f) => [f.code, f.line])).toEqual([['code/out-of-range', 4], ['code/unknown-option', 5]])
  })
  it('accepts TypeScript, helper files and the short name acai', () => {
    file('shared.ts', "import { ui } from 'acai'\nexport const tap = (b: number) => ui.click({ brightness: b })\n")
    expect(lint("import { sfx } from 'acai'\nimport { tap } from './shared.ts'\ninterface A { b: number }\nconst a: A = { b: 0.5 }\nexport default sfx({}, (s) => { s.at(0, tap(a.b)) })\n").findings).toEqual([])
  })
  it('adds the line to problems found in the audio', () =>
    expect(lint(wrap('s.at(0, custom({}, ({ sine }) => sine(440).mul(0)))')).findings).toMatchObject([{ code: 'audio/silent', line: 4 }]))
  it('exits 0 for warnings', () => {
    const r = lint(wrap('s.at(0, bell.ding())').replace('seed: 1', 'duration: 0.2, room: 0'))
    expect(r.code).toBe(0)
    expect(r.findings.map((f) => f.code)).toEqual(['score/past-end', 'audio/tail-cut'])
  })
  it('prints a readable report', () => {
    const r = acai('lint', file('bad.acai.ts', wrap('s.at(0, bell.ding({ brightness: 7 }))')))
    expect(r.out).toMatch(/bad\.acai\.ts:4 +error +code\/out-of-range/)
    expect(r.out).toContain('Fix:')
  })
})

describe('acai render', () => {
  it('writes a 24-bit stereo WAV beside the source, the same every time', () => {
    file('ding.acai.ts', wrap('s.at(0, bell.ding())'))
    expect(acai('render', 'ding.acai.ts').code).toBe(0)
    const a = readFileSync(join(dir, 'ding.wav'))
    expect(a.readUInt16LE(34)).toBe(24)
    expect(decodeWav(a).sampleRate).toBe(48000)
    acai('render', 'ding.acai.ts', '-o', 'again.wav')
    expect(readFileSync(join(dir, 'again.wav')).equals(a)).toBe(true)
  })
  it('refuses to write when lint finds an error', () => {
    const r = acai('render', file('broken.acai.ts', wrap('s.at(0, bell.ding({ pitch: -1 }))')))
    expect(r.code).toBe(1)
    expect(existsSync(join(dir, 'broken.wav'))).toBe(false)
  })
  it('writes stems', () => {
    acai('render', file('two.acai.ts', wrap('s.at(0, bell.ding()); s.at(0.5, ui.click())')), '--stems')
    for (const n of ['bell.ding', 'ui.click', 'room']) expect(existsSync(join(dir, `two.stems/${n}.wav`))).toBe(true)
  })
  it('keeps stem names inside the stems folder', () => {
    const r = acai('render', file('esc.acai.ts', wrap("s.at(0, bell.ding(), { name: '../../evil' })")), '--stems')
    expect(r.code).toBe(0)
    expect(existsSync(join(dir, '../evil.wav')) || existsSync(join(dir, 'evil.wav'))).toBe(false)
  })
})

describe('tracks', () => {
  it('init --kind track writes a beat that lints clean, and inspect describes it', () => {
    expect(acai('init', 'beat', '--kind', 'track').code).toBe(0)
    expect(JSON.parse(acai('lint', 'beat.acai.ts', '--json').out)).toEqual([])
    expect(acai('inspect', 'beat.acai.ts').out).toMatch(/100 bpm, 4 bars/)
  })
  it('points at the line of a wrong step string', () => {
    const body = "import { track, drums } from 'acai-audio'\n\nexport default track({}, (t) => {\n  t.section('a', 2, (t) => {\n    t.steps('kick', drums.kick(), 'x... x...')\n  })\n  t.duck('kick', { by: 'kick' })\n})\n"
    expect(lint(body).findings.map((f) => [f.code, f.line])).toEqual([['score/step-length', 5]])
  })
  it('inspect lists each layer in each section', () => {
    file('parts.acai.ts', "import { track, drums } from 'acai-audio'\nexport default track({ bpm: 120 }, (t) => {\n  t.section('a', 2, (t) => t.steps('kick', drums.kick(), 'x... x... x... x...'))\n  t.section('b', 2, (t) => t.steps('hat', drums.hat(), 'x.x. x.x. x.x. x.x.'))\n})\n")
    const { sections } = JSON.parse(acai('inspect', 'parts.acai.ts', '--json').out)
    expect(sections.map((x: { name: string; start: number; layers: object }) => [x.name, x.start, Object.keys(x.layers)])).toEqual([['a', 0, ['kick']], ['b', 4, ['hat']]])
  })
})

describe('speech', () => {
  it('init --kind hype writes the whole template, and it lints clean', () => {
    expect(acai('init', 'loud', '--kind', 'hype').code).toBe(0)
    expect(JSON.parse(acai('lint', 'loud.acai.ts', '--json').out)).toEqual([])
    const seen = JSON.parse(acai('inspect', 'loud.acai.ts', '--json').out) as { sections: { name: string; start: number }[] }
    expect(seen.sections.filter((s) => s.name.startsWith('drop')).map((s) => s.start)).toEqual([15, 45])
  })
  it('init --kind voice writes a file that lints clean', () => {
    expect(acai('init', 'talk', '--kind', 'voice').code).toBe(0)
    expect(JSON.parse(acai('lint', 'talk.acai.ts', '--json').out)).toEqual([])
  })
  it('wav() finds files next to the sound file, wherever the command runs', () => {
    acai('render', 'talk.acai.ts', '-o', 'talk.wav')
    file('again.acai.ts', "import { voice, wav } from 'acai-audio'\nexport default voice({ text: 'Hello.', source: wav('talk.wav') })\n")
    const r = spawnSync(process.execPath, [CLI, 'lint', join(dir, 'again.acai.ts'), '--json'], { cwd: tmpdir(), encoding: 'utf8' })
    expect(JSON.parse(r.stdout)).toEqual([])
  })
})

describe('other commands', () => {
  it('init writes a file that passes lint and never overwrites', () => {
    expect(acai('init', 'fresh').code).toBe(0)
    expect(acai('lint', 'fresh.acai.ts', '--json').out.trim()).toBe('[]')
    expect(acai('init', 'fresh')).toMatchObject({ code: 1 })
  })
  it('inspect writes a picture and prints numbers', () => {
    file('look.acai.ts', wrap('s.at(0.2, bell.ding())'))
    const r = acai('inspect', 'look.acai.ts', '--json')
    expect(JSON.parse(r.out)).toMatchObject({ peakDb: -3, picture: 'look.png', layers: [{ name: 'bell.ding', start: 0.2 }] })
    expect(existsSync(join(dir, 'look.png'))).toBe(true)
  })
  it('compare measures a sound file against a recording', () => {
    acai('render', file('a.acai.ts', wrap('s.at(0.1, bell.ding())')))
    const same = acai('compare', 'a.acai.ts', 'a.wav', '--json')
    expect(JSON.parse(same.out).errorDb).toBeLessThan(0.5)
    const other = acai('compare', file('b.acai.ts', wrap('s.at(0.1, ui.click())')), 'a.wav')
    expect(other.code).toBe(0)
    expect(other.out).toMatch(/too (quiet|loud)/i)
    expect(acai('compare', 'a.acai.ts', 'none.wav')).toMatchObject({ code: 1 })
  })
  it('trace turns a recorded hit into a sound file that lints clean and sounds close', () => {
    acai('render', file('my bell.acai.ts', "import { sfx, bell } from 'acai-audio'\nexport default sfx({ room: 0 }, (s) => { s.at(0.2, bell.ding({ decay: 0.8 })); s.at(1.4, bell.ding({ decay: 0.4, pitch: 900 }), { level: -6 }) })\n"))
    const r = acai('trace', 'my bell.wav', '-o', 'traced.acai.ts', '--json')
    expect(r).toMatchObject({ code: 0, err: '' })
    const seen = JSON.parse(r.out)
    expect(seen).toMatchObject({ file: 'traced.acai.ts', hits: [{}, {}] })
    expect(seen.start).toBeCloseTo(0.2, 1)
    expect(seen.errorDb).toBeLessThan(4); expect(seen.tonesMatched).toBeGreaterThan(0.9)
    expect(acai('lint', 'traced.acai.ts', '--json').out.trim()).toBe('[]')
    const body = readFileSync(join(dir, 'traced.acai.ts'), 'utf8')
    for (const part of ['pitch: 1', 'length: 1', 'brightness: 0', 'noiseLevel: 0']) expect(body).toContain(part)
  })
  it('trace picks a hit, names the file after the recording, and never overwrites', () => {
    const r = acai('trace', 'my bell.wav', '--at', '1.4')
    expect(r.code).toBe(0); expect(r.out).toMatch(/1\.4\d* s/)
    expect(readFileSync(join(dir, 'my bell-traced.acai.ts'), 'utf8')).toMatch(/const myBellHit = struck/)
    expect(acai('trace', 'my bell.wav', '--at', '1.4')).toMatchObject({ code: 1, err: expect.stringContaining('already exists') as string })
  })
  it.each(['s.wav', 'new.wav', '1133.wav', '鐘.wav'])('trace writes valid code for a recording called %s', (name) => {
    copyFileSync(join(dir, 'my bell.wav'), join(dir, name))
    expect(acai('trace', name)).toMatchObject({ code: 0, err: '' })
  })
  it('trace explains bad input', () => {
    for (const [args, why] of [[['none.wav'], /no file/], [['my bell.wav', '--at', 'soon'], /--at/], [['my bell.wav', '--at', '99'], /--at/], [['my bell.wav', '--at', '1.1'], /nearest.*1\.4/], [['my bell.wav', '--length', '0'], /--length/], [['my bell.acai.ts'], /recording/]] as const) {
      const r = acai('trace', ...args)
      expect(r.code).toBe(1); expect(r.err).toMatch(why); expect(r.err).not.toMatch(/\n\s+at /)
    }
  })
  it('list shows every recipe, or one with its options', () => {
    expect(acai('list').out).toContain('keyboard.typing')
    const one = acai('list', 'bell.ding').out
    for (const s of ['pitch', '200 to 6000 Hz', 'default 1760']) expect(one).toContain(s)
    expect(acai('list', 'bell.dong')).toMatchObject({ code: 1 })
    expect(JSON.parse(acai('list', '--json').out)).toHaveLength(30)
  })
  it('prints its version', () => expect(acai('--version').out.trim()).toBe('0.5.0'))
  it('explains a wrong command, a missing file and an unknown flag', () => {
    for (const args of [['rendr'], ['render'], ['render', 'missing.acai.ts'], ['render', 'ding.acai.ts', '--stemz'], ['init', 'x', '--kind', 'opera']]) {
      const r = acai(...args)
      expect(r.code).toBe(1)
      expect(r.err + r.out).not.toMatch(/\n\s+at .*node:/)
      expect((r.err + r.out).length).toBeGreaterThan(10)
    }
  })
})
