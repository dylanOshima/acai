import { describe, expect, it } from 'vitest'
import { analyze } from '../../dsp/src/index'
import { bell, camera, custom, drums, synths, track, keyboard, material, motion, sfx, typewriter, ui, voice } from '../src/index'
import { recipes, type Schema } from '../src/options'
import { collectFindings } from '../src/findings'
import { render } from '../src/render'
import { lintAudio } from '../src/lint'
import { findOnsets } from '../src/inspect'
import type { Sound } from '../src/sound'
import type { Stereo } from '../src/audio'
import { decay60, peakFreq } from './helpers'

const solo = (sound: Sound, seed = 1): Stereo => render(sfx({ room: 0, seed }, (s) => { s.at(0, sound) })).layers[0]!.audio
const stats = (sound: Sound) => analyze({ ...solo(sound), sampleRate: 48000, nonFinite: 0 })
/** Key-down moments. Keys coming back up are quieter and are left out. */
const presses = (a: Stereo) => findOnsets(a, -8).map((o) => o.time)
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length)

const all: Record<string, (o?: never) => Sound> = {}
for (const [group, ns] of Object.entries({ keyboard, bell, material, ui, motion, camera, typewriter, drums, voice: { say: (o: object) => voice.say({ text: 'Some words.', ...o }) } }))
  for (const [k, f] of Object.entries(ns)) all[`${group}.${k}`] = f as (o?: never) => Sound

describe('every recipe', () => {
  it('is registered for acai list', () => expect([...recipes.keys()].sort()).toEqual([...Object.keys(all), ...Object.keys(synths).map((k) => `synths.${k}`)].sort()))

  const settings = (schema: Schema, end: 'min' | 'max') =>
    Object.fromEntries(Object.entries(schema).flatMap(([k, f]) => (f.type === 'number' ? [[k, f[end]]] : [])))
  const cases = Object.keys(all).flatMap((name) => {
    const { schema } = recipes.get(name)!
    const choices = Object.entries(schema).flatMap(([k, f]) => (f.type === 'choice' ? f.values.map((v) => ({ [k]: v })) : []))
    return [{}, settings(schema, 'min'), settings(schema, 'max'), ...choices].map((o) => [name, o] as const)
  })
  it.each(cases)('%s %j renders and lints clean', (name, options) => {
    const { value, findings } = collectFindings(() => sfx({}, (s) => { s.at(0, all[name]!(options as never)) }))
    expect([...findings, ...lintAudio(render(value))]).toEqual([])
  })
  const synthCases = Object.keys(synths).flatMap((name) => {
    const { schema } = recipes.get(`synths.${name}`)!
    return [{}, settings(schema, 'min'), settings(schema, 'max')].map((o) => [name as keyof typeof synths, o] as const)
  })
  it.each(synthCases)('synths.%s %j renders and lints clean from low to high', (name, options) => {
    const { value, findings } = collectFindings(() => track({ bars: 2 }, (t) => t.notes('x', synths[name](options as never), '<[a1 c3] [a4 c6]>')))
    expect([...findings, ...lintAudio(render(value))]).toEqual([])
  })
})

describe('keyboard', () => {
  const text = 'Hello world, this is typed.'
  it.each(['clicky', 'thock', 'laptop'] as const)('%s: one press heard per character', (sw) => {
    for (const wpm of [40, 80, 120]) for (const seed of [1, 2]) {
      expect([wpm, seed, presses(solo(keyboard.typing({ text, wpm, switch: sw }), seed)).length]).toEqual([wpm, seed, text.length])
    }
  })
  it('keeps the requested average speed', () => {
    const on = presses(solo(keyboard.typing({ text, wpm: 60 })))
    expect((on.at(-1)! - on[0]!) / (text.length - 1)).toBeCloseTo(0.2, 2)
  })
  it('never plays the same press twice, even for one letter', () => {
    const a = solo(keyboard.typing({ text: 'aa', wpm: 40 }))
    const [p, q] = presses(a).map((t) => a.left.subarray(Math.round(t * 48000), Math.round(t * 48000) + 2400))
    let dot = 0; for (let i = 0; i < 2400; i++) dot += p![i]! * q![i]!
    expect(dot / (rms(p!) * rms(q!) * 2400)).toBeLessThan(0.98)
  })
  it('makes the space bar lower than a letter', () =>
    expect(stats(keyboard.key({ key: ' ' })).spectralCentroidHz).toBeLessThan(stats(keyboard.key({ key: 'g' })).spectralCentroidHz))
})

describe('typewriter', () => {
  it.each(['manual', 'electric'] as const)('%s: one strike heard per character', (model) => {
    for (const wpm of [40, 70]) for (const seed of [1, 2])
      expect(presses(solo(typewriter.typing({ text: 'It was a dark night', wpm, model }), seed))).toHaveLength(19)
  })
  it('the manual machine is heavier than the electric one', () => {
    const low = (model: 'manual' | 'electric') => stats(typewriter.key({ model })).lowMidHighRatio[0]
    expect(low('manual')).toBeGreaterThan(3 * low('electric'))
  })
  it.each(['one', 'one\ntwo', 'one\n'])('%j ends when the sound does', (text) => {
    const { left } = solo(typewriter.typing({ text, wpm: 60, rhythm: 0 }))
    expect(rms(left.slice(-14400))).toBeGreaterThan(1e-5)
  })
  it('a new line rings the bell, pulls the carriage back, then typing goes on', () => {
    const one = typewriter.typing({ text: 'ab', wpm: 60 }), two = typewriter.typing({ text: 'a\nb', wpm: 60 })
    expect(two.duration - one.duration).toBeGreaterThan(0.8)
    const a = solo(two), t = presses(a)
    const part = { left: a.left.slice(12000, 24000), right: a.right.slice(12000, 24000) }
    expect(peakFreq(part, 1500, 3500)).toBeGreaterThan(1900)
    expect(peakFreq(part, 1500, 3500)).toBeLessThan(2500)
    expect(t[0]).toBeLessThan(0.05); expect(t.at(-1)).toBeGreaterThan(1)
  })
})

describe('bell', () => {
  it.each([[880, 0.6], [1760, 1.6], [3000, 3]])('ding at %d Hz decaying over %d s matches its options', (pitch, decay) => {
    const a = solo(bell.ding({ pitch, decay }))
    expect(Math.abs(peakFreq(a, 100, 20000) / pitch - 1)).toBeLessThan(0.01)
    expect(Math.abs(decay60(a) / decay - 1)).toBeLessThan(0.15)
  })
  it('gets brighter', () =>
    expect(stats(bell.ding({ brightness: 1 })).spectralCentroidHz).toBeGreaterThan(1.3 * stats(bell.ding({ brightness: 0 })).spectralCentroidHz))
  it('chime plays separate notes', () => expect(findOnsets(solo(bell.chime({ spacing: 0.2 }))).length).toBeGreaterThanOrEqual(2))
})

describe('other effects', () => {
  it('materials ring for lengths that match them', () => {
    const [metal, glass, wood, plastic] = (['metal', 'glass', 'wood', 'plastic'] as const).map((m) => decay60(solo(material.strike({ material: m }))))
    expect(metal).toBeGreaterThan(glass!); expect(glass).toBeGreaterThan(wood!); expect(wood).toBeGreaterThan(plastic!)
  })
  it('bigger objects sound lower', () =>
    expect(stats(material.strike({ size: 1 })).spectralCentroidHz).toBeLessThan(stats(material.strike({ size: 0 })).spectralCentroidHz / 1.5))
  it('a pop rises in pitch', () => {
    const { left } = solo(ui.pop())
    const crossings = (a: number, b: number) => { let n = 0; for (let i = a; i < b; i++) if (left[i]! >= 0 !== left[i + 1]! >= 0) n++; return n }
    expect(crossings(1440, 2400)).toBeGreaterThan(crossings(100, 1060))
  })
  it.each([['in', 0.6, 1], ['pass', 0.35, 0.65], ['out', 0, 0.4]] as const)('whoosh %s peaks in the right place', (direction, lo, hi) => {
    const { envelope } = stats(motion.whoosh({ direction }))
    const smooth = envelope.map((_, i) => envelope.slice(Math.max(0, i - 4), i + 5).reduce((a, b) => a + b, 0) / 9)
    const at = smooth.indexOf(Math.max(...smooth)) / 50
    expect(at).toBeGreaterThanOrEqual(lo); expect(at).toBeLessThanOrEqual(hi)
  })
  it('a riser gets louder and brighter', () => {
    const { left, right } = solo(motion.riser({ duration: 2 })); const q = left.length / 4
    const part = (i: number) => analyze({ left: left.slice(i * q, (i + 1) * q), right: right.slice(i * q, (i + 1) * q), sampleRate: 48000, nonFinite: 0 })
    expect(part(3).rms).toBeGreaterThan(2 * part(0).rms)
    expect(part(3).spectralCentroidHz).toBeGreaterThan(1.5 * part(0).spectralCentroidHz)
  })
  it('an impact is mostly low', () => expect(stats(motion.impact()).lowMidHighRatio[0]).toBeGreaterThan(0.6))
  it('a shutter is two clacks', () => expect(findOnsets(solo(camera.shutter({ gap: 0.12 })))).toHaveLength(2))
})

describe('custom', () => {
  it('plays a DSP graph at the given pitch', () => {
    const s = custom({ duration: 0.5, pitch: 440, hold: 0.3 }, ({ note, gate, adsr, sine }) => sine(note.freq).mul(adsr(gate, { a: 0.01, d: 0.1, s: 0.5, r: 0.1 })))
    expect(peakFreq(solo(s), 100, 2000)).toBeCloseTo(440, 0)
  })
  it('gives each noise its own sequence, changed by the seed', () => {
    const s = custom({ duration: 0.2 }, ({ noise }) => noise().sub(noise()))
    expect(rms(solo(s).left)).toBeGreaterThan(0)
    expect(solo(s, 1).left).not.toEqual(solo(s, 2).left)
  })
  it('reports a broken graph instead of crashing', () => {
    const r = collectFindings(() => custom({}, ({ sine }) => sine(NaN)))
    expect(r.findings[0]).toMatchObject({ code: 'code/out-of-range' })
  })
})
