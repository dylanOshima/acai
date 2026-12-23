import { crc32, deflateSync } from 'node:zlib'

export type Colour = readonly [number, number, number]

// 3 by 5 pixel glyphs, one row per group of three bits.
const FONT: Record<string, readonly number[]> = {
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 7, 1, 7], '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 1, 1, 1], '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
  '.': [0, 0, 0, 0, 2], k: [4, 5, 6, 5, 5], s: [0, 7, 6, 3, 7],
}

/** A small RGB canvas that can be saved as PNG. */
export class Canvas {
  readonly data: Uint8Array
  constructor(readonly width: number, readonly height: number, background: Colour) {
    this.data = new Uint8Array(width * height * 3)
    for (let i = 0; i < this.data.length; i++) this.data[i] = background[i % 3]!
  }
  set(x: number, y: number, c: Colour): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    this.data.set(c, (y * this.width + x) * 3)
  }
  rect(x: number, y: number, w: number, h: number, c: Colour): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c)
  }
  /** Digits, ".", "k" and "s" only: enough for axis labels. */
  text(x: number, y: number, s: string, c: Colour, size = 2): void {
    for (const ch of s) {
      FONT[ch]?.forEach((row, j) => { for (let i = 0; i < 3; i++) if (row & (4 >> i)) this.rect(x + i * size, y + j * size, size, size, c) })
      x += 4 * size
    }
  }
  png(): Uint8Array {
    const row = this.width * 3
    const raw = Buffer.alloc((row + 1) * this.height)
    for (let y = 0; y < this.height; y++) raw.set(this.data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1)
    const chunk = (type: string, body: Uint8Array): Buffer => {
      const out = Buffer.alloc(body.length + 12)
      out.writeUInt32BE(body.length, 0)
      out.write(type, 4, 'latin1')
      out.set(body, 8)
      out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8)
      return out
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(this.width, 0)
    head.writeUInt32BE(this.height, 4)
    head.set([8, 2, 0, 0, 0], 8)
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
  }
}
