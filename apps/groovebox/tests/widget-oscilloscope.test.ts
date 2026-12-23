// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import osc, { computedPoints, risingCrossings, periodMarker, measuredPoints } from '../widgets/oscilloscope';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import { installResizeObserver, expectCanvasFollowsResize } from './helpers/resize-observer';
import type { LabApi } from '../src/widgets/registry';

const lab: LabApi = {
  get: () => undefined, subscribe: () => () => {},
  analysis: { timeDomain: () => new Float32Array(2048).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 48000)), spectrum: () => new Float32Array(4), sampleRate: 48000 },
};
const base = { frequencyHz: 220, amplitude: 1, phaseRad: 0, wave: 0, harmonics: 1, rolloff: 1 };

describe('oscilloscope widget', () => {
  it('exports type and prop schema', () => {
    expect(osc.type).toBe('oscilloscope');
    for (const k of ['mode', 'windowMs', 'showPeriod', 'frozen', 'track', 'frequencyHz', 'amplitude', 'phaseRad', 'wave', 'harmonics', 'rolloff'])
      expect(osc.props[k]).toBeTruthy();
    for (const k of ['frequencyHz', 'amplitude', 'phaseRad', 'wave', 'harmonics', 'rolloff']) expect(osc.props[k].bindable).toBe(true);
  });
  it('computed mode has round(windowMs*f/1000) rising crossings', () => {
    expect(risingCrossings(computedPoints(base, 10))).toBe(Math.round((10 * 220) / 1000));
    expect(risingCrossings(computedPoints({ ...base, frequencyHz: 440 }, 10))).toBe(4);
  });
  it('declares bindable filter props (cutoff, reso, ftype)', () => {
    for (const k of ['cutoff', 'reso', 'ftype']) expect(osc.props[k]?.bindable).toBe(true);
  });
  it('computed mode applies the lab filter: a low cutoff rounds a buzzy wave towards its first cycle shape', () => {
    const saw = { ...base, frequencyHz: 110, wave: 3 };
    const open = computedPoints(saw, 20);
    const closed = computedPoints({ ...saw, cutoff: 150, reso: 0, ftype: 0 }, 20);
    // Largest jump between neighbouring samples: the saw's drop is steep when open, gentle when filtered.
    const steep = (pts: { v: number }[]) => Math.max(...pts.slice(1).map((p, i) => Math.abs(p.v - pts[i].v)));
    expect(steep(closed)).toBeLessThan(steep(open) / 4);
    // Defaults (no filter props) draw the same as a fully open low-pass.
    expect(computedPoints({ ...saw, cutoff: 20000, reso: 0, ftype: 0 }, 20)).toEqual(open);
  });
  it('computed mode high-pass removes the low part: a sine far below the cutoff almost vanishes', () => {
    const pts = computedPoints({ ...base, frequencyHz: 110, cutoff: 2000, reso: 0, ftype: 1 }, 20);
    expect(Math.max(...pts.map((p) => Math.abs(p.v)))).toBeLessThan(0.01);
  });
  it('period marker is 1000/f ms', () => {
    expect(periodMarker(220).widthMs).toBeCloseTo(1000 / 220, 9);
  });
  it('measured trigger starts at a rising crossing', () => {
    const pts = measuredPoints(lab.analysis.timeDomain(), 48000, 5);
    expect(pts[0].v).toBeGreaterThanOrEqual(0);
    expect(pts[0].v).toBeLessThan(0.1);
  });
  it('tag text switches with mode', () => {
    const el = document.createElement('div');
    const inst = osc.mount(el, { props: { mode: 'computed', ...base, windowMs: 10 }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
    expect(el.querySelector('.osc-tag')!.textContent).toBe('COMPUTED');
    inst.update({ mode: 'measured' });
    expect(el.querySelector('.osc-tag')!.textContent).toBe('MEASURED');
    inst.destroy();
  });
  it('draws a flat line labelled "play a key" for a null frequency', () => {
    const el = document.createElement('div');
    const inst = osc.mount(el, { props: { mode: 'computed', ...base, frequencyHz: null, windowMs: 10 }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
    expect(el.querySelector('.osc-tag')!.textContent).toBe('play a key');
    inst.update({ frequencyHz: 440 });
    expect(el.querySelector('.osc-tag')!.textContent).toBe('COMPUTED');
    inst.destroy();
  });
  describe('canvas sizing', () => {
    let restore: () => void = () => {};
    afterEach(() => restore());
    it('sizes the canvas to the container on a ResizeObserver callback (DPR aware, min 240x120)', () => {
      restore = installResizeObserver(2);
      const el = document.createElement('div');
      const inst = osc.mount(el, { props: { mode: 'computed', ...base, windowMs: 10 }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expectCanvasFollowsResize(el, inst, 2);
    });
    it('still mounts without ResizeObserver', () => {
      restore = installResizeObserver(1);
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = undefined;
      const el = document.createElement('div');
      const inst = osc.mount(el, { props: { mode: 'computed', ...base, windowMs: 10 }, lab, dispatch: () => {}, theme: DEFAULT_TOKENS });
      expect(el.querySelector('canvas')!.width).toBeGreaterThanOrEqual(240);
      inst.destroy();
    });
  });
});
