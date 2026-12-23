import { fft } from '../../dsp/src/index'
import { rng, silence, SAMPLE_RATE, type Stereo } from '../src/audio'
import type { Sound } from '../src/sound'

export const sound = (name: string, duration: number, fill: (t: number, seed: number) => [number, number]): Sound => ({
  kind: 'sound', name, duration,
  render: ({ seed }) => {
    const out = silence(Math.round(duration * SAMPLE_RATE))
    for (let i = 0; i < out.left.length; i++) [out.left[i], out.right[i]] = fill(i / SAMPLE_RATE, seed)
    return out
  },
})
/** Sine that fades in and out over 5 ms, so it has no edge clicks. */
export const tone = (freq: number, dur: number, amp: number): Sound =>
  sound('tone', dur, (t) => {
    const v = amp * Math.min(1, t / 0.005, (dur - t) / 0.005) * Math.sin(2 * Math.PI * freq * t)
    return [v, v]
  })
export const noiseSound = (dur: number): Sound => ({
  kind: 'sound', name: 'noise', duration: dur,
  render: ({ seed }) => {
    const r = rng(seed); const out = silence(Math.round(dur * SAMPLE_RATE)); const n = out.left.length
    for (let i = 0; i < n; i++) out.left[i] = out.right[i] = (r() * 2 - 1) * 0.3 * Math.min(1, i / 240, (n - 1 - i) / 240)
    return out
  },
})

/** Strongest frequency between lo and hi, by an interpolated 64k FFT. */
export const peakFreq = (a: Stereo, lo: number, hi: number): number => {
  const n = 65536; const re = new Float64Array(n); const im = new Float64Array(n)
  const m = Math.min(n, a.left.length)
  for (let i = 0; i < m; i++) re[i] = a.left[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / m))
  fft(re, im)
  const mag = (k: number) => Math.hypot(re[k]!, im[k]!)
  let best = Math.ceil((lo * n) / SAMPLE_RATE)
  for (let k = best; k < (hi * n) / SAMPLE_RATE; k++) if (mag(k) > mag(best)) best = k
  const [x, y, z] = [mag(best - 1), mag(best), mag(best + 1)]
  return ((best + (0.5 * (x - z)) / (x - 2 * y + z)) * SAMPLE_RATE) / n
}
/** Seconds to fall by 60 dB, extrapolated from the -5 to -35 dB part of the 20 ms RMS envelope. */
export const decay60 = (a: Stereo): number => {
  const hop = 960; const env: number[] = []
  for (let i = 0; i + hop <= a.left.length; i += hop) {
    let e = 0; for (let k = i; k < i + hop; k++) e += a.left[k]! ** 2
    env.push(10 * Math.log10(e / hop + 1e-20))
  }
  const top = env.indexOf(Math.max(...env))
  const at = (db: number) => env.findIndex((v, i) => i >= top && v < env[top]! + db)
  return (2 * (at(-35) - at(-5)) * hop) / SAMPLE_RATE
}
