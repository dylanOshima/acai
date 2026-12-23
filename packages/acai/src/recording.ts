import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { decodeWav } from '../../dsp/src/index'
import { SAMPLE_RATE, silence, type Stereo } from './audio'
import { report, sourcePlace } from './findings'
import { fadeEnds } from './shape'
import type { Sound } from './sound'

/** Read any audio file as stereo at the engine's sample rate. Anything but a 48 kHz WAV goes through ffmpeg. */
export const readRecording = (path: string): Stereo => {
  if (!existsSync(path)) throw new Error(`There is no file at ${path}.`)
  try {
    const { sampleRate, left, right } = decodeWav(readFileSync(path))
    if (sampleRate === SAMPLE_RATE) return { left, right }
  } catch { /* another format, or a WAV this reader does not know */ }
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-map', 'a:0', '-ac', '2', '-ar', String(SAMPLE_RATE), '-t', '300', '-f', 'f32le', '-'], { maxBuffer: 2 ** 30 })
  if (r.error) throw new Error('Reading a recording needs ffmpeg, which is not installed.')
  if (r.status !== 0) throw new Error(`ffmpeg cannot read ${path}: ${r.stderr.toString().trim()}`)
  const n = Math.floor(r.stdout.length / 8)
  const left = new Float32Array(n), right = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    left[i] = r.stdout.readFloatLE(i * 8)
    right[i] = r.stdout.readFloatLE(i * 8 + 4)
  }
  return { left, right }
}

/** A recording as a sound, to place in a file or to speak with. The path starts from the sound file's own folder. */
export const wav = (path: string): Sound => {
  const failed = (message: string): Sound => {
    report('code/out-of-range', `wav: ${message}`, 'Give the path of an audio file, starting from the folder of this sound file.')
    return { kind: 'sound', name: 'wav', duration: 0.01, render: () => silence(1) }
  }
  if (typeof path !== 'string') return failed('the path must be text.')
  const place = sourcePlace()
  let audio: Stereo
  try {
    audio = readRecording(place === undefined ? resolve(path) : resolve(dirname(place.file), path))
  } catch (e) {
    return failed((e as Error).message)
  }
  if (audio.left.length === 0) return failed(`${path} is empty.`)
  return { kind: 'sound', name: basename(path).replace(/\.[^.]*$/, ''), duration: audio.left.length / SAMPLE_RATE, render: () => fadeEnds({ left: audio.left.slice(), right: audio.right.slice() }, 0.001, 0.005) }
}
