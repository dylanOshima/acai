import { describe, it, expect } from 'vitest';
import { clipView } from '../src/recorder/view';
import type { Clip } from '../src/types';

const mk = (o: Partial<Clip> = {}): Clip => ({
  length: 4, volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0,
  events: [{ t: 0.5, dur: 0.2, note: 60, vel: 100 }, { t: 3, dur: 0.5, note: 64, vel: 90 }],
  ...o,
});

describe('clipView', () => {
  it('returns raw events and length when sync and quantize are off', () => {
    const c = mk();
    const v = clipView(c, 120);
    expect(v.loopLength).toBe(4);
    expect(v.events).toEqual(c.events);
  });
  it('does not mutate the clip', () => {
    const c = mk({ sync: true, quantize: 16, transpose: 3, lengthScale: 0.5 });
    const snap = JSON.parse(JSON.stringify(c));
    clipView(c, 120);
    expect(c).toEqual(snap);
  });
  it('sync rounds to nearest bar (2s at 120bpm), min one bar', () => {
    expect(clipView(mk({ sync: true, length: 3.2 }), 120).loopLength).toBe(4);
    expect(clipView(mk({ sync: true, length: 2.9 }), 120).loopLength).toBe(2);
    expect(clipView(mk({ sync: true, length: 0.3 }), 120).loopLength).toBe(2);
  });
  it('sync drops notes past the shortened end without stretching', () => {
    const v = clipView(mk({ sync: true, length: 2.9 }), 120);
    expect(v.events.map((e) => e.t)).toEqual([0.5]);
  });
  it('sync lengthening keeps leading and trailing silence', () => {
    const v = clipView(mk({ sync: true, length: 3.6 }), 120);
    expect(v.loopLength).toBe(4);
    expect(v.events.map((e) => e.t)).toEqual([0.5, 3]);
  });
  it('quantizes starts to grid, keeping durations, only when synced', () => {
    const c = mk({ sync: true, quantize: 8, events: [{ t: 0.3, dur: 0.17, note: 60, vel: 1 }] });
    const v = clipView(c, 120); // 1/8 step = 0.25s
    expect(v.events[0].t).toBeCloseTo(0.25);
    expect(v.events[0].dur).toBe(0.17);
    expect(clipView({ ...c, sync: false }, 120).events[0].t).toBe(0.3);
  });
  it('quantize 32 uses 1/32 grid', () => {
    const c = mk({ sync: true, quantize: 32, events: [{ t: 0.12, dur: 0.1, note: 60, vel: 1 }] });
    expect(clipView(c, 120).events[0].t).toBeCloseTo(0.125);
  });
  it('lengthScale 0.5 loops first half, 2 adds silent half', () => {
    const h = clipView(mk({ lengthScale: 0.5 }), 120);
    expect(h.loopLength).toBe(2);
    expect(h.events.map((e) => e.t)).toEqual([0.5]);
    const d = clipView(mk({ lengthScale: 2 }), 120);
    expect(d.loopLength).toBe(8);
    expect(d.events.map((e) => e.t)).toEqual([0.5, 3]);
  });
  it('transposes notes', () => {
    expect(clipView(mk({ transpose: 5 }), 120).events.map((e) => e.note)).toEqual([65, 69]);
  });
});
