import { fft, kWeightingFilters } from '../../dsp/src/index'

export const SAMPLE_RATE = 48000

export interface Stereo { left: Float32Array; right: Float32Array }

export const silence = (samples: number): Stereo => ({ left: new Float32Array(samples), right: new Float32Array(samples) })
export const samples = (seconds: number): number => Math.round(seconds * SAMPLE_RATE)
export const fromDb = (db: number): number => 10 ** (db / 20)
export const toDb = (gain: number): number => 20 * Math.log10(gain)

/** Seeded random numbers in [0, 1) (mulberry32). */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** A new seed derived from a seed and an index, so neighbours are unrelated. */
export const subSeed = (seed: number, index: number): number =>
  Math.floor(rng((Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0)() * 4294967296)

/** Add `src` into `dst` at a sample offset. Pan -1..1 balances without changing the centre level. */
export const mixInto = (dst: Stereo, src: Stereo, at: number, gain = 1, pan = 0): void => {
  const gl = gain * Math.min(1, 1 - pan)
  const gr = gain * Math.min(1, 1 + pan)
  const n = Math.min(src.left.length, dst.left.length - at)
  for (let i = Math.max(0, -at); i < n; i++) {
    dst.left[at + i]! += src.left[i]! * gl
    dst.right[at + i]! += src.right[i]! * gr
  }
}

export const scale = (a: Stereo, gain: number): Stereo => ({ left: a.left.map((v) => v * gain), right: a.right.map((v) => v * gain) })

export const peakOf = (a: Stereo): number => {
  let m = 0
  for (const ch of [a.left, a.right]) for (let i = 0; i < ch.length; i++) m = Math.max(m, Math.abs(ch[i]!))
  return m
}

const WINDOW = samples(0.05)
const HOP = samples(0.01)

/** K-weighted energy of each 50 ms window, every 10 ms. Short sounds need shorter windows than LUFS uses. */
const windowEnergies = (a: Stereo): number[] => {
  const n = a.left.length
  const power = new Float64Array(n)
  for (const ch of [a.left, a.right]) {
    const filters = kWeightingFilters(SAMPLE_RATE).map((c) => ({ ...c, z1: 0, z2: 0 }))
    for (let i = 0; i < n; i++) {
      let x = ch[i]!
      for (const f of filters) {
        const y = f.b0 * x + f.z1
        f.z1 = f.b1 * x - f.a1 * y + f.z2
        f.z2 = f.b2 * x - f.a2 * y
        x = y
      }
      power[i]! += x * x
    }
  }
  const hops = new Float64Array(Math.ceil(n / HOP) + WINDOW / HOP)
  for (let i = 0; i < n; i++) hops[Math.floor(i / HOP)]! += power[i]!
  const out: number[] = []
  for (let start = 0; start === 0 || start + WINDOW <= n + HOP; start += HOP) {
    let e = 0
    for (let k = 0; k < WINDOW / HOP; k++) e += hops[start / HOP + k]!
    out.push(e / WINDOW)
  }
  return out
}

/** Loudest moment in dB: how loud a short sound seems. -Infinity when silent. */
export const momentaryDb = (a: Stereo): number => 10 * Math.log10(windowEnergies(a).reduce((m, x) => Math.max(m, x), 0))

/** Convolve a signal with a short impulse response (overlap-add FFT), cut to the signal's length. */
export const convolve = (x: Float32Array, ir: Float32Array): Float32Array => {
  let size = 1024
  while (size < ir.length * 2) size *= 2
  const step = size - ir.length
  const hr = new Float64Array(size), hi = new Float64Array(size)
  hr.set(ir)
  fft(hr, hi)
  const out = new Float32Array(x.length)
  const re = new Float64Array(size), im = new Float64Array(size)
  for (let start = 0; start < x.length; start += step) {
    re.fill(0); im.fill(0)
    re.set(x.subarray(start, start + step))
    fft(re, im)
    for (let k = 0; k < size; k++) {
      const r = re[k]! * hr[k]! - im[k]! * hi[k]!
      im[k] = re[k]! * hi[k]! + im[k]! * hr[k]!
      re[k] = r
    }
    fft(im, re) // swapped real and imaginary parts: inverse transform, unscaled
    for (let i = 0; i < size && start + i < out.length; i++) out[start + i]! += re[i]! / size
  }
  return out
}

/** How long a room rings, in seconds, for a room amount 0..1. */
export const roomSeconds = (room: number): number => (room === 0 ? 0 : 0.15 + 1.35 * room * room)

/** The reflections of a room around `dry` (reflections only, not the dry sound). */
export const roomOf = (dry: Stereo, room: number, seed: number, seconds = roomSeconds(room)): Stereo => {
  const n = samples(seconds)
  const pre = samples(0.004 + 0.012 * room)
  const wet = fromDb(-26 + 18 * room)
  const impulse = (random: () => number): Float32Array => {
    const ir = new Float32Array(n)
    let low = 0
    let energy = 0
    for (let i = pre; i < n; i++) {
      const t = i / n
      low += (random() * 2 - 1 - low) * (0.55 - 0.4 * t) // walls dull the later reflections
      ir[i] = low * 10 ** (-3 * t) * (1 - t)
      energy += ir[i]! ** 2
    }
    const g = wet / Math.sqrt(energy)
    return ir.map((v) => v * g)
  }
  const mono = dry.left.map((v, i) => (v + dry.right[i]!) / 2)
  return { left: convolve(mono, impulse(rng(subSeed(seed, 1)))), right: convolve(mono, impulse(rng(subSeed(seed, 2)))) }
}
