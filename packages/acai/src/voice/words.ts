import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { VOWELS, isPhone } from './phones'
import { spell } from './spelling'

let dictionary: Map<string, string> | undefined
const lookUp = (word: string): string[] | undefined => {
  dictionary ??= new Map(gunzipSync(readFileSync(new URL('./cmudict.txt.gz', import.meta.url))).toString('utf8').split('\n').map((l) => {
    const space = l.indexOf(' ')
    return [l.slice(0, space), l.slice(space + 1)]
  }))
  return dictionary.get(word)?.split(' ')
}

const isVowel = (p: string | undefined): boolean => p !== undefined && Object.hasOwn(VOWELS, p.slice(0, 2))
const weaker = (phones: string[]): string[] => phones.map((p) => p.replace('1', '2'))

const plural = (stem: string[]): string[] => {
  const last = stem.at(-1)!
  return [...stem, ...(['S', 'Z', 'SH', 'ZH', 'CH', 'JH'].includes(last) ? ['IH0', 'Z'] : ['P', 'T', 'K', 'F', 'TH'].includes(last) ? ['S'] : ['Z'])]
}
const past = (stem: string[]): string[] => {
  const last = stem.at(-1)!
  return [...stem, ...(last === 'T' || last === 'D' ? ['IH0', 'D'] : ['P', 'K', 'F', 'S', 'SH', 'CH', 'TH'].includes(last) ? ['T'] : ['D'])]
}
const ENDINGS: readonly [RegExp, (stem: string[]) => string[]][] = [
  [/'s$/, plural], [/s$/, plural], [/ed$/, past], [/ing$/, (s) => [...s, 'IH0', 'NG']], [/ings$/, (s) => [...s, 'IH0', 'NG', 'Z']],
  [/er$/, (s) => [...s, 'ER0']], [/ers$/, (s) => [...s, 'ER0', 'Z']], [/ly$/, (s) => [...s, 'L', 'IY0']], [/ness$/, (s) => [...s, 'N', 'AH0', 'S']],
  [/less$/, (s) => [...s, 'L', 'AH0', 'S']], [/ful$/, (s) => [...s, 'F', 'AH0', 'L']], [/able$/, (s) => [...s, 'AH0', 'B', 'AH0', 'L']],
]
const STARTS: Record<string, string[]> = { un: ['AH0', 'N'], re: ['R', 'IY0'], pre: ['P', 'R', 'IY0'], non: ['N', 'AA0', 'N'], dis: ['D', 'IH0', 'S'], over: ['OW1', 'V', 'ER0'], under: ['AH1', 'N', 'D', 'ER0'] }

/** An unlisted word as a known word plus an ending, a beginning, or another known word. */
const assemble = (word: string): string[] | undefined => {
  for (const [ending, add] of ENDINGS) {
    if (!ending.test(word)) continue
    const stem = word.replace(ending, '')
    if (stem.length < 3) continue
    const found = lookUp(stem) ?? lookUp(`${stem}e`) ?? (/(.)\1$/.test(stem) ? lookUp(stem.slice(0, -1)) : undefined) ?? (stem.endsWith('i') ? lookUp(`${stem.slice(0, -1)}y`) : undefined)
    if (found !== undefined) return add(found)
  }
  for (const [start, phones] of Object.entries(STARTS)) {
    const rest = word.startsWith(start) && word.length >= start.length + 3 ? lookUp(word.slice(start.length)) : undefined
    if (rest !== undefined) return [...phones, ...rest]
  }
  for (let i = word.length - 3; i >= 3; i--) {
    const first = lookUp(word.slice(0, i)), second = lookUp(word.slice(i)) ?? (word.endsWith('s') ? (() => { const s = lookUp(word.slice(i, -1)); return s && word.length - i > 3 ? plural(s) : undefined })() : undefined)
    if (first !== undefined && second !== undefined) return [...first, ...weaker(second)]
  }
  return undefined
}

/** How a lower-case word is said. `guessed` when only its spelling could tell. */
export const pronounce = (word: string): { phones: string[]; guessed: boolean } => {
  const known = lookUp(word) ?? lookUp(word.replaceAll("'", '')) ?? assemble(word)
  return known === undefined ? { phones: spell(word.replaceAll("'", '')), guessed: true } : { phones: known, guessed: false }
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
const numberWords = (n: number): string[] => {
  if (n < 20) return [ONES[n]!]
  if (n < 100) return [TENS[Math.floor(n / 10)]!, ...(n % 10 ? [ONES[n % 10]!] : [])]
  const [size, name] = n < 1000 ? [100, 'hundred'] : [1000, 'thousand']
  return [...numberWords(Math.floor(n / size)), name, ...(n % size ? numberWords(n % size) : [])]
}
/** Digits as words. Above 9999 they are read one by one. */
const readNumber = (digits: string): string[] => (Number(digits) > 9999 || /^0\d/.test(digits) ? [...digits].map((d) => ONES[Number(d)]!) : numberWords(Number(digits)))
const ordinal = (words: string[]): string[] => {
  const last = words.at(-1)!
  return [...words.slice(0, -1), ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)]
}

/** Words that are said lightly unless something stresses them. */
const LIGHT = new Set("a an the and or but nor so if of to in on at by for from with as than that is are am was were be been being it its it's he she we you i me him her us them they his my your our their this there do does did has have had can could will would shall should may might must not i'm you're we're they're i'll you'll we'll he's she's that's into onto up out off".split(' '))
/** Shorter forms of the lightest words. */
const REDUCED: Record<string, string> = { and: 'AH0 N D', of: 'AH0 V', to: 'T AH0', for: 'F ER0', from: 'F R AH0 M', at: 'AE0 T', as: 'AH0 Z', than: 'DH AH0 N', can: 'K AH0 N', an: 'AH0 N', a: 'AH0', or: 'ER0', are: 'AA0 R', was: 'W AH0 Z', your: 'Y AO0 R', you: 'Y UW0', her: 'HH ER0' }
const ASKS = new Set('who what when where why which how whose'.split(' '))
const SIGNS: Record<string, string> = { '&': 'and', '+': 'plus', '=': 'equals', '@': 'at', '%': 'percent' }

export interface Word { text: string; phones: string[]; /** Carries the tune of the phrase. */ strong: boolean }
/** `fall` ends a statement, `rise` a yes or no question, `comma` goes on after a pause, `link` goes on without one. */
export interface Phrase { words: Word[]; end: 'fall' | 'rise' | 'comma' | 'link' }
export interface Reading {
  phrases: Phrase[]
  /** Words said from their spelling alone. */
  guessed: { word: string; phones: string }[]
  /** Parts of the text that cannot be said. */
  unread: string[]
}

const JOINTS = new Set('and but or because while when where that which who with without for from in into on at to so if than as by after before under over behind near through until since around between'.split(' '))
/** Long sentences are spoken in parts. Break one where a new part of the thought starts. */
const breathe = (words: Word[]): Word[][] => {
  const heavy = (part: Word[]): number => part.filter((w) => w.strong).length
  for (let i = 4; i <= words.length - 3; i++) {
    const [first, rest] = [words.slice(0, i), words.slice(i)]
    if (JOINTS.has(rest[0]!.text) && !JOINTS.has(first.at(-1)!.text) && first.at(-1)!.strong && heavy(first) >= 2 && heavy(rest) >= 1) return [first, ...breathe(rest)]
  }
  return [words]
}

/** Turn text into phrases of phonemes. */
export const readText = (text: string): Reading => {
  const out: Reading = { phrases: [], guessed: [], unread: [] }
  let words: Word[] = [], sentence: string[] = []
  const close = (mark: string): void => {
    if (words.length > 0) {
      const asks = mark.includes('?') && !sentence.slice(0, 2).some((w) => ASKS.has(w))
      const end = /[.!?\n]/.test(mark) ? (asks ? 'rise' : 'fall') : 'comma'
      if (!words.some((w) => w.strong)) words.at(-1)!.strong = true
      for (const part of breathe(words)) out.phrases.push({ words: part, end: 'link' })
      out.phrases.at(-1)!.end = end
      words = []
    }
    if (/[.!?\n]/.test(mark)) sentence = []
  }
  const add = (word: string): void => {
    const { phones, guessed } = pronounce(word)
    if (guessed && !out.guessed.some((g) => g.word === word)) out.guessed.push({ word, phones: phones.join(' ') })
    sentence.push(word)
    words.push({ text: word, phones, strong: !LIGHT.has(word) })
  }
  const tokens = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”"]/g, ' ')
    .match(/\{[^}]*\}|\$?\d[\d,]*(?:\.\d+)?(?:st|nd|rd|th)?%?|[A-Za-z]+(?:'[A-Za-z]+)*|[.!?]+|\n\s*\n|[,;:()]|[–—]|\s-\s|[&+=@%]|[^\sA-Za-z\d.,;:!?'()&+=@%{}–—-]+/g) ?? []
  for (const t of tokens) {
    if (t.startsWith('{')) {
      const phones = t.slice(1, -1).trim().toUpperCase().split(/\s+/).map((p) => (isVowel(p) && !/\d$/.test(p) ? `${p}1` : p))
      if (phones.every(isPhone)) { words.push({ text: t, phones, strong: true }); sentence.push(t) } else out.unread.push(t)
    } else if (/^\$?\d/.test(t)) {
      const [, dollar, digits, , fraction, suffix, percent] = /^(\$?)([\d,]+)(\.(\d+))?(st|nd|rd|th)?(%?)$/.exec(t)!
      const n = readNumber(digits!.replaceAll(',', ''))
      const said = [...(suffix ? ordinal(n) : n), ...(fraction ? ['point', ...[...fraction].map((d) => ONES[Number(d)]!)] : []), ...(percent ? ['percent'] : []), ...(dollar ? [t === '$1' ? 'dollar' : 'dollars'] : [])]
      said.forEach(add)
      if (/,$/.test(digits!)) close(',')
    } else if (/^[A-Za-z]/.test(t)) {
      const word = t.toLowerCase()
      if (/^[A-Z]{2,5}$/.test(t) && lookUp(word) === undefined) for (const c of word) words.push({ text: c, phones: c === 'a' ? ['EY1'] : lookUp(c)!, strong: true })
      else add(word)
    } else if (Object.hasOwn(SIGNS, t)) add(SIGNS[t]!)
    else if (/^(?:[.!?,;:()–—\n]|\s-\s)/.test(t)) close(t)
    else out.unread.push(t)
  }
  close('.')
  for (const { words: all, end } of out.phrases) all.forEach((w, i) => {
    const next = all[i + 1]
    if (w.text === 'the') w.phones = ['DH', isVowel(next?.phones[0]) ? 'IY0' : 'AH0']
    else if (Object.hasOwn(REDUCED, w.text) && (next !== undefined || (w.text === 'a' && end === 'comma'))) w.phones = REDUCED[w.text]!.split(' ')
    if (w.text === 'to' && isVowel(next?.phones[0])) w.phones = ['T', 'UW0']
  })
  return out
}
