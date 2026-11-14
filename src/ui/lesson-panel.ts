// Lesson card (spec §3.3): title, body, quiz, hints, reveal, back/next, progress dots, shown
// over the centre widget area. Collapses to a pill (step title + n/m). Always clickable
// regardless of input source.
import { button, el } from './dom';
import type { ScreenHandlers, LessonView } from './screen-types';
import { richText } from './rich-text';

function rich(cls: string, text: string): HTMLElement {
  const d = el('div', cls);
  d.append(richText(text));
  return d;
}

export type LessonCardOptions = {
  collapsed?: boolean;
  /** Collapse / expand the card for the current step. */
  onToggle?: () => void;
};

export function renderLessonPanel(
  panel: HTMLElement,
  v: LessonView | null | undefined,
  h: ScreenHandlers,
  opts: LessonCardOptions = {},
): void {
  const step = v?.lesson.steps[v.state.stepIndex];
  if (!v || !step) {
    panel.hidden = true;
    panel.classList.remove('collapsed');
    panel.replaceChildren();
    return;
  }
  panel.hidden = false;
  const { lesson, state } = v;
  const nm = `${state.stepIndex + 1}/${lesson.steps.length}`;
  panel.classList.toggle('collapsed', !!opts.collapsed);
  if (opts.collapsed) {
    const pill = button('ls-pill', '', () => opts.onToggle?.(), { 'aria-expanded': 'false', title: 'Show lesson (Shift+H)' });
    pill.append(el('span', 'ls-pill-t', step.title), el('span', 'ls-pill-n', nm));
    panel.replaceChildren(pill);
    return;
  }
  const head = el('div', 'ls-head');
  head.append(
    el('div', 'ls-k', `${lesson.title} ·${nm}`),
    button('ls-collapse', '–', () => opts.onToggle?.(), { 'aria-expanded': 'true', 'aria-label': 'Hide lesson (Shift+H)', title: 'Hide lesson (Shift+H)' }),
  );
  const kids: HTMLElement[] = [
    head,
    el('div', 'ls-t', step.title),
    rich('ls-b', step.body),
  ];
  // Live values of the knobs this step assigns: a task that asks for a number shows that number.
  if (v.knobValues?.length) {
    const row = el('div', 'ls-values');
    for (const k of v.knobValues) {
      const chip = el('span', 'ls-value');
      chip.dataset.knob = String(k.knob);
      chip.append(el('b', '', `K${k.knob} ${k.label}`), el('span', '', k.text));
      row.append(chip);
    }
    kids.push(row);
  }

  if (step.quiz) {
    const quiz = el('div', 'quiz');
    quiz.append(el('div', 'quiz-q', step.quiz.question));
    step.quiz.choices.forEach((c, i) => {
      let cls = 'quiz-choice';
      if (state.quizAnswer === i) {
        cls += ' chosen';
        if (step.quiz!.answer !== undefined) cls += step.quiz!.answer === i ? ' correct' : ' wrong';
      }
      quiz.append(button(cls, `B${i + 1} ${c}`, () => h.lesson?.answer?.(i), { 'aria-pressed': String(state.quizAnswer === i) }));
    });
    if (state.quizAnswer !== null && step.quiz.feedback && step.quiz.answer !== undefined) {
      const fb = step.quiz.answer === state.quizAnswer ? step.quiz.feedback.correct : step.quiz.feedback.incorrect;
      if (fb) quiz.append(el('div', 'quiz-fb', fb));
    }
    kids.push(quiz);
  }

  const hints = (step.hints ?? []).slice(0, state.hintsShown);
  if (hints.length) {
    const box = el('div', 'hints');
    for (const x of hints) box.append(rich('hint', x.text));
    kids.push(box);
  }
  if (state.passed && step.reveal) kids.push(rich('reveal', step.reveal));
  if (state.passed && (step.check || step.quiz)) kids.push(el('div', 'ls-goal tick', '✓ done'));

  const nav = el('div', 'ls-nav');
  const back = button('ls-back', 'B7 ◂ back', () => h.lesson?.back?.());
  back.disabled = state.stepIndex === 0;
  const last = state.stepIndex >= lesson.steps.length - 1;
  const next = button('ls-next', last ? 'B8 finish ▸' : 'B8 next ▸', () => h.lesson?.next?.());
  next.disabled = !v.canAdvance;
  const dots = el('span', 'dots');
  lesson.steps.forEach((_, i) => dots.append(el('i', i < state.stepIndex ? 'done' : i === state.stepIndex ? 'cur' : '')));
  nav.append(back, dots, next);
  kids.push(nav);
  if (h.lesson?.exit) kids.push(button('ls-exit', 'exit lesson', () => h.lesson?.exit?.()));

  panel.replaceChildren(...kids);
}
