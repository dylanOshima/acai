import { fft } from '../../dsp/src/index'
import { mixInto, SAMPLE_RATE, samples, silence, type Stereo } from './audio'
import { compareSounds, type Comparison } from './compare'
import { findOnsets, type Onset } from './inspect'
import { filter, RATTLE_BANDS } from './shape'
import { BAND_Q, noiseGain, type NoiseShape, type Tone } from './struck'

export interface Traced {
  /** What `struck` needs to play it. */
  sound: { tones: Tone[]; noise: NoiseShape }
  /** Where in the recording the hit starts, and how much of it was used, in seconds. */
  start: number
  seconds: number
  /** Every hit that was heard in the recording. */
  hits: Onset[]
  /** The part of the recording that was used. */
  excerpt: Stereo
  /** How well a rendering of the traced sound matches the recording. Both start at the same instant, after the same lead-in. */
  compare(rendered: Stereo): Comparison
}
export interface TraceOptions {
  /** Trace the hit nearest this time, in seconds. By default the clearest one. */
  at?: number
  /** Use this many seconds. By default up to the next hit, or until it has died away. */
  length?: number
}

const LEAD = 0.0002
const MAX_LENGTH = 5
const MAX_TONES = 48
/** A tone must stand this far above its neighbourhood. Plain noise reaches about 4. */
const CLEAR = 5.5
/** Shorter than this many cycles, a tone is heard as a thud. */
const MIN_CYCLES = 14
const FADES = [0.03, 0.06, 0.12, 0.25, 0.5, 1, 2, 4, 8, 16]

interface Atom { hz: number; fade: number; cos: number; sin: number; energy: number }

const sum = (a: Float64Array, from: number, to: number): number => {
  let e = 0
  for (let i = Math.max(0, from); i < Math.min(a.length, to); i++) e += a[i]! ** 2
  return e
}
const median = (v: ArrayLike<number>): number => Float64Array.from(v).sort()[v.length >> 1] ?? 0

/** Per-sample shrink and turn of a fading tone, and how many samples it lasts. */
const motion = (n: number, hz: number, fade: number) => {
  const k = 10 ** (-3 / (fade * SAMPLE_RATE)), w = (2 * Math.PI * hz) / SAMPLE_RATE
  return { k, w, turnC: k * Math.cos(w), turnS: k * Math.sin(w), end: Math.min(n, Math.ceil(fade * 1.2 * SAMPLE_RATE)) }
}
/** The best strength and phase for a tone of this pitch and fade, and the energy it explains. */
const fit = (x: Float64Array, hz: number, fade: number): Atom => {
  const { k, w, turnC, turnS, end } = motion(x.length, hz, fade)
  let xc = 0, xs = 0
  for (let i = 0, c = 1, s = 0; i < end; i++) {
    const v = x[i]!
    xc += v * c
    xs += v * s
    const next = c * turnC - s * turnS
    s = s * turnC + c * turnS
    c = next
  }
  // Energies of the fading cosine and sine, as sums of geometric series.
  const r = k * k, last = r ** end
  const flat = (1 - last) / (1 - r)
  const [zr, zi] = [r * Math.cos(2 * w), r * Math.sin(2 * w)]
  const [ar, ai] = [1 - last * Math.cos(2 * w * end), -last * Math.sin(2 * w * end)]
  const size = (1 - zr) ** 2 + zi ** 2
  const turnR = (ar * (1 - zr) - ai * zi) / size, turnI = (ai * (1 - zr) + ar * zi) / size
  const cc = (flat + turnR) / 2, ss = (flat - turnR) / 2, cs = turnI / 2
  const det = cc * ss - cs * cs || 1
  const cos = (xc * ss - xs * cs) / det, sin = (xs * cc - xc * cs) / det
  return { hz, fade, cos, sin, energy: xc * cos + xs * sin }
}
/** Climb to the pitch and fade that explain the most. */
const refine = (x: Float64Array, start: Atom, steps: number): Atom => {
  const longest = (4 * x.length) / SAMPLE_RATE
  let best = fit(x, start.hz, start.fade)
  let dHz = 0.7 / Math.min(x.length / SAMPLE_RATE, start.fade / 3), dFade = 1.4
  for (let i = 0; i < steps; i++) {
    const tries = [[best.hz + dHz, best.fade], [best.hz - dHz, best.fade], [best.hz, best.fade * dFade], [best.hz, best.fade / dFade]] as const
    const top = tries.filter(([hz, fade]) => hz > 25 && hz < 19000 && fade <= longest && fade > 0.01).map(([hz, fade]) => fit(x, hz, fade))
      .reduce((a, b) => (b.energy > a.energy ? b : a), best)
    if (top === best) { dHz /= 2.5; dFade = dFade ** 0.4 } else best = top
  }
  return best
}
const add = (x: Float64Array, a: Atom, sign: number): void => {
  const { turnC, turnS, end } = motion(x.length, a.hz, a.fade)
  for (let i = 0, c = a.cos * sign, s = a.sin * sign; i < end; i++) {
    x[i]! += c
    const next = c * turnC + s * turnS
    s = s * turnC - c * turnS
    c = next
  }
}

/** Pitches that stand out for each fade time. Slow fades separate close pairs; quick ones catch short partials. */
const candidates = (x: Float64Array, seconds: number): Atom[] => FADES.filter((f) => f <= (4 * x.length) / SAMPLE_RATE).flatMap((fade) => {
  const n = Math.min(x.length, Math.ceil(fade * SAMPLE_RATE))
  const size = 2 ** Math.ceil(Math.log2(Math.max(8192, n)))
  const re = new Float64Array(size), im = new Float64Array(size)
  const k = 10 ** (-3 / (fade * SAMPLE_RATE))
  let gain = 1, norm = 0
  for (let i = 0; i < n; i++, gain *= k) { re[i] = x[i]! * gain; norm += gain * gain }
  fft(re, im)
  const mag = Float64Array.from({ length: size >> 1 }, (_, i) => Math.hypot(re[i]!, im[i]!))
  const binHz = SAMPLE_RATE / size
  const found: Atom[] = []
  for (let i = Math.ceil(30 / binHz); i < Math.min(mag.length - 1, 19000 / binHz); i++) {
    const m = mag[i]!
    if (m < mag[i - 1]! || m <= mag[i + 1]! || i * binHz * Math.min(fade, seconds) < MIN_CYCLES) continue
    const reach = Math.ceil(Math.max(60 / fade, 0.12 * i * binHz) / binHz)
    const step = Math.max(1, Math.floor(reach / 60))
    const around: number[] = []
    for (let j = i - reach; j <= i + reach; j += step) if (j > 0 && j < mag.length) around.push(mag[j]!)
    if (m > CLEAR * median(around)) found.push({ hz: i * binHz, fade, cos: 0, sin: 0, energy: (2 * m * m) / norm })
  }
  return found
})

/** Take tones out of `x`, strongest first. What is left in `x` is noise. */
const takeTones = (x: Float64Array): Atom[] => {
  const total = sum(x, 0, x.length), seconds = x.length / SAMPLE_RATE
  const rings = (a: Atom): boolean => a.hz * Math.min(a.fade, seconds) >= MIN_CYCLES
  let tones: Atom[] = []
  const near = (a: Atom, b: Atom): boolean => a !== b && Math.abs(a.hz - b.hz) < Math.max(8 / Math.min(a.fade, b.fade, seconds), 3)
  const crowded = (a: Atom): boolean => tones.some((b) => near(a, b))
  /** Tones that are close in pitch pull on each other, so settle them together. */
  const settle = (group: () => Atom[], passes: number): void => {
    let left = sum(x, 0, x.length)
    for (let pass = 0; pass < passes; pass++) {
      if (pass > 0) {
        const now = sum(x, 0, x.length)
        if (now > left - total * 5e-5) break
        left = now
      }
      for (const a of group()) {
        add(x, a, 1)
        const b = refine(x, a, 5)
        add(x, b, -1)
        tones[tones.indexOf(a)] = b
      }
    }
  }
  for (let round = 0; round < 12 && tones.length < MAX_TONES; round++) {
    const picked: Atom[] = []
    for (const c of candidates(x, seconds).sort((a, b) => b.energy - a.energy)) {
      if (picked.length === 8 || c.energy < total * 3e-5) break
      if (picked.every((p) => Math.abs(p.hz - c.hz) > Math.max(30, p.hz * 0.03))) picked.push(c)
    }
    const before = tones.length
    for (const p of picked) {
      const a = refine(x, p, 14)
      if (a.energy < total * 3e-5 || !rings(a) || tones.length === MAX_TONES) continue
      add(x, a, -1)
      tones.push(a)
    }
    if (tones.length === before) break
    settle(() => tones.filter(crowded), 15)
  }
  // Drop tones that only patched up a neighbour's fit.
  for (const a of [...tones].sort((p, q) => p.energy - q.energy)) {
    if (!tones.includes(a) || !crowded(a)) continue
    const kept = tones, left = sum(x, 0, x.length), saved = x.slice()
    add(x, a, 1)
    tones = tones.filter((t) => t !== a)
    settle(() => tones.filter((t) => Math.abs(t.hz - a.hz) < Math.max(3, 8 / Math.min(a.fade, seconds))), 2)
    if (sum(x, 0, x.length) > left + total * 5e-4) { tones = kept; x.set(saved) }
  }
  return tones.filter(rings)
}

const FRAME = samples(0.0025)
const FLOOR = -70

const LOOK = 4096
/** The level of true noise in each band, every 43 ms. Remains of a tone are narrow spikes, which a median ignores. */
const trueNoise = (x: Float64Array): number[][] =>
  Array.from({ length: Math.max(1, Math.ceil(x.length / (LOOK / 2))) }, (_, w) => {
    const re = new Float64Array(LOOK), im = new Float64Array(LOOK)
    for (let i = 0; i < LOOK; i++) re[i] = (x[w * (LOOK / 2) + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / LOOK))
    fft(re, im)
    return RATTLE_BANDS.map((hz) => {
      const from = Math.round((hz / Math.SQRT2 / SAMPLE_RATE) * LOOK), to = Math.round(((hz * Math.SQRT2) / SAMPLE_RATE) * LOOK)
      const power = Array.from({ length: to - from + 1 }, (_, i) => re[from + i]! ** 2 + im[from + i]! ** 2)
      // Median to mean of random noise, then undo the window (3/8 of its length), then what the band filter would pass.
      return (median(power) / Math.LN2 / (LOOK * 0.375)) * noiseGain(hz)
    })
  })

/** Level of every noise band every 2.5 ms, in dB, with the recording's background taken away. */
const noiseLevels = (x: Float64Array, background: Float64Array): number[][] => {
  const frames = Math.max(1, Math.floor(x.length / FRAME))
  const real = trueNoise(x)
  const heard = RATTLE_BANDS.map((hz, band) => {
    const energies = (y: Float64Array, warm: Float64Array): Float64Array => {
      const f = filter(BAND_Q)
      warm.forEach((v) => f(v, hz))
      const e = new Float64Array(Math.max(1, Math.floor(y.length / FRAME)))
      y.forEach((v, i) => { const b = f(v, hz).band; const k = Math.floor(i / FRAME); if (k < e.length) e[k]! += (b * b) / FRAME })
      return e
    }
    const still = background.length < FRAME * 4 ? 0 : energies(background, background).reduce((a, v) => a + v, 0) / Math.floor(background.length / FRAME)
    const e = energies(x, background)
    // Average over a cycle at least, and over longer stretches later on, where only the trend matters.
    return Float64Array.from({ length: frames }, (_, k) => {
      const reach = Math.max(0.5 / hz / 0.0025, k * 0.08)
      const [a, b] = [Math.max(0, Math.round(k - reach)), Math.min(frames - 1, Math.round(k + reach))]
      let s = 0
      for (let j = a; j <= b; j++) s += e[j]!
      const level = s / (b - a + 1)
      // The hit itself is too brief to judge, so leave the first 40 ms alone.
      const noise = k * FRAME < samples(0.04) ? level : real[Math.min(real.length - 1, Math.floor((k * FRAME) / (LOOK / 2)))]![band]!
      const kept = level > noise * 2.5 ? noise : level
      return kept > still * 1.8 ? kept - still : 0
    })
  })
  // Bands overlap: find the levels that, played together, measure the same.
  const alone = RATTLE_BANDS.map((hz) => noiseGain(hz))
  const leak = RATTLE_BANDS.map((b) => RATTLE_BANDS.map((c, j) => noiseGain(c, b) / alone[j]!))
  const out = RATTLE_BANDS.map(() => new Array<number>(frames).fill(FLOOR * 2))
  for (let k = 0; k < frames; k++) {
    const want = heard.map((row) => row[k]!)
    let level = want.slice()
    for (let pass = 0; pass < 60; pass++) {
      const got = leak.map((row) => row.reduce((a, g, j) => a + g * level[j]!, 0))
      level = level.map((v, j) => {
        const up = leak.reduce((a, row, b) => a + row[j]! * want[b]!, 0), down = leak.reduce((a, row, b) => a + row[j]! * got[b]!, 0)
        return down > 0 ? (v * up) / down : 0
      })
    }
    level.forEach((v, b) => { if (v > 0) out[b]![k] = 10 * Math.log10(v) })
  }
  return out
}

/** Keep only the moments needed to draw the levels with straight lines. */
const keyFrames = (levels: number[][], loudest: number): number[] => {
  const v = levels.map((row) => row.map((db) => Math.max(FLOOR, db - loudest)))
  const frames = v[0]!.length
  const keys = frames === 1 ? [0] : [0, frames - 1]
  while (keys.length < Math.min(16, frames)) {
    let worst = 0, where = -1
    for (let i = 0; i + 1 < keys.length; i++) {
      const [a, b] = [keys[i]!, keys[i + 1]!]
      for (let k = a + 1; k < b; k++) {
        let off = 0
        // Louder moments matter more.
        for (const row of v) { const line = row[a]! + ((row[b]! - row[a]!) * (k - a)) / (b - a); off += Math.abs(row[k]! - line) * Math.max(0, 1 + Math.max(row[k]!, line) / -FLOOR) }
        if (off > worst) [worst, where] = [off, k]
      }
    }
    if (worst < 6) break
    keys.push(where)
    keys.sort((a, b) => a - b)
  }
  return keys
}

/** Levels at the key moments, set so that the lines between them carry as much energy as was measured. */
const levelsAt = (row: number[], keys: number[], loudest: number): number[] => {
  const energy = row.map((db) => 10 ** ((db - loudest) / 10))
  const out = keys.map((k) => Math.max(FLOOR, row[k]! - loudest))
  for (let pass = 0; pass < 25; pass++) {
    const want = keys.map(() => 1e-9), got = keys.map(() => 1e-9)
    for (let i = 0; i < keys.length; i++) {
      const a = keys[i]!, b = keys[i + 1] ?? a + 1
      for (let k = a; k < b; k++) {
        const part = (k - a) / (b - a)
        const line = 10 ** ((out[i]! + ((out[i + 1] ?? out[i]!) - out[i]!) * part) / 10)
        want[i]! += energy[k]! * (1 - part); got[i]! += line * (1 - part)
        if (i + 1 < keys.length) { want[i + 1]! += energy[k]! * part; got[i + 1]! += line * part }
      }
    }
    out.forEach((v, i) => { out[i] = Math.min(0, Math.max(FLOOR, v + 6 * Math.log10(want[i]! / got[i]!))) })
  }
  return out
}

const round = (v: number, places: number): number => Number(v.toFixed(places))

/** Turn one hit in a recording into tones and noise that `struck` can play. */
export const trace = (a: Stereo, options: TraceOptions = {}): Traced => {
  const mono = Float64Array.from(a.left, (v, i) => (v + a.right[i]!) / 2)
  const total = mono.length / SAMPLE_RATE
  // A new hit jumps up. Shimmer and room noise only swell.
  const jumps = ({ time }: Onset): boolean => {
    const i = samples(time)
    return sum(mono, i, i + samples(0.015)) > 4 * sum(mono, i - samples(0.02), i - samples(0.005))
  }
  const hits = sum(mono, 0, mono.length) > 1e-9 ? findOnsets(a).filter(jumps) : []
  if (hits.length === 0) throw new Error('There is no hit in this recording; it is silent or never starts.')
  const room = (h: Onset): number => (hits.find((o) => o.time > h.time)?.time ?? total) - h.time
  const clearness = (h: Onset): number => h.db + 10 * Math.log10(Math.min(1, room(h) / 0.3))
  const { at } = options
  const chosen = at === undefined
    ? hits.reduce((best, h) => (clearness(h) > clearness(best) ? h : best))
    : hits.reduce((best, h) => (Math.abs(h.time - at) < Math.abs(best.time - at) ? h : best))
  const { time } = chosen
  if (at !== undefined && Math.abs(time - at) > 0.1) throw new Error(`No hit starts near ${at} s. The nearest is at ${time} s.`)

  // The detector is good to 5 ms. Find the first sample that clearly moves.
  let first = samples(time), peak = 0
  for (let i = first; i < Math.min(mono.length, first + samples(0.03)); i++) peak = Math.max(peak, Math.abs(mono[i]!))
  first = Math.max(0, first - samples(0.004))
  while (first < mono.length - 1 && Math.abs(mono[first]!) < peak * 0.06) first++
  first = Math.max(0, first - samples(LEAD))
  const previous = hits.findLast((h) => h.time < time - 0.02)?.time ?? -1
  const lead = Math.max(0, first - samples(0.1), Math.min(first, samples(previous + 0.06)))
  const quiet = mono.slice(lead, Math.max(lead, first - samples(0.006)))
  const still = quiet.length < samples(0.02) ? 0 : median(Array.from({ length: Math.floor(quiet.length / 240) }, (_, i) => sum(quiet, i * 240, i * 240 + 240) / 240))

  let last = Math.min(mono.length, first + samples(options.length ?? MAX_LENGTH))
  if (options.length === undefined) {
    const next = hits.find((h) => h.time > time + 0.02)
    if (next !== undefined) last = Math.min(last, samples(next.time) - samples(0.004))
    const step = samples(0.02)
    const powers = Array.from({ length: Math.max(1, Math.floor((last - first) / step)) }, (_, i) => sum(mono, first + i * step, first + (i + 1) * step) / step)
    const gone = Math.max(still * 1.5, Math.max(...powers) * 1e-6)
    last = Math.min(last, first + (powers.findLastIndex((p) => p > gone) + 2) * step)
  }
  const x = mono.slice(first, Math.max(first + samples(0.01), last))
  const heard = Float32Array.from(mono.subarray(lead, first + x.length))
  const withLead = { left: heard, right: heard }
  const compare = (r: Stereo): Comparison => {
    const mine = silence(first - lead + r.left.length)
    mixInto(mine, r, first - lead)
    return compareSounds(mine, withLead, (first - lead) / SAMPLE_RATE)
  }

  const atoms = takeTones(x)
  const levels = noiseLevels(x, quiet)
  const toneDb = atoms.map((t) => 20 * Math.log10(Math.hypot(t.cos, t.sin)))
  const loudestNoise = Math.max(...levels.flat())
  const top = Math.max(loudestNoise, ...toneDb)
  const keys = keyFrames(levels, top)
  return {
    sound: {
      tones: atoms.map((t, i) => ({ hz: round(t.hz, 1), db: round(toneDb[i]! - top, 1), fade: round(t.fade, 3), phase: round((Math.atan2(t.cos, t.sin) / (2 * Math.PI) + 1) % 1, 2) }))
        .filter((t) => t.db > FLOOR).sort((p, q) => q.db - p.db),
      noise: {
        times: keys.map((k) => (k === 0 ? 0 : round(((k + 0.5) * FRAME) / SAMPLE_RATE, 4))),
        bands: RATTLE_BANDS.map((hz, b) => ({ hz, db: levelsAt(levels[b]!, keys, top).map(Math.round) })).filter((b) => b.db.some((v) => v > FLOOR)),
      },
    },
    start: round(first / SAMPLE_RATE, 3), seconds: round(x.length / SAMPLE_RATE, 3), hits, excerpt: { left: heard.slice(first - lead), right: heard.slice(first - lead) }, compare,
  }
}
