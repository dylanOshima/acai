import { rng, SAMPLE_RATE, subSeed, type Stereo } from '../audio'
import { namespace, num, recipe } from '../options'
import { between, hit, paint, RATTLE_BANDS, rattle, ring, skin } from '../shape'

// Shapes and defaults come from measured CC0 recordings: see tests/real-profiles.json.

/** A cymbal: dozens of unrelated high tones over noise. */
const cymbal = (out: Stereo, { seed, pitch, t60, levels, tones, attack = 0 }: { seed: number; pitch: number; t60: number; levels: readonly number[]; tones: number; attack?: number }): void => {
  const random = rng(seed), layout = rng(7) // the same cymbal every time; only its phases change
  rattle(out, 0, { seed: subSeed(seed, 1), levels, t60, pitch })
  ring(out, 0, Array.from({ length: tones }, () => {
    const freq = between(2600, 15000, layout()) * pitch
    return { freq, amp: (0.2 + layout()) * 0.05, t60: t60 * (0.5 + 0.7 * layout()), pan: (layout() * 2 - 1) * 0.5, phase: random() }
  }))
  if (attack > 0) for (let i = 0; i < Math.min(out.left.length, attack * SAMPLE_RATE * 6); i++) {
    const g = 1 - 0.8 * Math.exp(-i / (attack * SAMPLE_RATE))
    out.left[i]! *= g
    out.right[i]! *= g
  }
}
const tilt = (levels: readonly number[], brightness: number): number[] => levels.map((db, i) => db + (brightness - 0.5) * 3 * (i - 5))

const BRIGHT = num(0.5, 0, 1, 'Dull to bright')

export const drums = namespace('drums', {
  /** Bass drum. */
  kick: recipe('drums.kick', 'Bass drum', {
    punch: num(0.5, 0, 1, 'Soft and round to a hard, clicking hit'),
    pitch: num(52, 30, 120, 'Note it settles on; 55 is A1', 'Hz'),
    length: num(0.4, 0.1, 2, 'Time to fade away; long gives a boom', 'seconds'),
    grit: num(0.15, 0, 1, 'Clean to distorted'),
  }, (o) => ({
    duration: o.length * 1.15, room: 0.05, trim: 1,
    render: ({ seed }) => paint(o.length * 1.15, (out) => {
      const v = 1 + (rng(seed)() - 0.5) * 0.02
      skin(out, 0, { freq: o.pitch, drop: [[between(1.5, 7, o.punch) * v, 0.007], [between(0.6, 1.9, o.punch), 0.04]], t60: o.length, bend: 1.6, gain: 0.8, drive: o.grit, attack: 0.006 })
      hit(out, 0, { seed: subSeed(seed, 1), freq: 5000, q: 0.5, t60: 0.03, gain: between(0.03, 1, o.punch) })
    }, 0.02),
  })),

  /** Snare drum. */
  snare: recipe('drums.snare', 'Snare drum', {
    snap: num(0.5, 0, 1, 'Mostly drum to mostly rattling wires'),
    brightness: BRIGHT,
    pitch: num(185, 100, 400, 'Note of the drum', 'Hz'),
    length: num(0.36, 0.1, 1.5, 'Time to fade away', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.2, room: 0.6, trim: 0,
    render: ({ seed }) => paint(o.length * 1.2, (out) => {
      const random = rng(seed), v = 1 + (random() - 0.5) * 0.015
      skin(out, 0, { freq: o.pitch * v, drop: [[0.5, 0.006], [0.1, 0.03]], t60: o.length * 0.8, gain: 0.55 })
      skin(out, 0, { freq: o.pitch * 1.78 * v, drop: [[0.3, 0.006]], t60: o.length * 0.8, gain: 0.25 })
      const wires = between(0.3, 3.4, o.snap) * (0.9 + 0.2 * random())
      rattle(out, 0, { seed: subSeed(seed, 1), levels: tilt([-29, -21, -11, -7, -3, -1, 0, -3], o.brightness), t60: o.length, gain: 0.5 * wires })
      hit(out, 0, { seed: subSeed(seed, 2), freq: between(1800, 6000, o.brightness), t60: 0.015, gain: 0.35 })
    }, 0.02),
  })),

  /** Hand clap: several people, not quite together. */
  clap: recipe('drums.clap', 'Hand clap', {
    brightness: BRIGHT,
    spread: num(0.5, 0, 1, 'One tight clap to a loose crowd'),
    length: num(0.2, 0.05, 1.5, 'Time to fade away', 'seconds'),
  }, (o) => {
    const duration = 0.05 + o.length * 1.2
    return {
      duration, room: 0.7, trim: -1,
      render: ({ seed }) => paint(duration, (out) => {
        const random = rng(seed), freq = between(800, 1900, o.brightness), step = between(0.004, 0.014, o.spread)
        for (let i = 0; i < 4; i++) {
          const last = i === 3, at = i * step * (0.9 + 0.2 * random())
          hit(out, at, { seed: subSeed(seed, i), freq, q: 1.6, t60: last ? o.length : 0.02, gain: last ? 0.8 : 0.9 })
          hit(out, at, { seed: subSeed(seed, i + 10), freq: freq * 3.2, q: 0.8, t60: last ? o.length * 0.5 : 0.012, gain: 0.35 * between(0.5, 2, o.brightness) })
        }
      }, 0.02),
    }
  }),

  /** Closed hi-hat. */
  hat: recipe('drums.hat', 'Closed hi-hat', {
    brightness: BRIGHT,
    length: num(0.18, 0.03, 0.6, 'Tight tick to half open', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.1, room: 0.15, trim: -10, chokes: 'hat',
    render: ({ seed }) => paint(o.length * 1.1, (out) =>
      cymbal(out, { seed, pitch: 1, t60: o.length, levels: tilt([-32, -24, -20, -20, -15, -9, -4, 0], o.brightness), tones: 24 }), 0.005),
  })),

  /** Open hi-hat. The next hat of either kind stops it. */
  openHat: recipe('drums.openHat', 'Open hi-hat; the next hat stops it', {
    brightness: BRIGHT,
    length: num(0.9, 0.1, 3, 'Time to fade away', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.1, room: 0.2, trim: -9, chokes: 'hat',
    render: ({ seed }) => paint(o.length * 1.1, (out) =>
      cymbal(out, { seed, pitch: 0.95, t60: o.length, levels: tilt([-34, -28, -22, -20, -14, -8, -3, 0], o.brightness), tones: 36, attack: 0.006 }), 0.03),
  })),

  /** Crash cymbal, for the start of a section. */
  crash: recipe('drums.crash', 'Crash cymbal, for the start of a section', {
    brightness: BRIGHT,
    length: num(3.6, 0.4, 8, 'Time to fade away', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.1, room: 0.4, trim: -6,
    render: ({ seed }) => paint(o.length * 1.1, (out) => {
      ring(out, 0, [190, 415, 590, 940].map((freq, i) => ({ freq, amp: 0.09, t60: o.length * 0.9, pan: (i % 2) * 0.4 - 0.2 })))
      cymbal(out, { seed, pitch: 0.8, t60: o.length, levels: tilt([-24, -17, -10, -8, -7, -3, 0, -2], o.brightness), tones: 60, attack: 0.03 })
    }, 0.1),
  })),

  /** Tom, for fills. */
  tom: recipe('drums.tom', 'Tom, for fills', {
    pitch: num(98, 50, 300, 'Note it settles on', 'Hz'),
    brightness: BRIGHT,
    length: num(0.8, 0.1, 2, 'Time to fade away', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.15, room: 0.4, trim: 0,
    render: ({ seed }) => paint(o.length * 1.15, (out) => {
      const v = 1 + (rng(seed)() - 0.5) * 0.015
      skin(out, 0, { freq: o.pitch * v, drop: [[0.6, 0.006], [0.15, 0.1]], t60: o.length, gain: 0.7 })
      skin(out, 0, { freq: o.pitch * 1.6 * v, drop: [[0.3, 0.02]], t60: o.length * 0.6, gain: 0.2 })
      rattle(out, 0, { seed: subSeed(seed, 1), levels: tilt([-20, -17, -14, -12, -11, -11, -14, -20], o.brightness), t60: o.length * 0.7, gain: 0.5 })
    }, 0.03),
  })),

  /** Shaker. */
  shaker: recipe('drums.shaker', 'Shaker', {
    brightness: BRIGHT,
    length: num(0.09, 0.03, 0.4, 'Length of one shake', 'seconds'),
  }, (o) => ({
    duration: o.length * 1.6, room: 0.25, trim: -12,
    render: ({ seed }) => paint(o.length * 1.6, (out) => {
      hit(out, 0, { seed, freq: between(4500, 10000, o.brightness), q: 1.1, attack: o.length * 0.3, t60: o.length, gain: 0.6 })
      hit(out, 0, { seed: subSeed(seed, 1), freq: RATTLE_BANDS[7], mode: 'high', attack: o.length * 0.35, t60: o.length * 0.8, gain: 0.2 })
    }, 0.01),
  })),
})
