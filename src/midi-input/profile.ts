// Pure device-profile logic: setup capture, relative-knob detection, decoding.
// Nothing here knows any device's note/CC numbers; they come only from the captured profile.
import { ALL_CONTROLS, KNOB_CONTROLS, PAD_CONTROLS } from '../types';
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

// Something worth telling the person about the last message they sent.
export type SetupNotice =
  | { kind: 'taken'; control: ControlName } // that physical control is already set as `control`
  | { kind: 'confirmed'; control: ControlName; count: number } // a check matched; `count` controls set at once
  | { kind: 'custom'; control: ControlName }; // a check did not match; that group is now set up by hand

export type SetupState = {
  controls: ControlName[]; // steps, in order (a check step stands in for its whole group)
  index: number;
  bindings: Partial<Record<ControlName, RawMidiBinding>>;
  samples: number[]; // values seen for the knob currently being captured
  candidate?: MidiProfile; // guessed profile (e.g. factory default) that check steps test
  checks?: Partial<Record<ControlName, ControlName[]>>; // check step -> the group it vouches for
  notice?: SetupNotice;
};

const GROUPS: ControlName[][] = [PAD_CONTROLS, KNOB_CONTROLS];

/**
 * Start setup for `controls`. With a `candidate` profile, each fully-covered group (pads,
 * knobs) collapses to one check step on its first control: if the device sends what the
 * candidate expects, the whole group is taken from the candidate; otherwise the group is
 * captured control by control.
 */
export function setupStart(controls: ControlName[] = ALL_CONTROLS, candidate?: MidiProfile): SetupState {
  if (!candidate) return { controls, index: 0, bindings: {}, samples: [] };
  const checks: Partial<Record<ControlName, ControlName[]>> = {};
  let steps = [...controls];
  for (const group of GROUPS) {
    const members = group.filter((c) => controls.includes(c));
    if (members.length < 2 || !members.every((c) => candidate.bindings[c])) continue;
    checks[members[0]] = members;
    steps = steps.filter((c) => c === members[0] || !members.includes(c));
  }
  return { controls: steps, index: 0, bindings: {}, samples: [], candidate, checks };
}

export const setupCurrent = (s: SetupState): ControlName | null => s.controls[s.index] ?? null;
export const setupDone = (s: SetupState): boolean => s.index >= s.controls.length;
/** The group the current step checks in one go, or null for an ordinary capture step. */
export const setupCheckGroup = (s: SetupState): ControlName[] | null => {
  const c = setupCurrent(s);
  return (c && s.checks?.[c]) ?? null;
};

// Finish the current control (finalising knob relative detection) and move on.
export function setupAdvance(s: SetupState): SetupState {
  const control = setupCurrent(s);
  if (!control) return s;
  const bindings = { ...s.bindings };
  const b = bindings[control];
  if (b && isKnob(control) && b.type === 'cc' && detectRelative(s.samples)) bindings[control] = { ...b, relative: true };
  return { ...s, bindings, index: s.index + 1, samples: [] };
}

// Replace the current check step with one capture step per control in its group.
function expandCheck(s: SetupState, notice: SetupNotice | undefined): SetupState {
  const control = setupCurrent(s);
  const group = control && s.checks?.[control];
  if (!control || !group) return s;
  const checks = { ...s.checks };
  delete checks[control];
  const controls = [...s.controls.slice(0, s.index), ...group, ...s.controls.slice(s.index + 1)];
  return { ...s, controls, checks, notice };
}

// Skip leaves an ordinary control unbound. On a check step it declines the guess instead:
// the group is then captured control by control.
export function setupSkip(s: SetupState): SetupState {
  if (setupDone(s)) return s;
  if (setupCheckGroup(s)) return expandCheck(s, undefined);
  return { ...s, index: s.index + 1, samples: [], notice: undefined };
}

export function setupFeed(s: SetupState, bytes: ArrayLike<number>): SetupState {
  const control = setupCurrent(s);
  const m = parseMidi(bytes);
  if (!control || !m || m.off) return s;

  const group = setupCheckGroup(s);
  if (group) {
    const expected = s.candidate?.bindings[control];
    if (expected && sameSource(expected, m) && (!isKnob(control) || m.type === 'cc')) {
      const bindings = { ...s.bindings };
      for (const c of group) {
        const b = s.candidate?.bindings[c];
        if (b && !bindings[c]) bindings[c] = { ...b };
      }
      const checks = { ...s.checks };
      delete checks[control];
      return {
        ...s, bindings, checks, index: s.index + 1, samples: [],
        notice: { kind: 'confirmed', control, count: group.length },
      };
    }
    // Not the expected message: set this group up by hand, starting with this message.
    return setupFeed(expandCheck(s, { kind: 'custom', control }), bytes);
  }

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
  const owner = (Object.keys(s.bindings) as ControlName[]).find((c) => sameSource(s.bindings[c]!, m));
  if (owner) return s.notice?.kind === 'taken' && s.notice.control === owner ? s : { ...s, notice: { kind: 'taken', control: owner } };
  const binding: RawMidiBinding = { type: m.type, channel: m.channel, number: m.number };
  const keep = s.notice?.kind === 'custom' ? s.notice : undefined;
  const withBinding = { ...s, bindings: { ...s.bindings, [control]: binding }, samples: [m.value], notice: keep };
  return isKnob(control) && m.type === 'cc' ? withBinding : setupAdvance({ ...withBinding, samples: [] });
}

export const setupProfile = (s: SetupState): DeviceProfile => ({ version: 1, bindings: { ...s.bindings } });

// ---- Decode ----
export type DecodeResult =
  | { kind: 'control'; event: ControlEvent }
  | { kind: 'noteOn'; note: number; velocity: number } // 1..127, same scale as screen input
  | { kind: 'noteOff'; note: number }
  | { kind: 'pitchBend'; value: number } // -1..1
  | { kind: 'mod'; value: number } // 0..1
  | { kind: 'ignored'; raw?: RawMessage }; // raw: a valid message no control/note/wheel claims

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
    return { kind: 'control', event: { control, type: 'press', velocity: m.value } };
  }
  if (m.type === 'note') {
    return m.off ? { kind: 'noteOff', note: m.number } : { kind: 'noteOn', note: m.number, velocity: m.value };
  }
  if (m.type === 'pitchbend') {
    return { kind: 'pitchBend', value: m.value === 8192 ? 0 : (m.value - 8192) / (m.value > 8192 ? 8191 : 8192) };
  }
  if (m.type === 'cc' && m.number === MOD_CC) return { kind: 'mod', value: m.value / 127 };
  return { kind: 'ignored', raw: m };
}
