import { describe, expect, it } from 'vitest'
import { truePeakDb } from '../../dsp/src/index'
import { sfx } from '../src/score'
import { render } from '../src/render'
import { momentaryDb } from '../src/audio'
import { tone, noiseSound } from './helpers'

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

describe('render', () => {
  it('is byte-identical for the same score and differs for another seed', () => {
    const make = (seed: number) => render(sfx({ seed }, (s) => { s.at(0, noiseSound(0.3)) }))
    expect(make(1).left).toEqual(make(1).left)
    expect(make(1).left).not.toEqual(make(2).left)
  })
  it('masters effects to a -3 dBTP peak', () => {
    const r = render(sfx({}, (s) => { s.at(0, tone(440, 0.5, 0.01)) }))
    expect(truePeakDb(r.left, r.right, r.sampleRate)).toBeCloseTo(-3, 1)
  })
  it('balances a quiet sound against a loud one before level is applied', () => {
    const r = render(sfx({ room: 0 }, (s) => {
      s.at(0, tone(1000, 0.5, 0.01)); s.at(1, tone(1000, 0.5, 0.9)); s.at(2, tone(1000, 0.5, 0.9), { level: -12 })
    }))
    const [a, b, c] = r.layers.map((l) => momentaryDb(l.audio))
    expect(a! - b!).toBeCloseTo(0, 1)
    expect(b! - c!).toBeCloseTo(12, 1)
  })
  it('places a sound at its start time and length', () => {
    const r = render(sfx({ room: 0 }, (s) => { s.at(0.25, tone(1000, 0.1, 0.5)) }))
    expect(r.left.length).toBe(Math.round(0.35 * 48000))
    expect(peak(r.left.subarray(0, 12000))).toBe(0)
    expect(peak(r.left.subarray(12000, 12100))).toBeGreaterThan(0.1)
  })
  it('pans', () => {
    const r = render(sfx({ room: 0 }, (s) => { s.at(0, tone(1000, 0.2, 0.5), { pan: 1 }) }))
    expect(peak(r.left)).toBeLessThan(1e-4)
    expect(peak(r.right)).toBeGreaterThan(0.5)
  })
  it('adds a decaying stereo room only when asked', () => {
    const tail = (room: number) => {
      const r = render(sfx({ room, duration: 1 }, (s) => { s.at(0, tone(1000, 0.1, 0.5)) }))
      return [peak(r.left.subarray(6000, 9000)), peak(r.left.subarray(30000, 33000)), r.left[7000]! - r.right[7000]!] as const
    }
    expect(tail(0)[0]).toBe(0)
    const [early, late, side] = tail(0.8)
    expect(early).toBeGreaterThan(0.005)
    expect(late).toBeLessThan(early / 2)
    expect(side).not.toBe(0)
  })
  it('stems add up to the mix', () => {
    const r = render(sfx({ room: 0.5 }, (s) => { s.at(0, tone(500, 0.2, 0.5)); s.at(0.1, noiseSound(0.2)) }))
    const stems = r.stems()
    expect(stems.map((s) => s.name)).toEqual(['tone', 'noise', 'room'])
    let worst = 0
    for (let i = 0; i < r.left.length; i++) worst = Math.max(worst, Math.abs(stems.reduce((a, s) => a + s.audio.left[i]!, 0) - r.left[i]!))
    expect(worst).toBeLessThan(1e-5)
  })
})
