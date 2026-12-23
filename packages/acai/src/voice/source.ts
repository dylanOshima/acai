import { fft } from '../../../dsp/src/index'
import { momentaryDb, rng, SAMPLE_RATE, type Stereo } from '../audio'
import { filter, oscillator } from '../shape'
import type { Source } from './speak'

/** Takes the shine off a flat sound so that it has the balance of a human buzz. */
const soften = (x: Float32Array, hz: number): Float32Array => {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / SAMPLE_RATE)
  let low = 0
  return x.map((v) => (low += (v - low) * k))
}

const buzz = (parts: readonly (readonly [ratio: number, amount: number])[]): Source => (pitch, length, seed) => {
  const random = rng(seed), out = new Float32Array(length)
  const voices = parts.map(([ratio, amount]) => ({ osc: oscillator('saw', random()), ratio, amount }))
  for (let i = 0; i < length; i++) {
    const hz = pitch(i)
    for (const v of voices) out[i]! += v.osc(hz * v.ratio) * v.amount
  }
  return out
}
const cents = (c: number): number => 2 ** (c / 1200)
/** One plain synth wave: the classic robot. */
export const saw = buzz([[1, 1]])
/** A small string section: several players, an octave and a fifth. */
export const strings = buzz([[cents(-9), 0.5], [cents(8), 0.5], [2 * cents(5), 0.3], [2 * cents(-6), 0.3], [1.5 * cents(3), 0.25], [0.5, 0.4]])
/** Breath only: a whisper. */
export const breath: Source = (_, length, seed) => {
  const random = rng(seed)
  return soften(Float32Array.from({ length }, () => random() * 2 - 1), 2500)
}

const FRAME = 2048, HOP = 512
/**
 * Make any sound even enough to speak with. Its own peaks and hollows of tone are flattened, because the mouth has
 * to draw new ones, and its quiet moments are lifted, because words would vanish in them. Pitch and texture stay.
 */
export const flatten = (x: Float32Array): Float32Array => {
  const out = new Float32Array(x.length), window = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME))
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME), half = FRAME / 2
  let loudest = 0
  for (let pass = 0; pass < 2; pass++) for (let start = -FRAME + HOP; start < x.length; start += HOP) {
    im.fill(0)
    for (let i = 0; i < FRAME; i++) re[i] = (x[start + i] ?? 0) * window[i]!
    fft(re, im)
    const sums = new Float64Array(half + 2)
    for (let k = 0; k <= half; k++) sums[k + 1] = sums[k]! + re[k]! ** 2 + im[k]! ** 2
    loudest = Math.max(loudest, sums[half + 1]!)
    if (pass === 0) continue // only find the loudest moment
    const floor = (loudest / half) * 1e-5
    for (let k = 0; k <= half; k++) {
      // Average over about 300 Hz, wide enough to leave single notes standing.
      const reach = Math.max(8, Math.round(k * 0.18)), a = Math.max(0, k - reach), b = Math.min(half, k + reach)
      const near = (sums[b + 1]! - sums[a]!) / (b - a + 1)
      const hz = (k * SAMPLE_RATE) / FRAME
      const gain = hz < 60 ? 0 : 1 / Math.sqrt(near + floor) / Math.hypot(1, hz / 350)
      re[k]! *= gain; im[k]! *= gain
      if (k > 0 && k < half) { re[FRAME - k]! *= gain; im[FRAME - k]! *= gain }
    }
    fft(im, re) // swapped parts: the inverse transform
    for (let i = 0; i < FRAME; i++) if (start + i >= 0 && start + i < out.length) out[start + i]! += re[i]! * window[i]!
  }
  return out
}

/** Repeat a sound, blending the joins, until it is long enough. */
const loop = (x: Float32Array, length: number): Float32Array => {
  if (x.length >= length) return x.slice(0, length)
  const blend = Math.min(Math.floor(x.length / 4), 4800), step = x.length - blend, out = new Float32Array(length)
  for (let at = 0; at < length; at += step) for (let i = 0; i < x.length && at + i < length; i++) {
    const rise = at === 0 ? 1 : Math.min(1, i / blend), fall = Math.min(1, (x.length - i) / blend)
    out[at + i]! += x[i]! * Math.sin((rise * Math.PI) / 2) * Math.sin((fall * Math.PI) / 2)
  }
  return out
}

/** Trim silence from both ends and the last of a fading tail, which would only be hiss once lifted. */
const useful = (x: Float32Array): Float32Array => {
  const hop = 480, levels: number[] = []
  for (let i = 0; i < x.length; i += hop) { let e = 0; for (let k = i; k < Math.min(x.length, i + hop); k++) e += x[k]! ** 2; levels.push(e) }
  const least = Math.max(...levels) * 1e-4
  return x.slice(levels.findIndex((e) => e > least) * hop, (levels.findLastIndex((e) => e > least) + 1) * hop)
}

/** Speak with any sound: thunder, an engine, a chord. It keeps its own pitch. */
export const from = (audio: Stereo): Source => (_, length) => {
  const mono = audio.left.map((v, i) => (v + audio.right[i]!) / 2)
  if (!Number.isFinite(momentaryDb(audio))) return new Float32Array(length)
  return flatten(loop(useful(mono), length))
}

/** Share of a sound's energy above 1 kHz: speech needs something there to shape. */
export const brightShare = (audio: Stereo): number => {
  const [one, two] = [filter(0.7), filter(0.7)]
  let all = 0, high = 0
  for (let i = 0; i < audio.left.length; i++) {
    const v = (audio.left[i]! + audio.right[i]!) / 2
    all += v * v
    high += two(one(v, 1000).high, 1000).high ** 2
  }
  return all === 0 ? 0 : high / all
}
