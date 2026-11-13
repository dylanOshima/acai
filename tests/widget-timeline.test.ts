// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import timeline, { stepX, beatSteps, playheadStep, newHits } from '../widgets/timeline';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import type { LabApi } from '../src/widgets/registry';

function makeLab(state: Record<string, unknown>): LabApi {
  return { get: (p) => state[p], subscribe: () => () => {}, analysis: { timeDomain: () => new Float32Array(1), spectrum: () => new Float32Array(1), sampleRate: 48000 } };
}
const lane = [{ step: 0, note: 60, vel: 1, len: 1 }, { step: 8, note: 62, vel: 1, len: 2 }];
const mountWith = (state: Record<string, unknown>, props: Record<string, unknown> = {}) => {
  const el = document.createElement('div');
  const inst = timeline.mount(el, { props, lab: makeLab(state), dispatch: () => {}, theme: DEFAULT_TOKENS });
  return { el, inst, canvas: el.querySelector('canvas')! };
};
const json = (c: HTMLCanvasElement, k: string) => JSON.parse(c.dataset[k]!);

describe('timeline widget', () => {
  it('exports type and props', () => {
    expect(timeline.type).toBe('timeline');
    expect(timeline.props.track).toBeTruthy();
    expect(timeline.props.bars).toBeTruthy();
  });
  it('places lane events at x proportional to step', () => {
    const { canvas } = mountWith({ 'pattern.lane.A': lane, 'pattern.bars': 1 }, { track: 'A' });
    const ev = json(canvas, 'events');
    const plotW = (ev[1].x - ev[0].x) * 2; // step 8 of 16 is half the plot width
    expect(ev[0].x).toBeGreaterThan(0);
    expect(ev[0].x + plotW).toBeCloseTo(stepX(16, 16, ev[0].x, plotW), 1);
    expect(stepX(4, 16, 0, 160)).toBe(40);
  });
  it('draws a beat line every 4 steps', () => {
    expect(beatSteps(16)).toEqual([0, 4, 8, 12]);
    const { canvas } = mountWith({ 'pattern.lane.A': [], 'pattern.bars': 2 }, { track: 'A' });
    const xs: number[] = json(canvas, 'beatXs');
    expect(xs).toHaveLength(8);
    expect(xs[2] - xs[1]).toBeCloseTo(xs[1] - xs[0], 1);
  });
  it('playhead follows transport.step', () => {
    const state: Record<string, unknown> = { 'pattern.lane.A': [], 'pattern.bars': 1, 'transport.bar': 0, 'transport.step': 0 };
    const { canvas, inst } = mountWith(state, { track: 'A' });
    const x0 = Number(canvas.dataset.playheadX);
    state['transport.step'] = 8;
    inst.frame!(1000);
    const x8 = Number(canvas.dataset.playheadX);
    expect(x8).toBeGreaterThan(x0);
    state['transport.step'] = 4;
    inst.frame!(1001);
    expect(Number(canvas.dataset.playheadX) - x0).toBeCloseTo((x8 - x0) / 2, 1);
    expect(playheadStep(1, 3, 2)).toBe(19);
  });
  it('shows a live note-on as a hit marker that fades', () => {
    const state: Record<string, unknown> = { 'pattern.lane.A': [], 'pattern.bars': 1, 'transport.bar': 0, 'transport.step': 4, 'notes.recent': [] };
    const { canvas, inst } = mountWith(state, { track: 'A' });
    expect(json(canvas, 'hits')).toHaveLength(0);
    const t = performance.now();
    state['notes.recent'] = [64];
    inst.frame!(t);
    expect(json(canvas, 'hits')).toMatchObject([{ note: 64 }]);
    inst.frame!(t + 5000);
    expect(json(canvas, 'hits')).toHaveLength(0);
  });
  it('a bound `recent` prop (notes.recent) drives the hit markers', () => {
    expect(timeline.props.recent?.bindable).toBe(true);
    const state: Record<string, unknown> = { 'pattern.lane.A': [], 'pattern.bars': 1, 'transport.bar': 0, 'transport.step': 4 };
    const { canvas, inst } = mountWith(state, { track: 'A', recent: [] });
    inst.update({ recent: [36] });
    expect(json(canvas, 'hits')).toMatchObject([{ note: 36 }]);
  });
  it('newHits diffs the capped recent list', () => {
    expect(newHits([], [60])).toEqual([60]);
    expect(newHits([60], [60, 62])).toEqual([62]);
    expect(newHits([1, 2, 3], [2, 3, 4])).toEqual([4]);
  });
  it('concepts: beat always, bar when bars > 1', () => {
    expect(timeline.concepts!({ bars: 1 })).toEqual(['beat']);
    expect(timeline.concepts!({ bars: 2 })).toEqual(['beat', 'bar']);
  });
});
