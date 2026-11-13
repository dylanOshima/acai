// LEARN view lesson list: units with available / done / locked / error lessons; empty units are "coming soon".
import type { Course, Lesson } from '../lesson/types';
import { el } from './dom';
import type { LearnLesson, LearnUnit, ScreenHandlers } from './screen-types';

/** A loaded lesson, or why it failed to load / validate. Missing ids count as errors. */
export type LessonIndex = Record<string, Lesson | { error: string }>;

/** `resume`: saved step index per paused lesson (0 or missing = nothing to resume). */
export function learnList(
  course: Course,
  lessons: LessonIndex,
  completed: readonly string[],
  resume: Readonly<Record<string, number>> = {},
): LearnUnit[] {
  const done = new Set(completed);
  const out: LearnUnit[] = [];
  for (const stage of course.stages) {
    for (const unit of stage.units) {
      const ids = unit.lessons ?? [];
      const items: LearnLesson[] = ids.map((id) => {
        const l = lessons[id];
        if (!l) return { id, title: id, state: 'error', error: 'not found' };
        if ('error' in l) return { id, title: id, state: 'error', error: l.error };
        if (done.has(id)) return { id, title: l.title, state: 'done' };
        const ready = l.prerequisites.every((p) => done.has(p));
        const at = resume[id];
        const paused = at !== undefined && at > 0 && at < l.steps.length;
        return {
          id,
          title: l.title,
          state: ready ? 'available' : 'locked',
          ...(paused ? { resume: { step: at, total: l.steps.length } } : {}),
        };
      });
      out.push({ id: unit.id, title: unit.title, stage: stage.title, comingSoon: ids.length === 0, lessons: items });
    }
  }
  return out;
}

const MARK: Record<LearnLesson['state'], string> = { available: '○', done: '✓', locked: '·', error: '!' };

export function renderLearnList(panel: HTMLElement, units: LearnUnit[], selection: string | null, h: ScreenHandlers): void {
  const kids: HTMLElement[] = [el('div', 'ls-k', 'LESSONS · K1 scroll · B8 start')];
  for (const u of units) {
    const box = el('div', `learn-unit${u.comingSoon ? ' coming-soon dim' : ''}`, undefined, { 'data-unit': u.id });
    box.append(el('div', 'learn-unit-t', `${u.id.toUpperCase()} ${u.title}`));
    if (u.comingSoon) box.append(el('div', 'dim', 'coming soon'));
    const ul = el('ul', 'learn-lessons');
    for (const l of u.lessons) {
      let cls = `learn-lesson ${l.state}`;
      if (l.id === selection) cls += ' sel';
      if (l.state === 'locked' || l.state === 'error') cls += ' dim';
      const li = el('li', cls, `${MARK[l.state]} ${l.title}`, { 'data-lesson': l.id });
      if (l.resume) li.append(el('span', 'learn-resume', ` resume (${l.resume.step + 1}/${l.resume.total})`));
      if (l.error) li.append(el('div', 'learn-error', l.error));
      if (l.state !== 'error') li.addEventListener('click', () => h.learnSelect?.(l.id));
      ul.append(li);
    }
    if (u.lessons.length) box.append(ul);
    kids.push(box);
  }
  panel.replaceChildren(...kids);
}
