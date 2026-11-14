// "No impossible tasks" rule: when a step's check asks for a number in a range (decay between
// 0.2 and 0.6 s), the learner must be able to read that number on screen. Otherwise the only
// number in view (an axis end, a total time) gets mistaken for it.
//
// A target counts as shown when an on-screen widget declares it among its `displays`, the step
// assigns it to a knob (the lesson card shows assigned knobs' live values), or it is always
// visible in the header (tempo). A range that reaches the end of the step's `limit` is
// exempt: "turn it fully left" needs no readout.
import type { Lesson } from './types';

/** Target paths a widget instance shows as numbers, given its spec. */
export type WidgetDisplays = Record<string, ((w: { props?: Record<string, unknown>; bind?: Record<string, string> }) => string[]) | undefined>;

const ALWAYS_SHOWN = new Set(['transport.tempo']);
const CONTINUOUS = [/^track\.[A-H]\.param\./, /^selected\.param\./, /^track\.[A-H]\.(volume|transpose)$/, /^transport\.tempo$/];
/** A range within this fraction of the limit span from an end is a "turn it all the way" ask. */
const END_SLACK = 0.05;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

type Ask = { target: string; min: number; max: number; path: string };

/** Numeric range asks in a condition tree (between, numeric equals). */
function asks(c: unknown, path: string, out: Ask[]): void {
  if (!isObj(c)) return;
  const t = c.target;
  if (typeof t === 'string' && CONTINUOUS.some((r) => r.test(t))) {
    if (c.op === 'between' && isNum(c.min) && isNum(c.max)) out.push({ target: t, min: c.min, max: c.max, path });
    if (c.op === 'equals' && isNum(c.value)) {
      const tol = isNum(c.tolerance) ? c.tolerance : 0;
      out.push({ target: t, min: c.value - tol, max: c.value + tol, path });
    }
  }
  if (c.op === 'holdFor' || c.op === 'not') asks(c.cond, `${path}.cond`, out);
  if ((c.op === 'all' || c.op === 'any') && Array.isArray(c.conds)) c.conds.forEach((x, i) => asks(x, `${path}.conds[${i}]`, out));
}

export function validateVisibleValues(lesson: Lesson, displays: WidgetDisplays): string[] {
  const errors: string[] = [];
  const steps = Array.isArray((lesson as unknown as Obj)?.steps) ? ((lesson as unknown as Obj).steps as unknown[]) : [];
  let onScreen: unknown[] = [];
  steps.forEach((s, i) => {
    if (!isObj(s)) return;
    if (Array.isArray(s.widgets)) onScreen = s.widgets;
    const shown = new Set(ALWAYS_SHOWN);
    for (const w of onScreen) {
      if (!isObj(w) || typeof w.type !== 'string') continue;
      const fn = displays[w.type];
      if (!fn) continue;
      try { for (const t of fn({ props: isObj(w.props) ? w.props : undefined, bind: isObj(w.bind) ? (w.bind as Record<string, string>) : undefined })) shown.add(t); } catch { /* bad props: other rules report */ }
    }
    const limits = new Map<string, { min: number; max: number }>();
    if (Array.isArray(s.modifiers)) for (const m of s.modifiers) {
      // The lesson card shows every assigned knob's live value.
      if (isObj(m) && m.type === 'knobAssign' && typeof m.target === 'string') shown.add(m.target);
      if (isObj(m) && m.type === 'limit' && typeof m.target === 'string' && isNum(m.min) && isNum(m.max)) limits.set(m.target, { min: m.min, max: m.max });
    }
    const found: Ask[] = [];
    asks(s.check, `$.steps[${i}].check`, found);
    for (const a of found) {
      if (shown.has(a.target)) continue;
      const lim = limits.get(a.target);
      if (lim && lim.max > lim.min) {
        const slack = (lim.max - lim.min) * END_SLACK;
        if ((a.min <= lim.min + 1e-9 && a.max <= lim.min + slack) || (a.max >= lim.max - 1e-9 && a.min >= lim.max - slack)) continue;
      }
      errors.push(`${a.path}: asks for ${a.target} in ${a.min}–${a.max} but no on-screen widget shows its value; add a widget that displays it (e.g. envelope, controls)`);
    }
  });
  return errors;
}
