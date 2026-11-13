// Pure device-profile logic: setup capture, relative-knob detection, decoding.
// Nothing here knows any device's note/CC numbers; they come only from the captured profile.
import { ALL_CONTROLS, KNOB_CONTROLS } from '../types';
import type { ControlEvent, ControlName, MidiProfile, RawMidiBinding } from '../types';

export type DeviceProfile = MidiProfile;

export type RawMessage = {
  type: RawMidiBinding['type'];
  channel: number;
  number: number; // note / controller / program; 0 for pitch bend
  value: number; // velocity / cc value / 14-bit bend; 0 for note-off
  off?: boolean; // note-off (or note-on with velocity 0)
};

export function parseMidi(bytes: ArrayLike<number>): RawMessage | null {
  if (bytes.length < 2) return null;
  const status = bytes[0];
  const channel = status & 0x0f;
  switch (status & 0xf0) {
    case 0x80: return { type: 'note', channel, number: bytes[1], value: 0, off: true };
    case 0x90: return { type: 'note', channel, number: bytes[1], value: bytes[2] ?? 0, off: (bytes[2] ?? 0) === 0 };
    case 0xb0: return bytes.length < 3 ? null : { type: 'cc', channel, number: bytes[1], value: bytes[2] };
    case 0xc0: return { type: 'program', channel, number: bytes[1], value: 127 };
    case 0xe0: return bytes.length < 3 ? null : { type: 'pitchbend', channel, number: 0, value: bytes[1] | (bytes[2] << 7) };
    default: return null;
  }
}

// ---- Relative knob detection ----
// Heuristic for two's-complement relative encoding (1 = +1, 127 = -1): every value is a
// small delta (1..8 or 120..127) and the run is not a smooth absolute sweep (needs a
// negative delta or a repeated value). Offset-64 encodings are not detected.
export function detectRelative(values: number[]): boolean {
  if (values.length < 2) return false;
  if (!values.every((v) => (v >= 1 && v <= 8) || (v >= 120 && v <= 127))) return false;
  const hasNegative = values.some((v) => v >= 120);
  const hasRepeat = values.some((v, i) => i > 0 && v === values[i - 1]);
  return hasNegative || hasRepeat;
}

const sameSource = (a: RawMidiBinding, m: RawMessage) =>
  a.type === m.type && a.channel === m.channel && (a.type === 'pitchbend' || a.number === m.number);

const isKnob = (c: ControlName) => (KNOB_CONTROLS as ControlName[]).includes(c);

// ---- Setup state machine ----
export const KNOB_SAMPLES = 4;

export type SetupState = {
  controls: ControlName[];
  index: number;
  bindings: Partial<Record<ControlName, RawMidiBinding>>;
  samples: number[]; // values seen for the knob currently being captured
};

export function setupStart(controls: ControlName[] = ALL_CONTROLS): SetupState {
  return { controls, index: 0, bindings: {}, samples: [] };
}

export const setupCurrent = (s: SetupState): ControlName | null => s.controls[s.index] ?? null;
export const setupDone = (s: SetupState): boolean => s.index >= s.controls.length;

// Finish the current control (finalising knob relative detection) and move on.
export function setupAdvance(s: SetupState): SetupState {
  const control = setupCurrent(s);
  if (!control) return s;
  const bindings = { ...s.bindings };
  const b = bindings[control];
  if (b && isKnob(control) && b.type === 'cc' && detectRelative(s.samples)) bindings[control] = { ...b, relative: true };
  return { ...s, bindings, index: s.index + 1, samples: [] };
}

export function setupSkip(s: SetupState): SetupState {
  return setupDone(s) ? s : { ...s, index: s.index + 1, samples: [] };
}

export function setupFeed(s: SetupState, bytes: ArrayLike<number>): SetupState {
  const control = setupCurrent(s);
  const m = parseMidi(bytes);
  if (!control || !m || m.off) return s;
  const existing = s.bindings[control];
  if (existing) {
    // Knob in progress: collect more values from the same source.
    if (isKnob(control) && sameSource(existing, m)) {
      const next = { ...s, samples: [...s.samples, m.value] };
      return next.samples.length >= KNOB_SAMPLES ? setupAdvance(next) : next;
    }
    return s;
  }
  // One physical control cannot claim two logical names.
  if (Object.values(s.bindings).some((b) => b && sameSource(b, m))) return s;
  const binding: RawMidiBinding = { type: m.type, channel: m.channel, number: m.number };
  const withBinding = { ...s, bindings: { ...s.bindings, [control]: binding }, samples: [m.value] };
  return isKnob(control) && m.type === 'cc' ? withBinding : setupAdvance({ ...withBinding, samples: [] });
}

export const setupProfile = (s: SetupState): DeviceProfile => ({ version: 1, bindings: { ...s.bindings } });

// ---- Decode ----
export type DecodeResult =
  | { kind: 'control'; event: ControlEvent }
  | { kind: 'noteOn'; note: number; velocity: number }
  | { kind: 'noteOff'; note: number }
  | { kind: 'pitchBend'; value: number } // -1..1
  | { kind: 'mod'; value: number } // 0..1
  | { kind: 'ignored' };

const MOD_CC = 1; // MIDI-standard mod wheel controller (not device specific)

// `positions` holds current normalised knob values; used only to accumulate relative knobs
// (default 0.5). The caller stores event.value back after each knob event.
export function decode(
  profile: DeviceProfile,
  bytes: ArrayLike<number>,
  positions: Partial<Record<ControlName, number>> = {},
): DecodeResult {
  const m = parseMidi(bytes);
  if (!m) return { kind: 'ignored' };
  for (const control of ALL_CONTROLS) {
    const b = profile.bindings[control];
    if (!b || !sameSource(b, m)) continue;
    if (isKnob(control)) {
      if (m.type !== 'cc') continue;
      if (b.relative) {
        const delta = (m.value < 64 ? m.value : m.value - 128) / 127;
        const value = Math.min(1, Math.max(0, (positions[control] ?? 0.5) + delta));
        return { kind: 'control', event: { control, type: 'value', value } };
      }
      return { kind: 'control', event: { control, type: 'value', value: m.value / 127 } };
    }
    const released = m.type === 'note' ? !!m.off : m.type === 'cc' && m.value === 0;
    if (released) return { kind: 'control', event: { control, type: 'release' } };
    return { kind: 'control', event: { control, type: 'press', velocity: m.value / 127 } };
  }
  if (m.type === 'note') {
    return m.off ? { kind: 'noteOff', note: m.number } : { kind: 'noteOn', note: m.number, velocity: m.value / 127 };
  }
  if (m.type === 'pitchbend') {
    return { kind: 'pitchBend', value: m.value === 8192 ? 0 : (m.value - 8192) / (m.value > 8192 ? 8191 : 8192) };
  }
  if (m.type === 'cc' && m.number === MOD_CC) return { kind: 'mod', value: m.value / 127 };
  return { kind: 'ignored' };
}
