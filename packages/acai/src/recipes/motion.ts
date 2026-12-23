import { rng, SAMPLE_RATE, subSeed } from '../audio'
import { choice, namespace, num, recipe } from '../options'
import { between, filter, hit, paint, ring } from '../shape'

/** Smooth hump over 0..1 that peaks at `top`. */
const hump = (t: number, top: number, power: number): number =>
  Math.sin((Math.PI / 2) * (t < top ? t / top : (1 - t) / (1 - top))) ** power

export const motion = namespace('motion', {
  /** Air rushing past, for moves and transitions. */
  whoosh: recipe('motion.whoosh', 'Air rushing past, for moves and transitions', {
    duration: num(0.6, 0.1, 5, 'Length', 'seconds'),
    direction: choice('pass', ['pass', 'in', 'out'], 'Goes by, arrives, or leaves'),
    brightness: num(0.5, 0, 1, 'Heavy to airy'),
    sweep: num(0.6, 0, 1, 'How far it moves from left to right'),
  }, (o) => ({
    duration: o.duration,
    render: ({ seed }) => paint(o.duration, (out) => {
      const top = { pass: 0.5, in: 0.85, out: 0.15 }[o.direction]
      const noise = [rng(subSeed(seed, 0)), rng(subSeed(seed, 1)), rng(subSeed(seed, 2))] as const
      const filters = [filter(1.1), filter(1.1)] as const
      const n = out.left.length
      const high = between(900, 6500, o.brightness)
      for (let i = 0; i < n; i++) {
        const t = i / n
        const freq = between(high * 0.12, high, hump(t, top, 1.2))
        const level = hump(t, top, 2.2)
        const shared = noise[2]() * 2 - 1
        const pan = (t * 2 - 1) * o.sweep * 0.7
        const [l, r] = [0, 1].map((c) => filters[c]!(0.75 * shared + 0.5 * (noise[c]!() * 2 - 1), freq).band * level)
        out.left[i] = l! * (1 - pan)
        out.right[i] = r! * (1 + pan)
      }
    }),
  })),

  /** Tension that builds and stops, before a reveal. */
  riser: recipe('motion.riser', 'Tension that builds and stops, before a reveal', {
    duration: num(2, 0.3, 15, 'Length', 'seconds'),
    pitch: num(110, 40, 440, 'Starting pitch', 'Hz'),
    noise: num(0.5, 0, 1, 'Tone to air'),
  }, (o) => ({
    duration: o.duration,
    render: ({ seed }) => paint(o.duration, (out) => {
      const random = rng(seed)
      const air = filter(1.4)
      const voices = [-1, 0, 1].map((side) => ({ detune: 1 + side * 0.006, pan: side * 0.6, phase: random() * 6.28 }))
      const n = out.left.length
      for (let i = 0; i < n; i++) {
        const t = i / n
        const level = 10 ** ((-34 * (1 - t)) / 20) * Math.min(1, i / 480)
        const wind = air(random() * 2 - 1, between(300, 7000, t)).band * o.noise * 1.6
        let l = wind, r = wind
        for (const v of voices) {
          v.phase += (2 * Math.PI * o.pitch * v.detune * 4 ** t) / SAMPLE_RATE
          let tone = 0
          for (let h = 1; h <= 8; h++) tone += (Math.sin(v.phase * h) / h) * Math.min(1, 0.25 + t * 1.5) ** (h - 1)
          l += tone * (1 - o.noise * 0.8) * 0.2 * (1 - v.pan)
          r += tone * (1 - o.noise * 0.8) * 0.2 * (1 + v.pan)
        }
        out.left[i] = l * level
        out.right[i] = r * level
      }
    }, 0.03),
  })),

  /** A deep hit for a cut or a title. */
  impact: recipe('motion.impact', 'A deep hit for a cut or a title', {
    size: num(0.5, 0, 1, 'Thump to boom'),
    punch: num(0.5, 0, 1, 'How sharp the front is'),
    decay: num(1.4, 0.2, 6, 'Time to fade away', 'seconds'),
  }, (o) => ({
    duration: o.decay * 1.1,
    render: ({ seed }) => paint(o.decay * 1.1, (out) => {
      const floor = between(62, 34, o.size)
      let phase = 0
      for (let i = 0; i < out.left.length; i++) {
        const t = i / SAMPLE_RATE
        phase += (2 * Math.PI * floor * (1 + between(1.5, 5, o.punch) * Math.exp(-t / 0.035))) / SAMPLE_RATE
        const v = Math.tanh(1.6 * Math.sin(phase)) * 10 ** ((-3 * t) / o.decay)
        out.left[i] = out.right[i] = 0.7 * v
      }
      ring(out, 0, [{ freq: floor * 3.1, amp: 0.25, t60: o.decay * 0.35, pan: -0.4 }, { freq: floor * 4.7, amp: 0.15, t60: o.decay * 0.25, pan: 0.4 }])
      hit(out, 0, { seed: subSeed(seed, 0), freq: 420, mode: 'low', attack: 0.002, t60: o.decay * 0.5, gain: 0.5 })
      hit(out, 0, { seed: subSeed(seed, 1), freq: 2600, t60: 0.05, gain: 0.7 * o.punch })
    }),
  })),
})
