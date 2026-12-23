import { describe, it, expect } from 'vitest';
import { evaluate, type ConditionContext } from '../src/lesson/conditions';
import type { Condition } from '../src/lesson/types';

function mk(over: Partial<ConditionContext> & { values?: Record<string, unknown> } = {}): ConditionContext {
  const values = over.values ?? {};
  return {
    get: (p) => values[p],
    entryValues: {},
    log: [],
    quiz: { answered: false, correct: false },
    now: 0,
    enteredAt: 0,
    holdState: {},
    ...over,
  };
}
const pass = (c: Condition, ctx: ConditionContext) => evaluate(c, ctx).pass;

describe('conditions', () => {
  it('between', () => {
    const c: Condition = { op: 'between', target: 'x', min: 1, max: 3 };
    expect(pass(c, mk({ values: { x: 2 } }))).toBe(true);
    expect(pass(c, mk({ values: { x: 1 } }))).toBe(true);
    expect(pass(c, mk({ values: { x: 4 } }))).toBe(false);
    expect(pass(c, mk({ values: { x: 'a' } }))).toBe(false);
    expect(pass(c, mk())).toBe(false);
  });
  it('equals with and without tolerance', () => {
    expect(pass({ op: 'equals', target: 'x', value: 5 }, mk({ values: { x: 5 } }))).toBe(true);
    expect(pass({ op: 'equals', target: 'x', value: 5 }, mk({ values: { x: 5.1 } }))).toBe(false);
    expect(pass({ op: 'equals', target: 'x', value: 5, tolerance: 0.2 }, mk({ values: { x: 5.1 } }))).toBe(true);
    expect(pass({ op: 'equals', target: 'x', value: 5, tolerance: 0.05 }, mk({ values: { x: 5.1 } }))).toBe(false);
    expect(pass({ op: 'equals', target: 'x', value: 'saw' }, mk({ values: { x: 'saw' } }))).toBe(true);
  });
  it('changed vs entry value', () => {
    const c: Condition = { op: 'changed', target: 'x' };
    expect(pass(c, mk({ values: { x: 1 }, entryValues: { x: 1 } }))).toBe(false);
    expect(pass(c, mk({ values: { x: 2 }, entryValues: { x: 1 } }))).toBe(true);
  });
  it('changedBy ratio and delta use the entry value', () => {
    const r: Condition = { op: 'changedBy', target: 'x', ratio: 2 };
    expect(pass(r, mk({ values: { x: 200 }, entryValues: { x: 100 } }))).toBe(true);
    expect(pass(r, mk({ values: { x: 50 }, entryValues: { x: 100 } }))).toBe(true);
    expect(pass(r, mk({ values: { x: 150 }, entryValues: { x: 100 } }))).toBe(false);
    const d: Condition = { op: 'changedBy', target: 'x', delta: 10 };
    expect(pass(d, mk({ values: { x: 90 }, entryValues: { x: 100 } }))).toBe(true);
    expect(pass(d, mk({ values: { x: 95 }, entryValues: { x: 100 } }))).toBe(false);
    expect(pass(d, mk({ values: { x: 100 }, entryValues: {} }))).toBe(false);
  });
  it('noteOn note/count', () => {
    const log = [
      { type: 'noteOn' as const, note: 60 },
      { type: 'noteOn' as const, note: 64 },
      { type: 'noteOn' as const, note: 60 },
    ];
    expect(pass({ op: 'noteOn' }, mk({ log }))).toBe(true);
    expect(pass({ op: 'noteOn' }, mk())).toBe(false);
    expect(pass({ op: 'noteOn', note: 64 }, mk({ log }))).toBe(true);
    expect(pass({ op: 'noteOn', note: 62 }, mk({ log }))).toBe(false);
    expect(pass({ op: 'noteOn', count: 3 }, mk({ log }))).toBe(true);
    expect(pass({ op: 'noteOn', count: 4 }, mk({ log }))).toBe(false);
    expect(pass({ op: 'noteOn', note: 60, count: 2 }, mk({ log }))).toBe(true);
    expect(pass({ op: 'noteOn', note: 60, count: 3 }, mk({ log }))).toBe(false);
  });
  it('quiz answered/correct', () => {
    const a = mk({ quiz: { answered: true, correct: false } });
    expect(pass({ op: 'quiz', result: 'answered' }, a)).toBe(true);
    expect(pass({ op: 'quiz', result: 'correct' }, a)).toBe(false);
    expect(pass({ op: 'quiz', result: 'correct' }, mk({ quiz: { answered: true, correct: true } }))).toBe(true);
  });
  it('stepsOn exact and non-exact', () => {
    const ctx = mk({ values: { 'pattern.lane.A': [0, 4, 8, 12] } });
    expect(pass({ op: 'stepsOn', track: 'A', steps: [0, 8] }, ctx)).toBe(true);
    expect(pass({ op: 'stepsOn', track: 'A', steps: [0, 8], exact: true }, ctx)).toBe(false);
    expect(pass({ op: 'stepsOn', track: 'A', steps: [12, 0, 8, 4], exact: true }, ctx)).toBe(true);
    expect(pass({ op: 'stepsOn', track: 'A', steps: [2] }, ctx)).toBe(false);
    expect(pass({ op: 'stepsOn', track: 'B', steps: [0] }, ctx)).toBe(false);
  });
  it('stepsOn and rhythm read a real pattern lane (step events, as pattern.lane.<X> resolves)', () => {
    const ev = (step: number) => ({ step, note: 60, vel: 100, len: 1 });
    const ctx = mk({ values: { 'pattern.lane.A': [ev(0), ev(4), ev(8), ev(12)] } });
    expect(pass({ op: 'stepsOn', track: 'A', steps: [0, 4, 8, 12], exact: true }, ctx)).toBe(true);
    expect(pass({ op: 'stepsOn', track: 'A', steps: [2] }, ctx)).toBe(false);
    expect(pass({ op: 'rhythm', track: 'A', steps: [1, 5], toleranceSteps: 1 }, ctx)).toBe(true);
  });
  it('elapsed', () => {
    const c: Condition = { op: 'elapsed', s: 5 };
    expect(pass(c, mk({ enteredAt: 1000, now: 5999 }))).toBe(false);
    expect(pass(c, mk({ enteredAt: 1000, now: 6000 }))).toBe(true);
  });
  it('holdFor accumulates, and resets when inner goes false', () => {
    const c: Condition = { op: 'holdFor', s: 2, cond: { op: 'equals', target: 'x', value: 1 } };
    let r = evaluate(c, mk({ values: { x: 1 }, now: 10000 }));
    expect(r.pass).toBe(false);
    r = evaluate(c, mk({ values: { x: 1 }, now: 11500, holdState: r.holdState }));
    expect(r.pass).toBe(false);
    r = evaluate(c, mk({ values: { x: 0 }, now: 11900, holdState: r.holdState }));
    expect(r.pass).toBe(false);
    r = evaluate(c, mk({ values: { x: 1 }, now: 12000, holdState: r.holdState }));
    r = evaluate(c, mk({ values: { x: 1 }, now: 13999, holdState: r.holdState }));
    expect(r.pass).toBe(false);
    r = evaluate(c, mk({ values: { x: 1 }, now: 14000, holdState: r.holdState }));
    expect(r.pass).toBe(true);
  });
  it('all / any / not', () => {
    const t: Condition = { op: 'quiz', result: 'answered' };
    const f: Condition = { op: 'quiz', result: 'correct' };
    const ctx = mk({ quiz: { answered: true, correct: false } });
    expect(pass({ op: 'all', conds: [t, f] }, ctx)).toBe(false);
    expect(pass({ op: 'all', conds: [t, t] }, ctx)).toBe(true);
    expect(pass({ op: 'any', conds: [f, t] }, ctx)).toBe(true);
    expect(pass({ op: 'any', conds: [f, f] }, ctx)).toBe(false);
    expect(pass({ op: 'not', cond: f }, ctx)).toBe(true);
    expect(pass({ op: 'not', cond: t }, ctx)).toBe(false);
  });
  it('nested holdFor keeps independent timers under all', () => {
    const h = (v: string): Condition => ({ op: 'holdFor', s: 1, cond: { op: 'equals', target: v, value: 1 } });
    const c: Condition = { op: 'all', conds: [h('a'), h('b')] };
    let r = evaluate(c, mk({ values: { a: 1, b: 0 }, now: 0 }));
    r = evaluate(c, mk({ values: { a: 1, b: 1 }, now: 1000, holdState: r.holdState }));
    expect(r.pass).toBe(false);
    r = evaluate(c, mk({ values: { a: 1, b: 1 }, now: 2000, holdState: r.holdState }));
    expect(r.pass).toBe(true);
  });
  const on = (...ns: number[]) => ns.map((note) => ({ type: 'noteOn' as const, note }));
  it('notesPlayed ordered vs unordered by note', () => {
    const o: Condition = { op: 'notesPlayed', notes: [60, 64], ordered: true };
    const u: Condition = { op: 'notesPlayed', notes: [60, 64] };
    expect(pass(o, mk({ log: on(60, 62, 64) }))).toBe(true);
    expect(pass(o, mk({ log: on(64, 60) }))).toBe(false);
    expect(pass(u, mk({ log: on(64, 60) }))).toBe(true);
    expect(pass(u, mk({ log: on(60, 72) }))).toBe(false);
  });
  it('notesPlayed by pitch class and count', () => {
    const o: Condition = { op: 'notesPlayed', pitchClasses: [0, 4], ordered: true };
    const u: Condition = { op: 'notesPlayed', pitchClasses: [0, 4] };
    expect(pass(o, mk({ log: on(72, 40) }))).toBe(true);
    expect(pass(o, mk({ log: on(40, 72) }))).toBe(false);
    expect(pass(u, mk({ log: on(40, 72) }))).toBe(true);
    expect(pass(u, mk({ log: on(40, 41) }))).toBe(false);
    expect(pass({ op: 'notesPlayed', count: 2 }, mk({ log: on(60, 60) }))).toBe(false);
    expect(pass({ op: 'notesPlayed', count: 2 }, mk({ log: on(60, 61) }))).toBe(true);
  });
  it('interval simultaneous vs consecutive', () => {
    const sim: Condition = { op: 'interval', semitones: 7, simultaneous: true };
    const seq: Condition = { op: 'interval', semitones: 7 };
    expect(pass(sim, mk({ values: { 'notes.active': [60, 67] } }))).toBe(true);
    expect(pass(sim, mk({ values: { 'notes.active': [60, 66] } }))).toBe(false);
    expect(pass(sim, mk({ log: on(60, 67) }))).toBe(false);
    expect(pass(seq, mk({ log: on(67, 60) }))).toBe(true);
    expect(pass(seq, mk({ log: on(60, 62, 67) }))).toBe(false);
  });
  it('pitchClasses exact vs superset', () => {
    const sup: Condition = { op: 'pitchClasses', set: [0, 4, 7] };
    const ex: Condition = { op: 'pitchClasses', set: [0, 4, 7], exact: true };
    expect(pass(sup, mk({ log: on(60, 64, 67, 71) }))).toBe(true);
    expect(pass(ex, mk({ log: on(60, 64, 67, 71) }))).toBe(false);
    expect(pass(ex, mk({ log: on(48, 64, 79) }))).toBe(true);
    expect(pass(sup, mk({ log: on(60, 64) }))).toBe(false);
  });
  it('rhythm within toleranceSteps', () => {
    const lane = (steps: number[]) => mk({ values: { 'pattern.lane.A': steps } });
    expect(pass({ op: 'rhythm', track: 'A', steps: [0, 4] }, lane([0, 4, 8]))).toBe(true);
    expect(pass({ op: 'rhythm', track: 'A', steps: [0, 4] }, lane([0, 5]))).toBe(false);
    expect(pass({ op: 'rhythm', track: 'A', steps: [0, 4], toleranceSteps: 1 }, lane([1, 5]))).toBe(true);
    expect(pass({ op: 'rhythm', track: 'A', steps: [0, 4], toleranceSteps: 1 }, lane([2, 6]))).toBe(false);
    expect(pass({ op: 'rhythm', track: 'A', steps: [0] }, mk())).toBe(false);
  });
});
