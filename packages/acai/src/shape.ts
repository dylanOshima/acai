import { rng, SAMPLE_RATE, samples, silence, type Stereo } from './audio'

/** Building blocks shared by the recipes. All of them add into `out`. */

const decayPerSample = (t60: number): number => 10 ** (-3 / (t60 * SAMPLE_RATE))

export interface Mode { freq: number; amp: number; /** Seconds to fall by 60 dB. */ t60: number; pan?: number; /** Start within the cycle, 0 to 1. */ phase?: number }

/** Struck-object resonances: sines that start together and die away at their own rates. */
export const ring = (out: Stereo, at: number, modes: readonly Mode[], gain = 1): void => {
  const start = samples(at)
  for (const { freq, amp, t60, pan = 0, phase = 0 } of modes) {
    if (freq > 20000 || amp === 0) continue
    const k = decayPerSample(t60)
    const step = (2 * Math.PI * freq) / SAMPLE_RATE
    let level = amp * gain
    for (let i = start; i < out.left.length && level > 1e-7; i++) {
      const v = level * Math.sin(step * (i - start) + 2 * Math.PI * phase)
      out.left[i]! += v * (1 - pan)
      out.right[i]! += v * (1 + pan)
      level *= k
    }
  }
}

/** State-variable filter whose frequency may change on every sample. */
export const filter = (q: number) => {
  let a = 0, b = 0, tuned = -1, g = 0
  return (x: number, freq: number): { low: number; band: number; high: number } => {
    if (freq !== tuned) g = Math.tan((Math.PI * Math.min((tuned = freq), 21000)) / SAMPLE_RATE)
    const high = (x - (g + 1 / q) * a - b) / (1 + g * (g + 1 / q))
    const band = a + g * high
    const low = b + g * band
    a = band + g * high
    b = low + g * band
    return { low, band: band / q, high }
  }
}

export interface Hit { seed: number; freq: number; q?: number; mode?: 'low' | 'band' | 'high'; attack?: number; t60: number; gain: number }

/** A short burst of filtered noise: contact, scrape, click. */
export const hit = (out: Stereo, at: number, { seed, freq, q = 0.8, mode = 'band', attack = 0.0005, t60, gain }: Hit): void => {
  const random = rng(seed)
  const f = filter(q)
  const k = decayPerSample(t60)
  const rise = Math.max(1, samples(attack))
  const start = samples(at)
  let level = gain
  for (let i = 0; start + i < out.left.length && level > 1e-7; i++) {
    const v = f(random() * 2 - 1, freq)[mode] * level * Math.min(1, i / rise)
    out.left[start + i]! += v
    out.right[start + i]! += v
    if (i >= rise) level *= k
  }
}

/** Middles of the bands used by `rattle`, one octave apart, in Hz. */
export const RATTLE_BANDS = [90, 180, 360, 720, 1450, 2900, 5800, 11000] as const

export interface Rattle {
  seed: number
  /** Level of each band in dB. */
  levels: readonly number[]
  /** Seconds to fall by 60 dB. */
  t60: number
  gain?: number
  /** Multiplies every band's frequency. */
  pitch?: number
}

/** Noise with a drawn spectrum: the many small resonances of a case, a desk or a mechanism. */
export const rattle = (out: Stereo, at: number, { seed, levels, t60, gain = 1, pitch = 1 }: Rattle): void => {
  const random = rng(seed)
  const voices = levels.map((db, i) => ({ f: filter(1.2), freq: RATTLE_BANDS[i]! * pitch, amp: gain * 10 ** (db / 20) / Math.sqrt(RATTLE_BANDS[i]! / 1000) }))
  const k = decayPerSample(t60)
  const start = samples(at), end = Math.min(out.left.length, start + samples(t60 * 1.2))
  let level = 1
  for (let i = start; i < end; i++, level *= k) {
    const x = random() * 2 - 1
    let v = 0
    for (const { f, freq, amp } of voices) v += f(x, freq).band * amp
    v *= level * Math.min(1, (i - start) / 12)
    out.left[i]! += v
    out.right[i]! += v
  }
}

/** The slow, low push of something heavy being set down. */
export const thump = (out: Stereo, at: number, { freq, gain, attack, t60 }: { freq: number; gain: number; attack: number; t60: number }): void => {
  const start = samples(at), step = (2 * Math.PI * freq) / SAMPLE_RATE, k = decayPerSample(t60)
  let level = gain
  for (let i = 0; start + i < out.left.length && level > 1e-6; i++, level *= k) {
    const v = Math.sin(step * i) * level * (1 - Math.exp(-i / (attack * SAMPLE_RATE)))
    out.left[start + i]! += v
    out.right[start + i]! += v
  }
}

/** Ramp both ends to zero so a sound never clicks. */
export const fadeEnds = (out: Stereo, fadeIn = 0.0003, fadeOut = 0.01): Stereo => {
  const n = out.left.length
  const a = Math.min(samples(fadeIn), n >> 1), b = Math.min(samples(fadeOut), n >> 1)
  for (const ch of [out.left, out.right]) {
    for (let i = 0; i < a; i++) ch[i]! *= i / a
    for (let i = 0; i < b; i++) ch[n - 1 - i]! *= i / b
  }
  return out
}

/** Make a sound buffer of a given length and tidy its ends. */
export const paint = (duration: number, draw: (out: Stereo) => void, fadeOut?: number): Stereo => {
  const out = silence(samples(duration))
  draw(out)
  return fadeEnds(out, undefined, fadeOut)
}

/** Interpolate between a and b by ear: equal steps sound equal. */
export const between = (a: number, b: number, t: number): number => a * (b / a) ** t

/** A sine whose pitch falls to `freq`: a drum skin after the hit. `drop` is [how far above, as a multiple; seconds to settle]. */
export const skin = (out: Stereo, at: number, { freq, drop, t60, gain, bend = 1, drive = 0, attack = 0.0008 }:
  { freq: number; drop: readonly (readonly [number, number])[]; t60: number; gain: number; /** Over 1 holds the level before it falls. */ bend?: number; drive?: number; attack?: number }): void => {
  const start = samples(at), end = Math.min(out.left.length, start + samples(t60 * 1.3))
  let phase = 0
  for (let i = start; i < end; i++) {
    const t = (i - start) / SAMPLE_RATE
    let f = freq
    for (const [amount, time] of drop) f += freq * amount * Math.exp(-t / time)
    phase += (2 * Math.PI * Math.min(f, 18000)) / SAMPLE_RATE
    let v = Math.sin(phase) * Math.min(1, t / attack) * 10 ** (-3 * (t / t60) ** bend)
    if (drive > 0) v = Math.tanh(v * (1 + 4 * drive)) / Math.tanh(1 + 4 * drive)
    out.left[i]! += v * gain
    out.right[i]! += v * gain
  }
}

/** Correction that keeps the corner of a saw or square wave from ringing back as wrong notes. */
const corner = (t: number, step: number): number =>
  t < step ? -((1 - t / step) ** 2) : t > 1 - step ? ((t - 1) / step + 1) ** 2 : 0

export type Wave = 'saw' | 'square' | 'sine'
/** An oscillator: call it once per sample with the frequency. */
export const oscillator = (wave: Wave, phase = 0) => {
  let t = phase
  return (freq: number): number => {
    const step = freq / SAMPLE_RATE
    t += step
    t -= Math.floor(t)
    if (wave === 'sine') return Math.sin(2 * Math.PI * t)
    if (wave === 'saw') return 2 * t - 1 - corner(t, step)
    return (t < 0.5 ? 1 : -1) + corner(t, step) - corner((t + 0.5) % 1, step)
  }
}
