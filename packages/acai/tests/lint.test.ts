import { describe, expect, it } from 'vitest'
import { sfx, type PlaceOptions, type SfxOptions } from '../src/score'
import { render } from '../src/render'
import { lintAudio } from '../src/lint'
import type { Sound } from '../src/sound'
import { silence } from '../src/audio'
import { noiseSound, sound, tone } from './helpers'

const lint = (options: SfxOptions, ...sounds: [Sound, number?, PlaceOptions?][]) =>
  lintAudio(render(sfx(options, (s) => { for (const [x, t = 0, o] of sounds) s.at(t, x, o) }))).map((f) => f.code)
const env = (t: number, d: number) => Math.min(1, t / 0.005, (d - t) / 0.005)

describe('lintAudio', () => {
  it('passes clean audio', () => expect(lint({}, [tone(440, 0.5, 0.5)], [noiseSound(0.3), 1])).toEqual([]))
  it('audio/silent', () => {
    expect(lint({}, [{ ...tone(1, 1, 1), render: () => silence(48000) }])).toEqual(['audio/silent'])
    expect(lint({}, [tone(440, 0.5, 1e-7)])).toContain('audio/silent')
  })
  it('audio/invalid', () =>
    expect(lint({}, [{ ...tone(440, 1, 1), render: (c) => ({ ...tone(440, 1, 1).render(c), nonFinite: 3 }) }])).toEqual(['audio/invalid']))
  it('audio/clipped', () => {
    const r = render(sfx({}, (s) => { s.at(0, tone(440, 0.5, 0.5)) }))
    r.left[5000] = 1.2
    expect(lintAudio(r).map((f) => f.code)).toEqual(['audio/clipped'])
  })
  it('audio/dc-offset', () => {
    expect(lint({}, [sound('dc', 0.5, (t) => { const v = env(t, 0.5) * (0.3 + 0.3 * Math.sin(2764 * t)); return [v, v] })])).toEqual(['audio/dc-offset'])
  })
  it('audio/edge-click at the start and at the end', () => {
    const cosine = (fadeIn: boolean) => sound('edge', 0.5, (t) => { const v = 0.5 * Math.cos(2 * Math.PI * 440 * t) * Math.min(1, (fadeIn ? t : 0.5 - t) / 0.005); return [v, v] })
    expect(lint({}, [cosine(false)])).toEqual(['audio/edge-click'])
    expect(lint({}, [cosine(true)])).toEqual(['audio/edge-click'])
  })
  it('audio/tail-cut', () => expect(lint({ duration: 0.3, room: 0 }, [tone(440, 1, 0.5)])).toEqual(['audio/tail-cut']))
  it('mix/masked-layer names the buried sound', () => {
    const r = render(sfx({}, (s) => { s.at(0, noiseSound(1)); s.at(0.3, tone(900, 0.2, 0.5), { level: -40 }) }))
    expect(lintAudio(r)).toMatchObject([{ code: 'mix/masked-layer', layer: 'tone', time: 0.3 }])
  })
  it('does not call a quiet sound masked when it has its own space', () =>
    expect(lint({}, [noiseSound(1)], [tone(900, 0.2, 0.5), 1.5, { level: -20 }])).toEqual([]))
  it('mix/mono-loss', () => {
    expect(lint({ room: 0 }, [sound('wide', 0.5, (t) => { const v = env(t, 0.5) * 0.5 * Math.sin(2764 * t); return [v, -v] })])).toEqual(['mix/mono-loss'])
    expect(lint({ room: 0 }, [tone(440, 0.5, 0.5), 0, { pan: 1 }])).toEqual([])
  })
  it('respects allow', () => expect(lint({ duration: 0.3, room: 0, allow: ['audio/tail-cut'] }, [tone(440, 1, 0.5)])).toEqual([]))
})
