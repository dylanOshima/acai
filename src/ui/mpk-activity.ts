// Live record of what the player is touching, for the MPK map: held controls, knob
// positions, keys, wheels, the last pad bank heard and the last input (incl. unmapped MIDI).
// Pure apart from the caller-supplied timestamps.
import type { ControlName } from '../types';
import type { DecodeResult, RawMessage } from '../midi-input/profile';

export type LastInput =
  | { kind: 'control'; control: ControlName; at: number }
  | { kind: 'note'; note: number; at: number }
  | { kind: 'bend' | 'mod'; value: number; at: number }
  | { kind: 'unmapped'; raw: RawMessage; at: number };

export type ActivitySnapshot = {
  pressed: ReadonlySet<ControlName>;
  /** Knob 1..8 positions as last reported (0..1), null until touched. */
  knobs: readonly (number | null)[];
  notes: ReadonlySet<number>;
  bend: number;
  mod: number;
  /** Pad bank of the most recent pad message. The MPK does not report bank switches. */
  bank: 'a' | 'b';
  last: LastInput | null;
  /** Last touch time per element: control names, 'note.<n>', 'bend', 'mod'. */
  touchedAt: Readonly<Record<string, number>>;
};

export type Activity = {
  feed(r: DecodeResult, now: number): void;
  unmapped(raw: RawMessage, now: number): void;
  reset(): void;
  snapshot(): ActivitySnapshot;
};

export function createActivity(): Activity {
  const pressed = new Set<ControlName>();
  const knobs: (number | null)[] = new Array(8).fill(null);
  const notes = new Set<number>();
  const touchedAt: Record<string, number> = {};
  let bend = 0;
  let mod = 0;
  let bank: 'a' | 'b' = 'a';
  let last: LastInput | null = null;

  return {
    feed(r, now) {
      switch (r.kind) {
        case 'control': {
          const { control } = r.event;
          const pad = /^pad\.([ab])\d$/.exec(control);
          if (pad) bank = pad[1] as 'a' | 'b';
          if (r.event.type === 'value') {
            const k = /^knob\.(\d)$/.exec(control);
            if (k) knobs[Number(k[1]) - 1] = r.event.value;
          } else if (r.event.type === 'press') {
            pressed.add(control);
          } else {
            pressed.delete(control);
            return; // a release is not a new input
          }
          touchedAt[control] = now;
          last = { kind: 'control', control, at: now };
          return;
        }
        case 'noteOn':
          notes.add(r.note);
          touchedAt[`note.${r.note}`] = now;
          last = { kind: 'note', note: r.note, at: now };
          return;
        case 'noteOff':
          notes.delete(r.note);
          return;
        case 'pitchBend':
          bend = r.value;
          touchedAt.bend = now;
          last = { kind: 'bend', value: r.value, at: now };
          return;
        case 'mod':
          mod = r.value;
          touchedAt.mod = now;
          last = { kind: 'mod', value: r.value, at: now };
          return;
        default:
          return;
      }
    },
    unmapped(raw, now) {
      last = { kind: 'unmapped', raw, at: now };
    },
    reset() {
      pressed.clear();
      notes.clear();
      bend = 0;
    },
    snapshot() {
      return { pressed: new Set(pressed), knobs: [...knobs], notes: new Set(notes), bend, mod, bank, last, touchedAt: { ...touchedAt } };
    },
  };
}
