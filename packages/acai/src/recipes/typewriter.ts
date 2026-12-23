import { mixInto, rng, samples, silence, subSeed, type Stereo } from '../audio'
import { choice, namespace, num, recipe, text } from '../options'
import { gapsFor } from '../rhythm'
import { between, hit, paint, rattle, ring, thump } from '../shape'
import { strikeBell } from './bell'

type Model = 'manual' | 'electric'

/** Spectra are in dB for bands centred on 90, 180, 360, 720, 1450, 2900, 5800 and 11000 Hz. */
interface Machine {
  /** Linkage moving before the strike. */
  lead: number
  strike: { levels: readonly number[]; t60: number }
  /** Roller, frame and table. */
  body: { levels: readonly number[]; t60: number }
  thump: { freq: number; gain: number; attack: number; t60: number }
  tones: readonly number[]
  toneT60: number
  toneGain: number
  /** Type bar falling back: when, and how loud. */
  back: number
  backGain: number
}

const MACHINES: Record<Model, Machine> = {
  // By mechanism, not measured: a heavy steel bar thrown against a rubber roller in an iron frame.
  manual: {
    lead: 0.012,
    strike: { levels: [-24, -10, -4, -3, -1, 0, 0, -5], t60: 0.05 },
    body: { levels: [-24, -10, -9, -11, -13, -14, -16, -22], t60: 0.16 },
    thump: { freq: 104, gain: 0.42, attack: 0.004, t60: 0.2 },
    tones: [1870, 2740, 3930, 5610], toneT60: 0.13, toneGain: 0.07, back: 0.062, backGain: 0.17,
  },
  // Shaped to match a measured Smith-Corona Prestige Auto 12; see tests/real-profiles.json.
  electric: {
    lead: 0,
    strike: { levels: [-36, -28, -21, -15, -8, -3, 3, -1], t60: 0.03 },
    body: { levels: [-44, -36, -32, -31, -28, -28, -30, -34], t60: 0.15 },
    thump: { freq: 110, gain: 0.01, attack: 0.002, t60: 0.05 },
    tones: [3120, 4850], toneT60: 0.03, toneGain: 0.03, back: 0.04, backGain: 0.09,
  },
}

const KEY_SECONDS = 0.35
interface Feel { model: Model; weight: number; force: number }

const strikeKey = (key: string, feel: Feel, seed: number): Stereo => {
  const random = rng(seed)
  const vary = (amount: number) => 1 + (random() * 2 - 1) * amount
  const next = () => Math.floor(random() * 2 ** 32)
  const m = MACHINES[feel.model]
  const space = key === ' ' // moves the carriage without printing
  const pitch = (1 + (rng(key.codePointAt(0)!)() * 2 - 1) * 0.05) * vary(0.02)
  const strength = between(0.6, 1.5, feel.force) * vary(0.12)
  const heavier = (feel.weight - 0.5) * 20
  const shaped = (levels: readonly number[]) => levels.map((db, i) => db + (i < 4 ? heavier * [1, 0.8, 0.5, 0.2][i]! : 0) - (space && i > 3 ? (i - 3) * 0.8 : 0) + (random() - 0.5) * 3)

  return paint(KEY_SECONDS, (out) => {
    const land = (at: number, gain: number, up: number) => {
      rattle(out, at, { seed: next(), levels: shaped(m.strike.levels), t60: m.strike.t60 * vary(0.1), gain, pitch: pitch * up })
      rattle(out, at, { seed: next(), levels: shaped(m.body.levels), t60: m.body.t60 * vary(0.1), gain, pitch: up })
      ring(out, at, m.tones.map((freq) => ({ freq: freq * vary(0.004) * up, amp: m.toneGain * vary(0.4), t60: m.toneT60 })), gain * (space ? 0.4 : 1))
    }
    if (m.lead > 0) rattle(out, 0, { seed: next(), levels: [-50, -40, -34, -28, -24, -20, -20, -26], t60: 0.04, gain: strength })
    land(m.lead, strength, 1)
    thump(out, m.lead, { ...m.thump, gain: m.thump.gain * strength * 10 ** (heavier / 20) })
    land(m.lead + m.back * vary(0.1), strength * m.backGain * vary(0.2), 1.2)
  })
}

const RETURN_SECONDS = 1.45
/** From the bell until the next key can be struck. */
const RETURN_GAP = 1.15

/** Bell, then the lever pulls the carriage back over its ratchet until it hits the stop. */
const carriageReturn = (feel: Feel, seed: number): Stereo => {
  const random = rng(seed)
  const next = () => Math.floor(random() * 2 ** 32)
  return paint(RETURN_SECONDS, (out) => {
    strikeBell(out, 0, 2150, 0.45, 1.1, next(), 0.5)
    const from = 0.3, to = 0.82
    hit(out, from, { seed: next(), freq: 1400, t60: 0.05, gain: 0.35 }) // lever catches
    // The ratchet speeds up, then runs steadily.
    for (let t = from + 0.05, gap = 0.032; t < to; t += gap, gap = Math.max(0.0135, gap * 0.9)) {
      hit(out, t, { seed: next(), freq: 3300 * (0.95 + random() * 0.1), q: 2, t60: 0.012, gain: 0.3 * (0.8 + random() * 0.4) })
      ring(out, t, [{ freq: 2420, amp: 0.05, t60: 0.02 }])
    }
    rattle(out, from + 0.05, { seed: next(), levels: [-40, -34, -30, -28, -30, -32, -36, -44], t60: 0.9, gain: 1 }) // rollers
    const stop = strikeKey('m', { ...feel, weight: Math.min(1, feel.weight + 0.2), force: 0.6 }, next())
    mixInto(out, stop, samples(to), 0.85)
  })
}

const FEEL = {
  model: choice('manual', ['manual', 'electric'], 'Heavy old machine, or light and snappy'),
  weight: num(0.5, 0, 1, 'Light to heavy'),
  force: num(0.5, 0, 1, 'How hard the keys are hit'),
}

export const typewriter = namespace('typewriter', {
  /** One type bar striking the paper. */
  key: recipe('typewriter.key', 'One type bar striking the paper', { key: text('a', 1, 'Which key; a space is a softer thud'), ...FEEL },
    (o) => ({ duration: KEY_SECONDS, render: ({ seed }) => strikeKey(o.key, o, seed) })),

  /** The bell and carriage return at the end of a line. */
  return: recipe('typewriter.return', 'The bell and carriage return at the end of a line', FEEL,
    (o) => ({ duration: RETURN_SECONDS, render: ({ seed }) => carriageReturn(o, seed) })),

  /** Someone typing on a typewriter. New lines ring the bell and return the carriage. */
  typing: recipe('typewriter.typing', 'Typing on a typewriter; new lines ring the bell and return the carriage', {
    text: text('It was a dark night.', 2000, 'What is typed; use \\n for a new line'),
    wpm: num(50, 10, 120, 'Speed', 'words per minute'),
    rhythm: num(0.5, 0, 1, 'Steady machine to uneven human'),
    ...FEEL,
  }, (o) => {
    const keys = [...o.text]
    const step = 12 / o.wpm
    // Every key takes one step; a new line takes the time its carriage needs instead.
    const waits = keys.slice(0, -1).reduce((sum, k) => sum + (k === '\n' ? RETURN_GAP : step), 0)
    // An uneven rhythm can move the last key by part of a step.
    const duration = waits + step * o.rhythm + (keys.at(-1) === '\n' ? RETURN_SECONDS : KEY_SECONDS)
    return {
      duration,
      render: ({ seed }) => {
        const typed = keys.filter((k) => k !== '\n').join('')
        const gaps = [...gapsFor(typed, o.wpm, o.rhythm, subSeed(seed, 0)), step]
        const out = silence(samples(duration))
        let t = 0, n = 0
        keys.forEach((key, i) => {
          const bar = key === '\n' ? carriageReturn(o, subSeed(seed, i + 1)) : strikeKey(key, o, subSeed(seed, i + 1))
          mixInto(out, bar, samples(t))
          t += key === '\n' ? RETURN_GAP : gaps[n++]!
        })
        return out
      },
    }
  }),
})
