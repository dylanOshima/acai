import { fromDb, rng, SAMPLE_RATE, samples, silence, subSeed, type Stereo } from '../audio'
import { filter } from '../shape'
import { CONSONANTS, SCHWA, VOWELS, type Consonant } from './phones'
import type { Phrase } from './words'

type Three = readonly [number, number, number]

/** One sound of speech, placed in time. All times are in seconds. */
interface Sounded {
  phone: string
  vowel: boolean
  from: Three
  to: Three
  width: Three
  consonant?: Consonant
  /** Length: a stop is silent for `hold` and then opens for `release`. */
  hold: number
  release: number
  start: number
  /** 0 light, 1 stressed, 2 carries the tune. */
  stress: number
  /** dB */
  soft: number
  /** Size of the pitch accent on a strong word, about 1. */
  accent: number
  pause?: boolean
}

interface End { at: number; end: Phrase['end']; from: number }

export interface Manner {
  /** Hz */
  pitch: number
  /** Times normal. */
  speed: number
  /** Size of the throat and mouth: under 1 is a smaller person. */
  tract: number
  /** 0 to 1. */
  breath: number
  /** How far the pitch moves: 0 is a monotone. */
  expression: number
}

const mix = (a: Three, b: Three, t: number): Three => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const isStop = (s: Sounded | undefined): boolean => s?.consonant?.kind === 'stop' || s?.consonant?.kind === 'affricate'
/** p, t and k open at once; ch and j hiss with the tongue still in place. */
const isPlain = (s: Sounded | undefined): boolean => s?.consonant?.kind === 'stop'
const isHard = (s: Sounded | undefined): boolean => s?.consonant !== undefined && s.consonant.kind !== 'glide' && s.consonant.kind !== 'breath'
const isOpen = (s: Sounded | undefined): boolean => s !== undefined && !s.pause && (s.vowel || s.consonant!.kind === 'glide')

/** A number from 0 to 1 that is always the same for the same word, so that no two words are stressed quite alike. */
const quirk = (word: string, place: number): number => {
  let h = 2166136261 + place * 97
  for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32
}

/** Give every phoneme its length and place. */
const timing = (phrases: readonly Phrase[], speed: number): { sounds: Sounded[]; ends: End[]; seconds: number } => {
  const sounds: Sounded[] = [], ends: End[] = []
  speed *= 1.12 // the lengths in the tables are from careful speech
  let now = 0.03
  phrases.forEach((phrase, p) => {
    const first = sounds.length, began = now
    // A sound that ends one word and starts the next is said once, a little longer.
    const flat = phrase.words.flatMap((w, wi) => w.phones.map((phone, i) => ({ phone, i, w, wi, long: false })))
      .filter((f, i, all) => { const twin = all[i + 1]?.phone === f.phone && !/\d$/.test(f.phone); if (twin) all[i + 1]!.long = true; return !twin })
    const lastVowel = flat.reduce((m, f, i) => (/\d$/.test(f.phone) ? i : m), 0)
    flat.forEach((f, k) => {
      const base = f.phone.replace(/\d$/, ''), mark = Number(/\d$/.exec(f.phone)?.[0] ?? 0)
      const before = flat[k - 1], after = flat[k + 1]
      const late = k >= lastVowel ? { fall: 1.4, rise: 1.4, comma: 1.3, link: 1.15 }[phrase.end] : 1
      const bare = (x: typeof f | undefined): string => x?.phone.replace(/\d$/, '') ?? ''
      const vowelAfter = after !== undefined && /\d$/.test(after.phone), vowelBefore = before !== undefined && /\d$/.test(before.phone)
      if (Object.hasOwn(VOWELS, base)) {
        const light = mark === 0
        const vowel = base === 'AH' && light ? SCHWA : VOWELS[base]!
        const [usual, least] = vowel.ms
        let scale = late
        if (light) scale *= base === 'IY' || base === 'ER' || base === 'OW' ? 0.75 : 0.6
        else if (!f.w.strong) scale *= 0.75
        if (f.w.phones.filter((x) => /\d$/.test(x)).length > 1) scale *= 0.88
        const next = after === undefined ? undefined : CONSONANTS[bare(after)]
        if (next !== undefined && after!.wi === f.wi && !vowelAfter) scale *= next.kind === 'stop' || next.kind === 'fricative' || next.kind === 'affricate' ? (next.voiced ? 1.12 : 0.7) : 0.92
        const ms = Math.max(least * 0.8, least + (usual * scale - least))
        sounds.push({ phone: base, vowel: true, from: vowel.from, to: vowel.to, width: vowel.width, hold: ms / 1000 / speed, release: 0, start: 0, stress: light ? 0 : f.w.strong ? 2 : 1, soft: light ? -3 : f.w.strong ? 0 : -1.5, accent: f.w.strong ? 0.75 + 0.5 * quirk(f.w.text, f.wi) : 0 })
        return
      }
      const c = CONSONANTS[base]!
      const nextMark = vowelAfter ? Number(/\d$/.exec(after!.phone)![0]) : 0
      // A quick tap, as in "water".
      const tap = (base === 'T' || base === 'D') && (vowelBefore || (bare(before) === 'R' && before!.wi === f.wi && after?.wi === f.wi)) && vowelAfter && (after!.wi === f.wi ? nextMark === 0 && f.i > 0 : before!.wi === f.wi)
      const cluster = (after !== undefined && !vowelAfter && after.wi === f.wi) || (before !== undefined && !vowelBefore && before.wi === f.wi)
      let ms = Math.max(c.ms[1], c.ms[0] * (cluster ? 0.8 : 1) * (f.i === 0 ? 1.05 : 0.9)) * (k > lastVowel ? (c.kind === 'nasal' || c.kind === 'glide' ? 1.5 : 1.15) : 1)
      if (f.long) ms *= 1.3
      let release = 0
      if (tap) ms = 28
      else if (c.kind === 'stop') {
        const opens = after !== undefined && (vowelAfter || CONSONANTS[bare(after)]?.kind === 'glide')
        const afterS = bare(before) === 'S' && before!.wi === f.wi
        const place = base === 'P' || base === 'B' ? 0 : base === 'T' || base === 'D' ? 1 : 2
        if (c.voiced) release = [10, 14, 20][place]!
        else if (!opens) release = after === undefined ? 45 : 18
        else release = afterS ? [12, 18, 24][place]! : [48, 58, 65][place]! * (f.i === 0 || nextMark > 0 ? 1 : 0.7)
      } else if (c.kind === 'affricate') {
        release = c.release!
        ms -= 25
      }
      sounds.push({ phone: tap ? 'DX' : base, vowel: false, from: c.at, to: c.at, width: c.width, consonant: c, hold: ms / 1000 / speed, release: release / 1000 / Math.sqrt(speed), start: 0, stress: 0, soft: 0, accent: 0 })
    })
    // The l of "ball" is darker than the l of "lamp".
    for (let i = first; i < sounds.length; i++) if (sounds[i]!.phone === 'L' && !(sounds[i + 1]?.vowel ?? false)) sounds[i] = { ...sounds[i]!, from: [430, 820, 2700], to: [430, 820, 2700] }
    for (let i = first; i < sounds.length; i++) {
      sounds[i]!.start = now
      now += sounds[i]!.hold + sounds[i]!.release
    }
    ends.push({ at: now, end: phrase.end, from: began })
    if (p < phrases.length - 1 && phrase.end !== 'link') {
      const hold = (phrase.end === 'comma' ? 0.2 : 0.4) / speed
      sounds.push({ phone: '', vowel: false, from: [500, 1500, 2500], to: [500, 1500, 2500], width: [100, 100, 150], hold, release: 0, start: now, stress: 0, soft: 0, accent: 0, pause: true })
      now += hold
    }
  })
  return { sounds, ends, seconds: now + 0.12 }
}

/** Where a vowel bends at its border with a consonant. */
const bent = (c: Sounded, v: Three): Three => {
  const { kind, pull, voiced } = c.consonant!
  const first = kind === 'fricative' ? 330 : 260
  const f1 = first + (v[0] - first) * (kind === 'nasal' ? 0.55 : voiced ? 0.4 : 0.5)
  if (pull === undefined) return v
  if (pull[2] === 0) { // k, g and ng close where the vowel already is
    const front = v[1] > 1500
    return [f1, front ? Math.max(2050, v[1] + 100) : v[1] * 1.12 + 120, front ? 2480 : 2250]
  }
  return [f1, pull[0] + (v[1] - pull[0]) * pull[2], pull[1] + (v[2] - pull[1]) * pull[2]]
}
/** Resonances at the border between two sounds. */
const border = (a: Sounded | undefined, b: Sounded | undefined): Three | null => {
  if (a === undefined || b === undefined || a.pause || b.pause) return null
  if (isHard(a) && isOpen(b)) return bent(a, b.from)
  if (isOpen(a) && isHard(b)) return bent(b, a.to)
  if (a.consonant?.kind === 'breath') return b.from
  if (b.consonant?.kind === 'breath') return a.to
  return mix(a.to, b.from, 0.5)
}
const ease = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)))

const STEP = 48 // controls change every millisecond
interface Controls { count: number; pitch: Float64Array; voice: Float64Array; air: Float64Array; f: Float64Array[]; b: Float64Array[]; nose: Float64Array; /** 0 to 1: how hard the voice is pushed. */ effort: Float64Array }

const smooth = (x: Float64Array, reach: number): Float64Array => {
  const out = new Float64Array(x.length)
  let sum = 0
  const at = (i: number) => x[Math.min(x.length - 1, Math.max(0, i))]!
  for (let i = -reach; i <= reach; i++) sum += at(i)
  for (let i = 0; i < x.length; i++) { out[i] = sum / (2 * reach + 1); sum += at(i + reach + 1) - at(i - reach) }
  return out
}

/** How a phoneme itself nudges the pitch, in semitones: closed vowels sit higher, and a blocked throat slows the folds. */
const nudge = (s: Sounded): number => (s.vowel ? (s.from[0] < 350 ? 0.5 : s.from[0] > 600 ? -0.4 : 0) : s.consonant?.voiced && isHard(s) && s.consonant.kind !== 'nasal' ? -1 : 0)

/** Pitch over time in semitones: a slow fall, a hump on every strong word, and a tune at the end. */
const melody = (sounds: Sounded[], ends: End[], count: number): Float64Array => {
  const points: [number, number][] = [], small = new Float64Array(count)
  let opening = 0 // parts of one sentence start lower and lower
  for (const { at, end, from } of ends) {
    const top = 1.8 - opening * 0.7, line = (t: number) => top - (3 * (t - from)) / Math.max(1.2, at - from)
    const own = sounds.filter((s) => s.vowel && s.start >= from && s.start < at)
    const strong = own.filter((s) => s.stress === 2), last = strong.at(-1) ?? own.at(-1)
    points.push([from, line(from) - 0.5])
    strong.forEach((s, i) => {
      if (s === last) return
      const peak = s.start + s.hold * 0.7, size = (i === 0 ? 4.6 : 3.2 * 0.93 ** i) * s.accent
      const next = strong[i + 1]!, room = next.start - s.start - s.hold
      points.push([s.start - 0.03, line(s.start) + (i === 0 ? 0.3 : 0)], [peak, line(peak) + size])
      if (room > 0.12) points.push([s.start + s.hold + Math.min(0.14, room * 0.6), line(peak) - 0.2])
    })
    if (last !== undefined) {
      const { start, hold, accent } = last, done = start + hold, tail = at - done > 0.15
      if (end === 'rise') points.push([start, line(start) - 1.5], [start + hold * 0.45, line(start) - 1.8], [at, 7])
      else {
        points.push([start - 0.03, line(start) + 0.3], [start + hold * 0.35, line(start) + 4 * (accent || 0.8)])
        if (end === 'fall') points.push([tail ? done + 0.04 : done, -3.6], [at, -5])
        else points.push([done, line(done) - 1], [at + 0.001, end === 'comma' ? 1.8 : 0.2])
      }
    } else points.push([at, -3])
    opening = end === 'comma' || end === 'link' ? opening + 1 : 0
  }
  for (const s of sounds) for (let i = Math.round(s.start * 1000); i < Math.min(count, Math.round((s.start + s.hold + s.release) * 1000)); i++) small[i] = nudge(s)
  points.sort((a, b) => a[0] - b[0])
  const out = new Float64Array(count)
  let k = 0
  for (let i = 0; i < count; i++) {
    const t = (i * STEP) / SAMPLE_RATE
    while (k < points.length - 1 && points[k + 1]![0] <= t) k++
    const [a, b] = [points[k]!, points[Math.min(points.length - 1, k + 1)]!]
    out[i] = a[1] + (b[1] - a[1]) * ease((t - a[0]) / Math.max(0.001, b[0] - a[0]))
  }
  const calm = smooth(small, 20)
  return smooth(out, 12).map((v, i) => v + calm[i]!)
}

const controls = (sounds: Sounded[], ends: End[], seconds: number, m: Manner): Controls => {
  const count = Math.ceil((seconds * SAMPLE_RATE) / STEP) + 1
  const lane = (fill = 0) => new Float64Array(count).fill(fill)
  const f = [lane(500), lane(1500), lane(2500)], b = [lane(100), lane(100), lane(150)]
  const voice = lane(), air = lane(), nose = lane(), effort = lane(0.6)
  const each = (from: number, to: number, put: (i: number, t: number) => void): void => {
    for (let i = Math.max(0, Math.round(from * 1000)); i < Math.min(count, Math.round(to * 1000)); i++) put(i, i / 1000)
  }
  sounds.forEach((s, i) => {
    const before = sounds[i - 1], after = sounds[i + 1]
    // The mouth starts moving towards the next sound as soon as a stop opens.
    const opens = isPlain(before) && (isOpen(s) || s.consonant?.kind === 'breath')
    const start = opens ? s.start - before!.release : s.start, end = s.start + s.hold + (isPlain(s) && isOpen(after) ? 0 : s.release)
    let { from, to } = s
    if (s.consonant?.kind === 'breath') from = to = after?.vowel ? after.from : before?.to ?? s.from
    const hard = isHard(s)
    if (hard) { // consonants lean towards the vowels around them
      const near = [before, after].filter((x) => isOpen(x)).map((x) => bent(s, x === before ? x!.to : x!.from))
      if (near.length > 0) from = to = [s.from[0], ...([1, 2] as const).map((k) => s.from[k] * 0.4 + 0.6 * near.reduce((n, x) => n + x[k], 0) / near.length)] as unknown as Three
    }
    const left = border(before, s) ?? from, right = border(s, after) ?? to
    const reach = (other: Sounded | undefined): number => (hard ? 0.025 : other === undefined || other.pause ? 0.01 : isHard(other) ? (other.consonant!.pull?.[2] === 0 ? 0.065 : 0.05) : 0.075) / Math.sqrt(m.speed)
    const length = end - start, squeeze = Math.min(1, length / (reach(before) + reach(after)))
    const tin = reach(before) * squeeze + (opens ? before!.release * 0.4 : 0), tout = reach(after) * squeeze
    const glide = Math.abs(s.from[1] - s.to[1]) > 250
    each(start, end, (j, t) => {
      const x = (t - start) / length
      const base = mix(from, to, glide ? ease((x - 0.3) / 0.6) : x)
      const wl = 1 - ease((t - start) / tin), wr = 1 - ease((end - t) / tout)
      for (const k of [0, 1, 2] as const) {
        f[k]![j] = base[k] + (left[k] - base[k]) * wl + (right[k] - base[k]) * wr * (1 - wl)
        b[k]![j] = s.width[k]
      }
    })
    if (s.pause) return
    // A breath runs out over a phrase, and a sentence dies away.
    const part = ends.find((e) => s.start < e.at) ?? ends.at(-1)!, through = (s.start - part.from) / Math.max(0.8, part.at - part.from)
    const own = fromDb(s.soft - 1.5 * through + (s.consonant?.voice ?? 0))
    each(s.start, s.start + s.hold + s.release, (j, t) => {
      const left = part.end === 'fall' ? Math.min(1, (part.at - t) / 0.18) : 1
      effort[j] = Math.max(0, (0.72 + 0.045 * s.soft + 0.12 * (s.accent || 0) - 0.2 * through) * (0.35 + 0.65 * left))
    })
    if (s.vowel || s.consonant!.kind === 'glide' || s.consonant!.kind === 'nasal' || (s.consonant!.kind === 'fricative' && s.consonant!.voiced)) {
      // After "p", "t" and "k" a glide starts as breath.
      each(s.start, s.start + s.hold, (j) => { voice[j] = own })
      if (s.vowel) each(s.start, s.start + s.hold, (j) => { air[j] = 0.45 * m.breath })
    }
    if (s.consonant?.kind === 'nasal') each(s.start - (before?.vowel ? Math.min(0.1, before.hold * 0.5) : 0), s.start + s.hold, (j, t) => { nose[j] = t < s.start ? 0.7 : 1 })
    if (s.consonant?.kind === 'breath') each(s.start, s.start + s.hold, (j) => { air[j] = 1; voice[j] = before !== undefined && isOpen(before) ? 0.15 : 0 })
    if (isStop(s) || s.phone === 'DX') {
      if (s.phone === 'DX') each(s.start, s.start + s.hold, (j) => { voice[j] = 0.35 })
      else if (s.consonant!.voiced) each(s.start, s.start + s.hold, (j, t) => { voice[j] = 0.16 * (1 - 0.6 * ((t - s.start) / s.hold)) })
      if (s.consonant!.kind === 'stop' && !s.consonant!.voiced) each(s.start + s.hold + 0.004, s.start + s.hold + s.release, (j, t) => { air[j] = (after === undefined || after.pause || !isOpen(after) ? 0.35 : 1.1) * (1 - 0.35 * ((t - s.start - s.hold) / s.release)); for (const k of [0, 1, 2]) b[k]![j] = [260, 130, 200][k]! })
      if (s.phone === 'JH') each(s.start + s.hold, s.start + s.hold + s.release, (j) => { voice[j] = 0.25 })
      if (s.consonant!.kind === 'stop' && s.consonant!.voiced) each(s.start + s.hold, s.start + s.hold + s.release, (j) => { voice[j] = isOpen(after) ? 0.6 : 0.1 })
    }
  })
  // Voices start and stop softly.
  for (const { at, from } of ends) {
    each(from, from + 0.02, (j, t) => { voice[j]! *= ease((t - from) / 0.02) })
    each(at - 0.11, at, (j, t) => { voice[j]! *= 0.04 + 0.96 * ease((at - t) / 0.11) })
  }
  // Vowels next to m, n and ng pass a little through the nose.
  const nasal = smooth(nose, 20)
  const semis = melody(sounds, ends, count)
  const pitch = Float64Array.from(semis, (s) => m.pitch * 2 ** ((s * m.expression * 3) / 12))
  return { count, pitch, voice: smooth(voice, 5), air: smooth(air, 4), f: f.map((x) => smooth(x, 4)), b: b.map((x) => smooth(x, 5)), nose: nasal, effort: smooth(effort, 25) }
}

/** Turns pitch over time into the raw buzz a mouth can shape. */
export type Source = (pitch: (sample: number) => number, length: number, seed: number, effort?: (sample: number) => number) => Float32Array

/**
 * Puffs of air through the vocal folds. No two puffs are quite the same length or strength, a harder push is brighter,
 * a weak one is breathy and uneven, and the breath comes in puffs too: a steady hiss would sound like a second person.
 */
export const glottal = (breath: number): Source => (pitch, length, seed, effort = () => 0.6) => {
  const out = new Float32Array(length), random = rng(seed), air = rng(subSeed(seed, 7))
  const cut = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / SAMPLE_RATE)
  let phase = 0, low = 0, waver = 0, wander = 0, uneven = 1, strength = 1, open = 0.6, dull = cut(5000), hush = 0.03, a1 = 0, was = 0
  for (let i = 0; i < length; i++) {
    if (i % 2400 === 0) wander = (random() - 0.5) * 0.03
    waver += (wander - waver) * 0.0006
    const step = (pitch(i) * (1 + waver) * uneven) / SAMPLE_RATE
    phase += step
    if (phase >= 1) {
      phase -= 1
      const push = effort(i), weak = Math.max(0, 0.45 - push) / 0.45
      uneven = 1 + (random() - 0.5) * (0.012 + 0.07 * weak)
      strength = 1 + (random() - 0.5) * (0.07 + 0.25 * weak)
      open = Math.min(0.9, 0.62 + 0.25 * breath - 0.14 * (push - 0.5))
      dull = cut((5600 - 3800 * breath) * (0.5 + 0.7 * push))
      hush = 0.02 + 0.35 * breath + 0.05 * weak
    }
    const x = phase / open
    let v = x < 1 ? 2 * x - 3 * x * x : 0
    // Round the corner where the folds snap shut, so that it does not ring back as wrong notes.
    const past = (phase - open) / step
    if (past >= -1 && past < 0) v += 0.5 * (1 + past) ** 2
    else if (past >= 0 && past < 1) v -= 0.5 * (1 - past) ** 2
    low += (v * strength - low) * dull
    const n = air() * 2 - 1
    a1 += (n - a1) * 0.4
    const gust = a1 - was
    was += (a1 - was) * 0.08
    out[i] = low + gust * hush * (x < 1 ? 0.3 + Math.sin(Math.PI * x) : 0.3)
  }
  return out
}

/** The fixed upper resonances, in Hz with widths. Without them a voice sounds muffled. */
const UPPER = [[3400, 220], [4100, 260], [5000, 400], [6000, 550], [7000, 700], [8000, 900], [9000, 1100]] as const

/** Noise shaped into bands, set to a loudness. */
const hiss = (out: Float32Array, at: number, seconds: number, rise: number, fall: number, level: number, bands: readonly (readonly [number, number, number])[], seed: number, buzz?: (i: number) => number): void => {
  const n = samples(seconds), random = rng(seed), start = samples(at)
  const fs = bands.map(([, q]) => filter(q)), raw = new Float32Array(n)
  let energy = 0
  for (let i = -400; i < n; i++) {
    const x = random() * 2 - 1
    let v = 0
    bands.forEach(([hz, , share], k) => { v += fs[k]!(x, hz).band * share })
    if (i >= 0) { raw[i] = v; energy += v * v }
  }
  const gain = level / Math.sqrt(energy / n + 1e-12)
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SAMPLE_RATE
    if (start + i >= 0) out[start + i]! += raw[i]! * gain * ease(t / rise) * ease((seconds - t) / fall) * (buzz ? 0.55 + 0.9 * buzz(start + i) : 1)
  }
}

export interface Plan { sounds: Sounded[]; ends: End[]; seconds: number }
export const plan = (phrases: readonly Phrase[], speed: number): Plan => timing(phrases, speed)

/** Speak. The source goes in raw; the mouth, the hisses and the timing make it words. */
export const speak = ({ sounds, ends, seconds }: Plan, m: Manner, source: Source, seed: number): Stereo => {
  const c = controls(sounds, ends, seconds, m), length = samples(seconds)
  const raw = source((i) => c.pitch[Math.min(c.count - 1, Math.floor(i / STEP))]!, length, subSeed(seed, 1), (i) => c.effort[Math.min(c.count - 1, Math.floor(i / STEP))]!)
  let power = 0
  for (const v of raw) power += v * v
  const even = 0.35 / Math.sqrt(power / length + 1e-12)
  const random = rng(subSeed(seed, 2)), out = new Float32Array(length)
  const size = 1 / m.tract
  const upper = UPPER.map(([hz, width]) => [hz * size, width * size] as const).filter(([hz]) => hz < 20000)
  // Two-pole resonators in a row. The last slot is the nose: a resonance and a dip that cancel unless it is open.
  const poles = 3 + upper.length + 1
  const A = new Float64Array(poles), B = new Float64Array(poles), C = new Float64Array(poles), y1 = new Float64Array(poles), y2 = new Float64Array(poles)
  const tune = (k: number, hz: number, width: number): void => {
    const r = Math.exp((-Math.PI * width) / SAMPLE_RATE)
    C[k] = -r * r
    B[k] = 2 * r * Math.cos((2 * Math.PI * hz) / SAMPLE_RATE)
    A[k] = 1 - B[k]! - C[k]!
  }
  upper.forEach(([hz, width], k) => tune(3 + k, hz, width))
  tune(poles - 1, 270 * size, 100)
  let za = 1, zb = 0, zc = 0, x1 = 0, x2 = 0, airLow = 0
  for (let i = 0; i < length; i++) {
    const j = Math.min(c.count - 1, Math.floor(i / STEP))
    if (i % STEP === 0) {
      for (const k of [0, 1, 2]) tune(k, c.f[k]![j]! * size, c.b[k]![j]! * size * (k === 0 ? 1 + c.nose[j]! * 0.6 : 1))
      const hz = (270 + 190 * c.nose[j]!) * size, r = Math.exp((-Math.PI * 100) / SAMPLE_RATE)
      const cc = -r * r, bb = 2 * r * Math.cos((2 * Math.PI * hz) / SAMPLE_RATE), aa = 1 - bb - cc
      za = 1 / aa; zb = -bb / aa; zc = -cc / aa
    }
    const noise = random() * 2 - 1
    airLow += (noise - airLow) * 0.35
    let x = raw[i]! * even * c.voice[j]! + airLow * 0.22 * c.air[j]!
    const dip = za * x + zb * x1 + zc * x2
    x2 = x1; x1 = x
    x = dip
    for (let k = poles - 1; k >= 0; k--) {
      const y = A[k]! * x + B[k]! * y1[k]! + C[k]! * y2[k]!
      y2[k] = y1[k]!
      y1[k] = y
      x = y
    }
    out[i] = x
  }
  // Loudness of the vowels, to set the hisses against.
  let vowel = 0, n = 0
  for (const s of sounds) if (s.vowel && s.stress > 0) for (let i = samples(s.start); i < samples(s.start + s.hold); i++) { vowel += out[i]! ** 2; n++ }
  const loud = n > 0 ? Math.sqrt(vowel / n) : 0.1
  // Air through a buzzing throat comes in puffs.
  const wave = new Float32Array(length)
  for (let i = 0, phase = 0; i < length; i++) { phase += c.pitch[Math.min(c.count - 1, Math.floor(i / STEP))]! / SAMPLE_RATE; wave[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase) }
  const pulse = (i: number): number => wave[Math.min(length - 1, Math.max(0, i))]!
  sounds.forEach((s, i) => {
    const noise = s.consonant?.noise
    if (noise === undefined || s.phone === 'DX') return
    const after = sounds[i + 1], before = sounds[i - 1], own = subSeed(seed, 100 + i)
    let [db, bands] = noise
    if (s.phone === 'K' || s.phone === 'G') {
      const near = isOpen(after) ? after!.from[1] : isOpen(before) ? before!.to[1] : 1700
      bands = [[Math.min(2600, Math.max(1100, near * 1.12 + 120)), 3, 1], [4800, 1.2, 0.25]]
    }
    if ((s.phone === 'T' || s.phone === 'D') && after?.phone === 'R') bands = [[2500, 2, 1], [4000, 1.5, 0.6]]
    bands = bands.map(([hz, q, share]) => [hz * size ** 0.6, q, share] as const)
    const level = loud * fromDb(db)
    if (s.consonant!.kind === 'stop') {
      const open = isOpen(after)
      hiss(out, s.start + s.hold, Math.min(s.release + 0.006, s.phone === 'P' || s.phone === 'B' ? 0.012 : s.phone === 'T' || s.phone === 'D' ? 0.022 : 0.028), 0.001, 0.012, level * (open ? 1 : 0.5), bands, own)
    } else if (s.consonant!.kind === 'affricate') {
      hiss(out, s.start + s.hold, 0.014, 0.0005, 0.01, level * 1.6, [[3800, 1.2, 1]], own + 1)
      hiss(out, s.start + s.hold, s.release, 0.002, 0.03, level, bands, own)
    } else { // The last hiss of a phrase dies away. Cut short, it is heard as a t.
      const last = after === undefined || after.pause
      const lap = 0.012, melt = Math.min(0.045, s.hold * 0.25 + lap)
      hiss(out, s.start - lap, s.hold + (last ? 0.05 : lap * 2), melt, last ? 0.1 : melt, level, bands, own, s.consonant!.voiced ? pulse : undefined)
    }
  })
  const st = silence(length)
  st.left.set(out)
  st.right.set(out)
  return st
}
