// Lesson walker (lessons spec §4.2): runs a lesson through the real app rig and returns
// human-readable failures, each naming the lesson, the step and the check that failed.
//
//   1. walk:           a solver per condition op produces real inputs (knobs, keys, pads, steps,
//                      time) that satisfy each step; the lesson must complete.
//   2. responsiveness: a knobAssign knob, or a key on a key step (§3.4), must change a bound prop
//                      of a visible widget (or the active notes of a visible keyboard widget).
//   3. lifecycle:      exiting at every step, and completing, leaves no drone held, every param
//                      at its start value (or the `finish` value), and keys still play.
import { evaluate } from '../../src/lesson/conditions';
import { autoHighlight } from '../../src/lesson/highlight';
import type { Library } from '../../src/lesson/library';
import { canAdvance } from '../../src/lesson/runtime';
import type { Condition, Lesson, Step, WidgetInstance } from '../../src/lesson/types';
import { createPluginRegistry, discoverPlugins } from '../../src/engine/plugins';
import { resolve, toAction } from '../../src/lab-state/paths';
import type { ControlName } from '../../src/model';
import { PROGRESS_KEY, createProgress, serializeProgress } from '../../src/progress/progress';
import { MAX_TEMPO, MIN_TEMPO, TRACK_LETTERS } from '../../src/session/session';
import { ftom, pc } from '../../src/theory/theory';
import type { InstrumentPlugin, Plugin } from '../../src/types';
import { discoverWidgets, type LabApi, type WidgetRegistry } from '../../src/widgets/registry';
import { rig, type Counters, type Log, type Rig } from './app-rig';

const FRAME_MS = 16;
const KEY_NOTES = [60, 67];

/** A props value a widget received (mount or update), keyed by its instance id. */
type PropsEntry = { id: string; type: string; props: Record<string, unknown> };

type Walk = {
  r: Rig;
  lesson: Lesson;
  /** every props value any widget received, in order */
  feed: PropsEntry[];
  labRef: { lab: LabApi | null };
  /** live (not disposed) instrument instance ids */
  live: Set<number>;
  t: number;
};

type Baseline = {
  tracks: { id: string; params: Record<string, number> }[];
  tempo: number;
  playing: boolean;
  selectedTrack: number;
};

// ---- rig ----

/** Spy instruments for every discovered instrument (real param lists), real effects. */
function walkerRegistry(live: Set<number>) {
  return (log: Log, counters: Counters) => {
    let next = 0;
    const spy = (p: InstrumentPlugin): InstrumentPlugin => ({
      kind: 'instrument', id: p.id, name: p.name, params: p.params,
      create(c) {
        const inst = next++;
        live.add(inst);
        const g = c.createGain();
        return {
          output: g,
          noteOn: (note, vel, time) => log.push({ track: -1, inst, what: 'on', note, vel, time }),
          noteOff: (note, time) => log.push({ track: -1, inst, what: 'off', note, time }),
          setParam: () => {},
          allNotesOff: () => { counters.allNotesOff++; },
          hold: (on, time) => log.push({ track: -1, inst, what: on ? 'hold' : 'release', time: time ?? 0 }),
          dispose: () => { live.delete(inst); g.disconnect(); },
        };
      },
    });
    const plugins: Plugin[] = discoverPlugins().map((p) => (p.kind === 'instrument' ? spy(p) : p));
    return createPluginRegistry(plugins);
  };
}

/** The real widgets, recording every props value they receive. */
function spyWidgets(feed: PropsEntry[], labRef: { lab: LabApi | null }): WidgetRegistry {
  const out: WidgetRegistry = {};
  for (const [type, w] of Object.entries(discoverWidgets())) {
    out[type] = {
      ...w,
      mount(el, ctx) {
        labRef.lab = ctx.lab;
        const id = el.dataset.widget ?? '?';
        feed.push({ id, type, props: ctx.props });
        const inst = w.mount(el, ctx);
        return {
          update(props) { feed.push({ id, type, props }); inst.update(props); },
          ...(inst.frame ? { frame: (now: number) => inst.frame!(now) } : {}),
          destroy: () => inst.destroy(),
        };
      },
    };
  }
  return out;
}

/** Prerequisites (transitively), in an order where each comes after its own. */
function prerequisitesOf(library: Library, id: string, seen = new Set<string>()): string[] {
  const out: string[] = [];
  for (const p of library.lessons[id]?.lesson.prerequisites ?? []) {
    if (seen.has(p)) continue;
    seen.add(p);
    out.push(...prerequisitesOf(library, p, seen), p);
  }
  return out;
}

async function newWalk(library: Library, lesson: Lesson): Promise<Walk> {
  // The learner has done the prerequisites: they are completed and their unlocks are learned.
  const done = prerequisitesOf(library, lesson.id);
  const progress = {
    ...createProgress(),
    completed: done,
    unlocked: [...new Set(done.flatMap((p) => library.lessons[p]?.lesson.unlocks ?? []))],
  };
  const feed: PropsEntry[] = [];
  const labRef: { lab: LabApi | null } = { lab: null };
  const live = new Set<number>();
  const r = await rig({
    library,
    stored: { [PROGRESS_KEY]: serializeProgress(progress) },
    registry: walkerRegistry(live),
    widgets: spyWidgets(feed, labRef),
  });
  return { r, lesson, feed, labRef, live, t: 0 };
}

const frame = (w: Walk, dt = FRAME_MS) => { w.t += dt; w.r.ms(w.t); };

function read(w: Walk, path: string): unknown {
  const v = w.labRef.lab?.get(path);
  if (v !== undefined) return v;
  return resolve(path, w.r.app.getState(), { activeNotes: [], bar: 0, step: 0, answers: {} });
}

function baseline(w: Walk): Baseline {
  const s = w.r.app.getState();
  return {
    tracks: s.project.tracks.map((t) => ({ id: t.instrument.id, params: { ...t.instrument.params } })),
    tempo: s.project.tempo,
    playing: s.playing,
    selectedTrack: s.selectedTrack,
  };
}

// ---- messages ----

const fmt = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4) : JSON.stringify(v));

function describe(c: Condition): string {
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

function stepTag(lesson: Lesson, i: number): string {
  const s = lesson.steps[i];
  return `${lesson.id} step ${i + 1}/${lesson.steps.length} "${s?.id}" (${s?.kind})`;
}

// ---- solver ----

type Plan = { waitMs: number; held: number[]; notes: string[] };

function rangeFor(w: Walk, target: string, step: Step): [number, number] {
  for (const m of step.modifiers ?? []) if (m.type === 'limit' && m.target === target) return [m.min, m.max];
  const m = /^track\.([A-H])\.param\.([A-Za-z0-9_-]+)$/.exec(target) ?? /^selected\.param\.([A-Za-z0-9_-]+)$/.exec(target);
  if (m) {
    const s = w.r.app.getState();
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

function tapNote(w: Walk, n: number): void {
  w.r.noteOn(n);
  w.r.noteOff(n);
}

/** Does `c` hold for value `v` at `target` (other paths read live)? */
function holdsWith(w: Walk, c: Condition, target: string, v: unknown): boolean {
  const ls = w.r.app.lesson();
  return evaluate(c, {
    get: (p) => (p === target ? v : read(w, p)),
    entryValues: ls.entryValues,
    log: ls.log,
    quiz: { answered: false, correct: false },
    now: 0,
    enteredAt: 0,
    holdState: {},
  }).pass;
}

/** Live evaluation, with holdFor treated as its inner condition and elapsed as true. */
function holdsNow(w: Walk, c: Condition): boolean {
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
  const ls = w.r.app.lesson();
  return evaluate(strip(c), {
    get: (p) => read(w, p),
    entryValues: ls.entryValues,
    log: ls.log,
    quiz: { answered: ls.quizAnswer !== null, correct: ls.quizAnswer !== null },
    now: 0,
    enteredAt: 0,
    holdState: {},
  }).pass;
}

/** Write a value to `target` so that `pred` holds: by its assigned knob, a held key, or setTarget. */
function solveValue(w: Walk, step: Step, plan: Plan, target: string, pred: Condition, ideal: (lo: number, hi: number, entry: number) => unknown): void {
  const sounding = /^(?:track\.[A-H]|selected)\.sounding\.(hz|note)$/.exec(target);
  const entryRaw = w.r.app.lesson().entryValues[target] ?? read(w, target);
  const entry = typeof entryRaw === 'number' ? entryRaw : 0;
  if (sounding) {
    // sounding.* follows the held key (follow = 1): hold the note it should read.
    const want = ideal(0, 127, entry);
    if (typeof want !== 'number') return;
    const n = keyNote(sounding[1] === 'hz' ? ftom(want) : want);
    w.r.noteOn(n);
    plan.held.push(n);
    return;
  }
  const knob = knobFor(step, target);
  const [lo, hi] = rangeFor(w, target, step);
  const want = ideal(lo, hi, entry);
  if (typeof want !== 'number') {
    if (typeof want === 'string' && toAction(target, want)) w.r.app.dispatch({ type: 'setTarget', path: target, value: want });
    return;
  }
  const byDistance = (vs: number[]) => vs.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  if (knob) {
    const ks = Array.from({ length: 128 }, (_, k) => k);
    const val = (k: number) => lo + (k / 127) * (hi - lo);
    const pick = ks.filter((k) => holdsWith(w, pred, target, val(k))).sort((a, b) => Math.abs(val(a) - want) - Math.abs(val(b) - want))[0];
    if (pick === undefined) {
      plan.notes.push(`K${knob.knob} (→ ${target}, range ${fmt(lo)}..${fmt(hi)}) has no position where ${describe(pred)} holds`);
      return;
    }
    w.r.knob(`knob.${knob.knob}` as ControlName, pick / 127);
    return;
  }
  if (!toAction(target, 0)) {
    plan.notes.push(`${target} is read-only and no knob is assigned to it: the solver cannot change it`);
    return;
  }
  const samples = Array.from({ length: 257 }, (_, k) => lo + (k / 256) * (hi - lo));
  const pick = [want, ...byDistance(samples)].find((v) => holdsWith(w, pred, target, v));
  if (pick === undefined) plan.notes.push(`no value of ${target} in ${fmt(lo)}..${fmt(hi)} satisfies ${describe(pred)}`);
  w.r.app.dispatch({ type: 'setTarget', path: target, value: pick ?? want });
}

const farthest = (lo: number, hi: number, e: number) => (Math.abs(lo - e) > Math.abs(hi - e) ? lo : hi);

function toggleSteps(w: Walk, track: string, steps: number[], exact: boolean): void {
  const t = TRACK_LETTERS.indexOf(track);
  if (exact) w.r.app.dispatch({ type: 'clearLane', track: t });
  const s = w.r.app.getState();
  const lane = s.project.patterns[s.project.current].lanes[t] ?? [];
  for (const step of new Set(steps)) if (!lane.some((e) => e.step === step)) w.r.app.dispatch({ type: 'toggleStep', track: t, step });
}

function solve(w: Walk, step: Step, c: Condition, plan: Plan): void {
  switch (c.op) {
    case 'between':
      return solveValue(w, step, plan, c.target, c, (lo, hi) => Math.min(hi, Math.max(lo, (c.min + c.max) / 2)));
    case 'equals':
      return solveValue(w, step, plan, c.target, c, () => c.value);
    case 'changed':
    case 'changedBy':
      return solveValue(w, step, plan, c.target, c, farthest);
    case 'not': {
      const inner = c.cond;
      if ('target' in inner && typeof inner.target === 'string') {
        solveValue(w, step, plan, inner.target, c, (lo, hi) => farthest(lo, hi, (read(w, inner.target) as number) ?? 0));
      }
      return;
    }
    case 'noteOn':
      for (let k = 0; k < (c.count ?? 1); k++) tapNote(w, c.note ?? 60);
      return;
    case 'notesPlayed': {
      const seq = c.notes ?? (c.pitchClasses ?? []).map((p) => 60 + pc(p));
      const extra = Math.max(0, (c.count ?? 0) - new Set(c.notes ? seq : seq.map(pc)).size);
      for (const n of seq) tapNote(w, n);
      for (let k = 0, n = 60; k < extra; n++) {
        if (seq.some((s) => (c.notes ? s === n : pc(s) === pc(n)))) continue;
        tapNote(w, n);
        k++;
      }
      return;
    }
    case 'interval':
      if (c.simultaneous) {
        w.r.noteOn(60);
        w.r.noteOn(60 + c.semitones);
        plan.held.push(60, 60 + c.semitones);
      } else {
        tapNote(w, 60);
        tapNote(w, 60 + c.semitones);
      }
      return;
    case 'pitchClasses':
      for (const p of new Set(c.set.map(pc))) tapNote(w, 60 + p);
      return;
    case 'quiz':
      return; // answered before solving
    case 'stepsOn':
      return toggleSteps(w, c.track, c.steps, c.exact ?? false);
    case 'rhythm':
      return toggleSteps(w, c.track, c.steps, false);
    case 'elapsed':
      plan.waitMs = Math.max(plan.waitMs, c.s * 1000 + FRAME_MS);
      return;
    case 'holdFor':
      solve(w, step, c.cond, plan);
      plan.waitMs = Math.max(plan.waitMs, c.s * 1000 + FRAME_MS);
      return;
    case 'all':
      for (const x of c.conds) solve(w, step, x, plan);
      return;
    case 'any':
      if (c.conds.some((x) => holdsNow(w, x))) return;
      for (const x of c.conds) {
        solve(w, step, x, plan);
        if (holdsNow(w, x)) return;
      }
      return;
  }
}

function answerQuiz(w: Walk, step: Step): void {
  if (!step.quiz) return;
  const choice = step.quiz.answer ?? 0;
  if (choice < 4) w.r.tap(`pad.b${choice + 1}` as ControlName);
  else w.r.app.dispatch({ type: 'lessonAnswer', choice });
}

/** Solve step i and press Next (B8). Returns a failure message, or null when the lesson moved on. */
function solveAndAdvance(w: Walk, i: number): string | null {
  const { r, lesson } = w;
  const step = lesson.steps[i];
  const tag = stepTag(lesson, i);
  const plan: Plan = { waitMs: 0, held: [], notes: [] };
  answerQuiz(w, step);
  if (step.check) solve(w, step, step.check, plan);
  frame(w);
  if (plan.waitMs) {
    frame(w, plan.waitMs);
    frame(w);
  }
  const moved = () => r.app.status().lesson?.step !== i;
  let failure: string | null = null;
  if (!moved()) {
    if (!canAdvance(r.app.lesson(), lesson)) {
      const targets = Object.entries(r.app.lesson().entryValues).map(([p, e]) => `${p} = ${fmt(read(w, p))} (at step entry ${fmt(e)})`);
      failure = `${tag}: walk: the check ${step.check ? describe(step.check) : '(quiz)'} did not pass after the solver's input` +
        (targets.length ? `; ${targets.join(', ')}` : '') +
        (plan.notes.length ? `; ${plan.notes.join('; ')}` : '');
    } else {
      r.tap('pad.b8');
      frame(w);
      if (!moved()) failure = `${tag}: walk: the check passed but pad B8 (Next) did not advance the lesson`;
    }
  }
  for (const n of plan.held) r.noteOff(n);
  return failure;
}

// ---- responsiveness ----

/** The widgets on screen at step i (a step without `widgets` keeps the previous step's). */
function stepWidgets(lesson: Lesson, i: number): WidgetInstance[] {
  for (let k = i; k >= 0; k--) if (lesson.steps[k].widgets) return lesson.steps[k].widgets!;
  return [];
}

function visibleWidgets(w: Walk, i: number): WidgetInstance[] {
  return stepWidgets(w.lesson, i).filter((spec) => {
    const el = w.r.root.querySelector(`[data-widget="${spec.id}"]`);
    return !!el && !el.closest('[hidden]') && !el.querySelector('.widget-error');
  });
}

const boundJson = (spec: WidgetInstance, props: Record<string, unknown>) =>
  JSON.stringify(Object.keys(spec.bind ?? {}).map((k) => props[k]));

/** Does `act` change a bound prop of a visible widget, or the notes a visible keyboard shows? */
function responds(w: Walk, i: number, act: () => void): boolean {
  const vis = visibleWidgets(w, i);
  const bound = vis.filter((s) => Object.keys(s.bind ?? {}).length > 0);
  const last = new Map<string, string>();
  for (const spec of bound) {
    const e = [...w.feed].reverse().find((x) => x.id === spec.id);
    if (e) last.set(spec.id, boundJson(spec, e.props));
  }
  const keyboard = vis.some((s) => s.type === 'keyboard');
  const notesBefore = JSON.stringify(read(w, 'notes.active'));
  const mark = w.feed.length;
  act();
  for (const e of w.feed.slice(mark)) {
    const spec = bound.find((s) => s.id === e.id);
    if (spec && boundJson(spec, e.props) !== last.get(spec.id)) return true;
  }
  return keyboard && JSON.stringify(read(w, 'notes.active')) !== notesBefore;
}

function bindingList(w: Walk, i: number): string {
  const vis = visibleWidgets(w, i);
  if (!vis.length) return 'no widget is visible';
  return `visible: ${vis.map((s) => `${s.id}:${s.type}{${Object.entries(s.bind ?? {}).map(([k, p]) => `${k}←${p}`).join(', ')}}`).join(', ')}`;
}

function checkResponsiveness(w: Walk, i: number): string[] {
  const { r, lesson } = w;
  const step = lesson.steps[i];
  const tag = stepTag(lesson, i);
  const out: string[] = [];
  for (const m of step.modifiers ?? []) {
    if (m.type !== 'knobAssign') continue;
    const [lo, hi] = rangeFor(w, m.target, step);
    const cur = read(w, m.target);
    const v = typeof cur === 'number' && Math.abs(cur - lo) > Math.abs(cur - hi) ? 0 : 1;
    if (!responds(w, i, () => r.knob(`knob.${m.knob}` as ControlName, v))) {
      out.push(`${tag}: responsiveness (K${m.knob} → ${m.target}): turning the knob changed no bound prop of a visible widget (${bindingList(w, i)}); bind a widget prop to a path the knob moves`);
    }
  }
  if (autoHighlight(step, { quizAnswer: null }, false).includes('keys')) {
    let ok = false;
    for (const n of KEY_NOTES) {
      ok = responds(w, i, () => r.noteOn(n));
      r.noteOff(n);
      if (ok) break;
    }
    if (!ok) {
      out.push(`${tag}: responsiveness (keys): this step expects keys, but pressing a key changed no bound prop of a visible widget and no keyboard widget shows it (${bindingList(w, i)}); bind to track.X.sounding.hz|note with follow = 1, or show a keyboard`);
    }
  }
  return out;
}

// ---- lifecycle ----

function heldDrones(w: Walk): number[] {
  const last = new Map<number, string>();
  for (const e of w.r.log) if (typeof e.inst === 'number' && (e.what === 'hold' || e.what === 'release')) last.set(e.inst, e.what);
  return [...last].filter(([inst, what]) => what === 'hold' && w.live.has(inst)).map(([inst]) => inst);
}

function keyPlays(w: Walk): boolean {
  const mark = w.r.log.length;
  w.r.noteOn(62);
  const ok = w.r.log.slice(mark).some((e) => e.what === 'on' && e.note === 62 && typeof e.inst === 'number' && w.live.has(e.inst));
  w.r.noteOff(62);
  return ok;
}

/** Expected value overrides from `finish` (path → value), resolved against the start baseline. */
function checkLifecycle(w: Walk, base: Baseline, where: string, expect: Map<string, unknown> = new Map()): string[] {
  const out: string[] = [];
  const s = w.r.app.getState();
  const drones = heldDrones(w);
  if (drones.length) out.push(`${where}: a drone is still held (the tone keeps sounding)`);
  if (read(w, 'metronome.on') === 1) out.push(`${where}: the metronome is still on`);
  if (!keyPlays(w)) out.push(`${where}: a key press produced no note-on (keys are silent)`);
  const want = (path: string, start: unknown) => {
    for (const [p, v] of expect) {
      if (p === path) return { v, why: 'finish value' };
      const sel = /^selected\.(param\..+)$/.exec(p);
      if (sel && path === `track.${TRACK_LETTERS[base.selectedTrack]}.${sel[1]}`) return { v, why: 'finish value' };
    }
    return { v: start, why: 'start value' };
  };
  const cmp = (path: string, have: unknown, start: unknown) => {
    const { v, why } = want(path, start);
    const norm = (x: unknown) => (typeof x === 'boolean' ? (x ? 1 : 0) : x);
    if (norm(have) !== norm(v)) out.push(`${where}: ${path} is ${fmt(have)}, expected ${fmt(v)} (${why})`);
  };
  base.tracks.forEach((bt, t) => {
    const letter = TRACK_LETTERS[t];
    const now = s.project.tracks[t]?.instrument;
    cmp(`track.${letter}.instrument`, now?.id, bt.id);
    if (now?.id !== bt.id) return;
    // A param missing from the project plays at the plugin default.
    const defaults = Object.fromEntries((discoverPlugins().find((p) => p.id === bt.id)?.params ?? []).map((p) => [p.id, p.default]));
    for (const k of new Set([...Object.keys(bt.params), ...Object.keys(now.params)])) {
      cmp(`track.${letter}.param.${k}`, now.params[k] ?? defaults[k], bt.params[k] ?? defaults[k]);
    }
  });
  cmp('transport.tempo', s.project.tempo, base.tempo);
  cmp('transport.playing', s.playing ? 1 : 0, base.playing ? 1 : 0);
  cmp('selected.track', s.selectedTrack, base.selectedTrack);
  return out;
}

async function startLesson(w: Walk): Promise<string | null> {
  w.r.app.dispatch({ type: 'lessonStart', lessonId: w.lesson.id });
  frame(w);
  const ls = w.r.app.status().lesson;
  return ls?.id === w.lesson.id && ls.step === 0 ? null : `${w.lesson.id}: lessonStart did not start the lesson at step 1`;
}

// ---- entry point ----

/** Walk one lesson of `library`; [] = every check passed. */
export async function walkLesson(library: Library, id: string): Promise<string[]> {
  const entry = library.lessons[id];
  if (!entry) return [`${id}: not in the library`];
  if (entry.errors.length) return [`${id}: has validation errors, cannot start: ${entry.errors.join('; ')}`];
  const lesson = entry.lesson;
  const n = lesson.steps.length;
  const failures: string[] = [];

  // 1. walk to completion, then check the finish state
  const w = await newWalk(library, lesson);
  const base = baseline(w);
  const startErr = await startLesson(w);
  if (startErr) return [startErr];
  let completed = true;
  const finish = new Map<string, unknown>();
  for (let i = 0; i < n; i++) {
    const ls = w.r.app.status().lesson;
    if (ls?.step !== i) {
      failures.push(`${stepTag(lesson, i)}: walk: expected to be on this step, but the lesson is ${ls ? `on step ${ls.step + 1}` : 'over'}`);
      completed = false;
      break;
    }
    if (i === n - 1) {
      for (const p of lesson.finish?.keep ?? []) finish.set(p, read(w, p));
    }
    const err = solveAndAdvance(w, i);
    if (err) {
      failures.push(err);
      completed = false;
      break;
    }
  }
  if (completed) {
    if (w.r.app.status().lesson) failures.push(`${lesson.id} after completion: the lesson is still running`);
    if (!w.r.app.progress().completed.includes(lesson.id)) failures.push(`${lesson.id} after completion: progress does not record it as completed`);
    for (const s of lesson.finish?.set ?? []) finish.set(s.target, s.value);
    failures.push(...checkLifecycle(w, base, `${lesson.id} lifecycle (after completion)`, finish));
  }
  w.r.app.dispose();

  // 2 + 3. per step: a separate run walks there, checks responsiveness, exits, checks lifecycle
  for (let i = 0; i < n; i++) {
    const s = await newWalk(library, lesson);
    const b = baseline(s);
    if (await startLesson(s)) break;
    let reached = true;
    for (let k = 0; k < i; k++) if (solveAndAdvance(s, k)) { reached = false; break; }
    if (!reached || s.r.app.status().lesson?.step !== i) { s.r.app.dispose(); break; } // the walk above reported it
    failures.push(...checkResponsiveness(s, i));
    frame(s);
    s.r.app.dispatch({ type: 'lessonExit' });
    frame(s);
    if (s.r.app.status().lesson) failures.push(`${stepTag(lesson, i)}: lifecycle (exit here): lessonExit did not end the lesson`);
    failures.push(...checkLifecycle(s, b, `${stepTag(lesson, i)}: lifecycle (exit here)`));
    s.r.app.dispose();
  }
  return failures;
}
