// Renders the README samples: an MP4 per example, with its waveform, a playhead and the sound. Needs ffmpeg.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..'), temp = mkdtempSync(join(tmpdir(), 'acai-samples-'))
const acai = (...a) => execFileSync(process.execPath, [join(root, 'packages/acai/dist/cli.js'), ...a], { encoding: 'utf8' })
mkdirSync(join(root, 'samples'), { recursive: true })
for (const name of ['hype', 'first-light', 'title-reveal', 'typing-then-ding', 'talking-sounds', 'talking-track']) {
  const file = join(root, `examples/${name}.acai.ts`), wav = join(temp, `${name}.wav`), png = join(root, `samples/${name}.png`)
  acai('render', file, '-o', wav)
  acai('inspect', file, '-o', png)
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav], { encoding: 'utf8' }))
  // The plot starts 50 pixels in and is 1136 wide.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', png, '-f', 'lavfi', '-i', 'color=white:s=3x640:r=30', '-i', wav,
    '-filter_complex', `[0][1]overlay=x='50+1136*t/${seconds}':y=0,format=yuv420p[v]`, '-map', '[v]', '-map', '2:a', '-t', String(seconds),
    '-c:v', 'libx264', '-crf', '24', '-tune', 'stillimage', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-map_metadata', '-1', join(root, `samples/${name}.mp4`)])
  console.log(`${name}: ${seconds.toFixed(1)} s`)
}
