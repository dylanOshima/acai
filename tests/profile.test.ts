import { describe, it, expect } from 'vitest';
import {
  decode, detectRelative, setupCheckGroup, setupStart, setupFeed, setupSkip, setupAdvance, setupCurrent, setupDone, setupProfile,
} from '../src/midi-input/profile';
import { factoryProfileFor } from '../src/midi-input/factory';
import type { MidiProfile } from '../src/types';

// Arbitrary synthetic numbers; nothing here reflects real hardware.
const noteOn = (ch: number, n: number, v: number) => [0x90 | ch, n, v];
const noteOff = (ch: number, n: number) => [0x80 | ch, n, 0];
const cc = (ch: number, n: number, v: number) => [0xb0 | ch, n, v];
const bend = (ch: number, v14: number) => [0xe0 | ch, v14 & 0x7f, v14 >> 7];

describe('setup state machine', () => {
  it('captures the next raw message for each control in order, with skip', () => {
    let s = setupStart(['pad.a1', 'pad.a2', 'knob.1', 'play']);
    expect(setupCurrent(s)).toBe('pad.a1');
    s = setupFeed(s, noteOn(9, 40, 100));
    expect(setupCurrent(s)).toBe('pad.a2');
    s = setupSkip(s);
    expect(setupCurrent(s)).toBe('knob.1');
    s = setupFeed(s, cc(0, 21, 10));
    s = setupAdvance(s);
    expect(setupCurrent(s)).toBe('play');
    s = setupFeed(s, cc(0, 118, 127));
    expect(setupDone(s)).toBe(true);
    const p = setupProfile(s);
    expect(p.bindings['pad.a1']).toEqual({ type: 'note', channel: 9, number: 40 });
    expect(p.bindings['pad.a2']).toBeUndefined();
    expect(p.bindings.play).toEqual({ type: 'cc', channel: 0, number: 118 });
  });

  it('ignores note-off, noise and already-claimed messages', () => {
    let s = setupStart(['pad.a1', 'pad.a2']);
    s = setupFeed(s, noteOff(0, 36));
    s = setupFeed(s, [0xf8]);
    expect(setupCurrent(s)).toBe('pad.a1');
    s = setupFeed(s, noteOn(0, 36, 90));
    s = setupFeed(s, noteOn(0, 36, 90));
    expect(setupCurrent(s)).toBe('pad.a2');
  });

  it('detects a relative knob from the values received while capturing', () => {
    let s = setupStart(['knob.1', 'knob.2']);
    for (const v of [1, 1, 127, 1]) s = setupFeed(s, cc(0, 30, v));
    expect(setupCurrent(s)).toBe('knob.2');
    for (const v of [10, 40, 77, 120]) s = setupFeed(s, cc(0, 31, v));
    const p = setupProfile(s);
    expect(p.bindings['knob.1']).toEqual({ type: 'cc', channel: 0, number: 30, relative: true });
    expect(p.bindings['knob.2']?.relative).toBeFalsy();
  });
});

describe('detectRelative', () => {
  it('flags small repeated / signed deltas, not absolute sweeps', () => {
    expect(detectRelative([1, 1, 1, 2])).toBe(true);
    expect(detectRelative([127, 127, 126])).toBe(true);
    expect(detectRelative([5, 30, 64, 100])).toBe(false);
    expect(detectRelative([1, 2, 3, 4])).toBe(false);
  });
});

const profile: MidiProfile = {
  version: 1,
  bindings: {
    'pad.a1': { type: 'note', channel: 9, number: 40 },
    play: { type: 'cc', channel: 0, number: 118 },
    'knob.1': { type: 'cc', channel: 0, number: 30 },
    'knob.2': { type: 'cc', channel: 0, number: 31, relative: true },
  },
};

describe('decode', () => {
  it('decodes claimed pads to press/release', () => {
    expect(decode(profile, noteOn(9, 40, 100))).toEqual({ kind: 'control', event: { control: 'pad.a1', type: 'press', velocity: 100 } });
    expect(decode(profile, noteOff(9, 40))).toEqual({ kind: 'control', event: { control: 'pad.a1', type: 'release' } });
    expect(decode(profile, noteOn(9, 40, 0))).toEqual({ kind: 'control', event: { control: 'pad.a1', type: 'release' } });
  });

  it('decodes cc buttons and absolute knobs', () => {
    expect(decode(profile, cc(0, 118, 127))).toEqual({ kind: 'control', event: { control: 'play', type: 'press', velocity: 127 } });
    expect(decode(profile, cc(0, 118, 0))).toEqual({ kind: 'control', event: { control: 'play', type: 'release' } });
    expect(decode(profile, cc(0, 30, 127))).toEqual({ kind: 'control', event: { control: 'knob.1', type: 'value', value: 1 } });
  });

  it('accumulates relative knobs from the supplied position, clamped 0..1', () => {
    const up = decode(profile, cc(0, 31, 1), { 'knob.2': 0.5 });
    expect(up).toMatchObject({ kind: 'control', event: { control: 'knob.2', type: 'value' } });
    if (up.kind === 'control' && up.event.type === 'value') expect(up.event.value).toBeCloseTo(0.5 + 1 / 127);
    const down = decode(profile, cc(0, 31, 127), { 'knob.2': 0 });
    if (down.kind === 'control' && down.event.type === 'value') expect(down.event.value).toBe(0);
    const start = decode(profile, cc(0, 31, 2));
    if (start.kind === 'control' && start.event.type === 'value') expect(start.event.value).toBeCloseTo(0.5 + 2 / 127);
  });

  it('passes unclaimed keys and wheels through', () => {
    expect(decode(profile, noteOn(0, 60, 127))).toEqual({ kind: 'noteOn', note: 60, velocity: 127 });
    expect(decode(profile, noteOn(0, 60, 0))).toEqual({ kind: 'noteOff', note: 60 });
    expect(decode(profile, noteOff(0, 60))).toEqual({ kind: 'noteOff', note: 60 });
    const pb = decode(profile, bend(0, 16383));
    expect(pb.kind).toBe('pitchBend');
    if (pb.kind === 'pitchBend') expect(pb.value).toBeCloseTo(1, 3);
    const mid = decode(profile, bend(0, 8192));
    if (mid.kind === 'pitchBend') expect(mid.value).toBe(0);
    expect(decode(profile, cc(0, 1, 127))).toEqual({ kind: 'mod', value: 1 });
  });

  it('ignores everything else', () => {
    // valid but unclaimed messages carry the raw message so the MPK map can show them
    expect(decode(profile, cc(0, 99, 5))).toEqual({ kind: 'ignored', raw: { type: 'cc', channel: 0, number: 99, value: 5 } });
    expect(decode(profile, [0xf8])).toEqual({ kind: 'ignored' });
    expect(decode(profile, [])).toEqual({ kind: 'ignored' });
  });
});

describe('setup with a candidate profile', () => {
  const candidate = {
    version: 1 as const,
    bindings: {
      'pad.a1': { type: 'note' as const, channel: 9, number: 36 },
      'pad.a2': { type: 'note' as const, channel: 9, number: 37 },
      'knob.1': { type: 'cc' as const, channel: 0, number: 70 },
    },
  };

  it('collapses each fully covered group to one check step', () => {
    const s = setupStart(['pad.a1', 'pad.a2', 'knob.1', 'knob.2', 'rec'], candidate);
    // knobs are not fully covered (knob.2 missing), so they stay one step each
    expect(s.controls).toEqual(['pad.a1', 'knob.1', 'knob.2', 'rec']);
    expect(setupCheckGroup(s)).toEqual(['pad.a1', 'pad.a2']);
  });

  it('a knob check only matches a CC from the expected source', () => {
    const full = { version: 1 as const, bindings: { ...candidate.bindings, 'knob.2': { type: 'cc' as const, channel: 0, number: 71 } } };
    let s = setupStart(['knob.1', 'knob.2'], full);
    s = setupFeed(s, cc(1, 70, 10)); // right number, wrong channel
    expect(s.notice).toEqual({ kind: 'custom', control: 'knob.1' });
    expect(setupCurrent(s)).toBe('knob.1');
    expect(s.bindings['knob.1']).toEqual({ type: 'cc', channel: 1, number: 70 });
  });
});

describe('factory profiles', () => {
  it('recognises the MPK Mini Plus by input name and covers pads and knobs only', () => {
    const f = factoryProfileFor('MPK mini Plus MIDI 1');
    expect(f?.id).toBe('mpk-mini-plus');
    expect(Object.keys(f!.profile.bindings)).toHaveLength(24);
    expect(f!.profile.bindings.rec).toBeUndefined();
    expect(factoryProfileFor('MPK mini 3')).toBeNull();
    expect(factoryProfileFor(null)).toBeNull();
  });
});
