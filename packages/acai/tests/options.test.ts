import { describe, expect, it } from 'vitest'
import { choice, namespace, num, readOptions, recipe, recipes, text } from '../src/options'
import { collectFindings, AcaiError } from '../src/findings'
import { silence } from '../src/audio'

const schema = {
  punch: num(0.5, 0, 1, 'How hard'),
  tone: choice('warm', ['warm', 'cold'], 'Colour'),
  text: text('hi', 5, 'Words'),
}
const run = (input: unknown) => collectFindings(() => readOptions('drum', schema, input))

describe('readOptions', () => {
  it('fills defaults', () => {
    expect(run({ punch: 0.9 })).toEqual({ value: { punch: 0.9, tone: 'warm', text: 'hi' }, findings: [] })
  })
  it('suggests the closest name for a misspelt option', () => {
    const [f] = run({ puch: 0.9 }).findings
    expect(f).toMatchObject({ code: 'code/unknown-option', severity: 'error' })
    expect(f!.fix).toContain('punch')
  })
  it('reports a value outside the range and names the range', () => {
    const r = run({ punch: 3 })
    expect(r.findings[0]).toMatchObject({ code: 'code/out-of-range' })
    expect(r.findings[0]!.message).toContain('0 to 1')
    expect(r.value!.punch).toBe(0.5)
  })
  it.each([[{ punch: NaN }], [{ punch: '1' }], [{ tone: 'blue' }], [{ text: 'too long' }], [{ text: 4 }], ['loud'], [null]])(
    'rejects %j', (input) => expect(run(input).findings).toHaveLength(1))
  it('gathers every problem in one pass', () => {
    expect(run({ punch: 9, tone: 'blue', zzz: 1 }).findings).toHaveLength(3)
  })
  it('throws AcaiError when nobody is collecting', () => {
    expect(() => readOptions('drum', schema, { punch: 3 })).toThrow(AcaiError)
  })
})

describe('recipe registry', () => {
  const make = recipe('test.beep', 'A beep', schema, (o) => ({ duration: o.punch, render: () => silence(10) }))
  it('lists a recipe with its options', () => {
    expect(recipes.get('test.beep')!.schema.punch).toMatchObject({ default: 0.5, min: 0, max: 1 })
  })
  it('makes a named sound', () => {
    expect(make({ punch: 0.25 })).toMatchObject({ kind: 'sound', name: 'test.beep', duration: 0.25 })
  })
  it('suggests the closest recipe for a misspelt one', () => {
    const ns = namespace('test', { beep: make })
    const r = collectFindings(() => (ns as unknown as { bep: () => unknown }).bep())
    expect(r.findings[0]).toMatchObject({ code: 'code/unknown-option' })
    expect(r.findings[0]!.fix).toContain('test.beep')
  })
})
