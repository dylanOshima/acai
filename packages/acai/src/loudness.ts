// Loudness and true peak, as defined by ITU-R BS.1770-4. Everything here runs at 48 kHz.
const RATE = 48000

/** The two K-weighting filters, with the coefficients the standard prints for 48 kHz. */
const SHELF = { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 }
const HIGH_PASS = { b0: 1, b1: -2, b2: 1, a1: -1.99004745483398, a2: 0.99007225036621 }

/** Power of each sample as the ear weighs it, left and right added together. */
export const heardPower = (left: Float32Array, right: Float32Array): Float64Array => {
  const power = new Float64Array(left.length)
  for (const channel of [left, right]) {
    const [p, q] = [SHELF, HIGH_PASS]
    let p1 = 0, p2 = 0, q1 = 0, q2 = 0
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]!
      const y = p.b0 * x + p1
      p1 = p.b1 * x - p.a1 * y + p2
      p2 = p.b2 * x - p.a2 * y
      const z = q.b0 * y + q1
      q1 = q.b1 * y - q.a1 * z + q2
      q2 = q.b2 * y - q.a2 * z
      power[i]! += z * z
    }
  }
  return power
}

const lufs = (power: number): number => -0.691 + 10 * Math.log10(power)
const average = (x: number[]): number => x.reduce((a, b) => a + b, 0) / x.length

/** Loudness of a whole piece in LUFS, leaving out the quiet parts. -Infinity when silent or under 0.4 seconds. */
export const integratedLufs = (left: Float32Array, right: Float32Array): number => {
  const step = RATE / 10 // blocks of 400 ms, one every 100 ms
  const power = heardPower(left, right)
  const tenths = Array.from({ length: Math.floor(power.length / step) }, (_, i) => average([...power.subarray(i * step, (i + 1) * step)]))
  const blocks = tenths.slice(3).map((_, i) => average(tenths.slice(i, i + 4)))
  const audible = blocks.filter((p) => lufs(p) > -70)
  if (audible.length === 0) return -Infinity
  const gate = lufs(average(audible)) - 10
  return lufs(average(audible.filter((p) => lufs(p) > gate)))
}

const REACH = 12
/** Weights that read a signal a quarter, a half and three quarters of the way to the next sample (windowed sinc). */
const BETWEEN = [0.25, 0.5, 0.75].map((part) => {
  const w = Float64Array.from({ length: 2 * REACH }, (_, k) => {
    const d = Math.PI * (part + REACH - 1 - k)
    return (Math.sin(d) / d) * Math.cos(d / (2 * REACH)) ** 2
  })
  const sum = w.reduce((a, b) => a + b, 0)
  return w.map((v) => v / sum)
})

/** The highest point the signal reaches in dB, between samples too, at four times the sample rate. */
export const truePeakDb = (left: Float32Array, right: Float32Array): number => {
  let peak = 0
  for (const x of [left, right]) for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!))
  const worthwhile = peak / 2 // a peak between samples is close to samples that are nearly as high
  for (const x of [left, right]) {
    for (let i = 0; i < x.length - 1; i++) {
      if (Math.abs(x[i]!) < worthwhile && Math.abs(x[i + 1]!) < worthwhile) continue
      for (const w of BETWEEN) {
        let v = 0
        for (let k = 0; k < 2 * REACH; k++) v += w[k]! * (x[i - REACH + 1 + k] ?? 0)
        peak = Math.max(peak, Math.abs(v))
      }
    }
  }
  return 20 * Math.log10(peak)
}
