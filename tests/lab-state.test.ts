import { describe, expect, it, vi } from 'vitest';
import { createLabState } from '../src/lab-state/lab-state';
import { createProject, createSession, reduce } from '../src/session/session';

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

  describe('sounding in follow mode', () => {
    const followCatalog = {
      instruments: [{ id: 'lab', params: [
        { id: 'freq', label: 'f', min: 20, max: 2000, default: 220 },
        { id: 'follow', label: 'follow', min: 0, max: 1, default: 0 },
      ] as never }],
      effects: [],
    };
    const mk = () => {
      const session = createSession(createProject(followCatalog));
      const lab = createLabState({ session, scheduler: () => () => {} });
      return lab;
    };
    it('fixed mode returns freq, follow=1 tracks the most recent held key', () => {
      const lab = mk();
      expect(lab.get('selected.sounding.hz')).toBe(220);
      lab.setSession(reduce(lab.session(), { type: 'setTarget', path: 'track.A.param.follow', value: 1 }, followCatalog));
      expect(lab.get('selected.sounding.hz')).toBeNull();
      expect(lab.get('selected.sounding.note')).toBeNull();
      lab.noteOn(60);
      lab.noteOn(69);
      expect(lab.get('track.A.sounding.hz')).toBeCloseTo(440, 6);
      expect(lab.get('selected.sounding.note')).toBe(69);
      lab.noteOff(69);
      expect(lab.get('selected.sounding.hz')).toBeCloseTo(261.6256, 3);
      lab.noteOff(60);
      expect(lab.get('selected.sounding.hz')).toBeNull();
    });
    it('records which track a note-on went to', () => {
      const lab = mk();
      lab.setSession(reduce(lab.session(), { type: 'setTarget', path: 'track.A.param.follow', value: 1 }, followCatalog));
      lab.noteOn(69, undefined, 2); // went to track C
      expect(lab.get('track.A.sounding.hz')).toBeNull();
      lab.noteOn(64, undefined, 0);
      expect(lab.get('track.A.sounding.note')).toBe(64);
    });
    it('notes.recent keeps the last 16 note-ons; metronome.on follows setMetronome', () => {
      const lab = mk();
      for (let n = 40; n < 60; n++) lab.noteOn(n);
      expect(lab.get('notes.recent')).toEqual(Array.from({ length: 16 }, (_, i) => 44 + i));
      expect(lab.get('metronome.on')).toBe(0);
      lab.setMetronome(true);
      expect(lab.get('metronome.on')).toBe(1);
    });
  });
});
