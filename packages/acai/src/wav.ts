import type { Stereo } from './audio'

/** Stereo audio as a 24-bit WAV file. */
export const encodeWav = ({ left, right }: Stereo, rate: number): Buffer => {
  const frame = 6, size = left.length * frame
  const out = Buffer.alloc(44 + size)
  out.write('RIFF', 0, 'latin1')
  out.writeUInt32LE(36 + size, 4)
  out.write('WAVEfmt ', 8, 'latin1')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20) // whole numbers
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * frame, 28)
  out.writeUInt16LE(frame, 32)
  out.writeUInt16LE(24, 34)
  out.write('data', 36, 'latin1')
  out.writeUInt32LE(size, 40)
  const top = 2 ** 23
  for (let i = 0; i < left.length; i++) {
    for (const [side, v] of [left[i]!, right[i]!].entries()) out.writeIntLE(Math.max(-top, Math.min(top - 1, Math.round(v * top))), 44 + i * frame + side * 3, 3)
  }
  return out
}

/** Read a WAV file with one or two channels. Throws on kinds it does not know. */
export const decodeWav = (file: Buffer): Stereo & { sampleRate: number } => {
  if (file.length < 12 || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE') throw new Error('not a WAV file')
  let format: { float: boolean; channels: number; rate: number; bits: number } | undefined
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString('latin1', at, at + 4), size = file.readUInt32LE(at + 4), body = at + 8
    if (id === 'fmt ') {
      const tag = file.readUInt16LE(body)
      const kind = tag === 0xfffe ? file.readUInt16LE(body + 24) : tag // the extended form keeps the real kind further on
      format = { float: kind === 3, channels: file.readUInt16LE(body + 2), rate: file.readUInt32LE(body + 4), bits: file.readUInt16LE(body + 14) }
      if (kind !== 1 && kind !== 3) throw new Error('a compressed WAV')
    } else if (id === 'data') {
      if (format === undefined) throw new Error('a WAV without a format')
      const { float, channels, rate, bits } = format, bytes = bits / 8
      if (channels < 1 || channels > 2 || !(float ? [32, 64] : [16, 24, 32]).includes(bits)) throw new Error('an unusual WAV')
      const read = float ? (p: number) => (bits === 32 ? file.readFloatLE(p) : file.readDoubleLE(p)) : (p: number) => file.readIntLE(p, bytes) / 2 ** (bits - 1)
      const n = Math.floor(Math.min(size, file.length - body) / (bytes * channels))
      const channel = (c: number) => Float32Array.from({ length: n }, (_, i) => read(body + (i * channels + c) * bytes))
      const left = channel(0)
      return { sampleRate: rate, left, right: channels === 2 ? channel(1) : left.slice() }
    }
    at = body + size + (size % 2)
  }
  throw new Error('a WAV without sound')
}
