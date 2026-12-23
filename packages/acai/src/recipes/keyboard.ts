import { mixInto, rng, samples, subSeed, type Stereo } from '../audio'
import { choice, namespace, num, recipe, text } from '../options'
import { between, paint, rattle, ring, thump } from '../shape'

type Switch = 'clicky' | 'thock' | 'laptop'

/** Spectra are in dB for bands centred on 90, 180, 360, 720, 1450, 2900, 5800 and 11000 Hz. */
interface Build {
  /** The snap of a clicky switch, and how long before the landing it comes. */
  click?: { levels: readonly number[]; t60: number; lead: number }
  /** Cap meets plate. */
  landing: { levels: readonly number[]; t60: number }
  /** Case and desk shaking afterwards. */
  body: { levels: readonly number[]; t60: number }
  thump: { freq: number; gain: number; attack: number; t60: number }
  /** Resonances that make every key on this board sound like the same board. */
  tones: readonly number[]
  release: number
}

// Shaped to match measurements of real keyboards; see tests/real-profiles.json.
const SWITCHES: Record<Switch, Build> = {
  // A blue-style switch: a sharp click, then a firm landing.
  clicky: {
    click: { levels: [-40, -30, -30, -22, -13, -7, 1, 1], t60: 0.03, lead: 0.0105 },
    landing: { levels: [-30, -20, -14, -11, -3, -2, -8, -14], t60: 0.07 },
    body: { levels: [-30, -18, -18, -17, -12, -12, -18, -24], t60: 0.13 },
    thump: { freq: 92, gain: 0.12, attack: 0.008, t60: 0.3 }, tones: [385, 830, 1490, 2650], release: 0.22,
  },
  // A linear switch in a solid case on a desk: round landing, then a deep push from the desk.
  thock: {
    landing: { levels: [-30, -14, -14, -8, -2, -5, -6, -8], t60: 0.05 },
    body: { levels: [-20, -10, -12, -13, -9, -10, -9, -14], t60: 0.2 },
    thump: { freq: 86, gain: 0.4, attack: 0.012, t60: 0.33 }, tones: [212, 415, 760, 1430], release: 0.22,
  },
  // Short travel: a quick mid-range tap with little behind it.
  laptop: {
    landing: { levels: [-30, -18, -12, -8, 0, 1, -6, -13], t60: 0.045 },
    body: { levels: [-24, -14, -15, -17, -17, -19, -28, -36], t60: 0.1 },
    thump: { freq: 88, gain: 0.15, attack: 0.006, t60: 0.15 }, tones: [520, 1240, 2300], release: 0.22,
  },
}

const ROWS = ['`1234567890-=', 'qwertyuiop[]\\', "asdfghjkl;'\n", 'zxcvbnm,./']
/** Where a key sits, -1 left to 1 right. */
const column = (key: string): number => {
  const c = key.toLowerCase()
  const row = ROWS.find((r) => r.includes(c))
  return row === undefined ? 0 : (row.indexOf(c) / (row.length - 1)) * 2 - 1
}

const KEY_SECONDS = 0.45

interface KeyFeel { switch: Switch; force: number; weight: number; brightness: number; hold: number }

const press = (key: string, feel: KeyFeel, seed: number): Stereo => {
  const random = rng(seed)
  const vary = (amount: number) => 1 + (random() * 2 - 1) * amount
  const next = () => Math.floor(random() * 2 ** 32)
  const build = SWITCHES[feel.switch]
  const wide = key === ' ' ? 0.72 : key === '\n' ? 0.84 : 1
  // Each cap has its own pitch, then every press lands slightly differently.
  const pitch = wide * (1 + (rng(key.codePointAt(0)!)() * 2 - 1) * 0.07) * vary(0.025)
  const strength = between(0.6, 1.5, feel.force) * vary(0.12)
  // Weight moves energy below 400 Hz; brightness tilts everything above 1 kHz.
  const heavier = (feel.weight - 0.5) * 24
  const tilted = (levels: readonly number[]) =>
    levels.map((db, i) => db + (i < 3 ? heavier * [1, 0.8, 0.4][i]! : 0) + (i > 3 ? (i - 3) * (feel.brightness - 0.5) * 7 : 0) + (random() - 0.5) * 3)

  const land = (out: Stereo, at: number, gain: number, up: number) => {
    rattle(out, at, { seed: next(), levels: tilted(build.landing.levels), t60: build.landing.t60 * vary(0.1), gain, pitch: pitch * up })
    rattle(out, at, { seed: next(), levels: tilted(build.body.levels), t60: build.body.t60 * vary(0.1), gain, pitch: pitch * up })
    ring(out, at, build.tones.map((freq, i) => ({ freq: freq * Math.sqrt(pitch) * up * vary(0.006), amp: 0.09 * vary(0.3) / (1 + i * 0.3), t60: build.body.t60 * 0.6 })), gain)
  }

  const lead = build.click?.lead ?? 0
  const out = paint(KEY_SECONDS, (o) => {
    if (build.click !== undefined) rattle(o, 0, { seed: next(), levels: tilted(build.click.levels), t60: build.click.t60, gain: strength })
    land(o, lead, strength, 1)
    if (wide < 1) land(o, lead + 0.009 * vary(0.3), strength * 0.25, 1.9) // stabiliser wire
    thump(o, lead, { ...build.thump, freq: build.thump.freq * Math.sqrt(wide) * vary(0.05), gain: (build.thump.gain / wide) * strength * 10 ** (heavier / 20) })
    land(o, lead + feel.hold * vary(0.2), strength * build.release * vary(0.2), 1.25) // key coming back up
  })
  const placed = { left: new Float32Array(out.left.length), right: new Float32Array(out.left.length) }
  mixInto(placed, out, 0, 1, column(key) * 0.3)
  return placed
}

const FEEL = {
  switch: choice('thock', ['clicky', 'thock', 'laptop'], 'Kind of keyboard'),
  weight: num(0.5, 0, 1, 'Light board to heavy board on a solid desk'),
  force: num(0.5, 0, 1, 'How hard the keys are hit'),
  brightness: num(0.5, 0, 1, 'Dull to sharp'),
}

/** Gaps between presses, in seconds. They average exactly the requested speed. */
const gapsFor = (typed: string, wpm: number, rhythm: number, seed: number): number[] => {
  const random = rng(seed)
  const raw = [...typed].slice(1).map((c, i) => {
    const before = typed[i]!
    const habit = c === before ? 0.9 : /[.,!?;:\n]/.test(before) ? 1.6 : before === ' ' ? 1.15 : 1
    const drift = 1 + ((random() + random() - 1) * 0.45)
    return Math.max(0.65, 1 + (habit * drift - 1) * rhythm * 1.6)
  })
  const mean = raw.reduce((a, b) => a + b, 0) / Math.max(1, raw.length)
  return raw.map((g) => ((g / mean) * 12) / wpm)
}

export const keyboard = namespace('keyboard', {
  /** One key press and release. */
  key: recipe('keyboard.key', 'One key press and release', { key: text('a', 1, 'Which key; a space or newline gives the wider keys'), ...FEEL },
    (o) => ({ duration: KEY_SECONDS, render: ({ seed }) => press(o.key, { ...o, hold: 0.1 }, seed) })),

  /** Someone typing the given text, one press per character. */
  typing: recipe('keyboard.typing', 'Someone typing a text, one press per character', {
    text: text('hello world', 2000, 'What is typed'),
    wpm: num(70, 10, 200, 'Speed', 'words per minute'),
    rhythm: num(0.5, 0, 1, 'Steady machine to uneven human'),
    ...FEEL,
  }, (o) => {
    const keys = [...o.text]
    const total = ((keys.length - 1) * 12) / o.wpm
    return {
      duration: total + KEY_SECONDS,
      render: ({ seed }) => {
        const gaps = gapsFor(keys.join(''), o.wpm, o.rhythm, subSeed(seed, 0))
        const hold = Math.min(0.1, (12 / o.wpm) * 0.5)
        return paint(total + KEY_SECONDS, (out) => {
          let t = 0
          keys.forEach((key, i) => {
            if (i > 0) t += gaps[i - 1]!
            mixInto(out, press(key, { ...o, hold }, subSeed(seed, i + 1)), samples(t))
          })
        })
      },
    }
  }),
})
