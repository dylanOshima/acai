import { subSeed } from '../audio'
import { namespace, num, recipe } from '../options'
import { between, hit, paint, ring } from '../shape'

export const camera = namespace('camera', {
  /** A camera shutter: open, then close. */
  shutter: recipe('camera.shutter', 'A camera shutter: open, then close', {
    gap: num(0.09, 0.05, 0.5, 'Time between opening and closing', 'seconds'),
    brightness: num(0.5, 0, 1, 'Dull to crisp'),
  }, (o) => {
    const duration = o.gap + 0.15
    return {
      duration,
      render: ({ seed }) => paint(duration, (out) => {
        const tone = between(0.65, 1.5, o.brightness)
        const clack = (at: number, up: number, gain: number, n: number) => {
          hit(out, at, { seed: subSeed(seed, n), freq: 2700 * tone * up, t60: 0.028, gain })
          hit(out, at + 0.007, { seed: subSeed(seed, n + 1), freq: 5200 * tone * up, q: 2, t60: 0.012, gain: gain * 0.6 })
          ring(out, at, [{ freq: 480 * up, amp: 0.4, t60: 0.04 }, { freq: 1330 * tone * up, amp: 0.3, t60: 0.025 }, { freq: 3100 * tone * up, amp: 0.15, t60: 0.018 }], gain)
        }
        clack(0, 1, 0.8, 0)
        clack(o.gap, 1.18, 0.9, 2)
      }),
    }
  }),
})
