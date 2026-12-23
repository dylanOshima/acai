import { DEFAULT_CPS, renderOffline, synth, type PostCtx, type Sig, type SynthCtx, type SynthDef } from '../../dsp/src/index'
import { silence, subSeed, SAMPLE_RATE } from './audio'
import { report } from './findings'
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

/** Noise nodes that share a seed play the same noise. Give each its own. */
const seeded = (def: SynthDef, seed: number): SynthDef => ({
  ...def,
  graph: {
    ...def.graph,
    nodes: def.graph.nodes.map((n) =>
      ['noise', 'pluck', 'granular'].includes(n.type) && n.config?.['seed'] === undefined ? { ...n, config: { ...n.config, seed: subSeed(seed, n.id) } } : n),
  },
})

/** Build a sound from raw oscillators, filters and envelopes, when no recipe fits. */
export const custom = (options: CustomOptions, build: (synth: SynthCtx) => Sig, effects?: (post: PostCtx) => Sig): Sound => {
  const { hold: holdOption, ...rest } = options ?? {}
  const { duration, pitch } = readOptions('custom', SCHEMA, rest)
  const { hold } = readOptions('custom', { hold: num(duration / 2, 0, duration, 'Gate length', 'seconds') }, { hold: holdOption })
  const base = { kind: 'sound', name: 'custom', duration } as const
  let def: SynthDef
  try {
    def = synth(build, effects)
  } catch (e) {
    report('code/out-of-range', `custom: ${(e as Error).message}`, 'Fix the signal graph; every input must be a signal or a finite number.')
    return { ...base, render: () => silence(1) }
  }
  const note = 69 + 12 * Math.log2(pitch / 440)
  return {
    ...base,
    render: ({ seed }) => {
      const r = renderOffline(seeded(def, seed), [{ time: 0, type: 'noteOn', note }, { time: hold, type: 'noteOff', note }], duration, { sampleRate: SAMPLE_RATE, cps: DEFAULT_CPS })
      return { ...fadeEnds(r, 0, 0.002), nonFinite: r.nonFinite }
    },
  }
}
