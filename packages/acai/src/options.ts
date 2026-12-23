import { report } from './findings'
import type { Sound } from './sound'

interface Base<T> { default: T; doc: string }
export interface NumberField extends Base<number> { type: 'number'; min: number; max: number; unit?: string }
export interface ChoiceField<T extends string = string> extends Base<T> { type: 'choice'; values: readonly T[] }
export interface TextField extends Base<string> { type: 'text'; maxLength: number }
export type Field = NumberField | ChoiceField | TextField
export type Schema = Record<string, Field>
type ValueOf<F> = F extends NumberField ? number : F extends ChoiceField<infer T> ? T : string
export type Values<S extends Schema> = { [K in keyof S]: ValueOf<S[K]> }

export const num = (def: number, min: number, max: number, doc: string, unit?: string): NumberField =>
  ({ type: 'number', default: def, min, max, doc, ...(unit === undefined ? {} : { unit }) })
export const choice = <const T extends string>(def: NoInfer<T>, values: readonly T[], doc: string): ChoiceField<T> =>
  ({ type: 'choice', default: def, values, doc })
export const text = (def: string, maxLength: number, doc: string): TextField => ({ type: 'text', default: def, maxLength, doc })

const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1))
    }
    row = next
  }
  return row[b.length]!
}

/** "Did you mean ...?" when something is close, otherwise the full list. */
export const suggest = (name: string, valid: readonly string[]): string => {
  const [best] = [...valid].sort((a, b) => distance(name, a) - distance(name, b))
  return best !== undefined && distance(name, best) <= Math.max(2, name.length / 3)
    ? `Did you mean "${best}"?`
    : `Use one of: ${valid.join(', ')}.`
}

const show = (v: unknown): string => (typeof v === 'function' ? 'a function' : (JSON.stringify(v) ?? String(v)))

const problemWith = (field: Field, v: unknown): string | null => {
  if (field.type === 'number') {
    const unit = field.unit === undefined ? '' : ` ${field.unit}`
    return typeof v === 'number' && v >= field.min && v <= field.max ? null : `Use a number from ${field.min} to ${field.max}${unit}.`
  }
  if (field.type === 'choice') return (field.values as readonly unknown[]).includes(v) ? null : `Use one of: ${field.values.join(', ')}.`
  return typeof v === 'string' && v.length > 0 && v.length <= field.maxLength ? null : `Use text of 1 to ${field.maxLength} characters.`
}

/** Check options against a schema. Bad values are reported and replaced by defaults, so one pass finds them all. */
export const readOptions = <S extends Schema>(where: string, schema: S, input: unknown): Values<S> => {
  const out: Record<string, unknown> = {}
  for (const [k, f] of Object.entries(schema)) out[k] = f.default
  if (input === undefined) return out as Values<S>
  if (typeof input !== 'object' || input === null) {
    report('code/out-of-range', `${where} takes an options object, not ${show(input)}.`, `Write ${where}({ ... }).`)
    return out as Values<S>
  }
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue
    const field = Object.hasOwn(schema, k) ? schema[k] : undefined
    if (field === undefined) {
      report('code/unknown-option', `${where} has no option "${k}".`, suggest(k, Object.keys(schema)))
      continue
    }
    const problem = problemWith(field, v)
    if (problem === null) out[k] = v
    else report('code/out-of-range', `${where}: "${k}" cannot be ${show(v)}. ${problem}`, problem)
  }
  return out as Values<S>
}

export interface RecipeInfo { name: string; doc: string; schema: Schema; /** 'notes' for a synth, which needs t.notes or t.chords. */ plays: 'once' | 'notes' }
/** Every recipe by name, for `acai list`. */
export const recipes = new Map<string, RecipeInfo>()

export type SoundParts = Pick<Sound, 'duration' | 'trim' | 'chokes' | 'room' | 'render'>

/** Declare a recipe: a documented, validated function that returns a sound. */
export const recipe = <const S extends Schema>(name: string, doc: string, schema: S, make: (o: Values<S>) => SoundParts) => {
  recipes.set(name, { name, doc, schema, plays: 'once' })
  return (options?: Partial<Values<S>>): Sound => ({ kind: 'sound', name, ...make(readOptions(name, schema, options)) })
}

/** Group recipes so that a misspelt one is reported with a suggestion instead of "is not a function". */
export const namespace = <T extends object>(name: string, members: T): T =>
  new Proxy(members, {
    get: (target, key, self) => {
      if (typeof key !== 'string' || key in target || key === 'then') return Reflect.get(target, key, self) as unknown
      const names = Object.keys(target).map((k) => `${name}.${k}`)
      report('code/unknown-option', `There is no recipe ${name}.${key}.`, suggest(`${name}.${key}`, names))
      return Object.values(target)[0] as unknown
    },
  })
