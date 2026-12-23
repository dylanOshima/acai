import { roomSeconds } from './audio'
import { report, sourcePlace, type SourcePlace } from './findings'
import { num, readOptions, suggest, text } from './options'
import { RULES, type RuleCode } from './rules'
import { isInstrument } from './instrument'
import { isSound, type Sound } from './sound'
import type { TrackScore } from './track'

/** What a sound file exports. */
export type Score = SfxScore | TrackScore

export const MAX_SECONDS = 300

export interface Layer { name: string; start: number; level: number; pan: number; sound: Sound; place?: SourcePlace }

/** A finished sound effect. Plain data plus the sounds themselves. */
export interface SfxScore {
  kind: 'score'
  type: 'sfx'
  seed: number
  room: number
  /** Seconds, including the room's tail. */
  duration: number
  /** Speech is set to this loudness, in LUFS. Other effects are set by their peak. */
  loudness?: number
  allow: RuleCode[]
  layers: Layer[]
}

export interface SfxOptions {
  /** Changes every random detail. The same seed always gives the same file. */
  seed?: number
  /** How much space is around the sounds: 0 dry, 1 a large hall. Default 0.15. */
  room?: number
  /** Fix the length in seconds. By default the file ends when the last sound has died away. */
  duration?: number
  /** Lint rules to switch off for this file. */
  allow?: string[]
}

export interface PlaceOptions {
  /** dB relative to the balanced default. */
  level?: number
  /** -1 left to 1 right. */
  pan?: number
  /** Name for stems and lint messages. Defaults to the recipe name. */
  name?: string
}

export interface Placed { start: number; end: number }

export interface SfxTimeline {
  /** Place a sound at a time in seconds. Returns when it starts and ends. */
  at(time: number, sound: Sound, options?: PlaceOptions): Placed
}

const SCORE = {
  seed: num(1, 0, 4294967295, 'Changes every random detail'),
  room: num(0.15, 0, 1, 'Space around the sounds'),
}
const PLACE = {
  level: num(0, -60, 24, 'Loudness relative to the balanced default', 'dB'),
  pan: num(0, -1, 1, 'Left to right'),
}

export const readAllow = (allow: unknown): RuleCode[] => {
  if (allow === undefined) return []
  if (!Array.isArray(allow)) {
    report('code/out-of-range', '"allow" must be a list of rule names.', "Write allow: ['audio/tail-cut'].")
    return []
  }
  return allow.filter((code): code is RuleCode => {
    if (typeof code === 'string' && Object.hasOwn(RULES, code)) return true
    report('code/unknown-option', `There is no lint rule ${JSON.stringify(code)}.`, suggest(String(code), Object.keys(RULES)))
    return false
  })
}

/** Build a sound effect by placing sounds on a timeline. */
export const sfx = (options: SfxOptions, build: (s: SfxTimeline) => void): SfxScore => {
  const { allow, duration, ...rest } = options ?? {}
  const { seed, room } = readOptions('sfx', SCORE, rest)
  const fixed = duration === undefined ? undefined : readOptions('sfx', { duration: num(1, 0.01, MAX_SECONDS, 'Length', 'seconds') }, { duration }).duration
  const layers: Layer[] = []
  const uses = new Map<string, number>()

  build({
    at(time, sound, placeOptions = {}) {
      const { name, ...mixing } = placeOptions
      if (typeof time !== 'number' || !(time >= 0 && time <= MAX_SECONDS)) {
        report('code/out-of-range', `s.at cannot start a sound at ${String(time)}.`, `Use seconds from 0 to ${MAX_SECONDS}.`)
        time = 0
      }
      if (!isSound(sound)) {
        report('code/not-a-sound', 's.at needs a sound as its second value.', isInstrument(sound) ? 'Synths play notes, so they need track() with t.notes.' : 'Call the recipe, for example s.at(0, bell.ding()).')
        return { start: time, end: time }
      }
      const base = name === undefined ? sound.name : readOptions('s.at', { name: text(sound.name, 80, 'Name') }, { name }).name
      const count = (uses.get(base) ?? 0) + 1
      uses.set(base, count)
      const place = sourcePlace()
      const layer: Layer = { name: count === 1 ? base : `${base}-${count}`, start: time, ...readOptions('s.at', PLACE, mixing), sound, ...(place === undefined ? {} : { place }) }
      layers.push(layer)
      const end = time + sound.duration
      if (fixed !== undefined && end > fixed + 0.001) {
        report('score/past-end', `"${layer.name}" ends at ${end.toFixed(2)} s but the score stops at ${fixed} s.`,
          'Move it earlier, or remove duration so the file fits the sounds.', { layer: layer.name, time })
      }
      return { start: time, end }
    },
  })

  if (layers.length === 0) report('score/empty', 'This score has no sounds.', 'Place at least one, for example s.at(0, bell.ding()).')
  const ends = layers.reduce((m, l) => Math.max(m, l.start + l.sound.duration), 0)
  let total = fixed ?? ends + roomSeconds(room)
  if (total > MAX_SECONDS) {
    report('code/out-of-range', `The score is ${total.toFixed(1)} s long.`, `Keep it under ${MAX_SECONDS} s.`)
    total = MAX_SECONDS
  }
  return { kind: 'score', type: 'sfx', seed, room, duration: total, allow: readAllow(allow), layers }
}
