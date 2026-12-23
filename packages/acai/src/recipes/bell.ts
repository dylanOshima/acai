import { rng, type Stereo } from '../audio'
import { choice, namespace, num, recipe } from '../options'
import { between, hit, paint, ring } from '../shape'

// A small desk bell: a strong fundamental with inharmonic overtones that die sooner.
const PARTIALS = [[1, 1], [2.01, 0.34], [2.76, 0.42], [4.07, 0.2], [5.42, 0.26], [8.21, 0.12]] as const

export const strikeBell = (out: Stereo, at: number, pitch: number, brightness: number, decay: number, seed: number, gain = 1): void => {
  const random = rng(seed)
  const shine = between(0.25, 2.8, brightness)
  ring(out, at, PARTIALS.map(([ratio, amp], i) => ({
    freq: pitch * ratio,
    amp: i === 0 ? amp : amp * shine ** Math.sqrt(ratio),
    t60: decay / (i === 0 ? 1 : ratio ** 0.7),
    pan: i === 0 ? 0 : (random() * 2 - 1) * 0.5,
  })), gain * 0.4)
  hit(out, at, { seed: Math.floor(random() * 2 ** 32), freq: Math.min(12000, pitch * 4), t60: 0.006, gain: gain * 0.25 * shine })
}

const TONE = {
  pitch: num(1760, 200, 6000, 'Pitch of the bell', 'Hz'),
  brightness: num(0.5, 0, 1, 'Mellow to glassy'),
}
const MOODS = { success: [0, 7], notice: [0, 5, 9], alert: [7, 0], sparkle: [0, 4, 7, 12] } as const

export const bell = namespace('bell', {
  /** One clear bell. */
  ding: recipe('bell.ding', 'One clear bell', { ...TONE, decay: num(1.6, 0.1, 8, 'Time to fade away', 'seconds') },
    (o) => ({ duration: o.decay * 1.1, render: ({ seed }) => paint(o.decay * 1.1, (out) => strikeBell(out, 0, o.pitch, o.brightness, o.decay, seed)) })),

  /** Two to four bells as a notification. */
  chime: recipe('bell.chime', 'Two to four bells as a notification', {
    mood: choice('success', ['success', 'notice', 'alert', 'sparkle'], 'Which little tune'),
    ...TONE,
    pitch: num(1175, 200, 3000, 'Pitch of the lowest bell', 'Hz'),
    decay: num(1.1, 0.1, 8, 'Time for each bell to fade away', 'seconds'),
    spacing: num(0.11, 0.03, 1, 'Time between bells', 'seconds'),
  }, (o) => {
    const notes = MOODS[o.mood]
    const duration = (notes.length - 1) * o.spacing + o.decay * 1.1
    return {
      duration,
      render: ({ seed }) => paint(duration, (out) =>
        notes.forEach((n, i) => strikeBell(out, i * o.spacing, o.pitch * 2 ** (n / 12), o.brightness, o.decay, seed + i, 1))),
    }
  }),
})
