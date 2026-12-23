// Per-track transpose: a playback offset in semitones (raw step notes are never changed).
import { describe, it, expect } from 'vitest';
import { createSession, reduce } from '../src/session/session';
import { resolve, toAction } from '../src/lab-state/paths';
import { isValidTarget } from '../src/lesson/validate';
import { parseProject, serializeProject } from '../src/session/storage';
import { createControlMap, handleControl, knobLabels, type ControlMapContext } from '../src/control-map/control-map';
import { STATIC_FEATURES } from '../src/features/features';
import type { LiveState } from '../src/lab-state/paths';

const live: LiveState = { activeNotes: [], bar: 0, step: 0, answers: {} };

describe('track transpose', () => {
  it('defaults to 0 and is set (clamped to ±24, whole semitones) by setTrackTranspose', () => {
    let s = createSession();
    expect(s.project.tracks[0].transpose).toBe(0);
    s = reduce(s, { type: 'setTrackTranspose', track: 0, semitones: 7.4 });
    expect(s.project.tracks[0].transpose).toBe(7);
    s = reduce(s, { type: 'setTrackTranspose', track: 0, semitones: -40 });
    expect(s.project.tracks[0].transpose).toBe(-24);
  });

  it('is a readable and writable lesson path', () => {
    expect(isValidTarget('track.A.transpose')).toBe(true);
    let s = createSession();
    const a = toAction('track.A.transpose', 5);
    expect(a).toBeDefined();
    s = reduce(s, a!);
    expect(resolve('track.A.transpose', s, live)).toBe(5);
  });

  it('round-trips through save/load, and older v2 files without it load as 0', () => {
    let s = createSession();
    s = reduce(s, { type: 'setTrackTranspose', track: 2, semitones: -3 });
    expect(parseProject(serializeProject(s.project)).tracks[2].transpose).toBe(-3);
    const old = JSON.parse(serializeProject(createSession().project));
    for (const t of old.tracks) delete t.transpose;
    expect(parseProject(JSON.stringify(old)).tracks[0].transpose).toBe(0);
  });

  it('is a feature, on STEP view knob 5 (−24..+24)', () => {
    expect(STATIC_FEATURES).toContain('track.transpose');
    const ctx = { caps: { has: () => true }, selectedTrack: 1, stepPage: 0, patternBars: 1, instrumentId: 'lab', instrumentParams: [], effectId: null, effectParams: [], instruments: ['lab'], effects: [], learnSelection: null, lesson: null } as unknown as ControlMapContext;
    const state = { ...createControlMap(), view: 'step' as const };
    expect(knobLabels('step', ctx)[4]).toBe('Transp');
    const { actions } = handleControl(state, { control: 'knob.5', type: 'value', value: 1 }, ctx);
    expect(actions).toEqual([{ type: 'setTrackTranspose', track: 1, semitones: 24 }]);
    const mid = handleControl(state, { control: 'knob.5', type: 'value', value: 0.5 }, ctx).actions;
    expect(mid).toEqual([{ type: 'setTrackTranspose', track: 1, semitones: 0 }]);
  });
});
