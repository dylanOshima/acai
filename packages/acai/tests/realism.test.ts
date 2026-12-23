import { describe, expect, it } from 'vitest'
import { drums, keyboard, sfx, render, typewriter } from '../src/index'
import { compareProfiles, profileOf } from '../src/compare'
import real from './real-profiles.json'

// Measurements of real recordings, made with profileOf. The recordings themselves are not in this repository.
const text = 'the quick brown fox jumps over the lazy dog'

describe('keyboards against measurements of real ones', () => {
  it.each([['thock', 'mxred'], ['clicky', 'mxblue'], ['laptop', 'huntpeck']] as const)('%s is close to %s', (kind, name) => {
    const r = render(sfx({ room: 0, seed: 3 }, (s) => { s.at(0.1, keyboard.typing({ text, wpm: 40, switch: kind })) }))
    const c = compareProfiles(profileOf(r), real[name])
    expect(c.errorDb, c.differences.map((d) => d.text).join('\n')).toBeLessThan(4)
  })
  it('the electric typewriter is close to a Smith-Corona', () => {
    const r = render(sfx({ room: 0, seed: 3 }, (s) => { s.at(0.1, typewriter.typing({ text, wpm: 40, model: 'electric' })) }))
    const c = compareProfiles(profileOf(r), real.smithcorona)
    expect(c.errorDb, c.differences.map((d) => d.text).join('\n')).toBeLessThan(4)
  })
  it('gets heavier with weight', () => {
    const low = (weight: number) => {
      const { levels } = profileOf(render(sfx({ room: 0 }, (s) => { s.at(0.1, keyboard.typing({ text, wpm: 40, weight })) })))
      return levels[0]![3]! - levels[4]![3]!
    }
    expect(low(1)).toBeGreaterThan(low(0.5) + 3)
    expect(low(0.5)).toBeGreaterThan(low(0) + 3)
  })
})

describe('drums against measurements of real ones', () => {
  it.each([
    ['kick', drums.kick({ punch: 0.6, length: 0.48 }), 'bd_tek'],
    ['round kick', drums.kick({ punch: 0.1, length: 0.55, grit: 0 }), 'bd_klub'],
    ['snare', drums.snare({ length: 0.42 }), 'drum_snare_hard'],
    ['hat', drums.hat({ length: 0.32 }), 'drum_cymbal_closed'],
    ['open hat', drums.openHat({ length: 2.2 }), 'drum_cymbal_open'],
    ['crash', drums.crash(), 'drum_splash_hard'],
    ['tom', drums.tom({ length: 1.3 }), 'drum_tom_lo_hard'],
  ] as const)('the %s is close', (_, sound, name) => {
    const r = render(sfx({ room: 0, seed: 3 }, (s) => { s.at(0.1, sound) }))
    const c = compareProfiles(profileOf(r, 0.1), real[name])
    expect(c.errorDb, c.differences.map((d) => d.text).join('\n')).toBeLessThan(4)
  })
})
