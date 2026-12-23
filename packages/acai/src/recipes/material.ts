import { rng } from '../audio'
import { choice, namespace, num, recipe } from '../options'
import { between, hit, paint, ring } from '../shape'

/** Overtone ratios, how long the lowest rings, and how much faster high ones die. */
const MATERIALS = {
  metal: { ratios: [1, 1.58, 2.24, 2.92, 3.76, 5.1, 6.9, 9.2], t60: 1.8, loss: 0.45, range: [1400, 180], noise: 0.25 },
  glass: { ratios: [1, 2.32, 4.25, 6.63, 9.38], t60: 0.7, loss: 0.55, range: [3200, 700], noise: 0.3 },
  wood: { ratios: [1, 2.57, 4.86, 7.1], t60: 0.16, loss: 0.9, range: [1100, 160], noise: 0.5 },
  plastic: { ratios: [1, 1.83, 3.1, 4.7], t60: 0.06, loss: 0.7, range: [1500, 260], noise: 0.7 },
} as const

export const material = namespace('material', {
  /** Something hits an object made of a material. */
  strike: recipe('material.strike', 'Something hits an object', {
    material: choice('wood', ['wood', 'metal', 'glass', 'plastic'], 'What is struck'),
    size: num(0.5, 0, 1, 'Small and high to large and low'),
    hardness: num(0.5, 0, 1, 'Soft mallet to hard tip'),
  }, (o) => {
    const m = MATERIALS[o.material]
    const t60 = m.t60 * between(0.6, 1.7, o.size)
    const duration = t60 * 1.1 + 0.03
    return {
      duration,
      render: ({ seed }) => {
        const random = rng(seed)
        const base = between(m.range[0], m.range[1], o.size) * (1 + (random() - 0.5) * 0.02)
        return paint(duration, (out) => {
          ring(out, 0, m.ratios.map((ratio) => ({
            freq: base * ratio * (1 + (random() - 0.5) * 0.01),
            amp: ratio ** -between(2.2, 0.5, o.hardness) * (0.8 + 0.4 * random()),
            t60: t60 / ratio ** m.loss,
            pan: (random() - 0.5) * 0.4,
          })), 0.4)
          hit(out, 0, { seed: Math.floor(random() * 2 ** 32), freq: between(700, 6000, o.hardness), attack: between(0.002, 0.0002, o.hardness), t60: 0.012, gain: m.noise })
        })
      },
    }
  }),
})
