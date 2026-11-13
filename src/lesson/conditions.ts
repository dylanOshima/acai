// Pure lesson condition evaluator (spec §6 Conditions). No side effects.
import type { Condition } from './types';
import { pc } from '../theory/theory';

export interface NoteOnEvent {
  type: 'noteOn';
  note: number;
}

/** holdFor timers: key = condition path within the tree, value = ms timestamp the inner cond became true. */
export type HoldState = Record<string, number>;

export interface ConditionContext {
  get(path: string): unknown;
  /** Target values captured at step entry. */
  entryValues: Record<string, unknown>;
  /** Events since step entry (only noteOn events are read here). */
  log: readonly NoteOnEvent[];
  quiz: { answered: boolean; correct: boolean };
  /** Milliseconds (same clock as enteredAt). */
  now: number;
  enteredAt: number;
  holdState: HoldState;
}

export interface EvalResult {
  pass: boolean;
  holdState: HoldState;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Steps that are on: a lane is step events (`pattern.lane.<X>`) or plain step numbers. */
function stepsOf(lane: unknown): Set<number> | null {
  if (!Array.isArray(lane)) return null;
  return new Set(lane.map((e: unknown) => (isNum(e) ? e : (e as { step?: unknown } | null)?.step)).filter(isNum));
}

/** Does `seq` occur as an ordered subsequence of `log`? */
function hasSubsequence(log: readonly number[], seq: readonly number[]): boolean {
  let i = 0;
  for (const n of log) if (i < seq.length && n === seq[i]) i++;
  return i === seq.length;
}

function run(c: Condition, ctx: ConditionContext, key: string, next: HoldState): boolean {
  switch (c.op) {
    case 'between': {
      const v = ctx.get(c.target);
      return isNum(v) && v >= c.min && v <= c.max;
    }
    case 'equals': {
      const v = ctx.get(c.target);
      if (c.tolerance !== undefined && isNum(v) && isNum(c.value)) {
        return Math.abs(v - c.value) <= c.tolerance;
      }
      return v === c.value;
    }
    case 'changed':
      return ctx.get(c.target) !== ctx.entryValues[c.target];
    case 'changedBy': {
      const v = ctx.get(c.target);
      const e = ctx.entryValues[c.target];
      if (!isNum(v) || !isNum(e)) return false;
      if (c.delta !== undefined && Math.abs(v - e) >= c.delta) return true;
      if (c.ratio !== undefined && e !== 0 && c.ratio > 0) {
        const r = v / e;
        const big = Math.max(c.ratio, 1 / c.ratio);
        if (r >= big || (r >= 0 && r <= 1 / big)) return true;
      }
      return false;
    }
    case 'noteOn': {
      const n = ctx.log.filter((e) => e.type === 'noteOn' && (c.note === undefined || e.note === c.note)).length;
      return n >= (c.count ?? 1);
    }
    case 'notesPlayed': {
      const played = ctx.log.filter((e) => e.type === 'noteOn').map((e) => e.note);
      const byPc = c.notes === undefined;
      const want = c.notes ?? c.pitchClasses ?? [];
      const have = byPc ? played.map(pc) : played;
      const target = byPc ? want.map((n) => pc(n)) : want;
      if (c.count !== undefined && new Set(have).size < c.count) return false;
      if (target.length === 0) return c.count !== undefined;
      return c.ordered ? hasSubsequence(have, target) : target.every((n) => have.includes(n));
    }
    case 'interval': {
      if (c.simultaneous) {
        const held = ctx.get('notes.active');
        const h = Array.isArray(held) ? held.filter(isNum) : [];
        return h.some((a, i) => h.slice(i + 1).some((b) => Math.abs(a - b) === c.semitones));
      }
      const played = ctx.log.filter((e) => e.type === 'noteOn').map((e) => e.note);
      return played.some((n, i) => i > 0 && Math.abs(n - played[i - 1]) === c.semitones);
    }
    case 'pitchClasses': {
      const have = new Set(ctx.log.filter((e) => e.type === 'noteOn').map((e) => pc(e.note)));
      const want = new Set(c.set.map((n) => pc(n)));
      if (![...want].every((n) => have.has(n))) return false;
      return c.exact ? have.size === want.size : true;
    }
    case 'rhythm': {
      const on = stepsOf(ctx.get(`pattern.lane.${c.track}`));
      if (!on) return false;
      const tol = c.toleranceSteps ?? 0;
      return c.steps.every((s) => [...on].some((o) => Math.abs(o - s) <= tol));
    }
    case 'quiz':
      return c.result === 'answered' ? ctx.quiz.answered : ctx.quiz.correct;
    case 'stepsOn': {
      const on = stepsOf(ctx.get(`pattern.lane.${c.track}`));
      if (!on) return false;
      if (!c.steps.every((s) => on.has(s))) return false;
      return c.exact ? on.size === new Set(c.steps).size : true;
    }
    case 'elapsed':
      return (ctx.now - ctx.enteredAt) / 1000 >= c.s;
    case 'holdFor': {
      const inner = run(c.cond, ctx, `${key}.cond`, next);
      if (!inner) {
        delete next[key];
        return false;
      }
      const since = ctx.holdState[key] ?? ctx.now;
      next[key] = since;
      return (ctx.now - since) / 1000 >= c.s;
    }
    case 'all': {
      // Evaluate every child (no short circuit) so holdFor timers stay current.
      const rs = c.conds.map((x, i) => run(x, ctx, `${key}.${i}`, next));
      return rs.every(Boolean);
    }
    case 'any': {
      const rs = c.conds.map((x, i) => run(x, ctx, `${key}.${i}`, next));
      return rs.some(Boolean);
    }
    case 'not':
      return !run(c.cond, ctx, `${key}.cond`, next);
  }
}

export function evaluate(cond: Condition, ctx: ConditionContext): EvalResult {
  const holdState: HoldState = {};
  const pass = run(cond, ctx, 'c', holdState);
  return { pass, holdState };
}
