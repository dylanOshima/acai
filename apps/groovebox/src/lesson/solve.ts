// Lesson step solver (lessons spec §4.2, §4.3): a solver per condition op produces real inputs
// (knobs, keys, quiz answers, steps toggled, waits) that satisfy a step's check. Shared by the
// jsdom lesson walker (tests/helpers/lesson-walker.ts) and the browser e2e
// (tests/e2e/lessons.e2e.mjs), which differ only in how an input reaches the app: the
// `SolveDriver`.
import { evaluate } from './conditions';
import type { LessonState } from './runtime';
import type { Condition, Step } from './types';
import { discoverPlugins } from '../engine/plugins';
import { toAction } from '../lab-state/paths';
import type { Action } from '../model';
import { MAX_TEMPO, MIN_TEMPO, TRACK_LETTERS, type SessionState } from '../session/session';
import { ftom, pc } from '../theory/theory';

export const FRAME_MS = 16;

/** How the solver reaches the app. */
export type SolveDriver = {
  getState(): SessionState;
  lesson(): LessonState;
  dispatch(action: Action): void;
  /** A lab-state path's live value. */
  read(path: string): unknown;
  noteOn(note: number): void;
  noteOff(note: number): void;
  /** Turn knob n (assigned to `target`) to position v in 0..1, which maps to `value` on `target`. */
  knob(n: number, v: number, target: string, value: number): void;
  /** Answer the step's quiz with choice `choice` (0-based). */
  answer(choice: number): void;
};

/** What the solver did beyond immediate input: how long to wait, which keys it holds, notes. */
export type Plan = { waitMs: number; held: number[]; notes: string[] };

export const newPlan = (): Plan => ({ waitMs: 0, held: [], notes: [] });

// ---- messages ----

export const fmt = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4) : JSON.stringify(v));

export function describe(c: Condition): string {
  switch (c.op) {
    case 'between': return `between ${c.target} ${c.min}..${c.max}`;
    case 'equals': return `equals ${c.target} = ${fmt(c.value)}${c.tolerance !== undefined ? ` ±${c.tolerance}` : ''}`;
    case 'changed': return `changed ${c.target}`;
    case 'changedBy': return `changedBy ${c.target}${c.ratio !== undefined ? ` ratio ${c.ratio}` : ''}${c.delta !== undefined ? ` delta ${c.delta}` : ''}`;
    case 'holdFor': return `holdFor ${c.s}s (${describe(c.cond)})`;
    case 'all': return `all(${c.conds.map(describe).join(', ')})`;
    case 'any': return `any(${c.conds.map(describe).join(', ')})`;
    case 'not': return `not(${describe(c.cond)})`;
    default: return JSON.stringify(c);
  }
}

// ---- solver ----

/** The value range of `target` on this step: a limit modifier, the plugin param range, or 0..1. */
export function rangeFor(d: Pick<SolveDriver, 'getState'>, target: string, step: Step): [number, number] {
  for (const m of step.modifiers ?? []) if (m.type === 'limit' && m.target === target) return [m.min, m.max];
  const m = /^track\.([A-H])\.param\.([A-Za-z0-9_-]+)$/.exec(target) ?? /^selected\.param\.([A-Za-z0-9_-]+)$/.exec(target);
  if (m) {
    const s = d.getState();
    const track = m.length === 3 ? TRACK_LETTERS.indexOf(m[1]) : s.selectedTrack;
    const id = m.length === 3 ? m[2] : m[1];
    const inst = s.project.tracks[track]?.instrument.id;
    const p = discoverPlugins().find((x) => x.id === inst)?.params.find((q) => q.id === id);
    if (p) return [p.min, p.max];
  }
  if (target === 'transport.tempo') return [MIN_TEMPO, MAX_TEMPO];
  return [0, 1];
}

const knobFor = (step: Step, target: string) =>
  (step.modifiers ?? []).find((m): m is Extract<NonNullable<Step['modifiers']>[number], { type: 'knobAssign' }> => m.type === 'knobAssign' && m.target === target);

function keyNote(midi: number) {
  return Math.max(0, Math.min(127, Math.round(midi)));
}

/** Keys sound `key + transpose` on the selected track; lessons check what is heard. */
function keyFor(d: Pick<SolveDriver, 'getState'>, heard: number): number {
  const s = d.getState();
  return keyNote(heard - (s.project.tracks[s.selectedTrack]?.transpose ?? 0));
}

function tapNote(d: SolveDriver, n: number): void {
  const k = keyFor(d, n);
  d.noteOn(k);
  d.noteOff(k);
}

/** Does `c` hold for value `v` at `target` (other paths read live)? */
function holdsWith(d: SolveDriver, c: Condition, target: string, v: unknown): boolean {
  const ls = d.lesson();
  return evaluate(c, {
    get: (p) => (p === target ? v : d.read(p)),
    entryValues: ls.entryValues,
    log: ls.log,
    quiz: { answered: false, correct: false },
    now: 0,
    enteredAt: 0,
    holdState: {},
  }).pass;
}

/** Live evaluation, with holdFor treated as its inner condition and elapsed as true. */
function holdsNow(d: SolveDriver, c: Condition): boolean {
  const strip = (x: Condition): Condition => {
    switch (x.op) {
      case 'holdFor': return strip(x.cond);
      case 'elapsed': return { op: 'elapsed', s: 0 };
      case 'all': return { op: 'all', conds: x.conds.map(strip) };
      case 'any': return { op: 'any', conds: x.conds.map(strip) };
      case 'not': return { op: 'not', cond: strip(x.cond) };
      default: return x;
    }
  };
  const ls = d.lesson();
  return evaluate(strip(c), {
    get: (p) => d.read(p),
    entryValues: ls.entryValues,
    log: ls.log,
    quiz: { answered: ls.quizAnswer !== null, correct: ls.quizAnswer !== null },
    now: 0,
    enteredAt: 0,
    holdState: {},
  }).pass;
}

/** Write a value to `target` so that `pred` holds: by its assigned knob, a held key, or setTarget. */
function solveValue(d: SolveDriver, step: Step, plan: Plan, target: string, pred: Condition, ideal: (lo: number, hi: number, entry: number) => unknown): void {
  const sounding = /^(?:track\.[A-H]|selected)\.sounding\.(hz|note)$/.exec(target);
  const entryRaw = d.lesson().entryValues[target] ?? d.read(target);
  const entry = typeof entryRaw === 'number' ? entryRaw : 0;
  if (sounding) {
    // sounding.* follows the held key (follow = 1): hold the note it should read.
    const want = ideal(0, 127, entry);
    if (typeof want !== 'number') return;
    const n = keyFor(d, sounding[1] === 'hz' ? ftom(want) : want);
    d.noteOn(n);
    plan.held.push(n);
    return;
  }
  const knob = knobFor(step, target);
  const [lo, hi] = rangeFor(d, target, step);
  const want = ideal(lo, hi, entry);
  if (typeof want !== 'number') {
    if (typeof want === 'string' && toAction(target, want)) d.dispatch({ type: 'setTarget', path: target, value: want });
    return;
  }
  const byDistance = (vs: number[]) => vs.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  if (knob) {
    const ks = Array.from({ length: 128 }, (_, k) => k);
    const val = (k: number) => lo + (k / 127) * (hi - lo);
    const pick = ks.filter((k) => holdsWith(d, pred, target, val(k))).sort((a, b) => Math.abs(val(a) - want) - Math.abs(val(b) - want))[0];
    if (pick === undefined) {
      plan.notes.push(`K${knob.knob} (→ ${target}, range ${fmt(lo)}..${fmt(hi)}) has no position where ${describe(pred)} holds`);
      return;
    }
    d.knob(knob.knob, pick / 127, target, val(pick));
    return;
  }
  if (!toAction(target, 0)) {
    plan.notes.push(`${target} is read-only and no knob is assigned to it: the solver cannot change it`);
    return;
  }
  const samples = Array.from({ length: 257 }, (_, k) => lo + (k / 256) * (hi - lo));
  const pick = [want, ...byDistance(samples)].find((v) => holdsWith(d, pred, target, v));
  if (pick === undefined) plan.notes.push(`no value of ${target} in ${fmt(lo)}..${fmt(hi)} satisfies ${describe(pred)}`);
  d.dispatch({ type: 'setTarget', path: target, value: pick ?? want });
}

const farthest = (lo: number, hi: number, e: number) => (Math.abs(lo - e) > Math.abs(hi - e) ? lo : hi);

function toggleSteps(d: SolveDriver, track: string, steps: number[], exact: boolean): void {
  const t = TRACK_LETTERS.indexOf(track);
  if (exact) d.dispatch({ type: 'clearLane', track: t });
  const s = d.getState();
  const lane = s.project.patterns[s.project.current].lanes[t] ?? [];
  for (const step of new Set(steps)) if (!lane.some((e) => e.step === step)) d.dispatch({ type: 'toggleStep', track: t, step });
}

/** Produce inputs that make `c` pass on `step`; waits and held keys go into `plan`. */
export function solve(d: SolveDriver, step: Step, c: Condition, plan: Plan): void {
  switch (c.op) {
    case 'between':
      return solveValue(d, step, plan, c.target, c, (lo, hi) => Math.min(hi, Math.max(lo, (c.min + c.max) / 2)));
    case 'equals':
      return solveValue(d, step, plan, c.target, c, () => c.value);
    case 'changed':
    case 'changedBy':
      return solveValue(d, step, plan, c.target, c, farthest);
    case 'not': {
      const inner = c.cond;
      if ('target' in inner && typeof inner.target === 'string') {
        solveValue(d, step, plan, inner.target, c, (lo, hi) => farthest(lo, hi, (d.read(inner.target) as number) ?? 0));
      }
      return;
    }
    case 'noteOn':
      for (let k = 0; k < (c.count ?? 1); k++) tapNote(d, c.note ?? 60);
      return;
    case 'notesPlayed': {
      const seq = c.notes ?? (c.pitchClasses ?? []).map((p) => 60 + pc(p));
      const extra = Math.max(0, (c.count ?? 0) - new Set(c.notes ? seq : seq.map(pc)).size);
      for (const n of seq) tapNote(d, n);
      for (let k = 0, n = 60; k < extra; n++) {
        if (seq.some((s) => (c.notes ? s === n : pc(s) === pc(n)))) continue;
        tapNote(d, n);
        k++;
      }
      return;
    }
    case 'interval':
      if (c.simultaneous) {
        d.noteOn(60);
        d.noteOn(60 + c.semitones);
        plan.held.push(60, 60 + c.semitones);
      } else {
        tapNote(d, 60);
        tapNote(d, 60 + c.semitones);
      }
      return;
    case 'pitchClasses':
      for (const p of new Set(c.set.map(pc))) tapNote(d, 60 + p);
      return;
    case 'quiz':
      return; // answered before solving
    case 'stepsOn':
      return toggleSteps(d, c.track, c.steps, c.exact ?? false);
    case 'rhythm':
      return toggleSteps(d, c.track, c.steps, false);
    case 'elapsed':
      plan.waitMs = Math.max(plan.waitMs, c.s * 1000 + FRAME_MS);
      return;
    case 'holdFor':
      solve(d, step, c.cond, plan);
      plan.waitMs = Math.max(plan.waitMs, c.s * 1000 + FRAME_MS);
      return;
    case 'all':
      for (const x of c.conds) solve(d, step, x, plan);
      return;
    case 'any':
      if (c.conds.some((x) => holdsNow(d, x))) return;
      for (const x of c.conds) {
        solve(d, step, x, plan);
        if (holdsNow(d, x)) return;
      }
      return;
  }
}

/** Answer the quiz (with its correct choice), then solve the check. Returns the plan. */
export function solveStep(d: SolveDriver, step: Step): Plan {
  const plan = newPlan();
  if (step.quiz) d.answer(step.quiz.answer ?? 0);
  if (step.check) solve(d, step, step.check, plan);
  return plan;
}
