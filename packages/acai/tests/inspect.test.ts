import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { sfx } from '../src/score'
import { render } from '../src/render'
import { drawPng, findOnsets, inspect } from '../src/inspect'
import { tone } from './helpers'

const r = render(sfx({ room: 0 }, (s) => { s.at(0.1, tone(1000, 0.2, 0.5)); s.at(0.6, tone(6000, 0.3, 0.5), { level: -10 }) }))

describe('inspect', () => {
  it('finds onsets', () => {
    const on = findOnsets(r)
    expect(on).toHaveLength(2)
    expect(on[0]!.time).toBeCloseTo(0.1, 1); expect(on[1]!.time).toBeCloseTo(0.6, 1)
  })
  it('does not lose a strong sound that follows a weak one closely', () => {
    const close = render(sfx({ room: 0 }, (s) => {
      s.at(0, tone(1000, 0.05, 0.5)); s.at(0.2, tone(1000, 0.02, 0.5), { level: -14 }); s.at(0.23, tone(1000, 0.05, 0.5))
    }))
    const times = findOnsets(close).map((o) => o.time)
    expect(times).toHaveLength(3)
    expect(times[2]).toBeCloseTo(0.23, 2)
  })
  it('hears a click and its landing 11 ms later as one sound', () => {
    const snap = render(sfx({ room: 0 }, (s) => { s.at(0, tone(4000, 0.011, 0.5), { level: -12 }); s.at(0.011, tone(500, 0.1, 0.5)) }))
    expect(findOnsets(snap)).toHaveLength(1)
  })
  it('summarises in numbers', () => {
    const s = inspect(r)
    expect(s).toMatchObject({ durationSeconds: 0.9, peakDb: -3 })
    expect(s.onsets).toHaveLength(2)
    expect(s.onsets[1]!.db).toBeLessThan(-5)
    expect(s.layers[0]!.loudestDb - s.layers[1]!.loudestDb).toBeCloseTo(10, 0)
    expect(s.layers[1]).toMatchObject({ name: 'tone-2', start: 0.6, end: 0.9 })
    expect(s.brightnessHz).toBeGreaterThan(900)
    expect(JSON.parse(JSON.stringify(s))).toEqual(s)
  })
  it('draws a PNG whose spectrogram lights up at the tone', () => {
    const png = Buffer.from(drawPng(r))
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
    const at = png.indexOf('IDAT'); const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)))
    expect(raw.length).toBe(height * (width * 3 + 1))
    const { spectrogram: g } = drawPng.layout
    const light = (time: number, hz: number) => {
      const x = Math.round(g.x + (time / 0.9) * g.width), y = Math.round(g.y + g.height * (1 - Math.log(hz / 40) / Math.log(20000 / 40)))
      const o = y * (width * 3 + 1) + 1 + x * 3
      return raw[o]! + raw[o + 1]! + raw[o + 2]!
    }
    expect(light(0.2, 1000)).toBeGreaterThan(300)
    expect(light(0.2, 8000)).toBeLessThan(150)
    expect(light(0.45, 1000)).toBeLessThan(100)
  })
})
