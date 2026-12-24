import { rng, SAMPLE_RATE, samples, silence, subSeed, type Stereo } from '../audio'
import { instrument } from '../instrument'
import { namespace, num } from '../options'
import { between, fadeEnds, filter, oscillator, type Wave } from '../shape'
import { strikeBell } from './bell'

const cents = (c: number): number => 2 ** (c / 1200)
const falling = (t: number, t60: number): number => 10 ** ((-3 * t) / t60)

interface Voice { wave: Wave; /** Multiple of the note. */ ratio: number; amp: number; pan?: number }
interface Tone {
  voices: readonly Voice[]
  seconds: number
  seed: number
  freq: number
  /** Loudness at time t. */
  level(t: number): number
  /** Filter frequency at time t. */
  cutoff?(t: number): number
  q?: number
  /** Pitch bend at time t, as a multiple. */
  bend?(t: number): number
  drive?: number
}

/** Oscillators into a low-pass filter: most synth sounds. */
const play = ({ voices, seconds, seed, freq, level, cutoff, q = 0.8, bend, drive = 0 }: Tone): Stereo => {
  const out = silence(samples(seconds)), random = rng(seed)
  const parts = voices.map((v) => ({ osc: oscillator(v.wave, random()), freq: freq * v.ratio, l: v.amp * (1 - (v.pan ?? 0)), r: v.amp * (1 + (v.pan ?? 0)) }))
  const wide = voices.some((v) => v.pan !== undefined)
  const [fl, fr] = [filter(q), filter(q)]
  let hz = 20000, turn = 1, was = 0, now = level(0)
  for (let i = 0; i < out.left.length; i++) {
    const t = i / SAMPLE_RATE
    if (i % 16 === 0) { // slow controls, updated 3000 times a second
      if (cutoff) hz = Math.min(18000, Math.max(30, cutoff(t)))
      if (bend) turn = bend(t)
      was = now
      now = level(t + 16 / SAMPLE_RATE)
    }
    const gain = was + ((now - was) * (i % 16)) / 16
    let l = 0, r = 0
    for (const p of parts) {
      const v = p.osc(p.freq * turn)
      l += v * p.l
      r += v * p.r
    }
    if (cutoff) {
      l = fl(l, hz).low
      r = wide ? fr(r, hz).low : l
    }
    if (drive > 0) {
      l = Math.tanh(l * (1 + 5 * drive)) / (1 + 2 * drive)
      r = Math.tanh(r * (1 + 5 * drive)) / (1 + 2 * drive)
    }
    out.left[i] = l * gain
    out.right[i] = r * gain
  }
  return fadeEnds(out, 0.0005, 0.005)
}
/** Rise, settle to `sustain`, and let go after `held` seconds. */
const envelope = (attack: number, settle: number, sustain: number, held: number, release: number) => (t: number): number => {
  const on = Math.min(1, t / attack) * (sustain + (1 - sustain) * Math.exp(-Math.max(0, t - attack) / settle))
  return t <= held ? on : on * falling(t - held, release)
}
const RELEASED = 1.02

const BRIGHT = num(0.5, 0, 1, 'Dull to bright')

export const synths = namespace('synths', {
  /** Bass. */
  bass: instrument('synths.bass', 'Bass, for notes around a1 to c3', {
    brightness: num(0.4, 0, 1, 'Deep and round to buzzing'),
    punch: num(0.5, 0, 1, 'Even to a strong start on every note'),
    grit: num(0.2, 0, 1, 'Clean to distorted'),
  }, (o) => ({
    release: 0.08, trim: -4, room: 0.05,
    play: ({ freq, seconds, seed }) => play({
      freq, seed, seconds: seconds + 0.08 * RELEASED, drive: o.grit, q: 1 + o.punch,
      voices: [{ wave: 'sine', ratio: 1, amp: 0.4 }, { wave: 'saw', ratio: 1, amp: 0.35 }, { wave: 'saw', ratio: cents(7), amp: 0.25 }],
      cutoff: (t) => freq + between(180, 5000, o.brightness) * (1 + between(0.2, 4, o.punch) * Math.exp(-t / 0.05)),
      level: envelope(0.004, 0.12, between(1, 0.45, o.punch), seconds, 0.08),
    }),
  })),

  /** Short, ringing notes for melodies and arpeggios. */
  pluck: instrument('synths.pluck', 'Short ringing notes, for melodies and arpeggios', {
    brightness: BRIGHT,
    length: num(0.7, 0.1, 4, 'Time to fade away, however short the note', 'seconds'),
  }, (o) => ({
    release: o.length, trim: -5, room: 0.6,
    play: ({ freq, seconds, seed }) => play({
      freq, seed, seconds: Math.min(seconds + o.length, o.length * 1.2), q: 1.2,
      voices: [{ wave: 'saw', ratio: cents(-5), amp: 0.35, pan: -0.5 }, { wave: 'saw', ratio: cents(5), amp: 0.35, pan: 0.5 }, { wave: 'square', ratio: 1, amp: 0.2, pan: 0 }],
      cutoff: (t) => freq * 1.2 + between(700, 9000, o.brightness) * Math.exp(-t / (o.length * 0.14)),
      level: (t) => Math.min(1, t / 0.002) * falling(t, o.length),
    }),
  })),

  /** Slow, wide chords. */
  pad: instrument('synths.pad', 'Slow wide sound, for chords', {
    brightness: num(0.4, 0, 1, 'Dark to bright'),
    attack: num(0.35, 0.005, 5, 'Time to swell in', 'seconds'),
    release: num(0.9, 0.05, 8, 'Time to die away', 'seconds'),
  }, (o) => ({
    release: o.release, trim: -10, room: 0.8,
    play: ({ freq, seconds, seed }) => {
      const drift = rng(subSeed(seed, 1))() * 6.28
      return play({
        freq, seed, seconds: seconds + o.release * RELEASED, q: 0.7,
        voices: [-11, -5, 0, 5, 11].map((c, i) => ({ wave: 'saw' as const, ratio: cents(c), amp: 0.2, pan: [-0.8, 0.5, 0, -0.5, 0.8][i]! })),
        cutoff: (t) => freq + between(500, 11000, o.brightness) * (0.8 + 0.2 * Math.sin(t * 0.9 + drift)) * (0.4 + 0.6 * Math.min(1, t / (o.attack * 2))),
        level: envelope(o.attack, 1, 1, seconds, o.release),
      })
    },
  })),

  /** A wall of sound for the biggest moment. */
  saws: instrument('synths.saws', 'Huge wide wall of sound, for chords and hooks in a drop', {
    brightness: num(0.6, 0, 1, 'Dark to blazing'),
    punch: num(0.5, 0, 1, 'Even to a sharp stab at the start'),
    release: num(0.15, 0.03, 4, 'Time to die away', 'seconds'),
  }, (o) => ({
    release: o.release, trim: -6, room: 0.5,
    play: ({ freq, seconds, seed }) => play({
      freq, seed, seconds: seconds + o.release * RELEASED, q: 0.8, drive: 0.15,
      voices: [-17, -9, -4, 0, 4, 10, 17].map((c, i) => ({ wave: 'saw' as const, ratio: cents(c), amp: [0.07, 0.1, 0.13, 0.24, 0.13, 0.1, 0.07][i]!, pan: [-0.9, 0.6, -0.3, 0, 0.3, -0.6, 0.9][i]! })),
      cutoff: (t) => freq + between(900, 15000, o.brightness) * (between(1, 0.45, o.punch) + 0.9 * o.punch * Math.exp(-t / 0.09)),
      level: envelope(0.003, 0.15, between(1, 0.6, o.punch), seconds, o.release),
    }),
  })),

  /** Electric piano. */
  keys: instrument('synths.keys', 'Electric piano, for chords and melodies', {
    brightness: BRIGHT,
    length: num(2.5, 0.3, 8, 'Time for a held note to fade away', 'seconds'),
  }, (o) => ({
    release: 0.25, trim: -7, room: 0.5,
    play: ({ freq, seconds, seed }) => {
      const out = silence(samples(seconds + 0.25 * RELEASED)), sway = rng(seed)() * 6.28
      const t60 = o.length * (220 / freq) ** 0.35, w = 2 * Math.PI * freq
      const tine = freq * 14 < 15000 ? 14 : 7
      for (let i = 0; i < out.left.length; i++) {
        const t = i / SAMPLE_RATE
        const body = Math.sin(w * t + between(0.5, 4, o.brightness) * falling(t, t60 * 0.5) * Math.sin(w * t))
        const ping = Math.sin(w * t + between(0.1, 1.4, o.brightness) * falling(t, 0.35) * Math.sin(w * tine * t))
        const v = (0.6 * body + 0.4 * ping) * 0.5 * Math.min(1, t / 0.002) * falling(t, t60) * (t > seconds ? falling(t - seconds, 0.25) : 1)
        const lean = 0.25 * Math.sin(2 * Math.PI * 4.5 * t + sway)
        out.left[i] = v * (1 - lean)
        out.right[i] = v * (1 + lean)
      }
      return fadeEnds(out, 0, 0.005)
    },
  })),

  /** Singing melody sound. */
  lead: instrument('synths.lead', 'Singing sound, for one melody at a time', {
    brightness: BRIGHT,
    vibrato: num(0.4, 0, 1, 'How much long notes waver'),
  }, (o) => ({
    release: 0.18, trim: -6, room: 0.5,
    play: ({ freq, seconds, seed }) => play({
      freq, seed, seconds: seconds + 0.18 * RELEASED, q: 1.1,
      voices: [{ wave: 'saw', ratio: cents(-4), amp: 0.3, pan: -0.25 }, { wave: 'saw', ratio: cents(4), amp: 0.3, pan: 0.25 }, { wave: 'square', ratio: 1, amp: 0.2 }],
      cutoff: (t) => freq * 1.5 + between(800, 8000, o.brightness) * (0.6 + 0.4 * Math.exp(-t / 0.15)),
      bend: (t) => cents(o.vibrato * 35 * Math.min(1, Math.max(0, t - 0.2) / 0.4) * Math.sin(2 * Math.PI * 5.4 * t)),
      level: envelope(0.01, 0.2, 0.75, seconds, 0.18),
    }),
  })),

  /** Tuned bell. */
  bell: instrument('synths.bell', 'Tuned bell, for sparse melodies', {
    brightness: BRIGHT,
    length: num(1.8, 0.2, 8, 'Time to fade away', 'seconds'),
  }, (o) => ({
    release: o.length * 1.1, trim: -8, room: 0.7,
    play: ({ freq, seed }) => {
      const out = silence(samples(o.length * 1.1))
      strikeBell(out, 0, freq, o.brightness, o.length, seed)
      return fadeEnds(out)
    },
  })),
})
