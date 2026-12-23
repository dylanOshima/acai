// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import spec, { computedBars, xFraction, heightFraction, tagText, measuredBars } from '../widgets/spectrum';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import { installResizeObserver, expectCanvasFollowsResize } from './helpers/resize-observer';
import type { LabApi } from '../src/widgets/registry';

const lab: LabApi = {
  get: () => undefined, subscribe: () => () => {},
  analysis: { timeDomain: () => new Float32Array(4), spectrum: () => new Float32Array(8).fill(-120), sampleRate: 48000 },
};
const base = { frequencyHz: 220, amplitude: 1, wave: 0, harmonics: 3, rolloff: 1 };

describe('spectrum widget', () => {
  it('exports type and props', () => {
    expect(spec.type).toBe('spectrum');
    for (const k of ['mode', 'scale', 'track', 'maxHz']) expect(spec.props[k]).toBeTruthy();
  });
  it('computed 220 Hz harmonics=3 gives bars at 220/440/660 with decreasing heights', () => {
    const b = computedBars(base);
    expect(b.map((x) => Math.round(x.hz))).toEqual([220, 440, 660]);
    expect(heightFraction(b[0].amp)).toBeGreaterThan(heightFraction(b[1].amp));
    expect(heightFraction(b[1].amp)).toBeGreaterThan(heightFraction(b[2].amp));
  });
  it('log scale maps 1 kHz to the expected fraction', () => {
    const exp = (Math.log10(1000) - Math.log10(20)) / (Math.log10(4000) - Math.log10(20));
    expect(xFraction(1000, 'log', 4000)).toBeCloseTo(exp, 9);
    expect(xFraction(1000, 'linear', 4000)).toBeCloseTo(0.25, 9);
  });
  it('measured bars convert dB bins to Hz', () => {
    const bins = new Float32Array(8).fill(-120);
    bins[2] = -6;
    const b = measuredBars(bins, 48000);
    expect(b).toHaveLength(1);
    expect(b[0].hz).toBeCloseTo(2 * 3000, 6);
  });
  it('tag text switches with mode and is rendered', () => {
    expect(tagText('measured')).toBe('MEASURED');
    expect(tagText('computed')).toBe('COMPUTED');
    const el = document.createElement('div');
    const inst = spec.mount(el, { props: { ...base, mode: 'computed' }, lab, theme: DEFAULT_TOKENS } as never);
    expect(el.querySelector('.spec-tag')!.textContent).toBe('COMPUTED');
    inst.update({ mode: 'measured' });
    expect(el.querySelector('.spec-tag')!.textContent).toBe('MEASURED');
    inst.destroy();
  });
  describe('canvas sizing', () => {
    let restore: () => void = () => {};
    afterEach(() => restore());
    it('sizes the canvas to the container on a ResizeObserver callback (DPR aware, min 240x120)', () => {
      restore = installResizeObserver(2);
      const el = document.createElement('div');
      const inst = spec.mount(el, { props: { ...base, mode: 'computed' }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expectCanvasFollowsResize(el, inst, 2);
    });
    it('still mounts without ResizeObserver', () => {
      restore = installResizeObserver(1);
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = undefined;
      const el = document.createElement('div');
      const inst = spec.mount(el, { props: { ...base, mode: 'computed' }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expect(el.querySelector('canvas')!.width).toBeGreaterThanOrEqual(240);
      inst.destroy();
    });
  });
});
