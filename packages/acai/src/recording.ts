import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { SAMPLE_RATE, type Stereo } from './audio'

/** Read any audio file through ffmpeg, as stereo at the engine's sample rate. */
export const readRecording = (path: string): Stereo => {
  if (!existsSync(path)) throw new Error(`There is no file at ${path}.`)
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
