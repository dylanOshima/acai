import { rng, SAMPLE_RATE, subSeed } from './audio'
import { filter, oscillator, type Wave } from './shape'

/** A signal, or a fixed number. */
export type Input = Sig | number

/** One stream of samples. Combine signals with these methods. */
export class Sig {
  private frame = -1
  private value = 0
  /** @internal */
  constructor(private readonly next: () => number) {}
  /** The value at a frame. A signal used twice is still worked out once. @internal */
  at(frame: number): number {
    if (frame !== this.frame) {
      this.frame = frame
      this.value = this.next()
    }
    return this.value
  }
  mul(other: Input): Sig { return combine('mul', this, other, (a, b) => a * b) }
  add(other: Input): Sig { return combine('add', this, other, (a, b) => a + b) }
  sub(other: Input): Sig { return combine('sub', this, other, (a, b) => a - b) }
  /** Push into soft distortion: 1 is gentle, 10 is harsh. */
  drive(amount: Input): Sig { return combine('drive', this, amount, (a, b) => Math.tanh(a * b)) }
}

/** The frame being worked out. Graphs run one at a time. */
let now = 0
const read = (where: string, input: Input): (() => number) => {
  if (input instanceof Sig) return () => input.at(now)
  if (typeof input !== 'number' || !Number.isFinite(input)) throw new Error(`${where} needs a signal or a finite number, not ${String(input)}`)
  return () => input
}
const combine = (where: string, a: Input, b: Input, f: (a: number, b: number) => number): Sig => {
  const [x, y] = [read(where, a), read(where, b)]
  return new Sig(() => f(x(), y()))
}

export interface Envelope {
  /** Seconds to rise. */ a?: number
  /** Seconds to settle. */ d?: number
  /** Level while held, 0 to 1. */ s?: number
  /** Seconds to die away after the gate closes. */ r?: number
}

const building = (freq: number, hold: number, seed: number) => {
  let noises = 0
  const wave = (kind: Wave) => (hz: Input): Sig => {
    const f = read(kind === 'saw' || kind === 'square' ? kind : 'sine', hz), osc = oscillator(kind)
    return new Sig(() => osc(Math.min(20000, Math.max(0, f()))))
  }
  const pass = (mode: 'low' | 'band' | 'high') => (input: Input, hz: Input, q = 0.7): Sig => {
    const x = read(`${mode}pass`, input), f = read(`${mode}pass`, hz)
    if (!(q > 0)) throw new Error(`${mode}pass needs a q above 0, not ${q}`)
    const run = filter(q)
    return new Sig(() => run(x(), Math.min(20000, Math.max(10, f())))[mode])
  }
  return {
    /** The note being played; `freq` is the `pitch` option in Hz. */
    note: { freq },
    /** 1 while the note is held, then 0. */
    gate: new Sig(() => (now < hold * SAMPLE_RATE ? 1 : 0)),
    /** Oscillators. Give a pitch in Hz, or a signal that moves it. */
    sine: wave('sine'), saw: wave('saw'), square: wave('square'),
    /** White noise. Every call makes its own. */
    noise: (): Sig => {
      const random = rng(subSeed(seed, noises++))
      return new Sig(() => random() * 2 - 1)
    },
    /** Filters: a signal, a frequency in Hz, and `q`, how strongly the corner rings. */
    lowpass: pass('low'), bandpass: pass('band'), highpass: pass('high'),
    /** A level that rises and falls with the gate. */
    adsr: (gate: Input, { a = 0.005, d = 0.1, s = 0.7, r = 0.2 }: Envelope = {}): Sig => {
      const open = read('adsr', gate)
      for (const v of [a, d, s, r]) if (!(v >= 0)) throw new Error('adsr needs numbers of 0 or more')
      const falls = (seconds: number) => 1 - 10 ** (-3 / Math.max(1, seconds * SAMPLE_RATE)) // 60 dB in that time
      const rise = 1 / Math.max(1, a * SAMPLE_RATE), settle = falls(d), release = falls(r)
      let level = 0, risen = false
      return new Sig(() => {
        if (open() <= 0) { risen = false; return (level -= level * release) }
        if (!risen) {
          level = Math.min(1, level + rise)
          risen = level >= 1
        } else level += (s - level) * settle
        return level
      })
    },
    /** Repeats: `feedback` from 0 to 0.95 is how much of each returns. The input itself is left out. */
    delay: (input: Input, seconds: number, feedback = 0): Sig => {
      const x = read('delay', input)
      if (!(seconds > 0 && seconds <= 5)) throw new Error('delay needs a time from 0 to 5 seconds')
      if (!(feedback >= 0 && feedback <= 0.95)) throw new Error('delay needs feedback from 0 to 0.95')
      const line = new Float64Array(Math.max(1, Math.round(seconds * SAMPLE_RATE)))
      let at = 0
      return new Sig(() => {
        const out = line[at]!
        line[at] = x() + out * feedback
        at = (at + 1) % line.length
        return out
      })
    },
  }
}
/** The parts a custom sound is built from. */
export type Synth = ReturnType<typeof building>
/** One signal for the middle, or a left and a right one. */
export type Built = Sig | readonly [Sig, Sig]

/** Connect a graph. Throws an Error when it is wrong. */
export const connect = (build: (synth: Synth) => Built, freq: number, hold: number, seed: number): readonly [Sig, Sig] => {
  const made = build(building(freq, hold, seed))
  const pair = made instanceof Sig ? [made, made] as const : made
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((p) => p instanceof Sig)) throw new Error('the graph must return a signal, or a left and right pair')
  return pair as readonly [Sig, Sig]
}

export const run = ([left, right]: readonly [Sig, Sig], length: number) => {
  const out = { left: new Float32Array(length), right: new Float32Array(length), nonFinite: 0 }
  const clean = (v: number): number => (Number.isFinite(v) ? v : (out.nonFinite++, 0))
  for (now = 0; now < length; now++) {
    out.left[now] = clean(left.at(now))
    out.right[now] = left === right ? out.left[now]! : clean(right.at(now))
  }
  return out
}
