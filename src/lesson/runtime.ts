// Pure lesson runtime (spec §6 Runtime). Reducer + modifier planner; no side effects.
// Effects (apply / restore / complete) are returned for the caller to carry out.
import type { Condition, Lesson, Step, StepKind, TrackId } from './types';
import { evaluate, type HoldState, type NoteOnEvent } from './conditions';

export interface LabReader {
  get(path: string): unknown;
}

export interface LessonState {
  lessonId: string | null;
  stepIndex: number;
  /** ms */
  enteredAt: number;
  /** Check-target values at step entry (after the step's modifiers). */
  entryValues: Record<string, unknown>;
  passed: boolean;
  quizAnswer: number | null;
  hintsShown: number;
  holdState: HoldState;
  log: NoteOnEvent[];
  /** Values of touchedPaths(lesson) taken at lesson start; restored on exit. */
  snapshot: Record<string, unknown>;
}

export type LessonEvent =
  /** `at`: resume at this step index (out of range = step 0). */
  | { type: 'start'; lesson: Lesson; now: number; lab: LabReader; at?: number }
  | { type: 'next'; now: number; lab: LabReader }
  | { type: 'back'; now: number; lab: LabReader }
  | { type: 'answer'; choice: number; now: number; lab: LabReader }
  | { type: 'tick'; now: number; lab: LabReader }
  | { type: 'noteOn'; note: number }
  | { type: 'exit' };

export interface SetOp {
  path: string;
  value: unknown;
}

export interface ModifierPlan {
  sets: SetOp[];
  limits: Record<string, [number, number]>;
  knobAssign: Record<number, string>;
  drones: Partial<Record<TrackId, boolean>>;
  ghosts: Record<string, Record<string, unknown>>;
  snapshots: { slot: 'A' | 'B'; compare: boolean }[];
  view: string | null;
  /** Metronome for this step; null = off (like drones, it does not carry between steps). */
  metronome: { on: boolean; accent: boolean } | null;
}

export interface RestorePlan {
  sets: SetOp[];
}

export type LessonEffect =
  | { type: 'apply'; plan: ModifierPlan }
  | { type: 'restore'; plan: RestorePlan }
  | { type: 'complete'; complete: string; unlocks: string[] };

export interface LessonResult {
  state: LessonState;
  effects: LessonEffect[];
}

const FREE_KINDS: readonly StepKind[] = ['hear', 'observe', 'explain', 'play'];

export function initialLessonState(): LessonState {
  return {
    lessonId: null,
    stepIndex: 0,
    enteredAt: 0,
    entryValues: {},
    passed: false,
    quizAnswer: null,
    hintsShown: 0,
    holdState: {},
    log: [],
    snapshot: {},
  };
}

function emptyPlan(): ModifierPlan {
  return { sets: [], limits: {}, knobAssign: {}, drones: {}, ghosts: {}, snapshots: [], view: null, metronome: null };
}

/** Pure modifier planner: what entering `step` should apply. */
export function modifiersFor(step: Step): ModifierPlan {
  const plan = emptyPlan();
  for (const m of step.modifiers ?? []) {
    switch (m.type) {
      case 'set':
        plan.sets.push({ path: m.target, value: m.value });
        break;
      case 'limit':
        plan.limits[m.target] = [m.min, m.max];
        break;
      case 'knobAssign':
        plan.knobAssign[m.knob] = m.target;
        break;
      case 'drone':
        plan.drones[m.track] = m.on;
        break;
      case 'preset':
        if (m.id !== undefined) plan.sets.push({ path: `track.${m.track}.instrument`, value: m.id });
        for (const [k, v] of Object.entries(m.params)) plan.sets.push({ path: `track.${m.track}.param.${k}`, value: v });
        break;
      case 'snapshot':
        plan.snapshots.push({ slot: m.slot, compare: m.compare ?? false });
        break;
      case 'ghost':
        plan.ghosts[m.widget] = m.props;
        break;
      case 'view':
        plan.view = m.view;
        break;
      case 'metronome':
        plan.metronome = { on: m.on, accent: m.accent ?? true };
        break;
      // transport / tempo are plain sets: they persist across steps and the lesson-start snapshot undoes them
      case 'transport':
        plan.sets.push({ path: 'transport.playing', value: m.play });
        break;
      case 'tempo':
        plan.sets.push({ path: 'transport.tempo', value: m.bpm });
        break;
    }
  }
  return plan;
}

/** Sets implied by the lesson `setup` block. */
export function setupSets(lesson: Lesson): SetOp[] {
  const s = lesson.setup;
  const out: SetOp[] = [];
  if (!s) return out;
  if (s.selectTrack) out.push({ path: 'selected.track', value: s.selectTrack });
  if (s.instrument) {
    out.push({ path: `track.${s.instrument.track}.instrument`, value: s.instrument.id });
    for (const [k, v] of Object.entries(s.instrument.params ?? {})) {
      out.push({ path: `track.${s.instrument.track}.param.${k}`, value: v });
    }
  }
  if (s.transport) out.push({ path: 'transport.playing', value: s.transport === 'playing' });
  return out;
}

/** Every path the lesson may write (setup + set/preset modifiers): the snapshot taken at start. */
export function touchedPaths(lesson: Lesson): string[] {
  const paths = new Set<string>(setupSets(lesson).map((s) => s.path));
  for (const step of lesson.steps) for (const s of modifiersFor(step).sets) paths.add(s.path);
  return [...paths];
}

/** lessonScope = (lesson.scope ?? baseCaps) ∪ grants of steps 0..stepIndex. */
export function lessonScope(lesson: Lesson, stepIndex: number, baseCaps: readonly string[]): string[] {
  const out = new Set<string>(lesson.scope ?? baseCaps);
  lesson.steps.slice(0, stepIndex + 1).forEach((s) => (s.grant ?? []).forEach((g) => out.add(g)));
  return [...out];
}

/** Features granted by steps 0..stepIndex; pass as `grants` to capabilities() while the lesson runs. */
export function lessonGrants(lesson: Lesson, stepIndex: number): string[] {
  const out = new Set<string>();
  lesson.steps.slice(0, stepIndex + 1).forEach((s) => (s.grant ?? []).forEach((g) => out.add(g)));
  return [...out];
}

function checkTargets(c: Condition, out: Set<string>): Set<string> {
  switch (c.op) {
    case 'between':
    case 'equals':
    case 'changed':
    case 'changedBy':
      out.add(c.target);
      break;
    case 'stepsOn':
      out.add(`pattern.lane.${c.track}`);
      break;
    case 'holdFor':
    case 'not':
      checkTargets(c.cond, out);
      break;
    case 'all':
    case 'any':
      c.conds.forEach((x) => checkTargets(x, out));
      break;
  }
  return out;
}

function clampTo(value: unknown, lim: [number, number] | undefined): unknown {
  if (!lim || typeof value !== 'number') return value;
  return Math.min(lim[1], Math.max(lim[0], value));
}

function quizStatus(step: Step, answer: number | null) {
  const answered = answer !== null;
  const correct = answered && (step.quiz?.answer === undefined || step.quiz.answer === answer);
  return { answered, correct };
}

/** Whether `next` is allowed on the current step. */
export function canAdvance(state: LessonState, lesson: Lesson): boolean {
  const step = lesson.steps[state.stepIndex];
  if (!step) return false;
  return state.passed || (FREE_KINDS.includes(step.kind) && !step.check);
}

function enterStep(
  lesson: Lesson,
  index: number,
  now: number,
  lab: LabReader,
  base: LessonState,
  extraSets: SetOp[] = [],
): LessonResult {
  const step = lesson.steps[index];
  const plan = modifiersFor(step);
  plan.sets = [...extraSets, ...plan.sets];
  const planned = new Map(plan.sets.map((s) => [s.path, s.value] as const));
  const entryValues: Record<string, unknown> = {};
  if (step.check) {
    for (const t of checkTargets(step.check, new Set())) {
      entryValues[t] = clampTo(planned.has(t) ? planned.get(t) : lab.get(t), plan.limits[t]);
    }
  }
  const state: LessonState = {
    ...base,
    lessonId: lesson.id,
    stepIndex: index,
    enteredAt: now,
    entryValues,
    passed: !step.check && !step.quiz,
    quizAnswer: null,
    hintsShown: 0,
    holdState: {},
    log: [],
  };
  return { state, effects: [{ type: 'apply', plan }] };
}

function restorePlan(state: LessonState): RestorePlan {
  return { sets: Object.entries(state.snapshot).map(([path, value]) => ({ path, value })) };
}

/** Completion restore: the start snapshot, then the kept final values, then `finish.set` (later sets win). */
function finishPlan(state: LessonState, lesson: Lesson, lab: LabReader): RestorePlan {
  const sets = restorePlan(state).sets;
  for (const path of lesson.finish?.keep ?? []) sets.push({ path, value: lab.get(path) });
  for (const s of lesson.finish?.set ?? []) sets.push({ path: s.target, value: s.value });
  return { sets };
}

function finish(state: LessonState, lesson: Lesson, lab: LabReader): LessonResult {
  return {
    state: initialLessonState(),
    effects: [
      { type: 'complete', complete: lesson.id, unlocks: [...lesson.unlocks] },
      { type: 'restore', plan: finishPlan(state, lesson, lab) },
    ],
  };
}

function goNext(state: LessonState, lesson: Lesson, now: number, lab: LabReader): LessonResult {
  if (!canAdvance(state, lesson)) return { state, effects: [] };
  if (state.stepIndex >= lesson.steps.length - 1) return finish(state, lesson, lab);
  return enterStep(lesson, state.stepIndex + 1, now, lab, state);
}

/** Evaluate the current step's check (if not yet passed) and update hints; auto-advance on pass. */
function evaluateStep(state: LessonState, lesson: Lesson, now: number, lab: LabReader): LessonResult {
  const step = lesson.steps[state.stepIndex];
  let next = state;
  if (!state.passed) {
    const hintsShown = (step.hints ?? []).filter((h) => (now - state.enteredAt) / 1000 >= h.afterS).length;
    if (hintsShown > state.hintsShown) next = { ...next, hintsShown };
  }
  if (!next.passed && step.check) {
    const r = evaluate(step.check, {
      get: (p) => lab.get(p),
      entryValues: state.entryValues,
      log: state.log,
      quiz: quizStatus(step, state.quizAnswer),
      now,
      enteredAt: state.enteredAt,
      holdState: state.holdState,
    });
    next = { ...next, holdState: r.holdState, passed: r.pass };
    if (r.pass && step.advance === 'auto') return goNext(next, lesson, now, lab);
  }
  return { state: next, effects: [] };
}

export function reduceLesson(state: LessonState, event: LessonEvent, lesson?: Lesson): LessonResult {
  if (event.type === 'start') {
    const l = event.lesson;
    if (l.steps.length === 0) return { state, effects: [] };
    const snapshot: Record<string, unknown> = {};
    for (const p of touchedPaths(l)) snapshot[p] = event.lab.get(p);
    const at = event.at !== undefined && Number.isInteger(event.at) && event.at > 0 && event.at < l.steps.length ? event.at : 0;
    // Resuming: the earlier steps' sets put the lab where that step expects it.
    const earlier = l.steps.slice(0, at).flatMap((s) => modifiersFor(s).sets);
    return enterStep(l, at, event.now, event.lab, { ...initialLessonState(), snapshot }, [...setupSets(l), ...earlier]);
  }
  if (!lesson || state.lessonId !== lesson.id) return { state, effects: [] };
  const step = lesson.steps[state.stepIndex];
  switch (event.type) {
    case 'exit':
      return { state: initialLessonState(), effects: [{ type: 'restore', plan: restorePlan(state) }] };
    case 'noteOn':
      return { state: { ...state, log: [...state.log, { type: 'noteOn', note: event.note }] }, effects: [] };
    case 'next':
      return goNext(state, lesson, event.now, event.lab);
    case 'back':
      if (state.stepIndex === 0) return { state, effects: [] };
      return enterStep(lesson, state.stepIndex - 1, event.now, event.lab, state);
    case 'tick':
      return evaluateStep(state, lesson, event.now, event.lab);
    case 'answer': {
      if (!step.quiz || event.choice < 0 || event.choice >= step.quiz.choices.length) return { state, effects: [] };
      const answered: LessonState = { ...state, quizAnswer: event.choice, passed: state.passed || !step.check };
      if (answered.passed && !state.passed && step.advance === 'auto') {
        return goNext(answered, lesson, event.now, event.lab);
      }
      return evaluateStep(answered, lesson, event.now, event.lab);
    }
  }
}
