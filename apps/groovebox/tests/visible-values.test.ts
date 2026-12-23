import { describe, it, expect } from 'vitest';
import { validateVisibleValues, type WidgetDisplays } from '../src/lesson/visible-values';
import { loadLibrary, defaultWidgetDisplays } from '../src/lesson/library';
import type { Lesson } from '../src/lesson/types';

const displays: WidgetDisplays = { envelope: (w) => Object.values(w.bind ?? {}) };
const between = { op: 'between', target: 'track.A.param.decay', min: 0.2, max: 0.6 };
const lesson = (steps: unknown[]) => ({ steps }) as unknown as Lesson;

describe('visible values rule (no impossible tasks)', () => {
  it('flags a step that asks for a range nothing on screen shows (the U03 pluck bug)', () => {
    const errs = validateVisibleValues(lesson([{ check: { op: 'holdFor', s: 1, cond: { op: 'all', conds: [between] } } }]), displays);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/^\$\.steps\[0\]\.check\.cond\.conds\[0\]: asks for track\.A\.param\.decay in 0\.2–0\.6/);
  });
  it('accepts it when a widget on screen (this step or carried over) displays the target', () => {
    const w = [{ id: 'env', type: 'envelope', bind: { decay: 'track.A.param.decay' } }];
    expect(validateVisibleValues(lesson([{ widgets: w, check: between }]), displays)).toEqual([]);
    expect(validateVisibleValues(lesson([{ widgets: w }, { check: between }]), displays)).toEqual([]);
    expect(validateVisibleValues(lesson([{ widgets: w }, { widgets: [], check: between }]), displays)).toHaveLength(1);
  });
  it('accepts it when the step assigns the target to a knob (the card shows its value)', () => {
    const mods = [{ type: 'knobAssign', knob: 6, target: 'track.A.param.decay' }];
    expect(validateVisibleValues(lesson([{ modifiers: mods, check: between }]), {})).toEqual([]);
  });
  it('exempts "turn it all the way" ranges at an end of the limit, and tempo', () => {
    const lim = { type: 'limit', target: 'track.A.param.sustain', min: 0, max: 1 };
    const s = { op: 'between', target: 'track.A.param.sustain', min: 0, max: 0.05 };
    expect(validateVisibleValues(lesson([{ modifiers: [lim], check: s }]), {})).toEqual([]);
    expect(validateVisibleValues(lesson([{ modifiers: [lim], check: { ...s, min: 0.4, max: 0.6 } }]), {})).toHaveLength(1);
    expect(validateVisibleValues(lesson([{ check: { op: 'between', target: 'transport.tempo', min: 90, max: 100 } }]), {})).toEqual([]);
  });
  it('counts numeric equals (with tolerance) as a range ask', () => {
    const errs = validateVisibleValues(lesson([{ check: { op: 'equals', target: 'track.A.transpose', value: 7, tolerance: 0.5 } }]), {});
    expect(errs[0]).toMatch(/track\.A\.transpose in 6\.5–7\.5/);
  });
  it('the real widgets declare what they display', () => {
    const d = defaultWidgetDisplays();
    expect(d.envelope!({ bind: { decay: 'track.A.param.decay', attack: 'track.A.param.attack' } }).sort()).toEqual(['track.A.param.attack', 'track.A.param.decay']);
    expect(d.readout!({ bind: { frequencyHz: 'track.A.sounding.hz' } })).toEqual(['track.A.sounding.hz']);
    expect(d.controls!({ props: { sliders: JSON.stringify([{ target: 'track.A.param.cutoff', label: 'Cutoff', min: 20, max: 20000 }]) } })).toEqual(['track.A.param.cutoff']);
  });
  it('every bundled lesson passes it', () => {
    const errs = Object.values(loadLibrary().lessons).flatMap((e) => e.errors.filter((x) => x.includes('no on-screen widget shows')).map((x) => `${e.id} ${x}`));
    expect(errs).toEqual([]);
  });
});
