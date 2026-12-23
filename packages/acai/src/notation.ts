import { mini, noteNameToMidi, parseChord, hasOnset, Fraction, TimeSpan } from '../../pattern/src/index'
import { report } from './findings'

/** Bars from the start of the layer. */
export interface Span { start: number; end: number }
export interface Step extends Span { char: 'x' | 'X' | 'o' }

/** Read a step string. Spaces and | are only for the eye. Null after a problem. */
export const readSteps = (where: string, source: unknown, grid: number, holds: boolean): { steps: Step[]; bars: number } | null => {
  const allowed = holds ? 'x, X, o, - to hold, and . for a rest' : 'x for a hit, X for an accent, o for a soft hit and . for a rest'
  if (typeof source !== 'string') {
    report('score/bad-note', `${where}: steps must be text, such as 'x... x... x... x...'.`, `Use ${allowed}.`)
    return null
  }
  const chars = [...source.replace(/[\s|]/g, '')]
  const wrong = chars.find((c) => !(holds ? 'xXo.-' : 'xXo.').includes(c))
  if (wrong !== undefined) {
    report('score/bad-note', `${where}: "${wrong}" is not a step.`, `Use ${allowed}.`)
    return null
  }
  if (chars.length === 0 || chars.length % grid !== 0) {
    report('score/step-length', `${where}: ${chars.length} steps is not a whole number of bars.`, `One bar is ${grid} steps, so write ${Math.max(1, Math.round(chars.length / grid)) * grid}. The grid option changes the steps in a bar.`)
    return null
  }
  const steps: Step[] = []
  chars.forEach((c, i) => {
    if (c === 'x' || c === 'X' || c === 'o') steps.push({ char: c, start: i / grid, end: (i + 1) / grid })
    else if (c === '-' && steps.at(-1)?.end === i / grid) steps.at(-1)!.end = (i + 1) / grid
  })
  if (steps.length === 0) {
    report('score/empty', `${where} has no hits.`, 'Put at least one x in the steps, or remove the layer.')
    return null
  }
  return { steps, bars: chars.length / grid }
}

export interface Played extends Span { notes: number[] }

const query = (where: string, source: unknown, bars: number, read: (word: string) => number[] | undefined, help: string): (Span & { word: string; notes: number[] })[] | null => {
  if (typeof source !== 'string') {
    report('score/bad-note', `${where}: the notes must be text.`, help)
    return null
  }
  // The notation uses / for "slower", so slash chords travel as "C:E".
  const text = source.replace(/([A-Ga-g][^\s<>[\]{}(),*/!@?~|]*)\/([A-Ga-g][#b]?)(?![\w#])/g, '$1:$2')
  let events
  try {
    events = mini(text).query(new TimeSpan(new Fraction(0, 1), new Fraction(Math.ceil(bars), 1)))
  } catch (e) {
    report('score/bad-note', `${where}: ${(e as Error).message}`, help)
    return null
  }
  const out: (Span & { word: string; notes: number[] })[] = []
  const bad = new Set<string>()
  for (const e of events) {
    if (!hasOnset(e) || e.whole!.begin.valueOf() >= bars) continue
    const word = String(e.value).replace(':', '/')
    const notes = typeof e.value === 'number' ? undefined : read(word)
    if (notes === undefined || notes.some((n) => n < 12 || n > 127)) bad.add(word)
    else out.push({ word, notes, start: e.whole!.begin.valueOf(), end: Math.min(bars, e.whole!.end.valueOf()) })
  }
  if (bad.size > 0) {
    report('score/bad-note', `${where}: cannot read ${[...bad].slice(0, 5).map((w) => `"${w}"`).join(', ')}.`, help)
    return null
  }
  if (out.length === 0) {
    report('score/empty', `${where} has no notes.`, 'Write some, or remove the layer.')
    return null
  }
  return out.sort((a, b) => a.start - b.start)
}

/** Single notes in mini-notation, one cycle per bar. */
export const readNotes = (where: string, source: unknown, bars: number): Played[] | null =>
  query(where, source, bars, (w) => { const n = /\d$/.test(w) ? noteNameToMidi(w) : undefined; return n === undefined ? undefined : [n] },
    "Write names with an octave, such as 'a3 c4 e4'; c4 is middle C, sharps are c#4 and flats are bb3.")

const HELP = "Write chord names, such as '<Am7 Fmaj7 C G/B>' for one per bar."
const CENTRE = 62

/** Every way to stack a chord closely between about c3 and c5. */
const voicings = (classes: number[]): number[][] => {
  const out: number[][] = []
  for (let low = 50; low <= 64; low++) {
    if (!classes.includes(low % 12)) continue
    out.push(classes.map((c) => low + ((c - low) % 12 + 12) % 12).sort((a, b) => a - b))
  }
  return out
}

/** Chords in mini-notation. Each is arranged so that its notes move as little as possible from the one before. */
export const readChords = (where: string, source: unknown, bars: number): Played[] | null => {
  const chords = query(where, source, bars, (w) => parseChord(w), HELP)
  if (chords === null) return null
  let before: number[] | null = null
  return chords.map(({ word, notes, start, end }) => {
    const slash = word.includes('/')
    const upper = slash ? notes.slice(1) : notes
    const classes = [...new Set(upper.map((n) => n % 12))]
    const effort = (v: number[]): number => {
      const drift = Math.abs(v.reduce((a, b) => a + b, 0) / v.length - CENTRE)
      if (before === null) return drift
      const reach = (a: number[], b: number[]) => a.reduce((sum, n) => sum + Math.min(...b.map((m) => Math.abs(m - n))), 0) / a.length
      return reach(v, before) + reach(before, v) + drift * 0.3
    }
    const best = voicings(classes).reduce((a, b) => (effort(b) < effort(a) ? b : a))
    before = best
    return { start, end, notes: slash ? [36 + ((notes[0]! - 36) % 12 + 12) % 12, ...best].map((n, i) => (i === 0 && n < 40 ? n + 12 : n)) : best }
  })
}
