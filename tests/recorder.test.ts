import { describe, it, expect } from 'vitest';
import { createRecorder, overdub, undoLastOverdub } from '../src/recorder/recorder';

describe('recorder', () => {
  it('preserves leading silence in offsets and trailing silence in length', () => {
    const r = createRecorder(10);
    r.noteOn(60, 100, 12);
    r.noteOff(60, 12.5);
    const clip = r.stop(15);
    expect(clip.length).toBe(5);
    expect(clip.events).toEqual([{ t: 2, dur: 0.5, note: 60, vel: 100 }]);
  });

  it('closes held notes at stop', () => {
    const r = createRecorder(0);
    r.noteOn(60, 90, 1);
    r.noteOn(64, 80, 2);
    r.noteOff(64, 3);
    const clip = r.stop(4);
    expect(clip.length).toBe(4);
    expect(clip.events).toContainEqual({ t: 1, dur: 3, note: 60, vel: 90 });
    expect(clip.events).toContainEqual({ t: 2, dur: 1, note: 64, vel: 80 });
  });

  it('empty recording keeps its length', () => {
    expect(createRecorder(1).stop(3).length).toBe(2);
  });

  it('overdub adds events without changing length; undo removes last pass', () => {
    const clip = createRecorder(0).stop(4);
    const a = overdub(clip, [], [{ t: 1, dur: 0.5, note: 60, vel: 100 }]);
    const b = overdub(a.clip, a.stack, [{ t: 6, dur: 0.5, note: 62, vel: 100 }]);
    expect(b.clip.length).toBe(4);
    expect(b.clip.events.map((e) => e.t)).toEqual([1, 2]);
    const u = undoLastOverdub(b.clip, b.stack);
    expect(u.clip.events.map((e) => e.note)).toEqual([60]);
    expect(undoLastOverdub(u.clip, u.stack).clip.events).toEqual([]);
    expect(undoLastOverdub(clip, []).clip).toBe(clip);
  });
});
