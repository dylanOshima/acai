// Pure auto-highlight for the MPK map and strips (lessons spec §3.4).
import type { Condition, Lesson, Step } from './types';
import type { LessonState } from './runtime';

const KEY_OPS = new Set(['noteOn', 'notesPlayed', 'interval', 'pitchClasses']);

function expectsKeys(c: Condition | undefined): boolean {
  if (!c) return false;
  const x = c as { op: string; conds?: Condition[]; cond?: Condition };
  if (KEY_OPS.has(x.op)) return true;
  if (x.conds) return x.conds.some(expectsKeys);
  return expectsKeys(x.cond);
}

/** Highlight ids implied by the step and lesson state (no step.highlight merge). */
export function autoHighlight(step: Step | undefined, lessonState: Pick<LessonState, 'quizAnswer'>, canAdvance: boolean): string[] {
  if (!step) return [];
  const out: string[] = [];
  for (const m of step.modifiers ?? []) if (m.type === 'knobAssign') out.push(`knob.${m.knob}`);
  if (step.quiz && lessonState.quizAnswer === null) {
    step.quiz.choices.forEach((_, i) => out.push(`pad.b${i + 1}`));
  }
  if (canAdvance) out.push('pad.b8');
  const follow = (step.modifiers ?? []).some(
    (m) => m.type === 'set' && /(^|\.)follow$/.test(m.target) && m.value === 1,
  );
  if (step.kind === 'play' || follow || expectsKeys(step.check)) out.push('keys');
  return out;
}

/** Auto highlights merged with the step's own, de-duplicated. */
export function mergedHighlight(lesson: Lesson | null, stepIndex: number, lessonState: LessonState, canAdvance: boolean): string[] {
  const step = lesson?.steps[stepIndex];
  // Lessons write pads as pad.A1–pad.B8; the controls (and auto highlights) are pad.a1–pad.b8.
  const own = (step?.highlight ?? []).map((h) => (/^pad\.[AB][1-8]$/.test(h) ? h.toLowerCase() : h));
  return [...new Set([...autoHighlight(step, lessonState, canAdvance), ...own])];
}
