// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import widget from '../widgets/quiz';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import type { LabApi } from '../src/widgets/registry';

const lab: LabApi = {
  get: () => undefined,
  subscribe: () => () => {},
  analysis: { timeDomain: () => new Float32Array(1), spectrum: () => new Float32Array(1), sampleRate: 48000 },
};
const choices = ['It gets taller', 'More cycles fit in the window', 'It slides sideways'];
const feedback = { correct: 'Yes, frequency sets cycles.', incorrect: 'Not this one.' };

function setup(props: Record<string, unknown>) {
  const dispatch = vi.fn();
  const el = document.createElement('div');
  document.body.appendChild(el);
  const inst = widget.mount(el, { props: { question: 'If you raise FREQ, what happens?', choices, ...props }, lab, dispatch, theme: DEFAULT_TOKENS });
  const buttons = () => [...el.querySelectorAll('button')];
  const click = (n: number) => buttons()[n].click();
  const text = () => el.textContent ?? '';
  return { el, dispatch, buttons, click, text, inst };
}

describe('quiz widget', () => {
  it('registers as type quiz with a question and choices', () => {
    expect(widget.type).toBe('quiz');
    expect(widget.props.choices).toBeDefined();
  });

  it('renders the question and each choice with its B1–B4 pad label', () => {
    const { text, buttons } = setup({ answer: 1, feedback });
    expect(text()).toContain('If you raise FREQ, what happens?');
    expect(buttons()).toHaveLength(3);
    expect(buttons()[0].textContent).toContain('B1');
    expect(buttons()[1].textContent).toContain('B2');
    expect(buttons()[2].textContent).toContain('B3');
    expect(buttons()[1].textContent).toContain('More cycles fit in the window');
  });

  it('clicking choice 2 dispatches lessonAnswer with choice 1', () => {
    const { dispatch, click } = setup({ answer: 1, feedback });
    click(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: 'lessonAnswer', choice: 1 });
  });

  it('shows the correct feedback when the chosen answer matches the key', () => {
    const { click, text } = setup({ answer: 1, feedback });
    expect(text()).not.toContain('Yes, frequency sets cycles.');
    click(1);
    expect(text()).toContain('Yes, frequency sets cycles.');
    expect(text()).not.toContain('Not this one.');
  });

  it('shows the incorrect feedback when the chosen answer does not match the key', () => {
    const { click, text } = setup({ answer: 1, feedback });
    click(0);
    expect(text()).toContain('Not this one.');
    expect(text()).not.toContain('Yes, frequency sets cycles.');
  });

  it('falls back to default correct/incorrect text when feedback is not given', () => {
    const { click, text } = setup({ answer: 1 });
    click(1);
    expect(text()).toContain('Correct');
    click(2);
    expect(text()).toContain('Incorrect');
  });

  it('records a prediction without an answer key', () => {
    const { click, text, dispatch } = setup({ feedback });
    click(2);
    expect(dispatch).toHaveBeenCalledWith({ type: 'lessonAnswer', choice: 2 });
    expect(text()).toContain('Prediction recorded');
    expect(text()).not.toContain('Correct');
    expect(text()).not.toContain('Incorrect');
  });

  it('shows feedback from an already-recorded answer prop on mount', () => {
    const { text } = setup({ answer: 1, feedback, answered: 0 });
    expect(text()).toContain('Not this one.');
  });
});
