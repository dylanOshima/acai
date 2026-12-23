// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import env, { envelopePoints, levelAt } from '../widgets/envelope';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import { installResizeObserver, expectCanvasFollowsResize } from './helpers/resize-observer';
import type { LabApi } from '../src/widgets/registry';

const lab: LabApi = {
  get: () => [], subscribe: () => () => {},
  analysis: { timeDomain: () => new Float32Array(4), spectrum: () => new Float32Array(4), sampleRate: 48000 },
};
const p = { attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.4 };

describe('envelope widget', () => {
  it('exports type and bindable ADSR props', () => {
    expect(env.type).toBe('envelope');
    for (const k of ['attack', 'decay', 'sustain', 'release', 'noteOffS']) expect(env.props[k].bindable).toBe(true);
  });
  it('reaches 1 at attack and sustain after decay', () => {
    expect(levelAt(p, 0.1)).toBeCloseTo(1, 9);
    expect(levelAt(p, 0.3)).toBeCloseTo(0.5, 9);
    expect(levelAt(p, 0.5)).toBeCloseTo(0.5, 9);
    const pts = envelopePoints(p);
    expect(Math.max(...pts.map((q) => q.v))).toBeCloseTo(1, 9);
  });
  it('release decays from sustain to 0 after release seconds', () => {
    const q = { ...p, noteOffS: 1 };
    expect(levelAt(q, 1)).toBeCloseTo(0.5, 9);
    expect(levelAt(q, 1.2)).toBeCloseTo(0.25, 9);
    expect(levelAt(q, 1.4)).toBeCloseTo(0, 9);
  });
  it('noteOffS < attack releases from the partial level', () => {
    const q = { ...p, noteOffS: 0.05 };
    expect(levelAt(q, 0.05)).toBeCloseTo(0.5, 9);
    expect(levelAt(q, 0.25)).toBeCloseTo(0.25, 9);
    expect(levelAt(q, 0.05 + 0.4)).toBeCloseTo(0, 9);
    const pts = envelopePoints(q);
    expect(Math.max(...pts.map((x) => x.v))).toBeCloseTo(0.5, 9);
    expect(pts[pts.length - 1].t).toBeCloseTo(0.45, 9);
  });
  it('mounts, draws, and handles frames', () => {
    const el = document.createElement('div');
    const inst = env.mount(el, { props: { ...p }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
    inst.frame?.(0);
    inst.update({ attack: 0.2 });
    expect(el.querySelector('canvas')).toBeTruthy();
    inst.destroy();
  });
  it('shows each stage value as a number, so "decay 0.2–0.6 s" is readable', () => {
    const el = document.createElement('div');
    const inst = env.mount(el, { props: { attack: 0.005, decay: 0.05, sustain: 1, release: 0.05 }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
    const text = (k: string) => el.querySelector(`.env-values [data-stage="${k}"]`)?.textContent;
    expect(text('decay')).toBe('D 0.05 s');
    expect(text('sustain')).toBe('S 1.00');
    inst.update({ decay: 0.4 });
    expect(text('decay')).toBe('D 0.40 s');
    inst.destroy();
  });
  it('declares the bound stages as displayed', () => {
    expect(env.displays!({ bind: { decay: 'track.A.param.decay', noteOffS: 'lesson.var.x' } })).toEqual(['track.A.param.decay']);
  });
  describe('canvas sizing', () => {
    let restore: () => void = () => {};
    afterEach(() => restore());
    it('sizes the canvas to the container on a ResizeObserver callback (DPR aware, min 240x120)', () => {
      restore = installResizeObserver(2);
      const el = document.createElement('div');
      const inst = env.mount(el, { props: { ...p }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expectCanvasFollowsResize(el, inst, 2);
    });
    it('still mounts without ResizeObserver', () => {
      restore = installResizeObserver(1);
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = undefined;
      const el = document.createElement('div');
      const inst = env.mount(el, { props: { ...p }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expect(el.querySelector('canvas')!.width).toBeGreaterThanOrEqual(240);
      inst.destroy();
    });
  });
});
