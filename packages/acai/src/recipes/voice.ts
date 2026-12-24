import type { Stereo } from '../audio'
import { report } from '../findings'
import { choice, namespace, num, readOptions, recipe, recipes, text, type Values } from '../options'
import { sfx, type SfxOptions, type SfxScore } from '../score'
import { isSound, type Sound } from '../sound'
import { glottal, plan, speak, type Manner, type Source } from '../voice/speak'
import { breath, brightShare, from, saw, strings } from '../voice/source'
import { readText } from '../voice/words'

const SOURCES = ['glottal', 'saw', 'strings', 'noise'] as const
type SourceName = (typeof SOURCES)[number]

const PRESETS: Record<'narrator' | 'bright' | 'deep' | 'robot' | 'whisper', Manner & { source: SourceName }> = {
  narrator: { pitch: 98, speed: 1, tract: 1, breath: 0.15, expression: 0.5, source: 'glottal' },
  bright: { pitch: 200, speed: 1, tract: 0.86, breath: 0.25, expression: 0.55, source: 'glottal' },
  deep: { pitch: 78, speed: 0.92, tract: 1.12, breath: 0.1, expression: 0.35, source: 'glottal' },
  robot: { pitch: 100, speed: 1, tract: 1, breath: 0, expression: 0, source: 'saw' },
  whisper: { pitch: 110, speed: 0.92, tract: 1, breath: 0.5, expression: 0.5, source: 'noise' },
}

const SCHEMA = {
  text: text('Hello.', 2000, 'What to say. {K AE1 T} gives exact sounds'),
  preset: choice('narrator', ['narrator', 'bright', 'deep', 'robot', 'whisper'], 'Who is speaking. Sets the options below'),
  source: choice('glottal', SOURCES, 'The raw sound that is shaped into words, or any Acai sound'),
  pitch: num(98, 40, 500, 'Middle pitch of the voice', 'Hz'),
  speed: num(1, 0.5, 2, 'Times normal speed'),
  tract: num(1, 0.7, 1.4, 'Size of the speaker: 0.8 is a child, 1.2 a giant'),
  breath: num(0.15, 0, 1, 'Clear to breathy'),
  expression: num(0.5, 0, 1, 'Monotone to lively'),
}
export interface SayOptions extends Partial<Omit<Values<typeof SCHEMA>, 'source' | 'text'>> {
  text: string
  /** 'glottal', 'saw', 'strings' or 'noise', or any Acai sound: thunder, an engine, wav('crowd.wav'). */
  source?: SourceName | Sound
}
export interface VoiceOptions extends SayOptions, Pick<SfxOptions, 'seed' | 'room' | 'allow'> {}

const sourceOf = (source: SourceName | Sound, m: Manner, seed: number): { source: Source; dull: boolean } => {
  if (!isSound(source)) return { source: { glottal: glottal(m.breath), saw, strings, noise: breath }[source], dull: false }
  const audio: Stereo = source.render({ seed })
  return { source: from(audio), dull: brightShare(audio) < 0.0001 }
}

const sayNow = recipe('voice.say', 'Speaks text, with a voice or with any other sound', SCHEMA, () => ({ duration: 0.01, render: () => ({ left: new Float32Array(1), right: new Float32Array(1) }) }))

/** Speak text. Place the result in sfx or track like any other sound. */
const say = (options: SayOptions): Sound => {
  const { source: chosen, ...rest } = options ?? {}
  const own = isSound(chosen)
  const read = readOptions('voice.say', recipes.get('voice.say')!.schema as typeof SCHEMA, { ...rest, ...(own ? {} : { source: chosen }) })
  if (typeof options?.text !== 'string') report('code/out-of-range', 'voice.say needs text.', "Write voice.say({ text: 'Hello.' }).")
  const given = Object.fromEntries(Object.entries({ ...rest, source: chosen }).filter(([k, v]) => v !== undefined && Object.hasOwn(PRESETS.narrator, k)).map(([k]) => [k, k === 'source' && own ? chosen : read[k as keyof typeof read]]))
  const manner = { ...PRESETS[read.preset], ...given } as Manner & { source: SourceName | Sound }
  // Another sound has to carry the words itself, not a whisper hidden underneath it.
  if (own && options.breath === undefined) manner.breath = 0
  const { phrases, guessed, unread } = readText(read.text)
  for (const g of guessed) report('voice/guessed-word', `"${g.word}" is not in the dictionary, so it will be said {${g.phones}}.`, 'If that is wrong, write the right sounds in braces in its place.')
  if (unread.length > 0) report('voice/unread-text', `Cannot say ${unread.slice(0, 5).map((u) => JSON.stringify(u)).join(', ')}.`, 'Write it in English words, or give sounds in braces such as {K AE1 T}.')
  if (phrases.length === 0) {
    report('score/empty', 'voice.say has nothing to say.', 'Give it some words.')
    return sayNow()
  }
  const planned = plan(phrases, manner.speed)
  return {
    kind: 'sound', name: 'voice.say', duration: planned.seconds, trim: 3, room: 0.25,
    render: ({ seed }) => {
      const { source, dull } = sourceOf(manner.source, manner, seed)
      // The glottal voice breathes by itself, in time with its pulses.
      const shape = manner.source === 'glottal' ? { ...manner, breath: 0 } : manner
      return { ...speak(planned, shape, source, seed), ...(dull ? { dull } : {}) }
    },
  }
}

export const VOICE_LUFS = -16

/** A whole file of speech. */
const voiceFile = (options: VoiceOptions): SfxScore => {
  const { seed, room = 0.06, allow, ...spoken } = options ?? {}
  return { ...sfx({ room, ...(seed === undefined ? {} : { seed }), ...(allow === undefined ? {} : { allow }) }, (s) => { s.at(0, say(spoken as SayOptions)) }), loudness: VOICE_LUFS }
}

export const voice = Object.assign(voiceFile, namespace('voice', { say })) as typeof voiceFile & { say: typeof say }
