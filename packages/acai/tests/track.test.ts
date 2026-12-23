import { describe, expect, it } from 'vitest'
import { integratedLufs, truePeakDb } from '../../dsp/src/index'
import { drums, findOnsets, lintAudio, motion, render, synths, track, type Layers, type TrackOptions, type TrackTimeline } from '../src/index'
import { momentaryDb, type Stereo } from '../src/audio'
import { collectFindings } from '../src/findings'
import { peakFreq, tone } from './helpers'

const make = (o: TrackOptions, build: (t: TrackTimeline) => void) => track({ bpm: 120, room: 0, ...o }, build)
const problems = (build: (t: TrackTimeline) => void, o: TrackOptions = {}) => collectFindings(() => make(o, build)).findings.map((f) => `${f.code} ${f.message} ${f.fix}`)
const cut = (a: Stereo, from: number, to: number): Stereo => ({ left: a.left.slice(from * 48000, to * 48000), right: a.right.slice(from * 48000, to * 48000) })
const beat = (t: Layers) => {
  t.steps('kick', drums.kick(), 'x... x... x... x...')
  t.steps('snare', drums.snare(), '.... x... .... x...')
  t.steps('hat', drums.hat(), 'x.x. x.x. x.x. x.x.')
}
const hits = (score: ReturnType<typeof track>, name: string) => score.clips.filter((c) => c.channel === name).flatMap((c) => c.hits.map((h) => h.time)).sort((a, b) => a - b)

describe('steps', () => {
  it('puts hits within 1 ms of the grid, looping to fill the track', () => {
    const r = render(make({ bars: 2 }, (t) => t.steps('kick', drums.kick({ length: 0.1 }), 'x... x... x..x x...')))
    const a = r.layers[0]!.audio
    for (const step of [0, 4, 8, 11, 12, 16, 20, 24, 27, 28]) {
      const at = step * 6000
      expect(Math.max(...a.left.slice(at, at + 48).map(Math.abs)), `step ${step}`).toBeGreaterThan(1e-4)
      if (step > 0) expect(Math.max(...a.left.slice(at - 100, at).map(Math.abs))).toBeLessThan(1e-3)
    }
    expect(findOnsets(a).length).toBe(10)
  })
  it('reads accents and soft hits', () => {
    const [normal, loud, soft] = make({ bars: 1 }, (t) => t.steps('s', drums.snare(), 'x... X... o... ....')).clips[0]!.hits.map((h) => h.db)
    expect(loud! - normal!).toBeGreaterThan(1.8)
    expect(normal! - soft!).toBeGreaterThan(6)
  })
  it('swing delays only the off sixteenths, up to a triplet', () => {
    const at = (swing: number) => hits(make({ bars: 1, swing }, (t) => t.steps('h', drums.hat(), 'xxxx xxxx xxxx xxxx')), 'h')
    expect(at(0)[1]).toBeCloseTo(0.125, 6)
    expect(at(1)[1]).toBeCloseTo(0.25 * 2 / 3, 6)
    expect(at(1)[2]).toBeCloseTo(0.25, 6)
  })
  it('takes other grids and metres', () => {
    expect(hits(make({ bars: 1 }, (t) => t.steps('h', drums.hat(), 'x.x x.x x.x x.x', { grid: 12 })), 'h')[1]).toBeCloseTo(1 / 3, 6)
    expect(hits(make({ bars: 2, beats: 3 }, (t) => t.steps('h', drums.hat(), 'x... .... ....')), 'h')).toEqual([0, 1.5])
  })
  it('repeats are never identical', () => {
    const a = render(make({ bars: 1 }, (t) => t.steps('s', drums.snare({ length: 0.1 }), 'x... x... x... x...'))).layers[0]!.audio
    const [x, y] = [cut(a, 0, 0.1), cut(a, 0.5, 0.6)]
    expect(x.left.some((v, i) => Math.abs(v - y.left[i]!) > 0.01)).toBe(true)
  })
  it('a closed hat stops an open one', () => {
    const tail = (steps: string) => momentaryDb(cut(render(make({ bars: 1 }, (t) => {
      t.steps('open', drums.openHat({ length: 1.5 }), 'x... .... .... ....')
      t.steps('hat', drums.hat({ length: 0.03 }), steps)
    })).layers.find((l) => l.name === 'open')!.audio, 0.6, 0.9))
    expect(tail('.... x... .... ....')).toBeLessThan(tail('.... .... .... x...') - 30)
  })
  it('explains a wrong length, a wrong character and a sound that needs notes', () => {
    expect(problems((t) => t.steps('k', drums.kick(), 'x... x... x...'))[0]).toMatch(/score\/step-length.*12.*16/s)
    expect(problems((t) => t.steps('k', drums.kick(), 'x--- x--- x--- x---'))[0]).toMatch(/score\/bad-note.*"-".*\./s)
    expect(problems((t) => t.steps('b', synths.bass() as never, 'x... x... x... x...'))[0]).toMatch(/not-a-sound.*t\.notes/s)
    expect(problems((t) => t.steps('k', drums.kick(), '.... .... .... ....'))[0]).toMatch(/score\/empty/)
  })
})

describe('notes and chords', () => {
  it.each(Object.keys(synths) as (keyof typeof synths)[])('synths.%s plays in tune', (name) => {
    const a = render(make({ bars: 2 }, (t) => t.notes('x', synths[name](), '<a3 e4>'))).layers[0]!.audio
    for (const [from, hz] of [[0.1, 220], [2.1, 329.63]] as const)
      expect(Math.abs(1200 * Math.log2(peakFreq(cut(a, from, from + 1.4), hz * 0.9, hz * 1.1) / hz)), name).toBeLessThan(12)
  })
  it('follows mini-notation, one cycle per bar', () => {
    const s = make({ bars: 2 }, (t) => t.notes('x', synths.pluck(), '<[a3 b3] c4>'))
    expect(s.clips[0]!.hits.map((h) => [h.time, h.midi])).toEqual([[0, 57], [1, 59], [2, 60]])
  })
  it('rhythm replays the current note, and - holds it', () => {
    const s = make({ bars: 1 }, (t) => t.notes('x', synths.bass(), 'a1 c2', { rhythm: 'x-.x .... x--- ....', length: 1 }))
    expect(s.clips[0]!.hits.map((h) => [h.time, h.midi, Number(h.seconds!.toFixed(3))])).toEqual([[0, 33, 0.25], [0.375, 33, 0.125], [1, 36, 0.5]])
  })
  it('moves between chords by small steps', () => {
    const s = make({ bars: 4 }, (t) => t.chords('x', synths.pad(), '<Am7 Fmaj7 C G>'))
    const at = (bar: number) => s.clips[0]!.hits.filter((h) => h.time === bar * 2).map((h) => h.midi!).sort((a, b) => a - b)
    expect(new Set(at(0).map((n) => n % 12))).toEqual(new Set([9, 0, 4, 7]))
    expect(new Set(at(3).map((n) => n % 12))).toEqual(new Set([7, 11, 2]))
    const centre = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length
    for (let b = 1; b < 4; b++) expect(Math.abs(centre(at(b)) - centre(at(b - 1)))).toBeLessThan(3)
  })
  it('takes slash chords and arpeggios', () => {
    const slash = make({ bars: 1 }, (t) => t.chords('x', synths.pad(), 'C/E'))
    expect(Math.min(...slash.clips[0]!.hits.map((h) => h.midi!)) % 12).toBe(4)
    const arp = make({ bars: 1 }, (t) => t.chords('x', synths.pluck(), 'C', { arp: 'up' })).clips[0]!.hits
    expect(arp.length).toBe(16)
    expect(arp[1]!.midi! > arp[0]!.midi! && arp[2]!.midi! > arp[1]!.midi!).toBe(true)
  })
  it('explains unreadable notes and chords', () => {
    expect(problems((t) => t.notes('x', synths.bass(), 'a1 h2'))[0]).toMatch(/score\/bad-note.*h2/)
    expect(problems((t) => t.notes('x', synths.bass(), '0 3 5'))[0]).toMatch(/score\/bad-note.*c4/s)
    expect(problems((t) => t.notes('x', synths.bass(), '[a1 c2'))[0]).toMatch(/score\/bad-note/)
    expect(problems((t) => t.chords('x', synths.pad(), 'Am7 Xq'))[0]).toMatch(/score\/bad-note.*Xq/)
    expect(problems((t) => t.notes('x', drums.kick() as never, 'a1'))[0]).toMatch(/not-a-sound.*t\.steps/s)
  })
  it('warns when held notes a semitone apart clash', () => {
    const clash = (melody: string) => problems((t) => { t.chords('pad', synths.pad(), 'C'); t.notes('lead', synths.lead(), melody) })
    expect(clash('f4')[0]).toMatch(/score\/note-clash.*lead.*f4.*pad/s)
    expect(clash('g4')).toEqual([])
    expect(clash('[e4 f4]*4')).toEqual([])
  })
})

describe('arrangement', () => {
  it('sections follow each other and layers with one name share a channel', () => {
    const s = make({}, (t) => {
      t.section('intro', 2, (u) => u.steps('hat', drums.hat(), 'x... .... .... ....'))
      t.section('main', 1, beat)
      t.at(3, motion.impact())
      t.duck('hat', { by: 'kick' })
    })
    expect(s.sections.map((x) => [x.name, x.start, x.end])).toEqual([['intro', 0, 4], ['main', 4, 6]])
    expect(hits(s, 'hat').slice(0, 3)).toEqual([0, 2, 4])
    expect(hits(s, 'motion.impact')).toEqual([4])
    expect(render(s).layers.map((l) => l.name).sort()).toEqual(['hat', 'kick', 'motion.impact', 'snare'])
  })
  it('rejects layers next to sections, bars from 0 and ducking by a layer that is not there', () => {
    expect(problems((t) => { t.section('a', 1, beat); t.steps('k', drums.kick(), 'x...x...x...x...') })[0]).toMatch(/score\/mixed-sections/)
    expect(problems((t) => { beat(t); t.at(0, motion.impact()) })[0]).toMatch(/out-of-range.*bar 1/s)
    expect(problems((t) => { beat(t); t.duck('snare', { by: 'kik' }) })[0]).toMatch(/unknown-option.*kik.*kick/s)
    expect(problems(() => {})[0]).toMatch(/score\/empty/)
  })
  it('ducking makes room at each hit and recovers', () => {
    const level = (duck: boolean) => {
      const a = render(make({ bars: 1 }, (t) => {
        t.steps('kick', drums.kick(), 'x... .... .... ....')
        t.notes('pad', synths.pad({ attack: 0.01 }), 'a3')
        if (duck) t.duck('pad', { by: 'kick', amount: 0.8 })
      })).layers.find((l) => l.name === 'pad')!.audio
      return momentaryDb(cut(a, 0.01, 0.06)) - momentaryDb(cut(a, 1, 1.5))
    }
    expect(level(true)).toBeLessThan(level(false) - 7)
  })
  it('fade in rises over the layer', () => {
    const [h] = make({ bars: 1 }, (t) => t.steps('s', drums.snare(), 'xxxx xxxx xxxx xxxx', { fade: 'in' })).clips
    expect(h!.hits.at(-1)!.db - h!.hits[0]!.db).toBeGreaterThan(15)
  })
})

describe('mastering', () => {
  const score = () => track({ bpm: 120, bars: 4, room: 0.3 }, (t) => {
    beat(t)
    t.notes('bass', synths.bass(), '<a1 f1>', { rhythm: 'x-x- ..x- x-x- ..x-' })
    t.chords('pad', synths.pad(), '<Am F>')
    t.duck('bass', { by: 'kick' })
    t.notes('lead', synths.lead(), 'a4 c5 e5 a4', { echo: 0.4 })
  })
  const r = render(score())
  it('reaches -14 LUFS without peaks above -1 dBTP', () => {
    expect(integratedLufs(r.left, r.right, 48000)).toBeCloseTo(-14, 0)
    expect(truePeakDb(r.left, r.right, 48000)).toBeLessThanOrEqual(-0.99)
  })
  it('stems add up to the mix', () => {
    const stems = r.stems()
    expect(stems.map((s) => s.name)).toEqual(['kick', 'snare', 'hat', 'bass', 'pad', 'lead', 'echo', 'room'])
    let worst = 0
    for (let i = 0; i < r.left.length; i++) worst = Math.max(worst, Math.abs(r.left[i]! - stems.reduce((a, s) => a + s.audio.left[i]!, 0)))
    expect(worst).toBeLessThan(1e-5)
  })
  it('is the same every time, and lints clean', () => {
    expect(render(score()).left).toEqual(r.left)
    expect(lintAudio(r)).toEqual([])
  })
})

describe('mix rules', () => {
  const lint = (build: (t: TrackTimeline) => void) => lintAudio(render(make({ bars: 2 }, build))).map((f) => f.code)
  it('low-end-clash: two layers fighting below 120 Hz', () => {
    const two = (duck: boolean) => lint((t) => {
      t.notes('bass', synths.bass(), 'a1')
      t.notes('sub', synths.bass({ brightness: 0 }), 'c2')
      if (duck) t.duck('bass', { by: 'sub' })
    })
    expect(two(false)).toContain('mix/low-end-clash')
    expect(two(true)).not.toContain('mix/low-end-clash')
    expect(lint((t) => { beat(t); t.notes('lead', synths.lead(), 'a4') })).not.toContain('mix/low-end-clash')
  })
  it('spiky-layer: one short sound far above the rest, named', () => {
    const r = render(make({ bars: 2 }, (t) => { t.steps('blip', tone(1000, 0.01, 0.5), 'x... .... .... ....'); t.notes('pad', synths.pad(), 'a3', { level: -20 }) }))
    expect(lintAudio(r).find((f) => f.code === 'mix/spiky-layer')?.layer).toBe('blip')
    expect(lint(beat)).not.toContain('mix/spiky-layer')
  })
  it('the limiter never squeezes hard', () => {
    expect(render(make({ bars: 2 }, (t) => t.steps('k', drums.snare({ length: 0.1 }), 'x... .... .... ....'))).reductionDb).toBeLessThan(6.1)
  })
})
