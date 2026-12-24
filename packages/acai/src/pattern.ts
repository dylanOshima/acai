// Reads note patterns such as '<[a3 b3] c4>'. One cycle is one bar.

/** Something that starts within a cycle. `start` counts from the start of that cycle; `end` may lie beyond it. */
interface Event { word: string; start: number; end: number }
type Node = (cycle: number) => Event[]
interface Part { node: Node; /** Share of the space, set with @. */ weight: number }

const SPECIAL = '[]<>(),*!@~'
const mod = (a: number, b: number): number => ((a % b) + b) % b

/** Parts one after another within a cycle. */
const inTurn = (parts: Part[]): Node => (cycle) => {
  const total = parts.reduce((sum, p) => sum + p.weight, 0)
  let from = 0
  return parts.flatMap(({ node, weight }) => {
    const start = from / total, share = weight / total
    from += weight
    return node(cycle).map((e) => ({ word: e.word, start: start + e.start * share, end: start + e.end * share }))
  })
}
/** One part per cycle. A part with weight 3 lasts three cycles. */
const alternate = (parts: Part[]): Node => (cycle) => {
  const total = parts.reduce((sum, p) => sum + p.weight, 0), round = Math.floor(cycle / total)
  let at = mod(cycle, total)
  for (const { node, weight } of parts) {
    if (at < weight) return stretch(node, weight)(round * weight + at)
    at -= weight
  }
  return []
}
const together = (nodes: Node[]): Node => (nodes.length === 1 ? nodes[0]! : (cycle) => nodes.flatMap((n) => n(cycle)))
const speedUp = (node: Node, times: number): Node => (cycle) =>
  Array.from({ length: times }, (_, i) => node(cycle * times + i).map((e) => ({ word: e.word, start: (i + e.start) / times, end: (i + e.end) / times }))).flat()
const stretch = (node: Node, times: number): Node => (times === 1 ? node : (cycle) => {
  const at = mod(cycle, times)
  return node(Math.floor(cycle / times))
    .map((e) => ({ word: e.word, start: e.start * times - at, end: e.end * times - at }))
    .filter((e) => e.start >= 0 && e.start < 1)
})
/** `hits` spread as evenly as possible over `steps` (Bjorklund's method): deal the leftovers out until they are even. */
const spread = (node: Node, hits: number, steps: number, turn: number): Node => {
  let groups = Array.from({ length: Math.min(hits, steps) }, () => [true])
  let left = Array.from({ length: Math.max(0, steps - hits) }, () => [false])
  while (left.length > 1) {
    const pairs = Math.min(groups.length, left.length)
    const joined = groups.slice(0, pairs).map((g, i) => [...g, ...left[i]!])
    left = groups.length > pairs ? groups.slice(pairs) : left.slice(pairs)
    groups = joined
  }
  const beats = [...groups, ...left].flat()
  return inTurn(beats.map((_, i) => ({ weight: 1, node: beats[(i + turn) % steps] ? node : () => [] })))
}

/** Read a pattern. Throws an Error that explains what is wrong. */
export const readPattern = (text: string): Node => {
  let at = 0
  const skip = () => { while (/\s/.test(text[at] ?? '')) at++ }
  const take = (c: string): boolean => (text[at] === c ? (at++, true) : false)
  const count = (after: string): number => {
    skip()
    const digits = /^\d+/.exec(text.slice(at))?.[0]
    if (digits === undefined || Number(digits) < 1 || Number(digits) > 256) throw new Error(`write a whole number from 1 to 256 after ${after}`)
    at += digits.length
    return Number(digits)
  }
  /** Everything up to a closing bracket, or the end. Commas play lists together. */
  const list = (close: string | undefined, join: (parts: Part[]) => Node): Node => {
    const layers: Part[][] = [[]]
    for (;;) {
      skip()
      const c = text[at]
      if (c === undefined) {
        if (close !== undefined) throw new Error(`a bracket is never closed; add ${close}`)
        break
      }
      if (c === close) { at++; break }
      if (take(',')) { layers.push([]); continue }
      layers.at(-1)!.push(...part())
    }
    return together(layers.filter((l) => l.length > 0).map(join))
  }
  const part = (): Part[] => {
    let node: Node, weight = 1, copies = 1
    if (take('[')) node = list(']', inTurn)
    else if (take('<')) node = list('>', alternate)
    else if (take('~')) node = () => []
    else {
      let word = ''
      // A slash belongs to the word before a letter, as in C/E, and means "slower" before a number.
      while (at < text.length && !/\s/.test(text[at]!) && !SPECIAL.includes(text[at]!) && !(text[at] === '/' && /\d/.test(text[at + 1] ?? ''))) word += text[at++]
      if (word === '') throw new Error(`"${text[at]}" is out of place`)
      node = () => [{ word, start: 0, end: 1 }]
    }
    for (;;) {
      if (take('*')) node = speedUp(node, count('*'))
      else if (take('/')) node = stretch(node, count('/'))
      else if (take('@')) weight = count('@')
      else if (take('!')) copies = count('!')
      else if (take('(')) {
        const hits = count('(')
        skip()
        if (!take(',')) throw new Error('write how many hits and steps, such as c4(3,8)')
        const steps = count(',')
        skip()
        const turn = take(',') ? count(',') : 0
        skip()
        if (!take(')')) throw new Error('a bracket is never closed; add )')
        node = spread(node, hits, steps, turn)
      } else break
    }
    return Array.from({ length: copies }, () => ({ node, weight }))
  }
  return list(undefined, inTurn)
}

/** Every event of a pattern over a number of bars, in bars from its start. */
export const playPattern = (text: string, bars: number): Event[] => {
  const node = readPattern(text)
  return Array.from({ length: Math.ceil(bars) }, (_, bar) => node(bar).map((e) => ({ word: e.word, start: bar + e.start, end: bar + e.end }))).flat()
    .filter((e) => e.start < bars)
}
