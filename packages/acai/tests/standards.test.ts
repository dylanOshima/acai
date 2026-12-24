import { describe, expect, it } from 'vitest'
import { fft } from '../src/fft'
import { integratedLufs, truePeakDb } from '../src/loudness'
import { playPattern } from '../src/pattern'
import { chordOf, midiOf, nameOf } from '../src/pitch'
import { decodeWav, encodeWav } from '../src/wav'
import { custom } from '../src/index'
import { peakFreq } from './helpers'

const sine = (hz: number, seconds: number, gain = 1, phase = 0) => Float32Array.from({ length: seconds * 48000 }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / 48000 + phase))
const db = (v: number) => 10 ** (v / 20)

describe('fft', () => {
  it('matches the sum it stands for, and undoes itself', () => {
    const n = 64, x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * i)), re = x.slice(), im = new Float64Array(n)
    fft(re, im)
    for (const k of [0, 1, 17, 63]) {
      expect(re[k]).toBeCloseTo(x.reduce((s, v, i) => s + v * Math.cos((2 * Math.PI * i * k) / n), 0), 9)
      expect(im[k]).toBeCloseTo(-x.reduce((s, v, i) => s + v * Math.sin((2 * Math.PI * i * k) / n), 0), 9)
    }
    fft(im, re)
    re.forEach((v, i) => expect(v / n).toBeCloseTo(x[i]!, 12))
  })
  it('refuses other lengths', () => expect(() => fft(new Float64Array(12), new Float64Array(12))).toThrow(/power of two/))
})

describe('loudness, against the EBU Tech 3341 test signals', () => {
  it('a 1 kHz tone at -23 dBFS in both channels is -23 LUFS', () => { const x = sine(1000, 20, db(-23)); expect(integratedLufs(x, x)).toBeCloseTo(-23, 1) })
  it('leaves out quiet stretches', () => {
    const x = Float32Array.from([...sine(1000, 10, db(-36)), ...sine(1000, 60, db(-23)), ...sine(1000, 10, db(-36))])
    expect(Math.abs(integratedLufs(x, x) + 23)).toBeLessThan(0.1)
  })
  it('silence and very short sounds have none', () => { expect(integratedLufs(new Float32Array(48000), new Float32Array(48000))).toBe(-Infinity); expect(integratedLufs(sine(1000, 0.3), sine(1000, 0.3))).toBe(-Infinity) })
  it('finds a peak that falls between samples', () => { const x = sine(12000, 0.5, 0.5, Math.PI / 4); expect(Math.abs(truePeakDb(x, x) + 6.02)).toBeLessThan(0.3) })
})

describe('WAV', () => {
  it('writes 24 bits that read back', () => {
    const a = { left: sine(440, 0.1, 0.5), right: sine(660, 0.1, 0.5) }, b = decodeWav(encodeWav(a, 48000))
    expect(b.sampleRate).toBe(48000)
    b.right.forEach((v, i) => expect(Math.abs(v - a.right[i]!)).toBeLessThan(2 ** -23))
  })
  it('refuses what it cannot read', () => expect(() => decodeWav(Buffer.from('not audio at all'))).toThrow())
})

describe('patterns', () => {
  const seen = (text: string, bars = 1) => playPattern(text, bars).map((e) => `${e.word} ${Number(e.start.toFixed(3))}-${Number(e.end.toFixed(3))}`)
  it.each([
    ['a b', 1, ['a 0-0.5', 'b 0.5-1']],
    ['a@3 b', 1, ['a 0-0.75', 'b 0.75-1']],
    ['<a [b ~]>', 2, ['a 0-1', 'b 1-1.5']],
    ['<a b>*2', 1, ['a 0-0.5', 'b 0.5-1']],
    ['a!2', 1, ['a 0-0.5', 'a 0.5-1']],
    ['a/2', 3, ['a 0-2', 'a 2-4']],
    ['<a@2 b>', 4, ['a 0-2', 'b 2-3', 'a 3-5']],
    ['[a,b]', 1, ['a 0-1', 'b 0-1']],
    ['C/E', 1, ['C/E 0-1']],
  ] as const)('%s', (text, bars, wanted) => expect(seen(text, bars)).toEqual(wanted))
  it.each([['a(3,8)', 'x..x..x.'], ['a(5,8)', 'x.xx.xx.'], ['a(5,8,2)', 'xx.xx.x.'], ['a(4,16)', 'x...x...x...x...']])('%s', (text, steps) => {
    const n = steps.length, on = new Set(playPattern(text, 1).map((e) => Math.round(e.start * n)))
    expect(Array.from({ length: n }, (_, i) => (on.has(i) ? 'x' : '.')).join('')).toBe(steps)
  })
  it.each([['[a b', /never closed; add \]/], ['a )', /out of place/], ['a*x', /whole number/], ['a(3)', /hits and steps/]])('explains %s', (text, why) => expect(() => playPattern(text, 1)).toThrow(why))
})

describe('notes and chords', () => {
  it('names and numbers agree', () => { expect([midiOf('c4'), midiOf('bb1'), midiOf('F#5'), midiOf('cb4'), midiOf('h2'), midiOf('c')]).toEqual([60, 34, 78, 59, undefined, undefined]); expect(nameOf(34)).toBe('bb1') })
  it.each([
    ['C', '0 4 7'], ['Cm', '0 3 7'], ['Cmaj7', '0 4 7 11'], ['Cm7', '0 3 7 10'], ['C7', '0 4 7 10'], ['Cdim7', '0 3 6 9'], ['Cm7b5', '0 3 6 10'], ['Caug', '0 4 8'],
    ['Csus4', '0 5 7'], ['C9sus4', '0 2 5 7 10'], ['Cadd9', '0 2 4 7'], ['C6', '0 4 7 9'], ['Cm9', '0 2 3 7 10'], ['C7#9', '0 3 4 7 10'], ['CmMaj7', '0 3 7 11'], ['C5', '0 7'], ['Bb', '2 5 10'],
  ])('%s', (name, classes) => expect([...new Set(chordOf(name)!.map((n) => n % 12))].sort((a, b) => a - b).join(' ')).toBe(classes))
  it('puts a slash note first, and refuses nonsense', () => { expect(chordOf('C/E')![0]! % 12).toBe(4); expect([chordOf('Xq'), chordOf('Cfoo'), chordOf('')]).toEqual([undefined, undefined, undefined]) })
})

describe('custom graphs', () => {
  const play = (build: Parameters<typeof custom>[1], options = {}) => custom({ duration: 0.5, hold: 0.25, ...options }, build).render({ seed: 1 })
  const level = (x: Float32Array, from: number, to: number) => Math.sqrt(x.slice(from * 48000, to * 48000).reduce((a, v) => a + v * v, 0) / ((to - from) * 48000))
  it('filters', () => {
    const whole = level(play(({ noise }) => noise()).left, 0, 0.5)
    expect(level(play(({ noise, lowpass }) => lowpass(noise(), 500)).left, 0, 0.5)).toBeLessThan(whole / 4)
    expect(level(play(({ noise, highpass }) => highpass(noise(), 12000)).left, 0, 0.5)).toBeLessThan(whole)
  })
  it('an envelope follows the gate', () => {
    const { left } = play(({ gate, adsr, sine }) => sine(440).mul(adsr(gate, { a: 0.01, d: 0.05, s: 0.5, r: 0.05 })))
    expect(level(left, 0.15, 0.24)).toBeCloseTo(0.5 / Math.SQRT2, 1)
    expect(level(left, 0.35, 0.45)).toBeLessThan(0.001)
  })
  it('a signal can move a pitch, and be used twice', () => {
    const { left } = play(({ sine }) => { const s = sine(sine(5).mul(0).add(660)); return s.mul(0.5).add(s.mul(0.5)) })
    expect(peakFreq({ left, right: left }, 100, 2000)).toBeCloseTo(660, 0)
  })
  it('delays, and can differ left and right', () => {
    const { left, right } = play(({ gate, delay, sine }) => { const s = sine(440).mul(gate); return [s, delay(s, 0.2)] })
    expect(level(left, 0, 0.1)).toBeGreaterThan(0.5)
    expect(level(right, 0, 0.19)).toBe(0)
    expect(level(right, 0.21, 0.4)).toBeGreaterThan(0.5)
  })
})
