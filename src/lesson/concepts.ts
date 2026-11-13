// Concept registry and "introduced before use" rules (lessons spec §4.1). Pure.
// A concept is known at a step if it is in the course baseline, was introduced by an earlier
// lesson in course order, or is introduced at or before that step in this lesson.
import type { Lesson } from './types';
import type { WidgetSchemas } from './validate';

export interface Concept {
  id: string;
  term: string;
  aliases?: string[];
  definition: string;
}

export interface ConceptRegistry {
  protocol: 1;
  concepts: Concept[];
}

/** Per widget type: the concept ids its visible parts need, given resolved props. */
export type WidgetConcepts = Record<string, ((props: Record<string, unknown>) => string[]) | undefined>;

export interface LessonConceptOptions {
  registry: ConceptRegistry;
  /** course.baselineConcepts */
  baseline?: Iterable<string>;
  /** Concepts introduced by lessons earlier in course order: concept id -> lesson id. */
  introducedEarlier?: ReadonlyMap<string, string>;
  widgetConcepts?: WidgetConcepts;
}

const q = (v: unknown) => JSON.stringify(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const termsOf = (c: Concept): string[] => [c.term, ...(c.aliases ?? [])].filter((t) => isStr(t) && t.trim() !== '');
const norm = (t: string) => t.trim().toLowerCase().replace(/[\s-]+/g, ' ');

export function validateRegistry(raw: ConceptRegistry): string[] {
  const r = raw as unknown;
  if (!isObj(r)) return ['$: concept registry must be an object'];
  const e: string[] = [];
  if (r.protocol !== 1) e.push(`$.protocol: expected protocol 1, got ${q(r.protocol)}`);
  if (!Array.isArray(r.concepts)) { e.push('$.concepts: required array is missing'); return e; }
  const ids = new Set<string>();
  const terms = new Map<string, string>(); // normalised term -> concept id
  r.concepts.forEach((c, i) => {
    const p = `$.concepts[${i}]`;
    if (!isObj(c)) { e.push(`${p}: expected an object`); return; }
    if (!isStr(c.id) || !ID_RE.test(c.id)) e.push(`${p}.id: expected a kebab-case id, got ${q(c.id)}`);
    else if (ids.has(c.id)) e.push(`${p}.id: duplicate concept id ${q(c.id)}`);
    else ids.add(c.id);
    if (!isStr(c.definition) || c.definition.trim() === '') e.push(`${p}.definition: required non-empty string`);
    const list: [string, unknown][] = [['term', c.term]];
    if (c.aliases !== undefined) {
      if (!Array.isArray(c.aliases)) e.push(`${p}.aliases: expected an array`);
      else c.aliases.forEach((a, ai) => list.push([`aliases[${ai}]`, a]));
    }
    for (const [k, t] of list) {
      if (!isStr(t) || t.trim() === '') { e.push(`${p}.${k}: required non-empty string`); continue; }
      const n = norm(t);
      const owner = terms.get(n);
      if (owner !== undefined) e.push(`${p}.${k}: ${q(t)} is already a term of concept ${q(owner)}`);
      else terms.set(n, isStr(c.id) ? c.id : `#${i}`);
    }
  });
  return e;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matchers = new WeakMap<Concept, RegExp>();

/** Whole-word, case-insensitive, optional plural "s"; spaces and hyphens in a term are interchangeable. */
function matcher(c: Concept): RegExp {
  let re = matchers.get(c);
  if (!re) {
    const alts = termsOf(c)
      .sort((a, b) => b.length - a.length)
      .map((t) => t.trim().split(/[\s-]+/).map(escape).join('[\\s-]+'));
    re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})s?(?![\\p{L}\\p{N}])`, 'giu');
    matchers.set(c, re);
  }
  re.lastIndex = 0;
  return re;
}

export interface TermMatch { id: string; match: string; index: number }

/** Every concept whose term or alias appears in `text` (first occurrence per concept). */
export function findTerms(text: string, concepts: readonly Concept[]): TermMatch[] {
  const out: TermMatch[] = [];
  for (const c of concepts) {
    const m = matcher(c).exec(text);
    if (m) out.push({ id: c.id, match: m[0], index: m.index });
  }
  return out;
}

function resolvedProps(schemas: WidgetSchemas | undefined, type: string, props: unknown, bind: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(schemas?.[type] ?? {})) if (s.default !== undefined) out[k] = s.default;
  if (isObj(props)) Object.assign(out, props);
  if (isObj(bind)) for (const k of Object.keys(bind)) if (!(k in out)) out[k] = undefined;
  return out;
}

/** Concept rules for one lesson. `widgetSchemas` supplies prop defaults for `concepts(props)`. */
export function validateLessonConcepts(lesson: Lesson, opts: LessonConceptOptions, widgetSchemas?: WidgetSchemas): string[] {
  const l = lesson as unknown;
  if (!isObj(l) || !Array.isArray(l.steps)) return [];
  const e: string[] = [];
  const concepts = Array.isArray(opts.registry?.concepts) ? opts.registry.concepts.filter((c) => isObj(c) && isStr(c.id)) : [];
  const registered = new Set(concepts.map((c) => c.id));
  const baseline = new Set(opts.baseline ?? []);
  const earlier = opts.introducedEarlier ?? new Map<string, string>();
  const known = new Set<string>([...baseline, ...earlier.keys()]);
  const introducedAt = new Map<string, string>(); // concept id -> step id in this lesson

  const text = (v: unknown, p: string) => {
    if (!isStr(v)) return;
    for (const m of findTerms(v, concepts))
      if (!known.has(m.id)) e.push(`${p}: uses ${q(m.match)} (concept ${q(m.id)}) before it is introduced`);
  };

  (l.steps as unknown[]).forEach((s, i) => {
    if (!isObj(s)) return;
    const p = `$.steps[${i}]`;
    if (s.introduces !== undefined) {
      if (!Array.isArray(s.introduces)) e.push(`${p}.introduces: expected an array`);
      else s.introduces.forEach((id, j) => {
        const ip = `${p}.introduces[${j}]`;
        if (!isStr(id)) e.push(`${ip}: expected a concept id string, got ${q(id)}`);
        else if (!registered.has(id)) e.push(`${ip}: unknown concept id ${q(id)}`);
        else if (introducedAt.has(id)) e.push(`${ip}: concept ${q(id)} is already introduced in step ${q(introducedAt.get(id))}`);
        else if (earlier.has(id)) e.push(`${ip}: concept ${q(id)} is already introduced in lesson ${q(earlier.get(id))}`);
        else if (baseline.has(id)) e.push(`${ip}: concept ${q(id)} is already known from the course baseline`);
        else { introducedAt.set(id, isStr(s.id) ? s.id : `#${i}`); known.add(id); }
      });
    }

    if (Array.isArray(s.widgets)) s.widgets.forEach((w, wi) => {
      if (!isObj(w) || !isStr(w.type)) return;
      const fn = opts.widgetConcepts?.[w.type];
      if (!fn) return;
      let needs: string[];
      try { needs = fn(resolvedProps(widgetSchemas, w.type, w.props, w.bind)); } catch { return; }
      for (const id of new Set(needs)) {
        const wp = `${p}.widgets[${wi}]`;
        if (!registered.has(id)) e.push(`${wp}: widget ${q(w.type)} declares unknown concept ${q(id)}`);
        else if (!known.has(id)) e.push(`${wp}: widget ${q(w.type)} shows concept ${q(id)} before it is introduced`);
      }
    });

    text(s.title, `${p}.title`);
    text(s.body, `${p}.body`);
    if (isObj(s.quiz)) {
      text(s.quiz.question, `${p}.quiz.question`);
      if (Array.isArray(s.quiz.choices)) s.quiz.choices.forEach((c, ci) => text(c, `${p}.quiz.choices[${ci}]`));
      if (isObj(s.quiz.feedback)) {
        text(s.quiz.feedback.correct, `${p}.quiz.feedback.correct`);
        text(s.quiz.feedback.incorrect, `${p}.quiz.feedback.incorrect`);
      }
    }
    if (Array.isArray(s.hints)) s.hints.forEach((h, hi) => { if (isObj(h)) text(h.text, `${p}.hints[${hi}].text`); });
    text(s.reveal, `${p}.reveal`);
  });
  return e;
}

/** Concept ids a lesson's steps introduce, in order. */
export const introducedBy = (lesson: Lesson): string[] =>
  (Array.isArray(lesson?.steps) ? lesson.steps : []).flatMap((s) => (Array.isArray(s?.introduces) ? s.introduces.filter(isStr) : []));
