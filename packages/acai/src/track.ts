import { midiToName } from '../../pattern/src/index'
import { rng, roomSeconds, subSeed } from './audio'
import { report, sourcePlace, type SourcePlace } from './findings'
import { isInstrument, type Instrument } from './instrument'
import { readChords, readNotes, readSteps, type Played } from './notation'
import { choice, num, readOptions, suggest, text, type Schema } from './options'
import { MAX_SECONDS, readAllow } from './score'
import type { RuleCode } from './rules'
import { isSound, type Sound } from './sound'

/** One drum hit or note, in seconds from the start of the track. */
export interface TrackHit { time: number; db: number; midi?: number; /** How long a note is held. */ seconds?: number }

/** One call to t.steps, t.notes, t.chords or t.at. */
export interface Clip {
  channel: string
  source: Sound | Instrument
  hits: TrackHit[]
  level: number
  pan: number
  room: number
  echo: number
  place?: SourcePlace
}
export interface Duck { channel: string; by: string; amount: number; recover: number }
export interface Section { name: string; /** Seconds. */ start: number; end: number; bars: number }

/** A finished description of a track. Plain data plus the sounds and instruments themselves. */
export interface TrackScore {
  kind: 'score'
  type: 'track'
  seed: number
  room: number
  bpm: number
  /** Beats in a bar. */
  beats: number
  bars: number
  /** Seconds, including what rings on after the last bar. */
  duration: number
  allow: RuleCode[]
  clips: Clip[]
  ducks: Duck[]
  sections: Section[]
}

export interface TrackOptions {
  /** Speed in beats per minute. Default 100. */
  bpm?: number
  /** Length, when the track has no sections. Default 4. */
  bars?: number
  /** Beats in a bar. Default 4; 3 is a waltz. */
  beats?: number
  /** 0 is straight; 1 delays every second sixteenth to a full triplet shuffle. */
  swing?: number
  /** Changes every random detail. The same seed always gives the same file. */
  seed?: number
  /** Space around the instruments: 0 dry, 1 a large hall. Default 0.35. */
  room?: number
  /** Lint rules to switch off for this file. */
  allow?: string[]
}

export interface MixOptions {
  /** dB relative to the balanced default. */
  level?: number
  /** -1 left to 1 right. */
  pan?: number
  /** Share sent to the room, 0 to 1. Every sound has a sensible default. */
  room?: number
  /** Repeats in time with the music, 0 to 1. Default 0. */
  echo?: number
}
export interface StepOptions extends MixOptions {
  /** Steps in a bar. Default four per beat; 12 gives triplets in 4/4. */
  grid?: number
  /** 'in' rises from quiet over the layer, 'out' falls away. */
  fade?: 'none' | 'in' | 'out'
}
export interface NoteOptions extends StepOptions {
  /** Steps on which to replay the current note, such as 'x-.x ..x-'. */
  rhythm?: string
  /** Share of its time that each note is held, 0.05 to 1. Default 0.95. */
  length?: number
}
export interface ChordOptions extends NoteOptions {
  /** Play the chord one note at a time, on every step or on those in `rhythm`. */
  arp?: 'none' | 'up' | 'down' | 'updown'
  /** Move the chords up or down whole octaves. */
  octave?: number
}

export interface Layers {
  /** Repeat a sound: x hit, X accent, o soft, . rest. The steps loop to fill the section or track. */
  steps(name: string, sound: Sound, steps: string, options?: StepOptions): void
  /** Play notes in mini-notation, one cycle per bar: 'a1 c2' is two in a bar, '<a1 c2>' one per bar. */
  notes(name: string, synth: Instrument, notes: string, options?: NoteOptions): void
  /** Play chords by name, '<Am7 Fmaj7>'. They are arranged to move smoothly. */
  chords(name: string, synth: Instrument, chords: string, options?: ChordOptions): void
  /** Place one sound at a bar. Bars count from 1, and 2.5 is halfway through bar 2. */
  at(bar: number, sound: Sound, options?: MixOptions & { name?: string }): void
}
export interface TrackTimeline extends Layers {
  /** A part of the arrangement. Sections follow each other; layers with the same name share a channel. */
  section(name: string, bars: number, build: (t: Layers) => void): void
  /** Turn one or more layers down for a moment at every hit of another, usually the kick. */
  duck(names: string | string[], options: { by: string; amount?: number; recover?: number }): void
}

const TRACK = {
  bpm: num(100, 30, 300, 'Speed', 'beats per minute'),
  beats: num(4, 1, 12, 'Beats in a bar'),
  swing: num(0, 0, 1, 'Straight to shuffled'),
  seed: num(1, 0, 4294967295, 'Changes every random detail'),
  room: num(0.35, 0, 1, 'Space around the instruments'),
}
const MIX = {
  level: num(0, -60, 24, 'Loudness relative to the balanced default', 'dB'),
  pan: num(0, -1, 1, 'Left to right'),
  echo: num(0, 0, 1, 'Repeats in time'),
}
const FADE = choice('none', ['none', 'in', 'out'], 'Rise or fall over the layer')
const HELD = num(0.95, 0.05, 1, 'Share of its time that each note is held')
const ACCENT = { x: 0, X: 3.5, o: -9 } as const
const ECHO_REPEATS = 7

const whole = (where: string, option: string, value: number): number => {
  if (!Number.isInteger(value)) report('code/out-of-range', `${where}: "${option}" must be a whole number, not ${value}.`, `Use ${Math.max(1, Math.round(value))}.`)
  return Math.max(1, Math.round(value))
}

/** Time between echoes, in seconds: three sixteenths. */
export const echoStep = (score: Pick<TrackScore, 'bpm'>): number => 45 / score.bpm

/** Notes from different layers that grind: a semitone above, held together for a beat. */
const findClashes = (clips: Clip[], beat: number): void => {
  const told = new Set<string>()
  const held = clips.flatMap((c) => c.hits.filter((h) => h.midi !== undefined && h.seconds! >= beat * 0.9).map((h) => ({ ...h, c, end: h.time + h.seconds! }))).sort((a, b) => a.time - b.time)
  held.forEach((a, i) => {
    for (let j = i + 1; j < held.length && held[j]!.time < a.end; j++) {
      const b = held[j]!
      if (a.c.channel === b.c.channel || Math.min(a.end, b.end) - b.time < beat * 0.9) continue
      const [low, high] = a.midi! < b.midi! ? [a, b] : [b, a]
      const key = [low.c.channel, high.c.channel].sort().join()
      if ((high.midi! - low.midi!) % 12 !== 1 || told.has(key)) continue
      told.add(key)
      report('score/note-clash', `"${high.c.channel}" holds ${midiToName(high.midi!).toLowerCase()} against ${midiToName(low.midi!).toLowerCase()} in "${low.c.channel}", which sounds sour.`,
        'Move one of them to a note of the chord, or make it shorter.', { ...high.c.place, layer: high.c.channel, time: Number(b.time.toFixed(3)) })
    }
  })
}

/** Build a piece of music from layers that repeat in bars. */
export const track = (options: TrackOptions, build: (t: TrackTimeline) => void): TrackScore => {
  const { allow, bars: barsOption, ...rest } = options ?? {}
  const o = readOptions('track', TRACK, rest)
  const beats = whole('track', 'beats', o.beats)
  const beat = 60 / o.bpm, barSeconds = beats * beat
  const clips: Clip[] = [], ducks: (Duck & { place?: SourcePlace })[] = [], sections: Section[] = []
  const asked = readOptions('track', { bars: num(4, 1, 1000, 'Length in bars') }, { bars: barsOption }).bars
  /** Every layer asked for, so that one mistake is not also reported as a missing layer. */
  const asking = new Set<string>()
  let loose = false, sectionBars = 0

  /** Seconds at a position in bars, with the swing applied. */
  const secondsAt = (bar: number): number => {
    const eighths = bar * beats * 2, n = Math.floor(eighths + 1e-9), u = Math.max(0, eighths - n), middle = 0.5 + o.swing / 6
    return ((n + (u < 0.5 ? (u / 0.5) * middle : middle + ((u - 0.5) / 0.5) * (1 - middle))) * beat) / 2
  }

  const layersFrom = (offset: number, bars: number, inSection: boolean): Layers => {
    const add = (method: string, name: unknown, source: Sound | Instrument, mixing: MixOptions, place: SourcePlace | undefined, hits: TrackHit[]): void => {
      const { room, ...mix } = mixing
      const channel = readOptions(method, { name: text('layer', 80, 'Name') }, { name }).name
      clips.push({
        channel, source, hits, ...readOptions(method, MIX, mix),
        room: readOptions(method, { room: num(source.room ?? 0.5, 0, 1, 'Share sent to the room') }, { room }).room,
        ...(place === undefined ? {} : { place }),
      })
    }
    const begin = (name: string): void => {
      asking.add(name)
      if (!inSection) loose = true
    }
    /** Copies of a pattern of `length` bars, to fill this section. */
    const loop = function* <T extends { start: number; end: number }>(items: T[], length: number) {
      for (let from = 0; from < bars; from += length) for (const s of items) if (s.start + from < bars - 1e-9) yield { ...s, start: s.start + from, end: Math.min(bars, s.end + from) }
    }
    const faded = (fade: string, start: number): number => (fade === 'none' ? 0 : -24 * (fade === 'in' ? 1 - start / bars : start / bars))
    const checkBars = (where: string, length: number): void => {
      if (length > bars) report('score/past-end', `${where} is ${length} bars long, but only ${bars} will play.`, `Shorten it to ${bars}, or give this part more bars.`)
    }
    const gridOf = (where: string, grid: number | undefined): number =>
      whole(where, 'grid', readOptions(where, { grid: num(beats * 4, 1, 192, 'Steps in a bar') }, { grid }).grid)

    const melodic = (method: 'notes' | 'chords', name: string, synth: Instrument, source: string, options: ChordOptions, extra: Schema, read: typeof readNotes): void => {
      begin(name)
      const place = sourcePlace(), where = `"${String(name)}"`
      const { rhythm, grid, fade, length, arp, octave, ...mixing } = options ?? {}
      const own = readOptions(`t.${method}`, { fade: FADE, length: HELD, ...extra }, { fade, length, arp, octave }) as { fade: string; length: number; arp?: string; octave?: number }
      if (!Number.isInteger(own.octave ?? 0)) report('code/out-of-range', `t.chords: "octave" must be a whole number, not ${own.octave}.`, `Use ${Math.round(own.octave!)}.`)
      const steps = gridOf(`t.${method}`, grid)
      if (!isInstrument(synth)) {
        report('code/not-a-sound', `t.${method} needs a synth as its second value.`, isSound(synth) ? `Use t.steps for ${(synth as Sound).name}, or pick from synths, for example synths.bass().` : 'Call the synth, for example synths.bass().')
        return
      }
      const played = read(where, source, bars)
      const pattern = rhythm === undefined ? null : readSteps(`${where} rhythm`, rhythm, steps, true)
      if (played === null || (rhythm !== undefined && pattern === null)) return
      if (pattern !== null) checkBars(`${where} rhythm`, pattern.bars)

      const events: (Played & { char: 'x' | 'X' | 'o' })[] = []
      const arpeggio = own.arp !== undefined && own.arp !== 'none'
      if (pattern === null && !arpeggio) for (const p of played) events.push({ ...p, char: 'x' })
      else {
        const every = pattern ?? { bars: 1, steps: Array.from({ length: steps }, (_, i) => ({ char: 'x' as const, start: i / steps, end: (i + 1) / steps })) }
        const turns = new Map<Played, number>()
        for (const s of loop(every.steps, every.bars)) {
          const current = played.find((p) => p.start <= s.start + 1e-9 && p.end > s.start + 1e-9)
          if (current === undefined) continue
          let notes = current.notes
          if (arpeggio) {
            const up = notes, order = own.arp === 'up' ? up : own.arp === 'down' ? [...up].reverse() : [...up, ...up.slice(1, -1).reverse()]
            const turn = turns.get(current) ?? 0
            turns.set(current, turn + 1)
            // Climb a second octave before starting again, so that short chords do not circle.
            const cycle = own.arp === 'updown' ? order : own.arp === 'up' ? [...order, ...order.map((n) => n + 12)] : [...order.map((n) => n + 12), ...order]
            notes = [cycle[turn % cycle.length]!]
          }
          events.push({ notes, start: s.start, end: Math.min(s.end, current.end), char: s.char })
        }
        if (events.length === 0) {
          report('score/empty', `${where} never plays: its rhythm only falls on rests.`, 'Move an x to where there is a note.')
          return
        }
      }
      add(`t.${method}`, name, synth, mixing, place, events.flatMap((e) => {
        const time = secondsAt(offset + e.start), seconds = Math.max(0.01, (secondsAt(offset + e.end) - time) * own.length)
        return e.notes.map((n) => ({ time, seconds, midi: n + 12 * (own.octave ?? 0), db: ACCENT[e.char] + faded(own.fade, e.start) }))
      }))
    }
    return {
      steps(name, sound, steps, options) {
        begin(name)
        const place = sourcePlace()
        const { grid, fade, ...mixing } = options ?? {}
        const { fade: shape } = readOptions('t.steps', { fade: FADE }, { fade })
        const inBar = gridOf('t.steps', grid)
        if (!isSound(sound)) {
          report('code/not-a-sound', 't.steps needs a sound as its second value.', isInstrument(sound) ? `Use t.notes for ${(sound as Instrument).name}, so that it knows which notes to play.` : 'Call the recipe, for example drums.kick().')
          return
        }
        const read = readSteps(`"${String(name)}"`, steps, inBar, false)
        if (read === null) return
        checkBars(`"${String(name)}"`, read.bars)
        add('t.steps', name, sound, mixing, place, [...loop(read.steps, read.bars)].map((s) => ({ time: secondsAt(offset + s.start), db: ACCENT[s.char] + faded(shape, s.start) })))
      },
      notes: (name, synth, notes, options = {}) => melodic('notes', name, synth, notes, options, {}, readNotes),
      chords: (name, synth, chords, options = {}) => melodic('chords', name, synth, chords, options, { arp: choice('none', ['none', 'up', 'down', 'updown'], 'One note at a time'), octave: num(0, -3, 3, 'Whole octaves up or down') }, readChords),
      at(bar, sound, options) {
        const place = sourcePlace()
        const { name, ...mixing } = options ?? {}
        asking.add(name ?? (sound as Sound | undefined)?.name ?? '')
        if (typeof bar !== 'number' || !(bar >= 1 && bar <= 1001)) {
          report('code/out-of-range', `t.at cannot place a sound at bar ${String(bar)}.`, 'Bars count from 1: the start is bar 1, and 2.5 is halfway through bar 2.')
          return
        }
        if (!isSound(sound)) {
          report('code/not-a-sound', 't.at needs a sound as its second value.', 'Call the recipe, for example t.at(1, drums.crash()).')
          return
        }
        if (inSection && bar >= bars + 1) report('score/past-end', `Bar ${bar} is after the end of this ${bars}-bar section.`, 'Bars count from 1 again in each section.')
        add('t.at', name ?? sound.name, sound, mixing, place, [{ time: secondsAt(offset + bar - 1), db: 0 }])
      },
    }
  }

  build({
    ...layersFrom(0, whole('track', 'bars', asked), false),
    section(name, bars, buildSection) {
      const read = readOptions('t.section', { name: text('section', 80, 'Name'), bars: num(4, 1, 1000, 'Length in bars') }, { name, bars })
      const n = whole('t.section', 'bars', read.bars)
      sections.push({ name: read.name, start: sectionBars * barSeconds, end: (sectionBars + n) * barSeconds, bars: n })
      const from = sectionBars
      sectionBars += n
      buildSection(layersFrom(from, n, true))
    },
    duck(names, options) {
      const { by, ...amounts } = options ?? {}
      const read = readOptions('t.duck', { amount: num(0.6, 0, 1, 'How far to turn down'), recover: num(0.18, 0.02, 2, 'Time to come back', 'seconds') }, amounts)
      const place = sourcePlace()
      for (const channel of [names].flat()) ducks.push({ channel, by, ...read, ...(place === undefined ? {} : { place }) })
    },
  })

  if (loose && sections.length > 0) report('score/mixed-sections', 'This track has sections and also layers outside them.', 'Move every t.steps, t.notes and t.chords into a section. Only t.at and t.duck may stay outside.')
  if (sections.length > 0 && barsOption !== undefined && barsOption !== sectionBars) report('code/out-of-range', `The sections add up to ${sectionBars} bars, not ${barsOption}.`, 'Remove the bars option; the sections set the length.')
  const channels = [...asking]
  for (const { channel, by, place } of ducks) for (const name of [channel, by])
    if (!channels.includes(name)) report('code/unknown-option', `t.duck: there is no layer "${String(name)}".`, suggest(String(name), channels), place)
  if (asking.size === 0) report('score/empty', 'This track has no layers.', "Add one, for example t.steps('kick', drums.kick(), 'x... x... x... x...').")

  const bars = sections.length > 0 ? sectionBars : whole('track', 'bars', asked)
  const end = bars * barSeconds
  for (const c of clips) for (const h of c.hits) if (h.time >= end - 1e-6) {
    report('score/past-end', `"${c.channel}" starts at or after the end of bar ${bars}.`, 'Place it earlier, or make the track longer.', { ...c.place, layer: c.channel, time: h.time })
    break
  }
  let duration = clips.reduce((m, c) => c.hits.reduce((n, h) => Math.max(n, h.time + (isSound(c.source) ? c.source.duration : h.seconds! + c.source.release * 1.05) + (c.echo > 0 ? ECHO_REPEATS * echoStep(o) : 0)), m), end) + trackRoomSeconds(o.room)
  if (duration > MAX_SECONDS) {
    report('code/out-of-range', `The track is ${duration.toFixed(1)} s long.`, `Keep it under ${MAX_SECONDS} s, with fewer bars or a faster bpm.`)
    duration = MAX_SECONDS
  }
  findClashes(clips, beat)

  // People never hit twice at quite the same strength.
  clips.forEach((c, i) => { const random = rng(subSeed(o.seed, 5000 + i)); for (const h of c.hits) h.db += (random() - 0.5) * 1.6 })
  return { kind: 'score', type: 'track', seed: o.seed, room: o.room, bpm: o.bpm, beats, bars, duration, allow: readAllow(allow), clips, ducks: ducks.map(({ channel, by, amount, recover }) => ({ channel, by, amount, recover })), sections }
}

/** Music wants a longer room than a sound effect. */
export const trackRoomSeconds = (room: number): number => (room === 0 ? 0 : roomSeconds(room) + 0.3 + 1.5 * room)
