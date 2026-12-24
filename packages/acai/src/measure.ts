import { SAMPLE_RATE, type Stereo } from './audio'
import { fft } from './fft'

export interface Measured {
  rms: number
  /** Average frequency of the energy, in Hz. */
  brightnessHz: number
  /** Shares of the energy below 250 Hz, up to 4 kHz, and above. */
  balance: [low: number, mid: number, high: number]
  /** Energy of the difference between left and right against that of their sum, 0 to 1. */
  width: number
}

const FRAME = 4096

/** Describe the whole of a sound in a few numbers. */
export const measure = ({ left, right }: Stereo): Measured => {
  let total = 0, sum = 0, difference = 0
  for (let i = 0; i < left.length; i++) {
    const l = left[i]!, r = right[i]!
    total += l * l + r * r
    sum += (l + r) ** 2
    difference += (l - r) ** 2
  }
  const bands: [number, number, number] = [0, 0, 0]
  let energy = 0, weighted = 0
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME)
  // Half-overlapping windows that begin before the sound, so that its first instant counts in full.
  for (let start = -FRAME / 2; start < left.length; start += FRAME / 2) {
    for (let i = 0; i < FRAME; i++) {
      const window = Math.sin((Math.PI * (i + 0.5)) / FRAME)
      re[i] = (left[start + i] ?? 0) * window
      im[i] = (right[start + i] ?? 0) * window
    }
    fft(re, im)
    // Left and right share one transform; adding a bin to its mirror gives the energy of both.
    for (let k = 1; k < FRAME / 2; k++) {
      const hz = (k * SAMPLE_RATE) / FRAME, m = FRAME - k
      const e = re[k]! ** 2 + im[k]! ** 2 + re[m]! ** 2 + im[m]! ** 2
      energy += e
      weighted += e * hz
      bands[hz < 250 ? 0 : hz < 4000 ? 1 : 2] += e
    }
  }
  const share = (e: number) => (energy > 0 ? e / energy : 0)
  return {
    rms: Math.sqrt(total / Math.max(1, 2 * left.length)),
    brightnessHz: share(weighted),
    balance: [share(bands[0]), share(bands[1]), share(bands[2])],
    width: sum + difference > 0 ? difference / (sum + difference) : 0,
  }
}
