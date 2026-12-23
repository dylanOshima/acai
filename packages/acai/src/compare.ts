import { SAMPLE_RATE, samples, type Stereo } from './audio'
import { findOnsets } from './inspect'
import { filter } from './shape'

/** Middle of each frequency band, in Hz. */
export const BANDS = [90, 180, 360, 720, 1450, 2900, 5800, 11000] as const
/** Edges of the time slots after an event starts, in seconds. */
export const SLOTS = [0, 0.005, 0.01, 0.02, 0.035, 0.055, 0.08, 0.12, 0.18, 0.3, 0.6, 1.2, 2.4] as const

/** How the energy of a typical event is spread over frequency and time. */
export interface Profile {
  /** Events that were averaged. */
  events: number
  /** levels[band][slot] in dB; null where a recording is only background, or the next event has begun. */
  levels: (number | null)[][]
}

const LEAD = 0.001
const FLOOR_DB = -60
const median = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0
const dbOf = (energy: number): number => 10 * Math.log10(energy + 1e-20)

/** Measure the events in a sound. Events that overlap others are skipped when there are enough clean ones. */
export const profileOf = (a: Stereo): Profile => {
  const mono = a.left.map((v, i) => (v + a.right[i]!) / 2)
  const starts = findOnsets({ left: mono, right: mono }, -12).map((o) => o.time)
  const gap = (i: number) => (starts[i + 1] ?? mono.length / SAMPLE_RATE + LEAD) - starts[i]!
  const every = starts.map((start, i) => ({ start, room: gap(i), clear: start - (starts[i - 1] ?? -1) }))
  const clean = every.filter((e) => e.room > 0.13 && e.clear > 0.13)
  const events = clean.length > 0 ? clean : every

  const measured = BANDS.map((freq) => {
    const f = filter(1.2)
    const sums = new Float64Array(mono.length + 1)
    mono.forEach((v, i) => { sums[i + 1] = sums[i]! + f(v, freq).band ** 2 })
    const energy = (from: number, to: number): number => {
      const [i, j] = [from, to].map((t) => Math.min(mono.length, Math.max(0, samples(t))))
      return j! > i! ? (sums[j!]! - sums[i!]!) / (j! - i!) : 0
    }
    const before = median(events.map((e) => energy(e.start - 0.035, e.start - 0.01)))
    return SLOTS.slice(1).map((end, s) => {
      const usable = events.filter((e) => e.room - LEAD >= end)
      if (usable.length === 0 || usable.length < events.length / 3) return null
      const level = median(usable.map((e) => energy(e.start - LEAD + SLOTS[s]!, e.start - LEAD + end)))
      return level > before * 2.5 ? dbOf(level - before) : null
    })
  })
  // A ring only fades. After 180 ms, anything that comes back is some other sound.
  const levels = measured.map((row) => {
    let fading = true
    return row.map((v, s) => {
      if (s > 7) fading &&= v !== null && row[s - 1] !== null && v <= row[s - 1]!
      return fading ? v : null
    })
  })
  // Loudness does not count: set the average of the first 35 ms, over all bands, to 0 dB.
  const early = levels.flatMap((row) => row.slice(0, 4).map((v, s) => (v === null ? 0 : 10 ** (v / 10) * (SLOTS[s + 1]! - SLOTS[s]!))))
  const reference = dbOf(early.reduce((x, y) => x + y, 0) / SLOTS[4])
  return { events: events.length, levels: levels.map((row) => row.map((v) => (v === null ? null : Math.round((v - reference) * 10) / 10))) }
}

const RANGES = { low: [0, 1, 'low, under 250 Hz'], body: [2, 3, 'low-mid, 250 Hz to 1 kHz'], presence: [4, 5, 'mid, 1 to 4 kHz'], top: [6, 7, 'top, above 4 kHz'] } as const
const PARTS = { hit: [0, 1, 'hit (first 10 ms)'], body: [2, 4, 'body (10 to 55 ms)'], tail: [5, 7, 'tail (55 to 180 ms)'], ring: [8, 11, 'ring (after 180 ms)'] } as const

export interface Difference {
  range: keyof typeof RANGES
  part: keyof typeof PARTS
  /** Positive when yours is louder than the recording. */
  db: number
  text: string
}
export interface Comparison {
  /** Average difference over everything audible in the recording. Under 4 is close; over 10 is a different sound. */
  errorDb: number
  /** Largest first. */
  differences: Difference[]
}

/** Compare against an already measured profile. */
export const compareProfiles = (mine: Profile, real: Profile): Comparison => {
  const cells = real.levels.flatMap((row, b) => row.flatMap((v, s) =>
    (v === null || v < -45 ? [] : [{ b, s, db: Math.max(FLOOR_DB, mine.levels[b]![s] ?? FLOOR_DB) - v }])))
  const mean = (v: number[]): number => v.reduce((x, y) => x + y, 0) / Math.max(1, v.length)
  const differences: Difference[] = []
  for (const [range, [b0, b1, where]] of Object.entries(RANGES) as [keyof typeof RANGES, readonly [number, number, string]][]) {
    for (const [part, [s0, s1, when]] of Object.entries(PARTS) as [keyof typeof PARTS, readonly [number, number, string]][]) {
      const db = Math.round(mean(cells.filter((c) => c.b >= b0 && c.b <= b1 && c.s >= s0 && c.s <= s1).map((c) => c.db)))
      if (Math.abs(db) >= 4) differences.push({ range, part, db, text: `Too ${db < 0 ? 'quiet' : 'loud'} by ${Math.abs(db)} dB in the ${when}, ${where}.` })
    }
  }
  differences.sort((x, y) => Math.abs(y.db) - Math.abs(x.db))
  return { errorDb: Math.round(mean(cells.map((c) => Math.abs(c.db))) * 10) / 10, differences }
}

/** How a sound differs from a recording, ignoring overall loudness. */
export const compareSounds = (mine: Stereo, real: Stereo): Comparison => compareProfiles(profileOf(mine), profileOf(real))
