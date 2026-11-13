// Browser side of the e2e (tests/e2e/lessons.e2e.mjs): bundled on the fly and injected into
// the built app's page as `window.acaiE2E`. It drives `window.acai` (the app's diagnostics
// handle) with the shared lesson solver (src/lesson/solve.ts): on-screen notes, knob targets
// written as the knob would, quiz answers. The production bundle does not contain it.
import type { App } from '../../src/app';
import { autoHighlight } from '../../src/lesson/highlight';
import { loadLibrary } from '../../src/lesson/library';
import { canAdvance } from '../../src/lesson/runtime';
import { describe, solveStep, type SolveDriver } from '../../src/lesson/solve';
import type { Lesson, WidgetInstance } from '../../src/lesson/types';
import { PROGRESS_KEY, createProgress, serializeProgress } from '../../src/progress/progress';

const library = loadLibrary();
const app = (): App => {
  const a = (window as unknown as { acai?: App }).acai;
  if (!a) throw new Error('window.acai is not set: the app did not start');
  return a;
};

function driver(a: App): SolveDriver {
  return {
    getState: () => a.getState(),
    lesson: () => a.lesson(),
    dispatch: (x) => a.dispatch(x),
    read: (p) => a.read(p),
    noteOn: (note) => a.dispatch({ type: 'note', note, on: true, velocity: 100 }),
    noteOff: (note) => a.dispatch({ type: 'note', note, on: false }),
    knob: (_n, _v, target, value) => a.dispatch({ type: 'setTarget', path: target, value }),
    answer: (choice) => a.dispatch({ type: 'lessonAnswer', choice }),
  };
}

function prerequisitesOf(id: string, seen = new Set<string>()): string[] {
  const out: string[] = [];
  for (const p of library.lessons[id]?.lesson.prerequisites ?? []) {
    if (seen.has(p)) continue;
    seen.add(p);
    out.push(...prerequisitesOf(p, seen), p);
  }
  return out;
}

const lessonOf = (id: string): Lesson => {
  const e = library.lessons[id];
  if (!e) throw new Error(`${id}: not in the library`);
  if (e.errors.length) throw new Error(`${id}: has validation errors: ${e.errors.join('; ')}`);
  return e.lesson;
};

function stepWidgets(lesson: Lesson, i: number): WidgetInstance[] {
  for (let k = i; k >= 0; k--) if (lesson.steps[k].widgets) return lesson.steps[k].widgets!;
  return [];
}

const api = {
  /** Every bundled lesson id, in course order. */
  lessons(): string[] {
    const order = library.course.stages.flatMap((s) => s.units.flatMap((u) => u.lessons ?? []));
    return [...order.filter((id) => id in library.lessons), ...Object.keys(library.lessons).filter((id) => !order.includes(id))];
  },
  /** Store progress as if the learner had done the lesson's prerequisites (before the app starts). */
  seed(id: string): void {
    const done = prerequisitesOf(id);
    const progress = {
      ...createProgress(),
      completed: done,
      unlocked: [...new Set(done.flatMap((p) => library.lessons[p]?.lesson.unlocks ?? []))],
    };
    window.localStorage.setItem(PROGRESS_KEY, serializeProgress(progress));
  },
  steps(id: string) {
    const lesson = lessonOf(id);
    return lesson.steps.map((s, i) => ({
      id: s.id,
      kind: s.kind,
      drone: (s.modifiers ?? []).some((m) => m.type === 'drone' && m.on),
      keys: autoHighlight(s, { quizAnswer: null }, false).includes('keys'),
      widgets: stepWidgets(lesson, i).map((w) => ({ id: w.id, type: w.type })),
      check: s.check ? describe(s.check) : s.quiz ? '(quiz)' : null,
    }));
  },
  /** Solve step i of the running lesson; the caller waits `waitMs`, then releases `held`. */
  solve(id: string, i: number) {
    const plan = solveStep(driver(app()), lessonOf(id).steps[i]);
    return plan;
  },
  release(held: number[]): void {
    for (const n of held) driver(app()).noteOff(n);
  },
  canAdvance(id: string): boolean {
    return canAdvance(app().lesson(), lessonOf(id));
  },
  entryValues(): string {
    const a = app();
    return Object.entries(a.lesson().entryValues).map(([p, e]) => `${p} = ${JSON.stringify(a.read(p))} (at step entry ${JSON.stringify(e)})`).join(', ');
  },
};

(window as unknown as { acaiE2E: typeof api }).acaiE2E = api;
