import type { Stereo } from './audio'
import { readOptions, recipes, type Schema, type Values } from './options'

export interface Note { /** Hz */ freq: number; /** Seconds the note is held. */ seconds: number; seed: number }

/** Something that plays notes. `t.notes` and `t.chords` decide which. */
export interface Instrument {
  readonly kind: 'instrument'
  readonly name: string
  /** Seconds a note goes on sounding after it is let go. */
  readonly release: number
  readonly trim: number
  /** How much of it goes to the room, 0 to 1. */
  readonly room: number
  play(note: Note): Stereo
}

export const isInstrument = (v: unknown): v is Instrument => typeof v === 'object' && v !== null && (v as Instrument).kind === 'instrument'

/** Declare a synth: a documented, validated function that returns an instrument. */
export const instrument = <const S extends Schema>(name: string, doc: string, schema: S, make: (o: Values<S>) => Pick<Instrument, 'release' | 'trim' | 'room' | 'play'>) => {
  recipes.set(name, { name, doc, schema, plays: 'notes' })
  return (options?: Partial<Values<S>>): Instrument => ({ kind: 'instrument', name, ...make(readOptions(name, schema, options)) })
}
