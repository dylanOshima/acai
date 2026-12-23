// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import stepsDiagram from '../widgets/steps-diagram/index';
import { discoverWidgets } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';

function mountSteps(props: Record<string, unknown>) {
  const el = document.createElement('div');
  const inst = stepsDiagram.mount(el, {
    props: { ...Object.fromEntries(Object.entries(stepsDiagram.props).map(([k, p]) => [k, p.default])), ...props },
    lab: { get: () => undefined, subscribe: () => () => {}, analysis: { timeDomain: () => new Float32Array(), spectrum: () => new Float32Array(), sampleRate: 48000 } },
    dispatch: vi.fn(),
    theme: DEFAULT_TOKENS,
  });
  return { el, inst };
}

const steps = (el: HTMLElement) => [...el.querySelectorAll('[data-step]')].map((n) => n.textContent);
const notes = (el: HTMLElement) => [...el.querySelectorAll('[data-note]')].map((n) => n.textContent);

describe('steps-diagram widget', () => {
  it('is discovered by the widget registry under type "steps-diagram"', () => {
    expect(discoverWidgets()['steps-diagram']).toBeDefined();
  });

  it('renders the major scale on C as W W H W W W H with C D E F G A B C', () => {
    const { el } = mountSteps({ scale: 'major', root: 'C', key: 'C major' });
    expect(steps(el)).toEqual(['W', 'W', 'H', 'W', 'W', 'W', 'H']);
    expect(notes(el)).toEqual(['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C']);
  });

  it('renders the natural minor on A as W H W W H W W', () => {
    const { el } = mountSteps({ scale: 'natural-minor', root: 'A', key: 'A minor' });
    expect(steps(el)).toEqual(['W', 'H', 'W', 'W', 'H', 'W', 'W']);
    expect(notes(el)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'A']);
  });

  it('spells sharps from the key: D major has F# and C#', () => {
    const { el } = mountSteps({ scale: 'major', root: 'D', key: 'D major' });
    expect(notes(el)).toEqual(['D', 'E', 'F#', 'G', 'A', 'B', 'C#', 'D']);
  });

  it('updates in place when the scale changes', () => {
    const { el, inst } = mountSteps({ scale: 'major', root: 'C', key: 'C major' });
    inst.update({ scale: 'major-pentatonic', root: 'C', key: 'C major' });
    expect(steps(el)).toEqual(['W', 'W', 'W+H', 'W', 'W+H']);
    expect(notes(el)).toEqual(['C', 'D', 'E', 'G', 'A', 'C']);
  });

  it('reports whole-step and half-step as its concepts for the major scale', () => {
    expect(stepsDiagram.concepts?.({ scale: 'major', root: 'C', key: 'C major' }).sort()).toEqual(['half-step', 'whole-step']);
  });

  it('reports only half-step for the chromatic scale', () => {
    expect(stepsDiagram.concepts?.({ scale: 'chromatic', root: 'C', key: 'C major' })).toEqual(['half-step']);
  });

  it('clears its element on destroy', () => {
    const { el, inst } = mountSteps({ scale: 'major', root: 'C', key: 'C major' });
    inst.destroy();
    expect(el.childElementCount).toBe(0);
  });
});
