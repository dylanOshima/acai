import { describe, expect, it } from 'vitest'
import { mixInto, rng, samples, silence, type Stereo } from '../src/audio'
import { compareSounds } from '../src/compare'
import { hit, paint, ring } from '../src/shape'
import { struck } from '../src/struck'
import { trace } from '../src/trace'
import { decay60, peakFreq } from './helpers'

const place = (one: Stereo, times: number[], seconds: number, hiss = 0): Stereo => {
  const out = silence(samples(seconds)), r = rng(3)
  for (let i = 0; i < out.left.length; i++) out.left[i] = out.right[i] = (r() * 2 - 1) * hiss
  for (const t of times) mixInto(out, one, samples(t))
  return out
}
/** A bell with a beating pair, a middling partial and a very short one, plus the clapper's click. */
const PARTIALS = [{ freq: 1000, amp: 0.3, t60: 4 }, { freq: 1002, amp: 0.15, t60: 4 }, { freq: 2760, amp: 0.2, t60: 0.6 }, { freq: 5400, amp: 0.2, t60: 0.12 }]
const bellSound = paint(3, (out) => { ring(out, 0, PARTIALS); hit(out, 0, { seed: 4, freq: 6000, t60: 0.02, gain: 0.1 }) })
const knock = paint(0.4, (out) => hit(out, 0, { seed: 5, freq: 1500, t60: 0.2, gain: 0.5 }))
const play = (o: Parameters<typeof struck>[0], seed = 1) => struck(o).render({ seed })

describe('trace', () => {
  const bell = trace(place(bellSound, [0.5], 3.6, 0.0003))
  it('finds long, short and closely paired tones with their fade times and levels', () => {
    for (const p of PARTIALS) {
      const near = bell.sound.tones.filter((t) => Math.abs(t.hz - p.freq) < Math.max(0.5, p.freq * 0.0005)).sort((a, b) => b.db - a.db)
      expect(near.length, `${p.freq} Hz`).toBeGreaterThan(0)
      expect(Math.abs(near[0]!.fade / p.t60 - 1), `${p.freq} Hz fade`).toBeLessThan(0.2)
      expect(Math.abs(near[0]!.db - bell.sound.tones[0]!.db - 20 * Math.log10(p.amp / 0.3)), `${p.freq} Hz level`).toBeLessThan(2)
    }
    expect(bell.sound.tones.length).toBeLessThan(10)
  })
  it('gives back a sound close to the recording, in colour and in pitch', () => {
    const c = compareSounds(play(bell.sound), bellSound)
    expect(c.errorDb).toBeLessThan(4)
    expect(c.tonesMatched).toBeGreaterThan(0.9)
  })
  it('describes a knock as noise, not as invented tones', () => {
    const t = trace(place(knock, [0.3], 1, 0.0003))
    expect(t.sound.tones.length).toBeLessThan(3)
    for (const seed of [1, 2, 3]) expect(compareSounds(play(t.sound, seed), knock).errorDb).toBeLessThan(4)
  })
  it('does not turn an unsteady tone into hiss, but keeps hiss that is really there', () => {
    const late = (hiss: number) => {
      const out = silence(samples(2)), r = rng(8)
      for (let i = 0, ph = 0; i < out.left.length; i++) {
        const t = i / 48000
        ph += (2 * Math.PI * 1500 * (1 + 0.002 * Math.sin(2 * Math.PI * 3 * t))) / 48000
        out.left[i] = out.right[i] = 10 ** (-1.5 * t) * (0.4 * Math.sin(ph) + hiss * (r() * 2 - 1))
      }
      const { times, bands } = trace(place(out, [0.2], 2.3)).sound.noise
      const i = times.findLastIndex((t) => t <= 0.3), part = (0.3 - times[i]!) / (times[i + 1]! - times[i]!)
      return Math.max(...bands.map((b) => b.db[i]! + (b.db[i + 1]! - b.db[i]!) * part))
    }
    expect(late(0)).toBeLessThan(-45)
    expect(late(0.2)).toBeGreaterThan(-30)
  })
  it('does not copy background hiss into the sound', () =>
    expect(struck(trace(place(knock, [0.5], 3, 0.01)).sound).duration).toBeLessThan(0.6))
  it('takes one hit out of several, and can be told which', () => {
    const two = place(knock, [0.3, 1.2], 2)
    mixInto(two, bellSound, samples(0.7), 0.05)
    expect(trace(two, { at: 1.2 }).start).toBeCloseTo(1.2, 1)
    expect(trace(two, { at: 0.3 }).start).toBeCloseTo(0.3, 1)
    expect(trace(two).hits.length).toBeGreaterThan(1)
  })
  it('refuses silence', () => expect(() => trace(silence(48000))).toThrow(/no hit|silent/i))
})

describe('tonesMatched', () => {
  const glide = silence(samples(1))
  for (let i = 0, ph = 0; i < glide.left.length; i++) {
    ph += (2 * Math.PI * (300 + 500 * i / 48000)) / 48000
    glide.left[i] = glide.right[i] = Math.sin(ph) * 0.3 * Math.min(1, i / 240, (47999 - i) / 240)
  }
  it('is low when a tone is replaced by noise or moved, null when there is no tone', () => {
    const at = (f: number) => paint(1, (o) => ring(o, 0, [{ freq: f, amp: 0.3, t60: 2 }]))
    expect(compareSounds(at(1000), at(1000)).tonesMatched).toBe(1)
    expect(compareSounds(at(1100), at(1000)).tonesMatched).toBeLessThan(0.2)
    expect(compareSounds(paint(1, (o) => hit(o, 0, { seed: 1, freq: 1000, t60: 2, gain: 0.5 })), at(1000)).tonesMatched).toBeLessThan(0.3)
    expect(compareSounds(knock, knock).tonesMatched).toBeNull()
  })
  it('exposes a trace that failed because the pitch moves', () =>
    expect(compareSounds(play(trace(glide).sound), glide).tonesMatched).toBeLessThan(0.6))
})

describe('struck', () => {
  const tones = [{ hz: 800, db: 0, fade: 1 }, { hz: 3000, db: -10, fade: 0.4 }]
  const noise = { times: [0, 0.01, 0.2], bands: [{ hz: 1450, db: [-10, -20, -60] }] }
  it('moves pitch and stretches length', () => {
    expect(peakFreq(play({ tones, noise }), 300, 2500)).toBeCloseTo(800, 0)
    expect(peakFreq(play({ tones, noise, pitch: 1.5 }), 300, 2500)).toBeCloseTo(1200, 0)
    expect(decay60(play({ tones: [tones[0]!], length: 0.5 }))).toBeCloseTo(0.5, 1)
    expect(struck({ tones, noise, length: 2 }).duration).toBeGreaterThan(struck({ tones, noise }).duration * 1.8)
  })
  it('is the same for the same seed and different for another', () => {
    expect(play({ noise }, 1)).toEqual(play({ noise }, 1))
    expect(play({ noise }, 1)).not.toEqual(play({ noise }, 2))
  })
  it('explains bad values', () => {
    expect(() => struck({ tones: [{ hz: -5, db: 0, fade: 1 }] })).toThrow(/tones\[0\].*hz/)
    expect(() => struck({ noise: { times: [0, 0.1], bands: [{ hz: 90, db: [0] }] } })).toThrow(/2/)
    expect(() => struck({ noise: { times: [0.1, 0], bands: [{ hz: 90, db: [0, 0] }] } })).toThrow(/order/)
    expect(() => struck({ pich: 2, tones } as never)).toThrow(/pitch/)
    expect(() => struck({})).toThrow(/tones|noise/)
  })
})
