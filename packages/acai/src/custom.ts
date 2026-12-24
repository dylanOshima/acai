import { samples, silence } from './audio'
import { report } from './findings'
import { connect, run, type Built, type Synth } from './graph'
import { num, readOptions } from './options'
import { fadeEnds } from './shape'
import type { Sound } from './sound'

export interface CustomOptions {
  /** Total length in seconds, tail included. Default 1. */
  duration?: number
  /** Seconds the gate stays open. Defaults to half the duration. */
  hold?: number
  /** Pitch given to `note.freq`, in Hz. Default 440. */
  pitch?: number
}

const SCHEMA = {
  duration: num(1, 0.01, 60, 'Length', 'seconds'),
  pitch: num(440, 20, 20000, 'Pitch', 'Hz'),
}

/** Build a sound from raw oscillators, filters and envelopes, when no recipe fits. */
export const custom = (options: CustomOptions, build: (synth: Synth) => Built): Sound => {
  const { hold: holdOption, ...rest } = options ?? {}
  const { duration, pitch } = readOptions('custom', SCHEMA, rest)
  const { hold } = readOptions('custom', { hold: num(duration / 2, 0, duration, 'Gate length', 'seconds') }, { hold: holdOption })
  const base = { kind: 'sound', name: 'custom', duration } as const
  try {
    connect(build, pitch, hold, 0)
  } catch (e) {
    report('code/out-of-range', `custom: ${(e as Error).message}`, 'Fix the signal graph; every input must be a signal or a finite number.')
    return { ...base, render: () => silence(1) }
  }
  return {
    ...base,
    render: ({ seed }) => {
      const r = run(connect(build, pitch, hold, seed), samples(duration))
      return { ...fadeEnds(r, 0, 0.002), nonFinite: r.nonFinite }
    },
  }
}
