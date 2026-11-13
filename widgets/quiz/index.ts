// Step quiz widget: question + up to 4 choices labelled B1–B4 (pads), dispatches lessonAnswer, shows feedback (spec §5 quiz, §6 widgets).
import type { WidgetModule } from '../../src/widgets/registry';

export type QuizFeedback = { correct?: string; incorrect?: string };

const PAD_LABELS = ['B1', 'B2', 'B3', 'B4'];
const NONE = -1;

function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }
  return [];
}

function feedbackOf(v: unknown): QuizFeedback {
  if (v && typeof v === 'object') return v as QuizFeedback;
  if (typeof v === 'string') { try { const p = JSON.parse(v); return p && typeof p === 'object' ? p as QuizFeedback : {}; } catch { return {}; } }
  return {};
}

export function feedbackText(answer: number, chosen: number, fb: QuizFeedback): string {
  if (answer === NONE) return 'Prediction recorded.';
  if (chosen === answer) return fb.correct ?? 'Correct.';
  return fb.incorrect ?? 'Incorrect.';
}

const widget: WidgetModule = {
  type: 'quiz',
  name: 'Quiz',
  props: {
    question: { kind: 'string', default: '' },
    choices: { kind: 'string', default: '[]' },
    answer: { kind: 'number', default: NONE },
    feedback: { kind: 'string', default: '{}' },
    answered: { kind: 'number', default: NONE },
  },
  mount(el, ctx) {
    const doc = el.ownerDocument;
    let question = String(ctx.props.question ?? '');
    let choices = list(ctx.props.choices).slice(0, PAD_LABELS.length);
    let answer = typeof ctx.props.answer === 'number' ? ctx.props.answer : NONE;
    let fb = feedbackOf(ctx.props.feedback);
    let chosen = typeof ctx.props.answered === 'number' ? ctx.props.answered : NONE;

    const build = (): void => {
      el.replaceChildren();
      const root = doc.createElement('div');
      root.className = 'quiz';
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', 'Quiz');

      const q = doc.createElement('p');
      q.className = 'quiz-question';
      q.textContent = question;
      root.appendChild(q);

      const choicesEl = doc.createElement('div');
      choicesEl.className = 'quiz-choices';
      choices.forEach((text, i) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'quiz-choice';
        b.setAttribute('aria-pressed', String(chosen === i));
        b.setAttribute('aria-label', `${PAD_LABELS[i]}: ${text}`);
        const pad = doc.createElement('span');
        pad.className = 'quiz-pad';
        pad.textContent = PAD_LABELS[i];
        const label = doc.createElement('span');
        label.className = 'quiz-label';
        label.textContent = text;
        b.append(pad, label);
        b.addEventListener('click', () => {
          chosen = i;
          ctx.dispatch({ type: 'lessonAnswer', choice: i });
          refresh();
        });
        choicesEl.appendChild(b);
      });
      root.appendChild(choicesEl);

      const out = doc.createElement('p');
      out.className = 'quiz-feedback';
      out.setAttribute('role', 'status');
      root.appendChild(out);
      el.appendChild(root);
      refresh();
    };

    const refresh = (): void => {
      const out = el.querySelector<HTMLElement>('.quiz-feedback');
      const btns = el.querySelectorAll<HTMLButtonElement>('.quiz-choice');
      btns.forEach((b, i) => b.setAttribute('aria-pressed', String(chosen === i)));
      if (!out) return;
      out.textContent = chosen === NONE ? '' : feedbackText(answer, chosen, fb);
      out.dataset.state = chosen === NONE ? 'open' : answer === NONE ? 'recorded' : chosen === answer ? 'correct' : 'incorrect';
    };

    build();
    return {
      update(p) {
        question = String(p.question ?? '');
        choices = list(p.choices).slice(0, PAD_LABELS.length);
        answer = typeof p.answer === 'number' ? p.answer : NONE;
        fb = feedbackOf(p.feedback);
        chosen = typeof p.answered === 'number' ? p.answered : NONE;
        build();
      },
      destroy() { el.replaceChildren(); },
    };
  },
};

export default widget;
