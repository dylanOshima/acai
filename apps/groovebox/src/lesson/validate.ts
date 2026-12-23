// Lesson and course validator (spec §6). Pure: returns human-readable errors, each
// prefixed with the JSON path of the offending value ("$.steps[1].quiz.answer: ...").
import { CONDITION_OPS, MODIFIER_TYPES, PROTOCOL, STEP_KINDS, TRACK_IDS } from './types';
import type { Course, Lesson } from './types';
import { MAX_TEMPO, MIN_TEMPO } from '../session/session';
import { validateLessonConcepts, type LessonConceptOptions } from './concepts';

export interface PropSchema {
  kind: 'number' | 'string' | 'boolean' | 'enum';
  default?: unknown;
  values?: string[];
  bindable?: boolean;
}

export type WidgetSchemas = Record<string, Record<string, PropSchema>>;

export interface CourseValidateOptions {
  featureIds: Iterable<string>;
  /** When given, baselineConcepts must be ids in the concept registry. */
  conceptIds?: Iterable<string>;
}

export interface LessonValidateOptions {
  featureIds: Iterable<string>;
  widgetSchemas: WidgetSchemas;
  isValidTarget?: (path: string) => boolean;
  /** When given, prerequisites must be lessons listed in this course. */
  course?: Course;
  /** When given, the concept rules of lessons spec §4.1 are checked too. */
  concepts?: LessonConceptOptions;
}

// ---- Target paths (spec §4) ----

const T = '[A-H]';
const ID = '[A-Za-z0-9_-]+';
const WRITABLE_TARGETS = [
  new RegExp(`^track\\.${T}\\.param\\.${ID}$`),
  new RegExp(`^track\\.${T}\\.(volume|mute|instrument|transpose)$`),
  new RegExp(`^selected\\.param\\.${ID}$`),
  /^selected\.track$/,
  /^transport\.(tempo|playing)$/,
  /^pattern\.bars$/,
  new RegExp(`^lesson\\.var\\.${ID}$`),
];
const READONLY_TARGETS = [
  new RegExp(`^pattern\\.lane\\.${T}$`),
  new RegExp(`^track\\.${T}\\.sounding\\.(hz|note)$`),
  /^selected\.sounding\.(hz|note)$/,
  /^notes\.(active|recent)$/,
  /^transport\.(bar|step)$/,
  /^metronome\.on$/,
  new RegExp(`^lesson\\.answer\\.${ID}$`),
];

export const isWritableTarget = (path: string): boolean =>
  typeof path === 'string' && WRITABLE_TARGETS.some((r) => r.test(path));

export const isValidTarget = (path: string): boolean =>
  isWritableTarget(path) || (typeof path === 'string' && READONLY_TARGETS.some((r) => r.test(path)));

// ---- helpers ----

type Errors = string[];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const q = (v: unknown) => JSON.stringify(v);
const key = (path: string, k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${q(k)}]`);

function str(e: Errors, o: Record<string, unknown>, path: string, k: string, required = true): void {
  const v = o[k];
  if (v === undefined) { if (required) e.push(`${key(path, k)}: required string is missing`); }
  else if (!isStr(v)) e.push(`${key(path, k)}: expected a string, got ${q(v)}`);
}

function num(e: Errors, o: Record<string, unknown>, path: string, k: string, required = true): void {
  const v = o[k];
  if (v === undefined) { if (required) e.push(`${key(path, k)}: required number is missing`); }
  else if (!isNum(v)) e.push(`${key(path, k)}: expected a number, got ${q(v)}`);
}

function strArray(e: Errors, v: unknown, path: string, required: boolean): string[] {
  if (v === undefined) { if (required) e.push(`${path}: required array is missing`); return []; }
  if (!Array.isArray(v)) { e.push(`${path}: expected an array`); return []; }
  v.forEach((x, i) => { if (!isStr(x)) e.push(`${path}[${i}]: expected a string, got ${q(x)}`); });
  return v.filter(isStr);
}

function features(e: Errors, v: unknown, path: string, known: ReadonlySet<string>, required: boolean): void {
  if (v === undefined && !required) return;
  if (!Array.isArray(v)) { strArray(e, v, path, required); return; }
  v.forEach((x, i) => {
    if (!isStr(x)) e.push(`${path}[${i}]: expected a feature id string, got ${q(x)}`);
    else if (!known.has(x)) e.push(`${path}[${i}]: unknown feature id ${q(x)}`);
  });
}

function protocol(e: Errors, v: unknown): void {
  if (v !== PROTOCOL) e.push(`$.protocol: expected protocol ${PROTOCOL}, got ${q(v)}`);
}

function track(e: Errors, o: Record<string, unknown>, path: string, k: string): void {
  if (!TRACK_IDS.includes(o[k] as never)) e.push(`${key(path, k)}: expected a track A–H, got ${q(o[k])}`);
}

// ---- course ----

export function validateCourse(course: Course, opts: CourseValidateOptions): string[] {
  const e: Errors = [];
  const c = course as unknown;
  if (!isObj(c)) return ['$: course must be an object'];
  const known = new Set(opts.featureIds);
  protocol(e, c.protocol);
  features(e, c.baseline, '$.baseline', known, true);
  if (c.baselineConcepts !== undefined) {
    const ids = strArray(e, c.baselineConcepts, '$.baselineConcepts', false);
    if (opts.conceptIds) {
      const reg = new Set(opts.conceptIds);
      ids.forEach((id, i) => { if (!reg.has(id)) e.push(`$.baselineConcepts[${i}]: unknown concept id ${q(id)}`); });
    }
  }
  if (!Array.isArray(c.stages)) { e.push('$.stages: required array is missing'); return e; }
  const stageIds = new Set<string>();
  const unitIds = new Set<string>();
  const lessonIds = new Set<string>();
  c.stages.forEach((s, si) => {
    const sp = `$.stages[${si}]`;
    if (!isObj(s)) { e.push(`${sp}: expected an object`); return; }
    str(e, s, sp, 'id'); str(e, s, sp, 'title');
    if (isStr(s.id)) { if (stageIds.has(s.id)) e.push(`${sp}.id: duplicate stage id ${q(s.id)}`); stageIds.add(s.id); }
    if (!Array.isArray(s.units)) { e.push(`${sp}.units: required array is missing`); return; }
    s.units.forEach((u, ui) => {
      const up = `${sp}.units[${ui}]`;
      if (!isObj(u)) { e.push(`${up}: expected an object`); return; }
      str(e, u, up, 'id'); str(e, u, up, 'title'); str(e, u, up, 'milestone', false);
      if (isStr(u.id)) { if (unitIds.has(u.id)) e.push(`${up}.id: duplicate unit id ${q(u.id)}`); unitIds.add(u.id); }
      strArray(e, u.lessons, `${up}.lessons`, false).forEach((l, li) => {
        if (lessonIds.has(l)) e.push(`${up}.lessons[${li}]: lesson ${q(l)} is listed more than once`);
        lessonIds.add(l);
      });
    });
  });
  return e;
}

/** All lesson ids listed in a course, in order. */
export const courseLessonIds = (course: Course): string[] =>
  course.stages.flatMap((s) => s.units.flatMap((u) => u.lessons ?? []));

// ---- lesson ----

interface Ctx {
  e: Errors;
  known: ReadonlySet<string>;
  schemas: WidgetSchemas;
  target: (p: string) => boolean;
  stepIds: ReadonlySet<string>;
}

function targetAt(c: Ctx, o: Record<string, unknown>, path: string, k: string, writable: boolean): void {
  const v = o[k];
  const p = key(path, k);
  if (!isStr(v)) { c.e.push(`${p}: expected a target path string, got ${q(v)}`); return; }
  if (!c.target(v)) { c.e.push(`${p}: unknown target path ${q(v)}`); return; }
  if (v.startsWith('lesson.answer.') && !c.stepIds.has(v.slice('lesson.answer.'.length)))
    c.e.push(`${p}: target ${q(v)} refers to an unknown step id`);
  if (writable && !isWritableTarget(v)) c.e.push(`${p}: target ${q(v)} is read-only`);
}

function propValue(c: Ctx, schema: PropSchema, v: unknown, p: string): void {
  switch (schema.kind) {
    case 'number': if (!isNum(v)) c.e.push(`${p}: expected a number, got ${q(v)}`); break;
    case 'string': if (!isStr(v)) c.e.push(`${p}: expected a string, got ${q(v)}`); break;
    case 'boolean': if (typeof v !== 'boolean') c.e.push(`${p}: expected a boolean, got ${q(v)}`); break;
    case 'enum':
      // An array-default enum with no listed values is a number list (e.g. keyboard `highlightPcs`):
      // a number array or a comma-separated string of numbers.
      if (Array.isArray(schema.default) && !schema.values) {
        const items = Array.isArray(v) ? v : isStr(v) ? v.split(',') : null;
        if (!items) { c.e.push(`${p}: expected a number array or comma-separated numbers, got ${q(v)}`); break; }
        items.forEach((x, i) => {
          if (!(isNum(x) || (isStr(x) && x.trim() !== '' && Number.isFinite(Number(x)))))
            c.e.push(`${p}[${i}]: expected a number, got ${q(x)}`);
        });
        break;
      }
      // An enum whose default is an array is a list of values (e.g. readout `fields`).
      if (Array.isArray(schema.default) && Array.isArray(v)) {
        v.forEach((x, i) => {
          if (!isStr(x) || !(schema.values ?? []).includes(x))
            c.e.push(`${p}[${i}]: expected one of ${(schema.values ?? []).map(q).join(', ')}, got ${q(x)}`);
        });
        break;
      }
      if (!isStr(v) || !(schema.values ?? []).includes(v))
        c.e.push(`${p}: expected one of ${(schema.values ?? []).map(q).join(', ')}, got ${q(v)}`);
      break;
  }
}

function props(c: Ctx, type: string, v: unknown, path: string): void {
  if (v === undefined) return;
  if (!isObj(v)) { c.e.push(`${path}: expected an object`); return; }
  const schema = c.schemas[type];
  if (!schema) return;
  for (const [k, val] of Object.entries(v)) {
    const s = schema[k];
    if (!s) c.e.push(`${key(path, k)}: widget ${q(type)} has no prop ${q(k)}`);
    else propValue(c, s, val, key(path, k));
  }
}

function widgets(c: Ctx, v: unknown, path: string): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(v)) { c.e.push(`${path}: expected an array`); return ids; }
  v.forEach((w, i) => {
    const wp = `${path}[${i}]`;
    if (!isObj(w)) { c.e.push(`${wp}: expected an object`); return; }
    str(c.e, w, wp, 'id');
    if (isStr(w.id)) { if (ids.has(w.id)) c.e.push(`${wp}.id: duplicate widget instance id ${q(w.id)}`); ids.add(w.id); }
    if (!isStr(w.type)) { c.e.push(`${wp}.type: expected a widget type string, got ${q(w.type)}`); return; }
    const schema = c.schemas[w.type];
    if (!schema) { c.e.push(`${wp}.type: unknown widget type ${q(w.type)}`); return; }
    if (!c.known.has(`widget.${w.type}`)) c.e.push(`${wp}.type: widget feature ${q(`widget.${w.type}`)} is not registered`);
    props(c, w.type, w.props, `${wp}.props`);
    if (w.bind === undefined) return;
    if (!isObj(w.bind)) { c.e.push(`${wp}.bind: expected an object`); return; }
    for (const k of Object.keys(w.bind)) {
      const bp = key(`${wp}.bind`, k);
      const s = schema[k];
      if (!s) c.e.push(`${bp}: widget ${q(w.type)} has no prop ${q(k)}`);
      else if (s.bindable === false) c.e.push(`${bp}: prop ${q(k)} of widget ${q(w.type)} is not bindable`);
      targetAt(c, w.bind, `${wp}.bind`, k, false);
    }
  });
  return ids;
}

function highlight(c: Ctx, v: unknown, path: string, widgetIds: ReadonlySet<string>): void {
  if (v === undefined) return;
  if (!Array.isArray(v)) { c.e.push(`${path}: expected an array`); return; }
  v.forEach((h, i) => {
    const p = `${path}[${i}]`;
    if (!isStr(h)) c.e.push(`${p}: expected a string, got ${q(h)}`);
    else if (h.startsWith('widget:')) {
      if (!widgetIds.has(h.slice(7))) c.e.push(`${p}: no widget instance ${q(h.slice(7))} is on screen in this step`);
    } else if (h.startsWith('knob.')) {
      if (!/^knob\.[1-8]$/.test(h)) c.e.push(`${p}: unknown knob ${q(h)} (expected knob.1–knob.8)`);
    } else if (h.startsWith('pad.')) {
      if (!/^pad\.[AB][1-8]$/.test(h)) c.e.push(`${p}: unknown pad ${q(h)} (expected pad.A1–pad.B8)`);
    } else if (h === 'keys') {
      // all keys on the MPK map
    } else if (h.startsWith('key.')) {
      if (!/^key\.\d{1,3}$/.test(h) || Number(h.slice(4)) > 127) c.e.push(`${p}: unknown key ${q(h)} (expected key.0–key.127)`);
    } else if (h.startsWith('transport.')) {
      if (!/^transport\.(rew|ff|stop|play|rec)$/.test(h)) c.e.push(`${p}: unknown transport button ${q(h)} (expected transport.rew|ff|stop|play|rec)`);
    } else if (!c.known.has(h)) c.e.push(`${p}: unknown feature id ${q(h)}`);
  });
}

function numRecord(c: Ctx, v: unknown, path: string, required: boolean): void {
  if (v === undefined) { if (required) c.e.push(`${path}: required object is missing`); return; }
  if (!isObj(v)) { c.e.push(`${path}: expected an object`); return; }
  for (const [k, x] of Object.entries(v)) if (!isNum(x)) c.e.push(`${key(path, k)}: expected a number, got ${q(x)}`);
}

function modifiers(c: Ctx, v: unknown, path: string, widgetIds: ReadonlySet<string>): void {
  if (v === undefined) return;
  if (!Array.isArray(v)) { c.e.push(`${path}: expected an array`); return; }
  v.forEach((m, i) => {
    const p = `${path}[${i}]`;
    if (!isObj(m)) { c.e.push(`${p}: expected an object`); return; }
    switch (m.type) {
      case 'set':
        targetAt(c, m, p, 'target', true);
        if (!('value' in m)) c.e.push(`${p}.value: required value is missing`);
        break;
      case 'limit':
        targetAt(c, m, p, 'target', true); num(c.e, m, p, 'min'); num(c.e, m, p, 'max');
        if (isNum(m.min) && isNum(m.max) && m.min > m.max) c.e.push(`${p}: min ${m.min} is greater than max ${m.max}`);
        break;
      case 'knobAssign':
        if (!Number.isInteger(m.knob) || (m.knob as number) < 1 || (m.knob as number) > 8)
          c.e.push(`${p}.knob: expected a knob number 1–8, got ${q(m.knob)}`);
        targetAt(c, m, p, 'target', true);
        break;
      case 'drone':
        track(c.e, m, p, 'track');
        if (typeof m.on !== 'boolean') c.e.push(`${p}.on: expected a boolean, got ${q(m.on)}`);
        break;
      case 'preset':
        track(c.e, m, p, 'track');
        if (m.id !== undefined) {
          if (!isStr(m.id)) c.e.push(`${p}.id: expected a string, got ${q(m.id)}`);
          else if (!c.known.has(`instrument.${m.id}`)) c.e.push(`${p}.id: unknown instrument ${q(m.id)}`);
        }
        numRecord(c, m.params, `${p}.params`, true);
        break;
      case 'snapshot':
        if (m.slot !== 'A' && m.slot !== 'B') c.e.push(`${p}.slot: expected "A" or "B", got ${q(m.slot)}`);
        if (m.compare !== undefined && typeof m.compare !== 'boolean') c.e.push(`${p}.compare: expected a boolean`);
        break;
      case 'ghost':
        if (!isStr(m.widget)) c.e.push(`${p}.widget: expected a widget instance id, got ${q(m.widget)}`);
        else if (!widgetIds.has(m.widget)) c.e.push(`${p}.widget: no widget instance ${q(m.widget)} is on screen in this step`);
        if (!isObj(m.props)) c.e.push(`${p}.props: expected an object`);
        break;
      case 'view':
        if (!isStr(m.view)) c.e.push(`${p}.view: expected a view name, got ${q(m.view)}`);
        else if (!c.known.has(`view.${m.view}`)) c.e.push(`${p}.view: unknown view ${q(m.view)}`);
        break;
      case 'metronome':
        if (typeof m.on !== 'boolean') c.e.push(`${p}.on: expected a boolean, got ${q(m.on)}`);
        if (m.accent !== undefined && typeof m.accent !== 'boolean') c.e.push(`${p}.accent: expected a boolean, got ${q(m.accent)}`);
        break;
      case 'transport':
        if (typeof m.play !== 'boolean') c.e.push(`${p}.play: expected a boolean, got ${q(m.play)}`);
        break;
      case 'tempo':
        if (!isNum(m.bpm) || m.bpm < MIN_TEMPO || m.bpm > MAX_TEMPO)
          c.e.push(`${p}.bpm: expected a tempo ${MIN_TEMPO}–${MAX_TEMPO} BPM, got ${q(m.bpm)}`);
        break;
      default:
        c.e.push(`${p}.type: unknown modifier type ${q(m.type)} (expected one of ${MODIFIER_TYPES.join(', ')})`);
    }
  });
}

function condition(c: Ctx, v: unknown, p: string): void {
  if (!isObj(v)) { c.e.push(`${p}: expected a condition object`); return; }
  const list = (k: string) => {
    if (!Array.isArray(v[k])) { c.e.push(`${p}.${k}: expected an array of conditions`); return; }
    (v[k] as unknown[]).forEach((x, i) => condition(c, x, `${p}.${k}[${i}]`));
  };
  const optNum = (k: string) => num(c.e, v, p, k, false);
  switch (v.op) {
    case 'between': targetAt(c, v, p, 'target', false); num(c.e, v, p, 'min'); num(c.e, v, p, 'max'); break;
    case 'equals':
      targetAt(c, v, p, 'target', false); optNum('tolerance');
      if (!('value' in v)) c.e.push(`${p}.value: required value is missing`);
      break;
    case 'changed': targetAt(c, v, p, 'target', false); break;
    case 'changedBy':
      targetAt(c, v, p, 'target', false); optNum('ratio'); optNum('delta');
      if (v.ratio === undefined && v.delta === undefined) c.e.push(`${p}: changedBy needs ratio or delta`);
      break;
    case 'noteOn': optNum('note'); optNum('count'); break;
    case 'quiz':
      if (v.result !== 'answered' && v.result !== 'correct')
        c.e.push(`${p}.result: expected "answered" or "correct", got ${q(v.result)}`);
      break;
    case 'stepsOn':
      track(c.e, v, p, 'track');
      if (!Array.isArray(v.steps) || !v.steps.every((s) => Number.isInteger(s) && s >= 0))
        c.e.push(`${p}.steps: expected an array of step indices`);
      if (v.exact !== undefined && typeof v.exact !== 'boolean') c.e.push(`${p}.exact: expected a boolean`);
      break;
    case 'elapsed': num(c.e, v, p, 's'); break;
    case 'notesPlayed': {
      const ints = (k: string) => {
        if (v[k] === undefined) return;
        if (!Array.isArray(v[k]) || !(v[k] as unknown[]).every((n) => Number.isInteger(n)))
          c.e.push(`${p}.${k}: expected an array of integers`);
      };
      ints('notes'); ints('pitchClasses'); optNum('count');
      if (v.ordered !== undefined && typeof v.ordered !== 'boolean') c.e.push(`${p}.ordered: expected a boolean`);
      if (v.notes === undefined && v.pitchClasses === undefined && v.count === undefined)
        c.e.push(`${p}: notesPlayed needs notes, pitchClasses or count`);
      break;
    }
    case 'interval':
      num(c.e, v, p, 'semitones');
      if (v.simultaneous !== undefined && typeof v.simultaneous !== 'boolean') c.e.push(`${p}.simultaneous: expected a boolean`);
      break;
    case 'pitchClasses':
      if (!Array.isArray(v.set) || !v.set.every((n) => Number.isInteger(n))) c.e.push(`${p}.set: expected an array of integers`);
      if (v.exact !== undefined && typeof v.exact !== 'boolean') c.e.push(`${p}.exact: expected a boolean`);
      break;
    case 'rhythm':
      track(c.e, v, p, 'track');
      if (!Array.isArray(v.steps) || !v.steps.every((s) => Number.isInteger(s) && s >= 0))
        c.e.push(`${p}.steps: expected an array of step indices`);
      optNum('toleranceSteps');
      break;
    case 'holdFor': num(c.e, v, p, 's'); condition(c, v.cond, `${p}.cond`); break;
    case 'all': case 'any': list('conds'); break;
    case 'not': condition(c, v.cond, `${p}.cond`); break;
    default:
      c.e.push(`${p}.op: unknown condition op ${q(v.op)} (expected one of ${CONDITION_OPS.join(', ')})`);
  }
}

function quiz(c: Ctx, v: unknown, p: string): void {
  if (!isObj(v)) { c.e.push(`${p}: expected an object`); return; }
  str(c.e, v, p, 'question');
  const choices = strArray(c.e, v.choices, `${p}.choices`, true);
  if (Array.isArray(v.choices) && v.choices.length === 0) c.e.push(`${p}.choices: needs at least one choice`);
  if (Array.isArray(v.choices) && v.choices.length > 4) c.e.push(`${p}.choices: at most 4 choices (pads B1–B4)`);
  if (v.answer !== undefined && (!Number.isInteger(v.answer) || (v.answer as number) < 0 || (v.answer as number) >= choices.length))
    c.e.push(`${p}.answer: ${q(v.answer)} is not a valid choice index (0–${choices.length - 1})`);
  if (v.feedback !== undefined) {
    if (!isObj(v.feedback)) c.e.push(`${p}.feedback: expected an object`);
    else { str(c.e, v.feedback, `${p}.feedback`, 'correct', false); str(c.e, v.feedback, `${p}.feedback`, 'incorrect', false); }
  }
}

function setup(c: Ctx, v: unknown, p: string): void {
  if (v === undefined) return;
  if (!isObj(v)) { c.e.push(`${p}: expected an object`); return; }
  if (v.selectTrack !== undefined) track(c.e, v, p, 'selectTrack');
  if (v.transport !== undefined && v.transport !== 'stopped' && v.transport !== 'playing')
    c.e.push(`${p}.transport: expected "stopped" or "playing", got ${q(v.transport)}`);
  if (v.instrument !== undefined) {
    const ip = `${p}.instrument`;
    const ins = v.instrument;
    if (!isObj(ins)) { c.e.push(`${ip}: expected an object`); return; }
    track(c.e, ins, ip, 'track');
    if (!isStr(ins.id)) c.e.push(`${ip}.id: expected an instrument id, got ${q(ins.id)}`);
    else if (!c.known.has(`instrument.${ins.id}`)) c.e.push(`${ip}.id: unknown instrument ${q(ins.id)}`);
    numRecord(c, ins.params, `${ip}.params`, false);
  }
}

function finishBlock(c: Ctx, v: unknown, p: string): void {
  if (v === undefined) return;
  if (!isObj(v)) { c.e.push(`${p}: expected an object`); return; }
  if (v.keep !== undefined) {
    if (!Array.isArray(v.keep)) c.e.push(`${p}.keep: expected an array of target paths`);
    else v.keep.forEach((t, i) => {
      const kp = `${p}.keep[${i}]`;
      if (!isStr(t)) c.e.push(`${kp}: expected a target path string, got ${q(t)}`);
      else if (!c.target(t)) c.e.push(`${kp}: unknown target path ${q(t)}`);
      else if (!isWritableTarget(t)) c.e.push(`${kp}: target ${q(t)} is read-only`);
    });
  }
  if (v.set !== undefined) {
    if (!Array.isArray(v.set)) { c.e.push(`${p}.set: expected an array`); return; }
    v.set.forEach((s, i) => {
      const sp = `${p}.set[${i}]`;
      if (!isObj(s)) { c.e.push(`${sp}: expected an object`); return; }
      targetAt(c, s, sp, 'target', true);
      if (!('value' in s)) c.e.push(`${sp}.value: required value is missing`);
    });
  }
}

export function validateLesson(lesson: Lesson, opts: LessonValidateOptions): string[] {
  const l = lesson as unknown;
  if (!isObj(l)) return ['$: lesson must be an object'];
  const e: Errors = [];
  const steps = Array.isArray(l.steps) ? (l.steps as unknown[]) : [];
  const stepIds = new Set(steps.filter(isObj).map((s) => s.id).filter(isStr));
  const c: Ctx = {
    e,
    known: new Set(opts.featureIds),
    schemas: opts.widgetSchemas,
    target: opts.isValidTarget ?? isValidTarget,
    stepIds,
  };

  protocol(e, l.protocol);
  for (const k of ['id', 'unit', 'title', 'objective']) str(e, l, '$', k);
  strArray(e, l.concepts, '$.concepts', true);
  if (!['explore', 'understand', 'apply'].includes(l.competence as string))
    e.push(`$.competence: expected "explore", "understand" or "apply", got ${q(l.competence)}`);

  const prereqs = strArray(e, l.prerequisites, '$.prerequisites', true);
  if (opts.course) {
    const inCourse = new Set(courseLessonIds(opts.course));
    prereqs.forEach((id, i) => {
      if (!inCourse.has(id)) e.push(`$.prerequisites[${i}]: lesson ${q(id)} is not in the course`);
      else if (id === l.id) e.push(`$.prerequisites[${i}]: a lesson cannot require itself`);
    });
  }

  setup(c, l.setup, '$.setup');
  features(e, l.scope, '$.scope', c.known, false);
  features(e, l.unlocks, '$.unlocks', c.known, true);
  finishBlock(c, l.finish, '$.finish');

  if (!Array.isArray(l.steps)) e.push('$.steps: required array is missing');
  else if (steps.length === 0) e.push('$.steps: a lesson needs at least one step');

  const seen = new Set<string>();
  let onScreen = new Set<string>();
  steps.forEach((s, i) => {
    const p = `$.steps[${i}]`;
    if (!isObj(s)) { e.push(`${p}: expected an object`); return; }
    str(e, s, p, 'id');
    if (isStr(s.id)) { if (seen.has(s.id)) e.push(`${p}.id: duplicate step id ${q(s.id)}`); seen.add(s.id); }
    if (!STEP_KINDS.includes(s.kind as never))
      e.push(`${p}.kind: unknown step kind ${q(s.kind)} (expected one of ${STEP_KINDS.join(', ')})`);
    str(e, s, p, 'title'); str(e, s, p, 'body');
    if (s.widgets !== undefined) onScreen = widgets(c, s.widgets, `${p}.widgets`);
    features(e, s.grant, `${p}.grant`, c.known, false);
    highlight(c, s.highlight, `${p}.highlight`, onScreen);
    modifiers(c, s.modifiers, `${p}.modifiers`, onScreen);
    if (s.quiz !== undefined) quiz(c, s.quiz, `${p}.quiz`);
    if (s.check !== undefined) condition(c, s.check, `${p}.check`);
    if (s.hints !== undefined) {
      if (!Array.isArray(s.hints)) e.push(`${p}.hints: expected an array`);
      else s.hints.forEach((h, hi) => {
        const hp = `${p}.hints[${hi}]`;
        if (!isObj(h)) { e.push(`${hp}: expected an object`); return; }
        num(e, h, hp, 'afterS'); str(e, h, hp, 'text');
      });
    }
    str(e, s, p, 'reveal', false);
    if (s.advance !== undefined && s.advance !== 'manual' && s.advance !== 'auto')
      e.push(`${p}.advance: expected "manual" or "auto", got ${q(s.advance)}`);
    num(e, s, p, 'timerS', false);
  });
  if (opts.concepts) e.push(...validateLessonConcepts(lesson, opts.concepts, opts.widgetSchemas));
  return e;
}
