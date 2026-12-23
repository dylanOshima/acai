import { rng, SAMPLE_RATE, samples, silence, type Stereo } from './audio'

/** Building blocks shared by the recipes. All of them add into `out`. */

const decayPerSample = (t60: number): number => 10 ** (-3 / (t60 * SAMPLE_RATE))

export interface Mode { freq: number; amp: number; /** Seconds to fall by 60 dB. */ t60: number; pan?: number }

/** Struck-object resonances: sines that start together and die away at their own rates. */
export const ring = (out: Stereo, at: number, modes: readonly Mode[], gain = 1): void => {
  const start = samples(at)
  for (const { freq, amp, t60, pan = 0 } of modes) {
    if (freq > 20000 || amp === 0) continue
    const k = decayPerSample(t60)
    const step = (2 * Math.PI * freq) / SAMPLE_RATE
    let level = amp * gain
    for (let i = start; i < out.left.length && level > 1e-7; i++) {
      const v = level * Math.sin(step * (i - start))
      out.left[i]! += v * (1 - pan)
      out.right[i]! += v * (1 + pan)
      level *= k
    }
  }
}

/** State-variable filter whose frequency may change on every sample. */
export const filter = (q: number) => {
  let a = 0, b = 0
  return (x: number, freq: number): { low: number; band: number; high: number } => {
    const g = Math.tan((Math.PI * Math.min(freq, 21000)) / SAMPLE_RATE)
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
