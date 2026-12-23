import { SAMPLE_RATE, subSeed } from '../audio'
import { namespace, num, recipe } from '../options'
import { between, hit, paint, ring } from '../shape'

export const ui = namespace('ui', {
  /** A small, dry button click. */
  click: recipe('ui.click', 'A small, dry button click', {
    brightness: num(0.5, 0, 1, 'Dull to sharp'),
    weight: num(0.3, 0, 1, 'Light tap to solid button'),
  }, (o) => ({
    duration: 0.08,
    render: ({ seed }) => paint(0.08, (out) => {
      const f = between(1300, 3400, o.brightness)
      ring(out, 0, [{ freq: f, amp: 0.5, t60: 0.014 }, { freq: f * 1.71, amp: 0.3, t60: 0.009 }, { freq: 260, amp: 0.9 * o.weight, t60: 0.035 }])
      hit(out, 0, { seed: subSeed(seed, 0), freq: f * 1.5, t60: 0.005, gain: 0.6 })
    }),
  })),

  /** A round bubble pop that slides up. */
  pop: recipe('ui.pop', 'A round bubble pop that slides up', {
    pitch: num(420, 100, 1500, 'Starting pitch', 'Hz'),
    slide: num(0.5, 0, 1, 'How far the pitch rises'),
  }, (o) => ({
    duration: 0.14,
    render: () => paint(0.14, (out) => {
      let phase = 0
      for (let i = 0; i < out.left.length; i++) {
        const t = i / SAMPLE_RATE
        phase += (2 * Math.PI * o.pitch * (1 + (0.3 + 2.4 * o.slide) * Math.min(1, t / 0.07) ** 1.5)) / SAMPLE_RATE
        out.left[i] = out.right[i] = 0.7 * Math.sin(phase) * Math.min(1, t / 0.002) * 10 ** ((-3 * t) / 0.11)
      }
    }),
  })),
})
