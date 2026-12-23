// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import widget from '../widgets/controls';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import type { LabApi } from '../src/widgets/registry';

const lab: LabApi = {
  get: (p) => ({ f: 220, a: 0.5 } as Record<string, number>)[p],
  subscribe: () => () => {},
  analysis: { timeDomain: () => new Float32Array(1), spectrum: () => new Float32Array(1), sampleRate: 48000 },
};
const sliders = [
  { target: 'f', label: 'Freq', min: 20, max: 20000, unit: 'Hz', scale: 'exp' },
  { target: 'a', label: 'Amp', min: 0, max: 1, scale: 'lin' },
];
const presets = [{ label: 'Low', values: { f: 55, a: 0.2 } }];

function setup() {
  const dispatch = vi.fn();
  const el = document.createElement('div');
  widget.mount(el, { props: { sliders, presets }, lab, dispatch, theme: DEFAULT_TOKENS });
  const range = (n: number) => el.querySelectorAll('input[type=range]')[n] as HTMLInputElement;
  const btn = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t) as HTMLButtonElement;
  const move = (n: number, v: string) => { range(n).value = v; range(n).dispatchEvent(new Event('input')); };
  const calls = () => dispatch.mock.calls.map((c) => c[0]);
  return { dispatch, range, btn, move, calls };
}

describe('controls widget', () => {
  it('slider dispatches setTarget with scaled value and has aria labels', () => {
    const { calls, range, move } = setup();
    expect(range(0).getAttribute('aria-label')).toContain('Freq');
    move(0, '500');
    expect(calls()[0].type).toBe('setTarget');
    expect(calls()[0].path).toBe('f');
    expect(calls()[0].value).toBeCloseTo(Math.sqrt(20 * 20000), 3);
    move(1, '250');
    expect(calls()[1]).toEqual({ type: 'setTarget', path: 'a', value: 0.25 });
  });
  it('preset dispatches one setTarget per path', () => {
    const { calls, btn } = setup();
    btn('Low').click();
    expect(calls()).toEqual([
      { type: 'setTarget', path: 'f', value: 55 }, { type: 'setTarget', path: 'a', value: 0.2 }]);
  });
  it('reset restores initial values', () => {
    const { dispatch, calls, btn, move } = setup();
    move(1, '900');
    dispatch.mockClear();
    btn('Reset').click();
    expect(calls()).toEqual([
      { type: 'setTarget', path: 'f', value: 220 }, { type: 'setTarget', path: 'a', value: 0.5 }]);
  });
  it('A/B toggles between stored values', () => {
    const { dispatch, calls, btn, move } = setup();
    btn('A').click();
    expect(btn('B')).toBeTruthy();
    move(1, '900');
    dispatch.mockClear();
    btn('B').click();
    expect(calls()).toContainEqual({ type: 'setTarget', path: 'a', value: 0.5 });
    dispatch.mockClear();
    btn('A').click();
    expect(calls()).toContainEqual({ type: 'setTarget', path: 'a', value: 0.9 });
  });
});
