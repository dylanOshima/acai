import { truePeakDb } from '../../dsp/src/index'
import { fromDb, mixInto, momentaryDb, roomOf, SAMPLE_RATE, samples, scale, silence, subSeed, type Stereo } from './audio'
import type { SourcePlace } from './findings'
import type { RuleCode } from './rules'
import { master as toLoudness, MUSIC_PEAK_DB, renderTrack, shaped } from './mixdown'
import type { Score, SfxScore } from './score'

/** Peak of a finished sound effect. Loudness meters are unreliable on sounds this short. */
export const SFX_PEAK_DB = -3
/** Every sound is brought to this loudest moment before its level is applied. */
export const REFERENCE_DB = -20

export interface RenderedLayer {
  name: string
  start: number
  /** The sound on its own, at its final loudness, before pan and room. */
  audio: Stereo
  pan: number
  /** Loudest moment before balancing, in dB. */
  rawDb: number
  nonFinite: number
  /** A voice whose source had nothing high enough to shape. */
  dull?: boolean
  /** Where in the sound file it was placed. */
  place?: SourcePlace
}

export interface Rendered extends Stereo {
  sampleRate: number
  /** Peak the mix was set to, in dBTP. */
  targetDb: number
  layers: RenderedLayer[]
  allow: RuleCode[]
  /** Tracks only: the most the limiter turned the mix down, in dB. */
  reductionDb?: number
  /** Tracks only: how far the loudness stayed below its target, in dB. */
  quietDb?: number
  /** Tracks only: which layers make room for which. */
  ducks?: { channel: string; by: string }[]
  /** Tracks only: the parts of the arrangement, in seconds. */
  sections?: { name: string; start: number; end: number }[]
  /** One full-length track per sound, plus the room. They add up to the mix. */
  stems(): { name: string; audio: Stereo }[]
}

/** Turn a score into audio. The same score always gives the same samples. */
export const render = (score: Score): Rendered => (score.type === 'track' ? renderTrack(score) : renderSfx(score))

const renderSfx = (score: SfxScore): Rendered => {
  const length = samples(score.duration)
  const layers = score.layers.map((layer, i): RenderedLayer => {
    const { left, right, nonFinite = 0, dull } = layer.sound.render({ seed: subSeed(score.seed, i) })
    const loudest = momentaryDb({ left, right })
    const gain = Number.isFinite(loudest) ? fromDb(REFERENCE_DB - loudest + (layer.sound.trim ?? 0) + layer.level) : 0
    return { name: layer.name, start: layer.start, audio: scale({ left, right }, gain), pan: layer.pan, rawDb: loudest, nonFinite, ...(dull ? { dull } : {}), ...(layer.place === undefined ? {} : { place: layer.place }) }
  })

  const place = (l: RenderedLayer, into: Stereo): Stereo => {
    mixInto(into, l.audio, samples(l.start), 1, l.pan)
    return into
  }
  const mix = silence(length)
  for (const l of layers) place(l, mix)
  const reflections = score.room > 0 ? roomOf(mix, score.room, score.seed) : null
  if (reflections !== null) mixInto(mix, reflections, 0)

  if (score.loudness !== undefined) {
    const { curve, reductionDb } = toLoudness(mix, score.loudness)
    const finished = layers.map((l) => ({ ...l, audio: shaped(place(l, silence(length)), curve), start: 0, pan: 0 }))
    return {
      ...shaped(mix, curve),
      sampleRate: SAMPLE_RATE, targetDb: MUSIC_PEAK_DB, reductionDb, allow: score.allow, layers: finished,
      stems: () => [...finished.map((l) => ({ name: l.name, audio: l.audio })), ...(reflections === null ? [] : [{ name: 'room', audio: shaped(reflections, curve) }])],
    }
  }

  const peak = truePeakDb(mix.left, mix.right, SAMPLE_RATE)
  const master = Number.isFinite(peak) ? fromDb(SFX_PEAK_DB - peak) : 1
  return {
    ...scale(mix, master),
    sampleRate: SAMPLE_RATE,
    targetDb: SFX_PEAK_DB,
    allow: score.allow,
    layers: layers.map((l) => ({ ...l, audio: scale(l.audio, master) })),
    stems: () => [
      ...layers.map((l) => ({ name: l.name, audio: scale(place(l, silence(length)), master) })),
      ...(reflections === null ? [] : [{ name: 'room', audio: scale(reflections, master) }]),
    ],
  }
}
