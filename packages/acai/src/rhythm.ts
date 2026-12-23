import { rng } from './audio'

/** Gaps between presses, in seconds. They average exactly the requested speed. */
export const gapsFor = (typed: string, wpm: number, rhythm: number, seed: number): number[] => {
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
