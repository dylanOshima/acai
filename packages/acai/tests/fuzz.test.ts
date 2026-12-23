import { expect, it } from 'vitest'
import * as A from '../src/index'
import { rng } from '../src/audio'
import { collectFindings } from '../src/findings'
it('any mix of valid options gives a clean sound', () => {
  const r = rng(99); const bad: Record<string, string[]> = {}
  for (const [name, info] of A.recipes) for (let n = 0; n < (info.plays === 'notes' ? 12 : 25); n++) {
    const o: Record<string, unknown> = {}
    for (const [k, f] of Object.entries(info.schema)) o[k] = f.type === 'number' ? f.min + (f.max - f.min) * r() : f.type === 'choice' ? f.values[Math.floor(r() * f.values.length)] : k === 'key' ? 'q' : 'some words, typed!'
    const [g, m] = name.split('.') as [string, string]
    const make = (A as unknown as Record<string, Record<string, (o: unknown) => A.Sound & A.Instrument>>)[g]![m]!
    const { value } = collectFindings((): A.Score => (info.plays === 'notes'
      ? A.track({ bars: 1, seed: n }, (t) => t.notes('x', make(o), ['a1 c2', 'c4 [e4 g4]', 'a5'][n % 3]!, { length: 0.05 + 0.95 * r() }))
      : A.sfx({ seed: n }, (s) => { s.at(0, make(o)) })))
    for (const f of A.lintAudio(A.render(value))) (bad[`${name} ${f.code}`] ??= []).push(JSON.stringify(o))
  }
  expect(Object.entries(bad).map(([k, v]) => `${k} x${v.length} ${v[0]}`)).toEqual([])
})
