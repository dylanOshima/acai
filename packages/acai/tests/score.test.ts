import { describe, expect, it } from 'vitest'
import { sfx } from '../src/score'
import { collectFindings } from '../src/findings'
import type { Sound } from '../src/sound'
import { silence } from '../src/audio'

const beep = (duration: number): Sound => ({ kind: 'sound', name: 'beep', duration, render: () => silence(1) })
const codes = (fn: () => unknown) => collectFindings(fn).findings.map((f) => f.code)

describe('sfx', () => {
  it('returns start and end so sounds can follow each other', () => {
    const score = sfx({ seed: 3, room: 0 }, (s) => {
      const a = s.at(0.5, beep(1))
      expect(a).toEqual({ start: 0.5, end: 1.5 })
      s.at(a.end, beep(2), { level: -6, pan: 0.5 })
    })
    expect(score).toMatchObject({ kind: 'score', type: 'sfx', seed: 3, duration: 3.5 })
    expect(score.layers[1]).toMatchObject({ start: 1.5, level: -6, pan: 0.5 })
  })
  it('gives repeated layers distinct names', () => {
    const score = sfx({}, (s) => { s.at(0, beep(1)); s.at(1, beep(1)); s.at(2, beep(1), { name: 'last' }) })
    expect(score.layers.map((l) => l.name)).toEqual(['beep', 'beep-2', 'last'])
  })
  it('leaves space for the room to ring out', () => {
    expect(sfx({ room: 1 }, (s) => { s.at(0, beep(1)) }).duration).toBeGreaterThan(2)
  })
  it('reports a name that is not text', () => expect(codes(() => sfx({}, (s) => { s.at(0, beep(1), { name: 5 as never }) }))).toEqual(['code/out-of-range']))
  it('reports an empty score', () => expect(codes(() => sfx({}, () => {}))).toEqual(['score/empty']))
  it('reports a negative time', () => expect(codes(() => sfx({}, (s) => { s.at(-1, beep(1)) }))).toEqual(['code/out-of-range']))
  it('reports something that is not a sound', () =>
    expect(codes(() => sfx({}, (s) => { s.at(0, (() => beep(1)) as unknown as Sound) }))).toContain('code/not-a-sound'))
  it('warns when a sound starts or runs past a fixed duration', () => {
    const r = collectFindings(() => sfx({ duration: 1, room: 0 }, (s) => { s.at(0.5, beep(0.4)); s.at(1.2, beep(1)) }))
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]).toMatchObject({ code: 'score/past-end', severity: 'warning', layer: 'beep-2' })
    expect(r.value!.duration).toBe(1)
  })
  it('refuses a score over 300 seconds', () => expect(codes(() => sfx({}, (s) => { s.at(299.9, beep(5)) }))).toEqual(['code/out-of-range']))
  it('rejects an unknown rule in allow', () =>
    expect(codes(() => sfx({ allow: ['audio/nope'] }, (s) => { s.at(0, beep(1)) }))).toEqual(['code/unknown-option']))
})
