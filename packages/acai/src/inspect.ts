import { analyze, fft, integratedLufs, truePeakDb } from '../../dsp/src/index'
import { momentaryDb, peakOf, SAMPLE_RATE, samples, type Stereo } from './audio'
import { Canvas, type Colour } from './png'
import type { Rendered } from './render'

const round = (v: number, places = 2): number => Number(v.toFixed(places))

export interface Onset { time: number; /** Strength relative to the strongest moment. */ db: number }

/** Moments at which something begins, ignoring anything weaker than `floorDb` below the strongest. */
export const findOnsets = (a: Stereo, floorDb = -26): Onset[] => {
  const hop = 240
  const env: number[] = []
  for (let i = 0; i < a.left.length; i += hop) {
    let e = 0
    for (let k = i; k < Math.min(i + hop, a.left.length); k++) e += a.left[k]! ** 2 + a.right[k]! ** 2
    env.push(e)
  }
  const loudest = env.reduce((m, v) => Math.max(m, v), 0)
  const floor = loudest * 10 ** (floorDb / 10)
  const out: Onset[] = []
  let quietUntil = -1, last = 0, heard = -1
  for (let i = 0; i < env.length; i++) {
    const before = (env[i - 2]! || 0) + (env[i - 3]! || 0) + (env[i - 4]! || 0)
    if ((i > quietUntil || (i > heard + 3 && env[i]! > last * 3)) && env[i]! > floor && env[i]! > before * 1.4) {
      const strongest = Math.max(...env.slice(i, i + 4))
      out.push({ time: round((i * hop) / SAMPLE_RATE, 3), db: round(10 * Math.log10(strongest / loudest), 1) })
      quietUntil = i + 9
      last = strongest
      heard = i // sounds within 20 ms fuse into one
    }
  }
  return out
}

export interface Inspection {
  durationSeconds: number
  peakDb: number
  /** Integrated loudness; null when the sound is too short to measure. */
  loudnessLufs: number | null
  /** Average frequency of the energy: under 500 is dark, over 4000 is bright. */
  brightnessHz: number
  /** Share of energy below 250 Hz, up to 4 kHz, and above. */
  balance: { low: number; mid: number; high: number }
  /** 0 is mono, 1 is very wide. */
  stereoWidth: number
  /** Beginnings of sounds. Quieter ones, such as a key coming back up, have a lower `db`. */
  onsets: Onset[]
  layers: { name: string; start: number; end: number; loudestDb: number; peakDb: number }[]
  /** Tracks with sections: loudness of the mix, and the loudest moment of each layer that plays, in dB. */
  sections?: { name: string; start: number; end: number; loudnessLufs: number | null; layers: Record<string, number> }[]
}

const sectionOf = (r: Rendered, { name, start, end }: { name: string; start: number; end: number }) => {
  const part = (a: Stereo): Stereo => ({ left: a.left.subarray(samples(start), samples(end)), right: a.right.subarray(samples(start), samples(end)) })
  const whole = part(r), lufs = integratedLufs(whole.left, whole.right, r.sampleRate)
  const heard = r.layers.map((l) => [l.name, round(momentaryDb(part(l.audio)), 1)] as const).filter(([, v]) => v > -60)
  return { name, start: round(start), end: round(end), loudnessLufs: Number.isFinite(lufs) ? round(lufs, 1) : null, layers: Object.fromEntries(heard) }
}

/** Describe rendered audio in numbers, for a reader who cannot hear it. */
export const inspect = (r: Rendered): Inspection => {
  const a = analyze({ left: r.left, right: r.right, sampleRate: r.sampleRate, nonFinite: 0 })
  const lufs = integratedLufs(r.left, r.right, r.sampleRate)
  const onsets = findOnsets(r)
  const db = (v: number) => (Number.isFinite(v) ? round(v, 1) : -120)
  const [low, mid, high] = a.lowMidHighRatio
  return {
    durationSeconds: round(a.durationSec),
    peakDb: db(truePeakDb(r.left, r.right, r.sampleRate)),
    loudnessLufs: Number.isFinite(lufs) ? round(lufs, 1) : null,
    brightnessHz: Math.round(a.spectralCentroidHz),
    balance: { low: round(low), mid: round(mid), high: round(high) },
    stereoWidth: round(a.stereoWidth),
    onsets: onsets.slice(0, 200),
    layers: r.layers.map((l) => ({
      name: l.name,
      start: round(l.start, 3),
      end: round(l.start + l.audio.left.length / SAMPLE_RATE, 3),
      loudestDb: db(momentaryDb(l.audio)),
      peakDb: db(20 * Math.log10(peakOf(l.audio))),
    })),
    ...(r.sections === undefined || r.sections.length === 0 ? {} : { sections: r.sections.map((s) => sectionOf(r, s)) }),
  }
}

const INK: Colour = [12, 12, 20], GRID: Colour = [44, 46, 62], LABEL: Colour = [190, 194, 210], WAVE: Colour = [94, 200, 190]
const HEAT: readonly Colour[] = [INK, [58, 20, 92], [160, 40, 110], [240, 110, 60], [255, 230, 140]]
const heat = (v: number): Colour => {
  const p = Math.min(0.9999, Math.max(0, v)) * (HEAT.length - 1)
  const a = HEAT[Math.floor(p)]!, b = HEAT[Math.floor(p) + 1]!, t = p % 1
  return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as unknown as Colour
}

const LAYOUT = {
  width: 1200, height: 640,
  wave: { x: 50, y: 14, width: 1136, height: 150 },
  spectrogram: { x: 50, y: 184, width: 1136, height: 420 },
}
const LOW_HZ = 40, HIGH_HZ = 20000, RANGE_DB = 75, FRAME = 2048

/** Waveform above, spectrogram below (40 Hz to 20 kHz, log scale), seconds along the bottom. */
const draw = (r: Stereo): Uint8Array => {
  const { wave, spectrogram: spec } = LAYOUT
  const c = new Canvas(LAYOUT.width, LAYOUT.height, INK)
  const n = r.left.length, seconds = n / SAMPLE_RATE

  const middle = wave.y + wave.height / 2
  const top = peakOf(r) || 1
  const columns: Float64Array[] = []
  let loudest = 1e-12
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME)
  for (let x = 0; x < spec.width; x++) {
    const from = Math.floor((x * n) / spec.width), to = Math.max(from + 1, Math.floor(((x + 1) * n) / spec.width))
    let lo = 0, hi = 0
    for (let i = from; i < to; i++) { const v = (r.left[i]! + r.right[i]!) / 2; lo = Math.min(lo, v); hi = Math.max(hi, v) }
    const y = Math.round(middle - (hi / top) * (wave.height / 2))
    c.rect(wave.x + x, y, 1, Math.max(1, Math.round(((hi - lo) / top) * (wave.height / 2))), WAVE)

    im.fill(0)
    for (let i = 0; i < FRAME; i++) {
      const k = Math.floor((from + to) / 2) - FRAME / 2 + i
      re[i] = ((r.left[k] ?? 0) + (r.right[k] ?? 0)) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME))
    }
    fft(re, im)
    const mag = new Float64Array(FRAME / 2)
    for (let k = 1; k < FRAME / 2; k++) loudest = Math.max(loudest, (mag[k] = re[k]! ** 2 + im[k]! ** 2))
    columns.push(mag)
  }
  const hzAt = (y: number) => LOW_HZ * (HIGH_HZ / LOW_HZ) ** (1 - y / spec.height)
  const bin = (hz: number) => (hz * FRAME) / SAMPLE_RATE
  columns.forEach((mag, x) => {
    for (let y = 0; y < spec.height; y++) {
      const lo = Math.max(1, Math.round(bin(hzAt(y + 1)))), hi = Math.max(lo, Math.round(bin(hzAt(y))))
      let e = 0
      for (let k = lo; k <= hi && k < mag.length; k++) e = Math.max(e, mag[k]!)
      c.set(spec.x + x, spec.y + y, heat(1 + (10 * Math.log10(e / loudest + 1e-20)) / RANGE_DB))
    }
  })

  for (const hz of [100, 200, 500, 1000, 2000, 5000, 10000]) {
    const y = Math.round(spec.y + spec.height * (1 - Math.log(hz / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ)))
    c.rect(spec.x - 6, y, 6, 1, LABEL)
    c.text(6, y - 5, hz < 1000 ? String(hz) : `${hz / 1000}k`, LABEL)
  }
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => seconds / s <= 12) ?? 50
  for (let i = 0; i * step <= seconds; i++) {
    const x = Math.round(spec.x + ((i * step) / seconds) * spec.width)
    c.rect(x, wave.y + wave.height, 1, spec.y - wave.y - wave.height, GRID)
    c.rect(x, spec.y + spec.height, 1, 6, LABEL)
    c.text(Math.min(x - 8, LAYOUT.width - 44), spec.y + spec.height + 12, `${round(i * step)}s`, LABEL)
  }
  return c.png()
}

/** Draw the audio as a PNG. `layout` says where each picture sits. */
export const drawPng = Object.assign(draw, { layout: LAYOUT })
