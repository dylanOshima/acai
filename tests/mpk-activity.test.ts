import { describe, expect, it } from 'vitest';
import { createActivity } from '../src/ui/mpk-activity';

describe('MPK activity tracker', () => {
  it('tracks held pads and the last pad bank heard', () => {
    const a = createActivity();
    expect(a.snapshot().bank).toBe('a');
    a.feed({ kind: 'control', event: { control: 'pad.b3', type: 'press', velocity: 90 } }, 10);
    let s = a.snapshot();
    expect(s.pressed.has('pad.b3')).toBe(true);
    expect(s.bank).toBe('b');
    expect(s.last).toEqual({ kind: 'control', control: 'pad.b3', at: 10 });
    a.feed({ kind: 'control', event: { control: 'pad.b3', type: 'release' } }, 20);
    s = a.snapshot();
    expect(s.pressed.has('pad.b3')).toBe(false);
    expect(s.bank).toBe('b');
  });

  it('records knob positions and transport presses', () => {
    const a = createActivity();
    a.feed({ kind: 'control', event: { control: 'knob.2', type: 'value', value: 0.25 } }, 1);
    a.feed({ kind: 'control', event: { control: 'rec', type: 'press' } }, 2);
    const s = a.snapshot();
    expect(s.knobs[1]).toBe(0.25);
    expect(s.knobs[0]).toBeNull();
    expect(s.pressed.has('rec')).toBe(true);
  });

  it('tracks keys, wheels and touch times', () => {
    const a = createActivity();
    a.feed({ kind: 'noteOn', note: 64, velocity: 100 }, 5);
    a.feed({ kind: 'pitchBend', value: -0.5 }, 6);
    a.feed({ kind: 'mod', value: 0.75 }, 7);
    let s = a.snapshot();
    expect([...s.notes]).toEqual([64]);
    expect(s.bend).toBe(-0.5);
    expect(s.mod).toBe(0.75);
    expect(s.touchedAt['note.64']).toBe(5);
    expect(s.touchedAt.bend).toBe(6);
    a.feed({ kind: 'noteOff', note: 64 }, 8);
    s = a.snapshot();
    expect(s.notes.size).toBe(0);
    expect(s.last).toEqual({ kind: 'mod', value: 0.75, at: 7 });
  });

  it('reports unmapped raw messages as the last input', () => {
    const a = createActivity();
    a.unmapped({ type: 'cc', channel: 0, number: 21, value: 64 }, 3);
    expect(a.snapshot().last).toEqual({ kind: 'unmapped', raw: { type: 'cc', channel: 0, number: 21, value: 64 }, at: 3 });
  });

  it('clears held state on reset (e.g. device disconnect)', () => {
    const a = createActivity();
    a.feed({ kind: 'control', event: { control: 'pad.a1', type: 'press' } }, 1);
    a.feed({ kind: 'noteOn', note: 60, velocity: 1 }, 1);
    a.reset();
    const s = a.snapshot();
    expect(s.pressed.size).toBe(0);
    expect(s.notes.size).toBe(0);
  });
});
