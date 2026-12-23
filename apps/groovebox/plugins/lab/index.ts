import type { InstrumentInstance, InstrumentPlugin, Param } from '../../src/types';

// The `lab` teaching synth (spec §4 "The lab synth"). An 8-voice poly synth whose sound is
// fully described by `describe(params)` so widgets can draw computed views that match the audio.
//
// Signal path: voices (PeriodicWave osc or noise -> ADSR gain) -> biquad (LP/HP) -> tremolo
// -> amp -> master (x0.5) -> hard clipper at ±0.5 (−6 dBFS cap) -> output.
// The waveform is normalised to peak 1, so a single voice at amp 1 peaks at exactly 0.5 and
// the clipper only engages when voices pile up or the filter resonates.

const TAU = 2 * Math.PI;

const PARAMS: Param[] = [
  { id: 'wave', label: 'Wave', min: 0, max: 4, default: 0 }, // 0 sine 1 tri 2 square 3 saw 4 noise
  { id: 'follow', label: 'Follow keys', min: 0, max: 1, default: 1 }, // 0 fixed 1 keys
  { id: 'freq', label: 'Frequency', min: 20, max: 2000, default: 220 },
  { id: 'amp', label: 'Amplitude', min: 0, max: 1, default: 0.5 },
  { id: 'phase', label: 'Phase', min: 0, max: TAU, default: 0 },
  { id: 'harmonics', label: 'Harmonics', min: 1, max: 32, default: 1 },
  { id: 'rolloff', label: 'Rolloff', min: 0.5, max: 3, default: 1 },
  { id: 'attack', label: 'Attack', min: 0.001, max: 4, default: 0.01 },
  { id: 'decay', label: 'Decay', min: 0.001, max: 4, default: 0.2 },
  { id: 'sustain', label: 'Sustain', min: 0, max: 1, default: 0.8 },
  { id: 'release', label: 'Release', min: 0.005, max: 8, default: 0.3 },
  { id: 'cutoff', label: 'Cutoff', min: 20, max: 20000, default: 20000 },
  { id: 'reso', label: 'Resonance', min: 0, max: 20, default: 0 },
  { id: 'ftype', label: 'Filter type', min: 0, max: 1, default: 0 }, // 0 LP 1 HP
  { id: 'lfoRate', label: 'LFO rate', min: 0.1, max: 20, default: 2 },
  { id: 'lfoDepth', label: 'LFO depth', min: 0, max: 1, default: 0 },
  { id: 'lfoTarget', label: 'LFO target', min: 0, max: 2, default: 0 }, // 0 amp 1 cutoff 2 pitch
];

const INTEGER_PARAMS = new Set(['wave', 'follow', 'harmonics', 'ftype', 'lfoTarget']);
const MAX_VOICES = 8;
const OUTPUT_CAP = 0.5; // −6 dBFS
const NON_SINE_PARTIALS = 64;
const LFO_CUTOFF_CENTS = 2400; // full depth sweeps the cutoff ±2 octaves
const LFO_PITCH_CENTS = 200; // full depth bends pitch ±2 semitones
const DRONE_VELOCITY = 127;

export type LabParams = Record<string, number>;

export type LabDescription = {
  partials: { freq: number; amp: number }[];
  envelope: { attack: number; decay: number; sustain: number; release: number };
};

export type LabInstance = InstrumentInstance & {
  /** Lesson drone: hold a tone at `freq` without any key (on) or let it go (off). */
  hold(on: boolean, time?: number): void;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const freqOf = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

function normalise(raw: Partial<LabParams>): LabParams {
  const p: LabParams = {};
  for (const d of PARAMS) {
    const v = raw[d.id];
    const x = typeof v === 'number' && Number.isFinite(v) ? clamp(v, d.min, d.max) : d.default;
    p[d.id] = INTEGER_PARAMS.has(d.id) ? Math.round(x) : x;
  }
  return p;
}

/**
 * Signed sine-series amplitudes c[n] (index 0 unused) for the waveform, already scaled so the
 * time-domain wave peaks at 1. Empty for noise.
 */
function seriesFor(p: LabParams): number[] {
  const c: number[] = [0];
  switch (p.wave) {
    case 0:
      for (let n = 1; n <= p.harmonics; n++) c.push(1 / Math.pow(n, p.rolloff));
      break;
    case 1: // triangle: odd harmonics, alternating sign, 1/n²
      for (let n = 1; n <= NON_SINE_PARTIALS; n++) {
        c.push(n % 2 ? ((8 / (Math.PI * Math.PI)) * ((n - 1) / 2 % 2 ? -1 : 1)) / (n * n) : 0);
      }
      break;
    case 2: // square: odd harmonics, 1/n
      for (let n = 1; n <= NON_SINE_PARTIALS; n++) c.push(n % 2 ? 4 / (Math.PI * n) : 0);
      break;
    case 3: // saw: all harmonics, alternating sign, 1/n
      for (let n = 1; n <= NON_SINE_PARTIALS; n++) c.push(((n % 2 ? 1 : -1) * 2) / (Math.PI * n));
      break;
    default:
      return [];
  }
  // Normalise to a peak of 1 (time shift does not change the peak, so phase is irrelevant here).
  const N = 4096;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const th = (TAU * i) / N;
    let s = 0;
    for (let n = 1; n < c.length; n++) if (c[n]) s += c[n] * Math.sin(n * th);
    peak = Math.max(peak, Math.abs(s));
  }
  return peak > 0 ? c.map((x) => x / peak) : c;
}

/**
 * Complex response of the Web Audio lowpass/highpass biquad (Q in dB) at frequency f, as
 * magnitude and phase (radians). Widgets use it to draw the filtered wave as it sounds.
 */
export function filterResponse(
  f: number,
  params: Partial<LabParams>,
  sampleRate = 48000,
): { mag: number; phase: number } {
  const p = normalise(params);
  const nyq = sampleRate / 2;
  const f0 = clamp(p.cutoff, 0, nyq);
  const w0 = (TAU * f0) / sampleRate;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.pow(10, p.reso / 20));
  const [b0, b1, b2] = p.ftype === 1
    ? [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
    : [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
  const [a0, a1, a2] = [1 + alpha, -2 * cw, 1 - alpha];
  const w = (TAU * f) / sampleRate;
  // H(e^jw) = (b0 + b1 e^-jw + b2 e^-2jw) / (a0 + a1 e^-jw + a2 e^-2jw)
  const nr = b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w), ni = -(b1 * Math.sin(w) + b2 * Math.sin(2 * w));
  const dr = a0 + a1 * Math.cos(w) + a2 * Math.cos(2 * w), di = -(a1 * Math.sin(w) + a2 * Math.sin(2 * w));
  const den = Math.hypot(dr, di);
  if (!(den > 0)) return { mag: 0, phase: 0 };
  return { mag: Math.hypot(nr, ni) / den, phase: Math.atan2(ni, nr) - Math.atan2(di, dr) };
}

function biquadMagnitude(f: number, p: LabParams, sampleRate: number): number {
  return filterResponse(f, p, sampleRate).mag;
}

/**
 * Pure analytic description of the sound for computed widgets. Partial amplitudes are output
 * sample amplitudes at full velocity with the envelope at 1 (multiply by `envelope.sustain`
 * for the held level); they include the output scaling and the filter response. The LFO is
 * not included. In keys mode (`follow` = 1) the fundamental is `opts.note` (default A4).
 */
export function describe(
  params: Partial<LabParams>,
  opts: { note?: number; sampleRate?: number } = {},
): LabDescription {
  const p = normalise(params);
  const sampleRate = opts.sampleRate ?? 48000;
  const f1 = p.follow === 1 ? freqOf(opts.note ?? 69) : p.freq;
  const c = seriesFor(p);
  const partials: { freq: number; amp: number }[] = [];
  for (let n = 1; n < c.length; n++) {
    const freq = n * f1;
    if (freq >= sampleRate / 2) break;
    if (!c[n]) continue;
    partials.push({ freq, amp: OUTPUT_CAP * p.amp * Math.abs(c[n]) * biquadMagnitude(freq, p, sampleRate) });
  }
  return {
    partials,
    envelope: { attack: p.attack, decay: p.decay, sustain: p.sustain, release: p.release },
  };
}

type Voice = {
  key: number | 'fixed';
  src: OscillatorNode | AudioBufferSourceNode;
  osc: OscillatorNode | null; // same node as src when the voice is tonal; null for noise
  env: GainNode;
  t0: number;
  peak: number;
  attack: number;
  decay: number;
  sustain: number;
  released: boolean;
};

function levelAt(v: Voice, t: number): number {
  const dt = t - v.t0;
  if (dt <= 0) return 0;
  if (dt < v.attack) return (v.peak * dt) / v.attack;
  if (dt < v.attack + v.decay) return v.peak + (v.peak * v.sustain - v.peak) * ((dt - v.attack) / v.decay);
  return v.peak * v.sustain;
}

function createLab(ctx: BaseAudioContext): LabInstance {
  let p = normalise({});

  // Output chain.
  const filter = ctx.createBiquadFilter();
  const trem = ctx.createGain();
  const ampGain = ctx.createGain();
  const master = ctx.createGain();
  const clipper = ctx.createWaveShaper();
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) curve[i] = clamp(-1 + (2 * i) / 1024, -OUTPUT_CAP, OUTPUT_CAP);
  clipper.curve = curve;
  master.gain.value = OUTPUT_CAP;
  filter.connect(trem).connect(ampGain).connect(master).connect(clipper);

  // LFO with one depth gain per target; only the selected target's gain is non-zero.
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  const lfoAmp = ctx.createGain();
  const lfoCut = ctx.createGain();
  const lfoPitch = ctx.createGain();
  lfo.connect(lfoAmp).connect(trem.gain);
  lfo.connect(lfoCut).connect(filter.detune);
  lfo.connect(lfoPitch);
  lfo.start(0);

  // Deterministic looping white noise.
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate);
  {
    const d = noise.getChannelData(0);
    let s = 0x12345678;
    for (let i = 0; i < d.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      d[i] = s / 0x80000000 - 1;
    }
  }

  let wave: PeriodicWave | null = null;
  function buildWave() {
    const c = seriesFor(p);
    if (!c.length) { wave = null; return; }
    // sin(n(θ+φ)) = cos(nφ)·sin(nθ) + sin(nφ)·cos(nθ): imag holds sine terms, real cosine terms.
    const real = new Float32Array(c.length);
    const imag = new Float32Array(c.length);
    for (let n = 1; n < c.length; n++) {
      real[n] = c[n] * Math.sin(n * p.phase);
      imag[n] = c[n] * Math.cos(n * p.phase);
    }
    wave = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
  }

  function applyStatic(time: number) {
    filter.type = p.ftype === 1 ? 'highpass' : 'lowpass';
    filter.frequency.setValueAtTime(p.cutoff, time);
    filter.Q.setValueAtTime(p.reso, time);
    ampGain.gain.setValueAtTime(p.amp, time);
    lfo.frequency.setValueAtTime(p.lfoRate, time);
    const d = p.lfoDepth;
    trem.gain.setValueAtTime(p.lfoTarget === 0 ? 1 - d / 2 : 1, time);
    lfoAmp.gain.setValueAtTime(p.lfoTarget === 0 ? d / 2 : 0, time);
    lfoCut.gain.setValueAtTime(p.lfoTarget === 1 ? d * LFO_CUTOFF_CENTS : 0, time);
    lfoPitch.gain.setValueAtTime(p.lfoTarget === 2 ? d * LFO_PITCH_CENTS : 0, time);
  }

  buildWave();
  applyStatic(0);

  let voices: Voice[] = [];
  let fixedVoice: Voice | null = null;
  const held = new Map<number, number>(); // fixed mode: key -> velocity
  let drone = false;

  function startVoice(key: Voice['key'], freq: number, vel: number, time: number): Voice {
    let src: OscillatorNode | AudioBufferSourceNode;
    let osc: OscillatorNode | null = null;
    if (wave) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.frequency.setValueAtTime(freq, time);
      lfoPitch.connect(o.detune);
      src = osc = o;
    } else {
      const b = ctx.createBufferSource();
      b.buffer = noise;
      b.loop = true;
      src = b;
    }
    const env = ctx.createGain();
    const v: Voice = {
      key, src, osc, env, t0: time,
      peak: clamp(vel, 0, 127) / 127,
      attack: p.attack, decay: p.decay, sustain: p.sustain,
      released: false,
    };
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(v.peak, time + v.attack);
    env.gain.linearRampToValueAtTime(v.peak * v.sustain, time + v.attack + v.decay);
    src.connect(env).connect(filter);
    src.start(time);
    voices.push(v);
    return v;
  }

  function destroy(v: Voice) {
    voices = voices.filter((x) => x !== v);
    if (fixedVoice === v) fixedVoice = null;
    if (v.osc) {
      try { lfoPitch.disconnect(v.osc.detune); } catch { /* not connected */ }
    }
    for (const n of [v.src, v.env]) {
      try { n.disconnect(); } catch { /* already disconnected */ }
    }
  }

  function release(v: Voice, time: number) {
    if (v.released) return;
    v.released = true;
    if (fixedVoice === v) fixedVoice = null;
    const t = Math.max(time, v.t0);
    const level = levelAt(v, t);
    // The envelope is piecewise linear, so cancelling events from t and ramping (from the last
    // surviving event) to the level the envelope has at t retraces the same line: the release
    // starts from the current level with no jump, and works without cancelAndHoldAtTime.
    v.env.gain.cancelScheduledValues(t);
    v.env.gain.linearRampToValueAtTime(level, t);
    v.env.gain.linearRampToValueAtTime(0, t + p.release);
    v.src.stop(t + p.release + 0.02);
    v.src.onended = () => destroy(v);
  }

  function kill(v: Voice) {
    try { v.src.stop(); } catch { /* not started or already stopped */ }
    destroy(v);
  }

  /** Fixed tone gate: drone, or (in fixed mode) any key held. */
  function updateFixed(time: number) {
    const gate = drone || (p.follow === 0 && held.size > 0);
    if (gate && !fixedVoice) {
      const vel = drone ? DRONE_VELOCITY : held.values().next().value ?? DRONE_VELOCITY;
      stealIfFull(time);
      fixedVoice = startVoice('fixed', p.freq, vel, time);
    } else if (!gate && fixedVoice) {
      release(fixedVoice, time);
    }
  }

  function stealIfFull(time: number) {
    const active = voices.filter((x) => !x.released);
    if (active.length >= MAX_VOICES) release(active.find((x) => x !== fixedVoice) ?? active[0], time);
  }

  return {
    output: clipper,
    noteOn(note, vel, time) {
      if (p.follow === 0) {
        held.set(note, vel);
        updateFixed(time);
        return;
      }
      const same = voices.find((x) => x.key === note && !x.released);
      if (same) release(same, time);
      stealIfFull(time);
      startVoice(note, freqOf(note), vel, time);
    },
    noteOff(note, time) {
      if (held.delete(note)) {
        updateFixed(time);
        return;
      }
      const v = voices.find((x) => x.key === note && !x.released);
      if (v) release(v, time);
    },
    hold(on, time = ctx.currentTime) {
      drone = on;
      updateFixed(time);
    },
    setParam(id, value, time) {
      if (!PARAMS.some((d) => d.id === id)) return;
      const prev = p;
      p = normalise({ ...p, [id]: value });
      if (id === 'wave' || id === 'phase' || id === 'harmonics' || id === 'rolloff') {
        buildWave();
        for (const v of [...voices]) {
          if (wave && v.osc) v.osc.setPeriodicWave(wave);
          else if (!v.released && (wave !== null) !== (v.osc !== null)) {
            // Tone <-> noise: a source node cannot change kind, so restart the held voice.
            const { key } = v;
            const vel = v.peak * 127;
            release(v, time);
            const next = startVoice(key, key === 'fixed' ? p.freq : freqOf(key), vel, time);
            if (key === 'fixed') fixedVoice = next;
          }
        }
      } else if (id === 'freq') {
        fixedVoice?.osc?.frequency.setValueAtTime(p.freq, time);
      } else if (id === 'follow' && p.follow !== prev.follow) {
        for (const v of [...voices]) if (v !== fixedVoice) release(v, time);
        held.clear();
        updateFixed(time);
      } else {
        applyStatic(time);
      }
      // attack/decay/sustain/release apply to notes started (or released) afterwards.
    },
    allNotesOff() {
      held.clear();
      drone = false;
      for (const v of [...voices]) kill(v);
    },
    dispose() {
      held.clear();
      drone = false;
      for (const v of [...voices]) kill(v);
      try { lfo.stop(); } catch { /* already stopped */ }
      for (const n of [lfo, lfoAmp, lfoCut, lfoPitch, filter, trem, ampGain, master, clipper]) n.disconnect();
    },
  };
}

const lab: Omit<InstrumentPlugin, 'create'> & { create(ctx: BaseAudioContext): LabInstance } = {
  kind: 'instrument',
  id: 'lab',
  name: 'Lab',
  params: PARAMS,
  create: createLab,
};

export default lab;
