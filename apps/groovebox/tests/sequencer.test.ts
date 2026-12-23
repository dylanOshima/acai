import { describe, it, expect } from 'vitest';
import {
  quantizeToStep,
  quantizeLength,
  toggleStep,
  setStepNotes,
  captureRecording,
  eventsInWindow,
} from '../src/sequencer/sequencer';

const D = { note: 60, vel: 100, len: 1 };
// tempo 120: step = 0.125s, bar = 2s

describe('quantize', () => {
  it('rounds to nearest step', () => {
    expect(quantizeToStep(0.06, 120)).toBe(0);
    expect(quantizeToStep(0.07, 120)).toBe(1);
    expect(quantizeToStep(-1, 120)).toBe(0);
  });
  it('length min 1 step', () => {
    expect(quantizeLength(0.01, 120)).toBe(1);
    expect(quantizeLength(0.4, 120)).toBe(3);
  });
});

describe('steps', () => {
  it('toggles on and off', () => {
    const on = toggleStep([], 4, D);
    expect(on).toEqual([{ step: 4, note: 60, vel: 100, len: 1 }]);
    expect(toggleStep(on, 4, D)).toEqual([]);
  });
  it('sets chords', () => {
    const lane = setStepNotes(toggleStep([], 2, D), 2, [60, 64, 67], 90, 2);
    expect(lane.filter((e) => e.step === 2).map((e) => e.note)).toEqual([60, 64, 67]);
    expect(lane.every((e) => e.vel === 90 && e.len === 2)).toBe(true);
    expect(setStepNotes(lane, 2, [], 90, 2)).toEqual([]);
  });
});

describe('captureRecording', () => {
  it('grows from empty: 2.3 bars -> 3 bars', () => {
    const r = captureRecording({
      notes: [
        { note: 60, vel: 100, on: 0.5, off: 0.75 },
        { note: 62, vel: 100, on: 4.3, off: 4.4 },
      ],
      tempo: 120,
      bars: 1,
      wasEmpty: true,
      duration: 4.6,
    });
    expect(r.bars).toBe(3);
    expect(r.events[0]).toEqual({ step: 4, note: 60, vel: 100, len: 2 });
    expect(r.events[1].step).toBe(34);
  });
  it('wraps on non-empty', () => {
    const r = captureRecording({
      notes: [{ note: 60, vel: 100, on: 2.5, off: 2.6 }],
      tempo: 120,
      bars: 1,
      wasEmpty: false,
      duration: 4.6,
    });
    expect(r.bars).toBe(1);
    expect(r.events[0].step).toBe(4);
    expect(r.events[0].len).toBe(1);
  });
});

describe('eventsInWindow', () => {
  const p = { bars: 1, lanes: [[0, 4, 15].map((step) => ({ step, note: 60, vel: 100, len: 1 }))] };
  it('plain window', () => {
    expect(eventsInWindow(p, 0, 0, 5).map((e) => e.step)).toEqual([0, 4]);
  });
  it('wraps', () => {
    expect(eventsInWindow(p, 0, 14, 2).map((e) => e.step).sort((a, b) => a - b)).toEqual([0, 15]);
  });
});
