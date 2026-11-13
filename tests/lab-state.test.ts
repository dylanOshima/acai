import { describe, expect, it, vi } from 'vitest';
import { createLabState } from '../src/lab-state/lab-state';
import { createSession, reduce } from '../src/session/session';

function manual() {
  const q: (() => void)[] = [];
  return { scheduler: (cb: () => void) => { q.push(cb); return () => {}; }, flush: () => q.splice(0).forEach((c) => c()), size: () => q.length };
}

describe('lab state', () => {
  it('notifies once per flush for many mutations', () => {
    const m = manual();
    const lab = createLabState({ scheduler: m.scheduler });
    const fn = vi.fn();
    lab.subscribe(fn);
    lab.noteOn(60); lab.setTransport(1, 4); lab.setAnswer('q', 2);
    expect(fn).not.toHaveBeenCalled();
    expect(m.size()).toBe(1);
    m.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    lab.noteOff(60);
    m.flush();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('unsubscribe stops notifications', () => {
    const m = manual();
    const lab = createLabState({ scheduler: m.scheduler });
    const fn = vi.fn();
    const off = lab.subscribe(fn);
    off();
    lab.noteOn(60); m.flush();
    expect(fn).not.toHaveBeenCalled();
  });

  it('reflects live data and session via get', () => {
    const m = manual();
    const lab = createLabState({ scheduler: m.scheduler, now: () => 5 });
    lab.noteOn(64); lab.noteOn(60);
    expect(lab.get('notes.active')).toEqual([60, 64]);
    lab.noteOff(60);
    expect(lab.get('notes.active')).toEqual([64]);
    expect(lab.noteLog()).toEqual([{ note: 64, time: 5 }, { note: 60, time: 5 }]);
    lab.setTransport(2, 7); lab.setAnswer('q1', 3);
    expect(lab.get('transport.bar')).toBe(2);
    expect(lab.get('transport.step')).toBe(7);
    expect(lab.get('lesson.answer.q1')).toBe(3);
    lab.setSession(reduce(createSession(), { type: 'setTarget', path: 'transport.tempo', value: 90 }));
    expect(lab.get('transport.tempo')).toBe(90);
  });

  it('default analysis is zero-filled; injected reader is used', () => {
    const lab = createLabState({ scheduler: manual().scheduler });
    expect(lab.analysis.timeDomain().length).toBeGreaterThan(0);
    expect(lab.analysis.timeDomain().every((v) => v === 0)).toBe(true);
    expect(lab.analysis.spectrum().every((v) => v === 0)).toBe(true);
    lab.setAnalysis({ timeDomain: () => new Float32Array(4).fill(1), spectrum: () => new Float32Array(2), sampleRate: 48000 });
    expect(lab.analysis.timeDomain('A')).toHaveLength(4);
    expect(lab.analysis.sampleRate).toBe(48000);
  });
});
