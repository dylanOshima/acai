import { describe, expect, it } from 'vitest';
import { resolve, toAction, type LiveState } from '../src/lab-state/paths';
import { isWritableTarget } from '../src/lesson/validate';
import { createProject, createSession, reduce, type Catalog } from '../src/session/session';

const catalog: Catalog = {
  instruments: [{ id: 'lab', params: [{ id: 'freq', label: 'f', min: 20, max: 2000, default: 220 } as never] }],
  effects: [],
};
const live: LiveState = { activeNotes: [60, 64], bar: 1, step: 5, answers: { q1: 2 } };
let s = createSession(createProject(catalog));
s = reduce(s, { type: 'toggleStep', track: 0, step: 0 }, catalog);

describe('lab paths', () => {
  it('resolves params on selected and named tracks', () => {
    expect(resolve('track.A.param.freq', s, live)).toBe(220);
    expect(resolve('selected.param.freq', s, live)).toBe(220);
    expect(resolve('track.B.instrument', s, live)).toBe('drums808');
    expect(resolve('track.A.volume', s, live)).toBe(1);
    expect(resolve('track.A.mute', s, live)).toBe(0);
    expect(resolve('selected.track', s, live)).toBe(0);
  });
  it('resolves transport, pattern, notes and answers', () => {
    expect(resolve('transport.tempo', s, live)).toBe(120);
    expect(resolve('transport.bar', s, live)).toBe(1);
    expect(resolve('transport.step', s, live)).toBe(5);
    expect(resolve('pattern.bars', s, live)).toBe(1);
    expect(resolve('pattern.lane.A', s, live)).toHaveLength(1);
    expect(resolve('notes.active', s, live)).toEqual([60, 64]);
    expect(resolve('lesson.answer.q1', s, live)).toBe(2);
  });
  it('reads a never-stored param as the plugin default', () => {
    const stored = { ...s, project: { ...s.project, tracks: s.project.tracks.map((t, i) => (i === 0 ? { ...t, instrument: { id: 'lab', params: {} } } : t)) } };
    const withDefault: LiveState = { ...live, paramDefault: (inst, id) => (inst === 'lab' && id === 'freq' ? 220 : undefined) };
    expect(resolve('track.A.param.freq', stored, live)).toBeUndefined();
    expect(resolve('track.A.param.freq', stored, withDefault)).toBe(220);
    expect(resolve('selected.param.freq', stored, withDefault)).toBe(220);
    expect(resolve('track.A.param.nope', stored, withDefault)).toBeUndefined();
    const set = { ...stored, project: { ...stored.project, tracks: stored.project.tracks.map((t, i) => (i === 0 ? { ...t, instrument: { id: 'lab', params: { freq: 440 } } } : t)) } };
    expect(resolve('track.A.param.freq', set, withDefault)).toBe(440);
  });
  it('returns undefined for malformed paths', () => {
    for (const p of ['', 'track', 'track.Z.volume', 'track.A', 'track.A.param', 'track.A.volume.x', 'foo.bar', 'pattern.lane', 'transport.nope'])
      expect(resolve(p, s, live)).toBeUndefined();
  });
  it('toAction builds setTarget and rejects read-only paths', () => {
    expect(toAction('track.A.param.freq', 440)).toEqual({ type: 'setTarget', path: 'track.A.param.freq', value: 440 });
    expect(toAction('pattern.bars', 2)).toEqual({ type: 'setTarget', path: 'pattern.bars', value: 2 });
    expect(toAction('notes.active', 1)).toBeUndefined();
    expect(toAction('pattern.lane.A', 1)).toBeUndefined();
    expect(toAction('lesson.answer.q1', 1)).toBeUndefined();
    expect(toAction('bogus', 1)).toBeUndefined();
    const next = reduce(s, toAction('track.A.param.freq', 440)!, catalog);
    expect(resolve('track.A.param.freq', next, live)).toBe(440);
  });
});

describe('validator and toAction agree on writable paths', () => {
  it.each([
    'track.A.param.freq', 'track.H.volume', 'track.C.mute', 'track.B.instrument', 'selected.param.cutoff',
    'selected.track', 'transport.tempo', 'transport.playing', 'transport.bar', 'transport.step', 'pattern.bars',
    'lesson.var.key', 'lesson.answer.q1', 'pattern.lane.A', 'notes.active', 'track.A.sounding.hz', 'metronome.on', 'bogus',
  ])('%s', (p) => expect(toAction(p, 1) !== undefined).toBe(isWritableTarget(p)));
});

describe('sounding paths', () => {
  const withParams = (follow?: number) => {
    let st = s;
    st = reduce(st, { type: 'setTarget', path: 'track.A.param.freq', value: 330 }, catalog);
    return st;
  };
  const base: LiveState = { activeNotes: [], bar: 0, step: 0, answers: {} };

  it('fixed mode (no follow param) returns the freq param', () => {
    const st = withParams();
    expect(resolve('track.A.sounding.hz', st, base)).toBe(330);
    expect(resolve('selected.sounding.hz', st, base)).toBe(330);
    expect(resolve('track.A.sounding.note', st, base)).toBe(Math.round(12 * Math.log2(330 / 440) + 69));
  });
  it('malformed sounding paths are undefined', () => {
    expect(resolve('track.A.sounding', s, base)).toBeUndefined();
    expect(resolve('track.A.sounding.x', s, base)).toBeUndefined();
    expect(resolve('track.A.sounding.hz.y', s, base)).toBeUndefined();
  });
  it('notes.recent is capped at 16 and metronome.on is 0/1', () => {
    const recent = Array.from({ length: 20 }, (_, i) => i);
    expect(resolve('notes.recent', s, { ...base, recent })).toEqual(recent.slice(-16));
    expect(resolve('notes.recent', s, base)).toEqual([]);
    expect(resolve('metronome.on', s, base)).toBe(0);
    expect(resolve('metronome.on', s, { ...base, metronome: true })).toBe(1);
  });
  it('sounding and notes.recent are read-only', () => {
    expect(toAction('track.A.sounding.hz', 1)).toBeUndefined();
    expect(toAction('selected.sounding.note', 1)).toBeUndefined();
    expect(toAction('notes.recent', 1)).toBeUndefined();
    expect(toAction('metronome.on', 1)).toBeUndefined();
  });
});

