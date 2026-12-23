import { describe, expect, it } from 'vitest'
import { keyboard, sfx, render, typewriter } from '../src/index'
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
