import { peakOf, SAMPLE_RATE, samples, toDb, type Stereo } from './audio'
import { fft } from './fft'
import { finding, type Finding } from './findings'
import { truePeakDb } from './loudness'
import type { Rendered, RenderedLayer } from './render'

const FRAME = 1024
const BANDS = [0, 120, 250, 500, 1000, 2000, 4000, 8000, SAMPLE_RATE / 2]

/** Energy per frame and frequency band. */
const bandEnergies = (a: Stereo): Float64Array[] => {
  const frames: Float64Array[] = []
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME)
  for (let start = 0; start < a.left.length; start += FRAME) {
    im.fill(0)
    for (let i = 0; i < FRAME; i++) {
      re[i] = (((a.left[start + i] ?? 0) + (a.right[start + i] ?? 0)) / 2) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME))
    }
    fft(re, im)
    const e = new Float64Array(BANDS.length - 1)
    let band = 0
    for (let k = 1; k < FRAME / 2; k++) {
      while ((k * SAMPLE_RATE) / FRAME >= BANDS[band + 1]!) band++
      e[band]! += re[k]! ** 2 + im[k]! ** 2
    }
    frames.push(e)
  }
  return frames
}

/** Share of a layer's own energy that lies within 12 dB of everything else playing in the same band. */
const heardShare = (index: number, layers: RenderedLayer[], energies: Float64Array[][]): number => {
  const at = (l: RenderedLayer) => Math.round(samples(l.start) / FRAME)
  const own = energies[index]!, start = at(layers[index]!)
  let heard = 0, total = 0
  own.forEach((bands, f) => bands.forEach((e, b) => {
    let others = 0
    layers.forEach((l, j) => { if (j !== index) others += energies[j]![start + f - at(l)]?.[b] ?? 0 })
    total += e
    if (e > others * 0.06) heard += e
  }))
  return total === 0 ? 1 : heard / total
}

/** Pairs of layers that hold on below 120 Hz together. A drum hit is too short to count. */
const lowEndClashes = (layers: RenderedLayer[], energies: Float64Array[][], ducks: { channel: string; by: string }[]): Finding[] => {
  const top = Math.max(...energies.flatMap((e) => e.map((b) => b[0]!)))
  const strong = energies.map((e) => e.map((b) => b[0]! > top * 0.03))
  const out: Finding[] = []
  layers.forEach((a, i) => layers.forEach((b, j) => {
    if (j <= i || ducks.some((d) => (d.channel === a.name && d.by === b.name) || (d.channel === b.name && d.by === a.name))) return
    let run = 0, longest = 0
    strong[i]!.forEach((s, f) => { run = s && strong[j]![f] ? run + 1 : 0; longest = Math.max(longest, run) })
    if ((longest * FRAME) / SAMPLE_RATE > 0.4) out.push(finding('mix/low-end-clash', `"${a.name}" and "${b.name}" are both strong below 120 Hz, which turns to mud.`, `Write t.duck('${b.name}', { by: '${a.name}' }), or move one of them up an octave.`, { layer: b.name, ...b.place }))
  }))
  return out
}

const mean = (x: Float32Array): number => x.reduce((a, v) => a + v, 0) / Math.max(1, x.length)
const power = (x: Float32Array): number => x.reduce((a, v) => a + v * v, 0) / Math.max(1, x.length)

/** Check rendered audio for problems that cannot be seen in the source. */
export const lintAudio = (r: Rendered): Finding[] => {
  const out: Finding[] = []
  const alive = r.layers.filter((l) => {
    const where = { layer: l.name, time: l.start, ...l.place }
    if (l.nonFinite > 0) {
      out.push(finding('audio/invalid', `"${l.name}" produced ${l.nonFinite} samples that are not numbers.`, 'Look for division by zero, or feedback of 1 or more.', where))
      return false
    }
    if (!(l.rawDb > -90)) {
      out.push(finding('audio/silent', `"${l.name}" makes no sound.`, 'Check its envelope and gate, or raise the output of the custom graph.', where))
      return false
    }
    if (l.dull) out.push(finding('voice/dull-source', `The sound behind "${l.name}" is too dull to form words.`, 'Use one with more high frequencies, such as noise, strings or metal.', where))
    for (const ch of [l.audio.left, l.audio.right]) {
      const rms = Math.sqrt(power(ch))
      const peak = ch.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      if (rms > 1e-4 && Math.abs(mean(ch)) > 0.1 * rms) {
        out.push(finding('audio/dc-offset', `"${l.name}" is not centred on zero.`, 'Add a high-pass filter at 20 Hz, or remove the constant from the graph.', where))
        break
      }
      if (peak > 0 && Math.max(Math.abs(ch[0]!), Math.abs(ch.at(-1)!)) > 0.02 * peak) {
        const end = Math.abs(ch[0]!) > 0.02 * peak ? 'starts' : 'ends'
        out.push(finding('audio/edge-click', `"${l.name}" ${end} abruptly, which clicks.`, 'Give its envelope an attack of 2 ms or more, and let it reach zero before the end.', where))
        break
      }
    }
    return true
  })

  if (alive.length > 1) {
    const energies = alive.map((l) => bandEnergies(l.audio))
    alive.forEach((l, i) => {
      if (heardShare(i, alive, energies) < 0.05) {
        out.push(finding('mix/masked-layer', `"${l.name}" is buried under the other sounds.`, 'Raise its level, move it in time, or lower what plays over it.', { layer: l.name, time: l.start, ...l.place }))
      }
    })
    if (r.ducks !== undefined) out.push(...lowEndClashes(alive, energies, r.ducks))
  }
  if ((r.quietDb ?? 0) > 6 && alive.length > 1) {
    const tallest = alive.reduce((m, l) => (peakOf(l.audio) > peakOf(m.audio) ? l : m), alive[0]!)
    out.push(finding('mix/spiky-layer', `Peaks in "${tallest.name}" keep the mix ${r.quietDb!.toFixed(0)} dB quieter than music usually is.`, 'Lower its level, or raise the others.', { layer: tallest.name, ...tallest.place }))
  }

  const peak = truePeakDb(r.left, r.right)
  if (peak > r.targetDb + 0.1) out.push(finding('audio/clipped', `The mix peaks at ${peak.toFixed(1)} dBTP; the limit is ${r.targetDb}.`, 'Lower the loudest sound.'))
  // A proper ending falls away over its last moments; a cut stays level until the final sample.
  const level = (from: number, to: number) => Math.sqrt((power(r.left.slice(from, to)) + power(r.right.slice(from, to))) / 2)
  const n = r.left.length
  const last = level(n - samples(0.001), n)
  if (toDb(last) > -55 && last > 0.3 * level(n - samples(0.021), n - samples(0.001))) out.push(finding('audio/tail-cut', 'The file stops while something is still sounding.', 'Remove duration, or make it longer.', { time: r.left.length / SAMPLE_RATE }))
  const stereo = (power(r.left) + power(r.right)) / 2
  const mono = power(r.left.map((v, i) => (v + r.right[i]!) / 2))
  if (stereo > 0 && mono < stereo / 4) out.push(finding('mix/mono-loss', 'The mix nearly cancels itself out on a phone speaker.', 'Avoid opposite signals in left and right; use less width.'))
  return out.filter((f) => !r.allow.includes(f.code))
}
