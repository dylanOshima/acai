import { fromDb, rng, SAMPLE_RATE, samples, silence, subSeed } from './audio'
import { report } from './findings'
import { num, readOptions } from './options'
import { fadeEnds, filter, ring } from './shape'
import type { Sound } from './sound'

export interface Tone {
  /** Pitch in Hz. */
  hz: number
  /** Loudness in dB, relative to the other tones and the noise. */
  db: number
  /** Seconds to die away (fall by 60 dB). */
  fade: number
  /** Where in its cycle the tone starts, 0 to 1. Only matters for close pairs, which beat against each other. */
  phase?: number
}
export interface NoiseShape {
  /** Seconds after the hit. Every band gives one level for each. */
  times: number[]
  /** Noise around a frequency, one octave wide, with its level in dB at each time. */
  bands: { hz: number; db: number[] }[]
}
export interface StruckOptions {
  /** Multiplies every frequency: 2 is an octave up, 0.5 an octave down. */
  pitch?: number
  /** Multiplies how long it rings. The attack stays sharp. */
  length?: number
  /** -1 dull to 1 bright. */
  brightness?: number
  /** dB added to the noise: lower is purer, higher is rougher. */
  noiseLevel?: number
  tones?: Tone[]
  noise?: NoiseShape
}

const SCHEMA = {
  pitch: num(1, 0.1, 10, 'Multiplies every frequency'),
  length: num(1, 0.05, 10, 'Multiplies how long it rings'),
  brightness: num(0, -1, 1, 'Dull to bright'),
  noiseLevel: num(0, -60, 24, 'Added to the noise', 'dB'),
}
const HZ = num(440, 20, 20000, 'Frequency', 'Hz')
const DB = num(0, -120, 24, 'Loudness', 'dB')
const TONE = { hz: HZ, db: DB, fade: num(1, 0.005, 60, 'Time to die away', 'seconds'), phase: num(0, 0, 1, 'Start within the cycle') }

/** Sharpness of each noise band. */
export const BAND_Q = 1.2
const ATTACK = 0.015
const SILENT_DB = -60

/** Energy that a filter chain passes from an impulse: how much louder or softer it makes white noise. */
export const noiseGain = (...freqs: number[]): number => {
  const chain = freqs.map((hz) => ({ hz, f: filter(BAND_Q) }))
  let energy = 0
  for (let i = 0; i < samples(0.2); i++) energy += chain.reduce((v, { hz, f }) => f(v, hz).band, i === 0 ? 1 : 0) ** 2
  return energy
}

const list = <T>(where: string, v: unknown): T[] => {
  if (v === undefined) return []
  if (Array.isArray(v)) return v as T[]
  report('code/out-of-range', `${where} must be a list.`, `Write ${where}: [ ... ].`)
  return []
}

const readNoise = (noise: NoiseShape | undefined): NoiseShape => {
  if (noise === undefined) return { times: [], bands: [] }
  const times = list<number>('noise.times', noise?.times)
  if (times.length === 0 || times.some((t, i) => typeof t !== 'number' || !(t >= 0 && t <= 60) || (i > 0 && t <= times[i - 1]!))) {
    report('code/out-of-range', 'struck: noise.times must be seconds from 0 to 60 in rising order.', 'Write them in order, for example [0, 0.01, 0.1].')
    return { times: [], bands: [] }
  }
  const bands = list<NoiseShape['bands'][number]>('noise.bands', noise.bands).flatMap((b, i) => {
    const { db, ...rest } = b ?? {}
    const { hz } = readOptions(`struck noise.bands[${i}]`, { hz: HZ }, rest)
    const levels = list<number>(`noise.bands[${i}].db`, db)
    if (levels.length === times.length && levels.every((v) => typeof v === 'number' && v >= DB.min && v <= DB.max)) return [{ hz, db: levels }]
    report('code/out-of-range', `struck: noise.bands[${i}].db needs ${times.length} levels from ${DB.min} to ${DB.max}, one for each of noise.times.`, `Give ${times.length} numbers.`)
    return []
  })
  return { times, bands }
}

/** Something that is hit and rings: tones that fade, plus noise whose colour changes. `acai trace` writes these from recordings. */
export const struck = (options: StruckOptions): Sound => {
  const { tones: toneList, noise: noiseShape, ...rest } = options ?? {}
  const { pitch, length, brightness, noiseLevel } = readOptions('struck', SCHEMA, rest)
  const tilt = (hz: number) => brightness * 6 * Math.log2(hz / 1000)
  const tones = list<Tone>('tones', toneList).map((t, i) => readOptions(`struck tones[${i}]`, TONE, t))
    .map((t) => ({ ...t, hz: t.hz * pitch, db: t.db + tilt(t.hz), fade: t.fade * length }))
  const noise = readNoise(noiseShape)
  const bands = noise.bands.map((b) => ({ hz: b.hz * pitch, db: b.db.map((v) => v + tilt(b.hz) + noiseLevel) }))
  if (tones.length + bands.length === 0) {
    report('code/out-of-range', 'struck has nothing to play.', 'Give it tones, noise, or both.')
    return { kind: 'sound', name: 'struck', duration: 0.01, render: () => silence(samples(0.01)) }
  }
  // Stretch what follows the attack, not the attack itself.
  const times = noise.times.map((t) => (t <= ATTACK ? t : ATTACK + (t - ATTACK) * length))
  const loudest = Math.max(...tones.map((t) => t.db), ...bands.flatMap((b) => b.db))
  const audible = (db: number) => db - loudest > SILENT_DB
  const lastNoise = times.reduce((m, t, i) => (bands.some((b) => audible(b.db[i]!)) ? times[i + 1] ?? t : m), 0)
  const duration = Math.min(60, 0.012 + Math.max(lastNoise, ...tones.map((t) => (t.fade * Math.max(0, t.db - loudest - SILENT_DB)) / -SILENT_DB)))

  return {
    kind: 'sound', name: 'struck', duration,
    render: ({ seed }) => {
      const out = silence(samples(duration))
      ring(out, 0, tones.map((t) => ({ freq: t.hz, amp: fromDb(t.db - loudest), t60: t.fade, phase: t.phase })))
      bands.forEach(({ hz, db }, b) => {
        if (hz > 20000) return
        const random = rng(subSeed(seed, b)), f = filter(BAND_Q)
        const unit = Math.sqrt(3 / noiseGain(hz))
        for (let i = -samples(0.02); i < 0; i++) f(random() * 2 - 1, hz) // the filter is already ringing at the hit
        let k = 0
        for (let i = 0; i < out.left.length; i++) {
          const t = i / SAMPLE_RATE
          while (k < times.length - 1 && times[k + 1]! <= t) k++
          const next = times[k + 1]
          const part = next === undefined ? 0 : Math.max(0, (t - times[k]!) / (next - times[k]!))
          const level = db[k]! + ((db[k + 1] ?? db[k]!) - db[k]!) * part - loudest
          const over = next === undefined ? Math.max(0, 1 - (t - times[k]!) / 0.01) : 1
          const v = f(random() * 2 - 1, hz).band * unit * (level < SILENT_DB - 5 ? 0 : fromDb(level) * over)
          out.left[i]! += v
          out.right[i]! += v
        }
      })
      return fadeEnds(out, 0.0003, 0.005)
    },
  }
}
