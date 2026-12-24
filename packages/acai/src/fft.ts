/** Sines and cosines for each transform size, worked out once. */
const tables = new Map<number, { cos: Float64Array; sin: Float64Array }>()
const tableFor = (n: number) => {
  let t = tables.get(n)
  if (t === undefined) {
    const turn = (_: number, k: number) => (2 * Math.PI * k) / n
    const angles = Float64Array.from({ length: n / 2 }, turn)
    tables.set(n, (t = { cos: angles.map(Math.cos), sin: angles.map(Math.sin) }))
  }
  return t
}

/** Fourier transform in place (radix 2). The length must be a power of two. Swap the arguments for the inverse, unscaled. */
export const fft = (re: Float64Array, im: Float64Array): void => {
  const n = re.length
  if (n < 2 || (n & (n - 1)) !== 0) throw new Error(`fft needs a power of two, not ${n}`)
  // Put the samples in bit-reversed order.
  const shift = 32 - Math.log2(n)
  for (let i = 0; i < n; i++) {
    let j = i
    j = ((j >>> 1) & 0x55555555) | ((j & 0x55555555) << 1)
    j = ((j >>> 2) & 0x33333333) | ((j & 0x33333333) << 2)
    j = ((j >>> 4) & 0x0f0f0f0f) | ((j & 0x0f0f0f0f) << 4)
    j = ((j >>> 8) & 0x00ff00ff) | ((j & 0x00ff00ff) << 8)
    j = ((j >>> 16) | (j << 16)) >>> shift
    if (j > i) {
      const r = re[i]!, m = im[i]!
      re[i] = re[j]!; im[i] = im[j]!
      re[j] = r; im[j] = m
    }
  }
  const { cos, sin } = tableFor(n)
  for (let half = 1; half < n; half *= 2) {
    const stride = n / (2 * half)
    for (let block = 0; block < n; block += 2 * half) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * stride]!, s = sin[k * stride]!
        const a = block + k, b = a + half
        const r = re[b]! * c + im[b]! * s
        const m = im[b]! * c - re[b]! * s
        re[b] = re[a]! - r; im[b] = im[a]! - m
        re[a] = re[a]! + r; im[a] = im[a]! + m
      }
    }
  }
}
