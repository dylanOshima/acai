const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
const NAMES = ['c', 'c#', 'd', 'eb', 'e', 'f', 'f#', 'g', 'ab', 'a', 'bb', 'b']

/** 'c4' is 60, middle C. */
export const midiOf = (name: string): number | undefined => {
  const m = /^([a-g])(#{0,2}|b{0,2})(-?\d)$/i.exec(name)
  return m === null ? undefined : 12 * (Number(m[3]) + 1) + LETTERS[m[1]!.toLowerCase()]! + bend(m[2]!)
}
export const nameOf = (midi: number): string => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`
const bend = (marks: string): number => (marks.startsWith('#') ? marks.length : -marks.length)
const classOf = (name: string): number => (LETTERS[name[0]!.toLowerCase()]! + bend(name.slice(1)) + 12) % 12

/** Semitones above the root of each step of a major scale, up to the thirteenth. */
const DEGREE: Record<number, number> = { 2: 2, 4: 5, 5: 7, 6: 9, 9: 14, 11: 17, 13: 21 }

/** The notes of a chord such as Am7, F#dim or C/E, root first, or the slash note first. Undefined when unreadable. */
export const chordOf = (name: string): number[] | undefined => {
  const m = /^([A-Ga-g][#b]?)(.*?)(?:\/([A-Ga-g][#b]?))?$/.exec(name)
  if (m === null) return undefined
  let rest = m[2]!
  const take = (pattern: RegExp): string | undefined => {
    const found = pattern.exec(rest)?.[0]
    if (found !== undefined) rest = rest.slice(found.length)
    return found
  }
  let third: number | null = 4, fifth = 7, seventh: number | null = null, dim = false, major = false
  const more = new Set<number>()

  if (take(/^(ø|m7b5|min7b5|-7b5)7?/) !== undefined) [third, fifth, seventh] = [3, 6, 10]
  else if (take(/^(dim|°|o)/) !== undefined) { [third, fifth] = [3, 6]; dim = true }
  else if (take(/^(aug|\+)/) !== undefined) fifth = 8
  else if (take(/^(maj|Maj|M|Δ|\^)/) !== undefined) major = true
  else if (take(/^(min|mi|m|-)/) !== undefined) {
    third = 3
    if (take(/^(maj|Maj|M|Δ)(?=7|9)/) !== undefined) major = true
  }
  const size = take(/^(6\/?9|69|5|6|7|9|11|13)/)
  if (size === '5') third = null
  else if (size?.startsWith('6')) {
    more.add(9)
    if (size !== '6') more.add(14)
  } else if (size !== undefined) {
    seventh = major ? 11 : dim ? 9 : 10
    if (Number(size) >= 9) more.add(14)
    // The eleventh rubs against a major third, so a thirteenth leaves it out.
    if (size === '11' || (size === '13' && third === 3)) more.add(17)
    if (size === '13') more.add(21)
  }
  while (rest !== '') {
    const sus = take(/^sus[24]?/)
    if (sus !== undefined) { third = sus === 'sus2' ? 2 : 5; continue }
    const added = /^add([#b]?)(2|4|6|9|11|13)/.exec(rest)
    if (added !== null) { more.add(DEGREE[Number(added[2])]! + bend(added[1]!)); rest = rest.slice(added[0].length); continue }
    const changed = /^\(?([#b])(5|9|11|13)\)?/.exec(rest)
    if (changed === null) return undefined
    const step = Number(changed[2])
    if (step === 5) fifth = 7 + bend(changed[1]!)
    else { more.delete(DEGREE[step]!); more.add(DEGREE[step]! + bend(changed[1]!)) }
    rest = rest.slice(changed[0].length)
  }
  const root = 48 + classOf(m[1]!)
  const notes = [0, third, fifth, seventh, ...more].filter((n) => n !== null).sort((a, b) => a - b).map((n) => root + n)
  return m[3] === undefined ? notes : [36 + classOf(m[3]), ...notes]
}
