import { integratedLufs, truePeakDb } from '../../dsp/src/index'
import { fromDb, mixInto, momentaryDb, roomOf, SAMPLE_RATE, samples, scale, silence, subSeed, type Stereo } from './audio'
import { REFERENCE_DB, type Rendered, type RenderedLayer } from './render'
import { filter } from './shape'
import { isSound } from './sound'
import { echoStep, trackRoomSeconds, type Clip, type TrackScore } from './track'

export const MUSIC_LUFS = -14
export const MUSIC_PEAK_DB = -1
/** Music wants to be heard in its room more than a sound effect does. */
const ROOM_GAIN = fromDb(6)
/** Takes in turn, so that repeats differ. An odd number does not line up with the bar. */
const TAKES = 5

/** Smallest value from each sample to `ahead` samples later. */
const smallestAhead = (x: Float32Array, ahead: number): Float32Array => {
  const out = new Float32Array(x.length), queue = new Int32Array(x.length)
  let head = 0, tail = 0
  for (let i = x.length - 1; i >= 0; i--) {
    while (tail > head && x[queue[tail - 1]!]! >= x[i]!) tail--
    queue[tail++] = i
    if (queue[head]! > i + ahead) head++
    out[i] = x[queue[head]!]!
  }
  return out
}

/** Gain over time that keeps `gain` times the signal under a ceiling, turning down just before each peak. */
const limiterCurve = (peaks: Float32Array, gain: number, ceiling: number): { curve: Float32Array; reductionDb: number } => {
  const look = samples(0.003), back = 1 - Math.exp(-1 / (0.09 * SAMPLE_RATE))
  let hold = 1, least = 1
  const wanted = peaks.map((p) => (hold = Math.min(p * gain > ceiling ? ceiling / (p * gain) : 1, hold + (1 - hold) * back)))
  const low = smallestAhead(wanted, look)
  const curve = new Float32Array(peaks.length)
  const before = low[0] ?? 1
  let sum = before * (look + 1)
  for (let i = 0; i < curve.length; i++) {
    sum += low[i]! - (i > look ? low[i - look - 1]! : before)
    const g = Math.min(1, sum / (look + 1))
    least = Math.min(least, g)
    curve[i] = g * gain
  }
  return { curve, reductionDb: -20 * Math.log10(least) }
}

export const shaped = (a: Stereo, curve: Float32Array): Stereo => ({ left: a.left.map((v, i) => v * curve[i]!), right: a.right.map((v, i) => v * curve[i]!) })

/** More than this and drums lose their punch, so a spiky mix stays quieter instead. */
const MOST_REDUCTION_DB = 6

/** Bring a mix to a loudness with its peaks held down. */
export const master = (mix: Stereo, target = MUSIC_LUFS): { curve: Float32Array; reductionDb: number; quietDb: number } => {
  const peaks = mix.left.map((v, i) => Math.max(Math.abs(v), Math.abs(mix.right[i]!)))
  const top = peaks.reduce((m, v) => Math.max(m, v), 0)
  if (!(top > 0)) return { curve: new Float32Array(peaks.length).fill(1), reductionDb: 0, quietDb: 0 }
  const ceiling = fromDb(MUSIC_PEAK_DB - 0.4), most = (ceiling / top) * fromDb(MOST_REDUCTION_DB)
  const loudness = (curve: Float32Array): number => {
    const { left, right } = shaped(mix, curve)
    return integratedLufs(left, right, SAMPLE_RATE)
  }
  const measured = integratedLufs(mix.left, mix.right, SAMPLE_RATE)
  // Too short to measure: go by the peak.
  if (!Number.isFinite(measured)) return { ...limiterCurve(peaks, ceiling / top, ceiling), quietDb: 0 }
  let gain = 1, best = limiterCurve(peaks, gain, ceiling), missing = target - measured
  for (let i = 0; i < 5 && Math.abs(missing) > 0.1 && (missing < 0 || gain < most); i++) {
    gain = Math.min(most, gain * fromDb(missing))
    best = limiterCurve(peaks, gain, ceiling)
    missing = target - loudness(best.curve)
  }
  const done = shaped(mix, best.curve)
  const over = Math.max(0, truePeakDb(done.left, done.right, SAMPLE_RATE) - MUSIC_PEAK_DB)
  return { curve: over > 0 ? best.curve.map((v) => v * fromDb(-over)) : best.curve, reductionDb: best.reductionDb, quietDb: Math.max(0, missing + over) }
}

const highPass = (a: Stereo, freq: number): Stereo => {
  const [l, r] = [filter(0.7), filter(0.7)]
  return { left: a.left.map((v) => l(v, freq).high), right: a.right.map((v) => r(v, freq).high) }
}

/** Repeats that cross from side to side, each softer and duller. */
const echoOf = (send: Stereo, step: number): Stereo => {
  const out = silence(send.left.length), d = samples(step)
  let dullL = 0, dullR = 0
  for (let i = d; i < out.left.length; i++) {
    dullL += ((send.left[i - d]! + send.right[i - d]!) * 0.5 + out.right[i - d]! * 0.45 - dullL) * 0.35
    dullR += (out.left[i - d]! * 0.75 - dullR) * 0.35
    out.left[i] = dullL
    out.right[i] = dullR
  }
  return highPass(out, 250)
}

interface Played { audio: Stereo; rawDb: number; nonFinite: number; dull?: boolean }

/** One clip at its balanced loudness, before its level. */
const play = (clip: Clip, seed: number, length: number, stops: number[]): Played => {
  const { source, hits } = clip
  const audio = silence(length), loudestHit = hits.reduce((m, h) => Math.max(m, h.db), -Infinity)
  let nonFinite = 0
  if (isSound(source)) {
    const takes = Array.from({ length: Math.min(TAKES, hits.length) }, (_, i) => source.render({ seed: subSeed(seed, i) }))
    nonFinite = takes.reduce((n, t) => n + (t.nonFinite ?? 0), 0)
    const rawDb = momentaryDb(takes[0]!)
    if (!Number.isFinite(rawDb)) return { audio, rawDb, nonFinite }
    const even = fromDb(REFERENCE_DB - rawDb + (source.trim ?? 0))
    hits.forEach((h, i) => {
      let take: Stereo = takes[i % takes.length]!
      const stop = source.chokes === undefined ? undefined : stops.find((t) => t > h.time + 0.001)
      if (stop !== undefined && stop < h.time + source.duration) {
        const n = samples(stop - h.time), fade = samples(0.006)
        const closing = (x: Float32Array) => x.slice(0, n + fade).map((v, k) => (k > n ? v * (1 - (k - n) / fade) : v))
        take = { left: closing(take.left), right: closing(take.right) }
      }
      mixInto(audio, take, samples(h.time), even * fromDb(h.db))
    })
    return { audio, rawDb, nonFinite, dull: takes.some((t) => t.dull) }
  }
  const made = new Map<string, Stereo>()
  hits.forEach((h, i) => {
    const key = `${h.midi} ${samples(h.seconds!)} ${i % 2}`
    let note = made.get(key)
    if (note === undefined) made.set(key, (note = source.play({ freq: 440 * 2 ** ((h.midi! - 69) / 12), seconds: h.seconds!, seed: subSeed(seed, made.size) })))
    mixInto(audio, note, samples(h.time), fromDb(h.db))
  })
  const rawDb = momentaryDb(audio)
  return { audio: Number.isFinite(rawDb) ? scale(audio, fromDb(REFERENCE_DB - rawDb + source.trim + loudestHit)) : audio, rawDb, nonFinite }
}

/** Turn a track into audio. */
export const renderTrack = (score: TrackScore): Rendered => {
  const length = samples(score.duration)
  const stopsOf = new Map<string, number[]>()
  for (const { source, hits } of score.clips) if (isSound(source) && source.chokes !== undefined) stopsOf.set(source.chokes, [...(stopsOf.get(source.chokes) ?? []), ...hits.map((h) => h.time)])
  for (const s of stopsOf.values()) s.sort((a, b) => a - b)

  const duckOf = new Map<string, Float32Array>()
  for (const { channel, by, amount, recover } of score.ducks) {
    const curve = duckOf.get(channel) ?? new Float32Array(length).fill(1)
    const down = samples(0.004)
    for (const h of score.clips.filter((c) => c.channel === by).flatMap((c) => c.hits)) {
      const at = samples(h.time)
      for (let i = Math.max(-at, -down); at + i < length && i < recover * 2.5 * SAMPLE_RATE; i++) {
        const depth = i < 0 ? 1 + i / down : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, i / (recover * SAMPLE_RATE)))
        curve[at + i] = Math.min(curve[at + i]!, 1 - amount * depth)
      }
    }
    duckOf.set(channel, curve)
  }

  const channels = new Map<string, RenderedLayer>()
  const roomSend = silence(length), echoSend = silence(length)
  let echoes = false
  score.clips.forEach((clip, i) => {
    const { audio, rawDb, nonFinite, dull } = play(clip, subSeed(score.seed, i), length, isSound(clip.source) ? stopsOf.get(clip.source.chokes ?? '') ?? [] : [])
    const duck = duckOf.get(clip.channel)
    const own = duck === undefined ? audio : shaped(audio, duck)
    let channel = channels.get(clip.channel)
    if (channel === undefined) channels.set(clip.channel, (channel = { name: clip.channel, start: 0, pan: 0, audio: silence(length), rawDb: -Infinity, nonFinite: 0, ...(clip.place === undefined ? {} : { place: clip.place }) }))
    channel.rawDb = Math.max(channel.rawDb, rawDb)
    channel.nonFinite += nonFinite
    if (dull) channel.dull = true
    const level = fromDb(clip.level)
    mixInto(channel.audio, own, 0, level, clip.pan)
    mixInto(roomSend, own, 0, level * clip.room, clip.pan)
    if (clip.echo > 0) {
      echoes = true
      mixInto(echoSend, own, 0, level * clip.echo, clip.pan)
    }
  })

  const extras: { name: string; audio: Stereo }[] = []
  if (echoes) {
    const echo = echoOf(echoSend, echoStep(score))
    extras.push({ name: 'echo', audio: echo })
    mixInto(roomSend, echo, 0, 0.4)
  }
  if (score.room > 0) extras.push({ name: 'room', audio: scale(roomOf(highPass(roomSend, 180), score.room, score.seed, trackRoomSeconds(score.room)), ROOM_GAIN) })

  const layers = [...channels.values()]
  const mix = silence(length)
  for (const { audio } of [...layers, ...extras]) mixInto(mix, audio, 0)
  const { curve, reductionDb, quietDb } = master(mix)
  const finished = layers.map((l) => ({ ...l, audio: shaped(l.audio, curve) }))
  return {
    ...shaped(mix, curve),
    sampleRate: SAMPLE_RATE, targetDb: MUSIC_PEAK_DB, reductionDb, quietDb, allow: score.allow, layers: finished,
    ducks: score.ducks, sections: score.sections,
    stems: () => [...finished.map((l) => ({ name: l.name, audio: l.audio })), ...extras.map((e) => ({ name: e.name, audio: shaped(e.audio, curve) }))],
  }
}
