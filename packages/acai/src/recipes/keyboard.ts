import { mixInto, rng, samples, subSeed, type Stereo } from '../audio'
import { choice, namespace, num, recipe, text } from '../options'
import { between, hit, paint, ring } from '../shape'

type Switch = 'clicky' | 'thock' | 'laptop'

interface Build { modes: readonly [freq: number, amp: number, t60: number][]; contact: number; contactT60: number; contactGain: number; click: number; release: number }

const SWITCHES: Record<Switch, Build> = {
  // A blue-style switch: a sharp click just before a firm landing.
  clicky: { modes: [[240, 0.5, 0.045], [520, 0.45, 0.04], [1150, 0.4, 0.03], [2350, 0.35, 0.022], [3900, 0.25, 0.016]], contact: 3200, contactT60: 0.018, contactGain: 0.9, click: 0.9, release: 0.2 },
  // A lubricated switch in a heavy case: low and round.
  thock: { modes: [[165, 0.65, 0.065], [330, 0.7, 0.05], [610, 0.55, 0.04], [1250, 0.35, 0.028], [2300, 0.2, 0.018]], contact: 2300, contactT60: 0.018, contactGain: 1.1, click: 0, release: 0.17 },
  // Short travel: light, papery, little body.
  laptop: { modes: [[420, 0.3, 0.025], [1050, 0.35, 0.02], [2100, 0.25, 0.014], [4200, 0.12, 0.01]], contact: 2600, contactT60: 0.014, contactGain: 1, click: 0, release: 0.17 },
}

const ROWS = ['`1234567890-=', 'qwertyuiop[]\\', "asdfghjkl;'\n", 'zxcvbnm,./']
/** Where a key sits, -1 left to 1 right. */
const column = (key: string): number => {
  const c = key.toLowerCase()
  const row = ROWS.find((r) => r.includes(c))
  return row === undefined ? 0 : (row.indexOf(c) / (row.length - 1)) * 2 - 1
}

const KEY_SECONDS = 0.3
const LANDING = 0.005

interface KeyFeel { switch: Switch; force: number; brightness: number; hold: number }

const press = (key: string, feel: KeyFeel, seed: number): Stereo => {
  const random = rng(seed)
  const vary = (amount: number) => 1 + (random() * 2 - 1) * amount
  const build = SWITCHES[feel.switch]
  const wide = key === ' ' ? 0.68 : key === '\n' ? 0.8 : 1
  // Each cap has its own pitch, then every press lands slightly differently.
  const cap = 1 + (rng(key.codePointAt(0)!)() * 2 - 1) * 0.07
  const pitch = wide * cap * vary(0.025)
  const strength = between(0.5, 1.3, feel.force) * vary(0.12)
  const tilt = (freq: number) => (freq / 1000) ** ((feel.brightness - 0.5) * 1.2)

  const strike = (out: Stereo, at: number, gain: number, up: number) => {
    ring(out, at, build.modes.map(([f, a, t]) => ({ freq: f * pitch * up * vary(0.012), amp: a * tilt(f) * vary(0.2), t60: (t / Math.sqrt(wide)) * vary(0.1) })), gain * 0.5)
    hit(out, at, { seed: Math.floor(random() * 2 ** 32), freq: build.contact * pitch * up * between(0.7, 1.5, feel.brightness), t60: build.contactT60, gain: gain * build.contactGain * tilt(build.contact) })
  }

  const out = paint(KEY_SECONDS, (o) => {
    hit(o, 0, { seed: Math.floor(random() * 2 ** 32), freq: 900, mode: 'low', attack: 0.002, t60: 0.01, gain: 0.08 }) // fingertip
    if (build.click > 0) hit(o, LANDING * 0.4, { seed: Math.floor(random() * 2 ** 32), freq: 4300 * vary(0.05), q: 2.5, t60: 0.008, gain: build.click * strength * tilt(4300) })
    strike(o, LANDING, strength, 1)
    if (wide < 1) strike(o, LANDING + 0.009 * vary(0.3), strength * 0.22, 1.9) // stabiliser wire
    strike(o, LANDING + feel.hold * vary(0.2), strength * build.release * vary(0.2), 1.35) // key coming back up
  })
  const placed = { left: new Float32Array(out.left.length), right: new Float32Array(out.left.length) }
  mixInto(placed, out, 0, 1, column(key) * 0.3)
  return placed
}

const FEEL = {
  switch: choice('thock', ['clicky', 'thock', 'laptop'], 'Kind of keyboard'),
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
    (o) => ({ duration: KEY_SECONDS, render: ({ seed }) => press(o.key, { ...o, hold: 0.09 }, seed) })),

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
        const hold = Math.min(0.09, (12 / o.wpm) * 0.5)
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
