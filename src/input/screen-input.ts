// On-screen input: computer keyboard + emit helpers for UI widgets. Produces the same
// DecodeResult events as midi-input so downstream routing is source-agnostic.
import type { ControlName, KnobControl, PadControl } from '../types';
import type { DecodeResult } from '../midi-input/profile';

export type ScreenInputOptions = {
  onEvent: (r: DecodeResult) => void;
  target?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  baseOctave?: number; // C4 = MIDI 60
  velocity?: number; // 1..127 for keyboard notes and pads
  onOctave?: (octave: number) => void;
};

export type ScreenInput = {
  stop(): void;
  octave(): number;
  setOctave(o: number): void;
  knob(n: number, value: number): void; // n 1..8, value 0..1
  padDown(control: PadControl, velocity?: number): void;
  padUp(control: PadControl): void;
  noteOn(note: number, velocity?: number): void;
  noteOff(note: number): void;
  transport(control: 'rew' | 'ff' | 'stop' | 'play' | 'rec', down: boolean): void;
  step(index: number): void; // 0-based step click: pad press + release
};

// Semitone offsets from the base C. Z-row white keys, S-row black keys.
const NOTE_KEYS: Record<string, number> = {
  z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11,
};
const PAD_KEYS: Record<string, PadControl> = {};
['1', '2', '3', '4', '5', '6', '7', '8'].forEach((k, i) => (PAD_KEYS[k] = `pad.a${i + 1}` as PadControl));
['q', 'w', 'e', 'r', 't', 'y', 'u', 'i'].forEach((k, i) => (PAD_KEYS[k] = `pad.b${i + 1}` as PadControl));
const TRANSPORT_KEYS: Record<string, 'rec' | 'rew' | 'ff'> = { o: 'rec', '[': 'rew', ']': 'ff' };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function isTyping(t: unknown): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable;
}

export function createScreenInput(opts: ScreenInputOptions): ScreenInput {
  const target = opts.target ?? (globalThis as { window?: EventTarget }).window!;
  const vel = opts.velocity ?? 100;
  let octave = opts.baseOctave ?? 4;
  let playing = false;
  const emit = opts.onEvent;
  const heldNotes = new Map<string, number>(); // key -> sounding note
  const heldOther = new Map<string, ControlName>(); // key -> control to release

  const ctl = (control: ControlName, type: 'press' | 'release', velocity?: number) =>
    emit({
      kind: 'control',
      event: type === 'press' ? { control, type, velocity: velocity ?? vel } : { control, type },
    });

  const api: ScreenInput = {
    stop: () => {
      target.removeEventListener('keydown', onDown as EventListener);
      target.removeEventListener('keyup', onUp as EventListener);
    },
    octave: () => octave,
    setOctave(o) {
      octave = clamp(Math.round(o), -1, 9);
      opts.onOctave?.(octave);
    },
    knob: (n, value) =>
      emit({
        kind: 'control',
        event: { control: `knob.${clamp(Math.round(n), 1, 8)}` as KnobControl, type: 'value', value: clamp(value, 0, 1) },
      }),
    padDown: (c, v) => ctl(c, 'press', v),
    padUp: (c) => ctl(c, 'release'),
    noteOn: (note, velocity) => emit({ kind: 'noteOn', note, velocity: velocity ?? vel }),
    noteOff: (note) => emit({ kind: 'noteOff', note }),
    transport: (c, down) => ctl(c, down ? 'press' : 'release'),
    step(index) {
      const i = clamp(Math.round(index), 0, 15);
      const c = `pad.${i < 8 ? 'a' : 'b'}${(i % 8) + 1}` as PadControl;
      ctl(c, 'press');
      ctl(c, 'release');
    },
  };

  function onDown(e: KeyboardEvent) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    if (e.key === 'H') return; // Shift+H toggles the lesson card (render.ts), not a note
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (heldNotes.has(k) || heldOther.has(k)) return;
    if (k in NOTE_KEYS) {
      const note = (octave + 1) * 12 + NOTE_KEYS[k];
      heldNotes.set(k, note);
      api.noteOn(note);
    } else if (k in PAD_KEYS) {
      heldOther.set(k, PAD_KEYS[k]);
      ctl(PAD_KEYS[k], 'press');
    } else if (k in TRANSPORT_KEYS) {
      heldOther.set(k, TRANSPORT_KEYS[k]);
      ctl(TRANSPORT_KEYS[k], 'press');
    } else if (k === ' ') {
      e.preventDefault();
      const c = playing ? 'stop' : 'play';
      playing = !playing;
      heldOther.set(k, c);
      ctl(c, 'press');
    } else if (k === ',') api.setOctave(octave - 1);
    else if (k === '.') api.setOctave(octave + 1);
  }

  function onUp(e: KeyboardEvent) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const note = heldNotes.get(k);
    if (note !== undefined) {
      heldNotes.delete(k);
      api.noteOff(note);
      return;
    }
    const c = heldOther.get(k);
    if (c) {
      heldOther.delete(k);
      ctl(c, 'release');
    }
  }

  target.addEventListener('keydown', onDown as EventListener);
  target.addEventListener('keyup', onUp as EventListener);
  return api;
}
