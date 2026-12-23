import { describe, expect, it } from 'vitest'
import { compareSounds, profileOf } from '../src/compare'
import { mixInto, rng, samples, silence, type Stereo } from '../src/audio'
import { hit, paint, ring } from '../src/shape'

/** Three knocks: noise plus a ring, repeated half a second apart, over optional hiss. */
const knocks = (o: { freq?: number; t60?: number; gain?: number; low?: number; hiss?: number } = {}): Stereo => {
  const one = paint(0.4, (out) => {
    hit(out, 0, { seed: 5, freq: o.freq ?? 1500, t60: o.t60 ?? 0.2, gain: o.gain ?? 0.5 })
    ring(out, 0, [{ freq: 90, amp: o.low ?? 0.1, t60: 0.3 }])
  })
  const out = silence(samples(2))
  const r = rng(3)
  for (let i = 0; i < out.left.length; i++) out.left[i] = out.right[i] = (r() * 2 - 1) * (o.hiss ?? 0)
  for (const t of [0.2, 0.7, 1.2]) mixInto(out, one, samples(t))
  return out
}

describe('compareSounds', () => {
  it('finds no difference between a sound and itself, at any loudness', () => {
    expect(compareSounds(knocks(), knocks())).toMatchObject({ errorDb: 0, differences: [] })
    expect(compareSounds(knocks({ gain: 0.05, low: 0.01 }), knocks()).errorDb).toBeLessThan(0.1)
  })
  it('hears that a sound dies away too fast', () => {
    const r = compareSounds(knocks({ t60: 0.05 }), knocks())
    expect(r.errorDb).toBeGreaterThan(5)
    expect(r.differences[0]!.text).toMatch(/too quiet.*(body|tail)/i)
  })
  it('hears missing low end', () => {
    const [d] = compareSounds(knocks({ low: 0.005 }), knocks()).differences
    expect(d).toMatchObject({ range: 'low' }); expect(d!.db).toBeLessThan(-6)
  })
  it('gets smaller as a sound gets closer', () => {
    const error = (freq: number) => compareSounds(knocks({ freq }), knocks()).errorDb
    expect(error(6000)).toBeGreaterThan(error(3000)); expect(error(3000)).toBeGreaterThan(error(1700))
  })
  it('ignores parts of a recording that are only background hiss', () =>
    expect(compareSounds(knocks(), knocks({ hiss: 0.01 })).errorDb).toBeLessThan(2))
  it('does not mistake a later sound for the ring of the first', () => {
    const a = knocks()
    const later = silence(a.left.length)
    mixInto(later, a, 0)
    for (const t of [0.42, 0.92, 1.42]) hit(later, t, { seed: 9, freq: 5800, t60: 0.05, gain: 0.1 })
    expect(profileOf(later).levels[6]![8]).toBeNull()
  })
  it('uses every separate event', () => expect(profileOf(knocks()).events).toBe(3))
  it('survives silence', () => expect(() => compareSounds(silence(48000), silence(48000))).not.toThrow())
})
