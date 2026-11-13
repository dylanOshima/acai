// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { mountLayout, schemas, type WidgetModule, type LabApi } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';

function makeLab() {
  const state: Record<string, unknown> = { 'track.A.param.freq': 220 };
  const subs = new Set<() => void>();
  const lab: LabApi = {
    get: (p) => state[p],
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    analysis: { timeDomain: () => new Float32Array(4), spectrum: () => new Float32Array(4), sampleRate: 48000 },
  };
  return { lab, subs, set(p: string, v: unknown) { state[p] = v; subs.forEach((f) => f()); } };
}

function fake(log: string[], over: Partial<WidgetModule> = {}): WidgetModule {
  return {
    type: 'fake', name: 'Fake',
    props: { hz: { kind: 'number', default: 1, bindable: true }, label: { kind: 'string', default: 'x' } },
    mount(el, ctx) {
      log.push('mount:' + JSON.stringify(ctx.props));
      return {
        update: (p) => log.push('update:' + JSON.stringify(p)),
        frame: () => log.push('frame'),
        destroy: () => log.push('destroy'),
      };
    },
    ...over,
  };
}

describe('widget registry', () => {
  it('mounts with merged props, updates binds, destroys and unsubscribes', () => {
    const log: string[] = [];
    const L = makeLab();
    const host = document.createElement('div');
    const layout = mountLayout(host, [{ id: 'a', type: 'fake', props: { label: 'y' }, bind: { hz: 'track.A.param.freq' } }],
      { lab: L.lab, dispatch: vi.fn(), theme: DEFAULT_TOKENS }, { fake: fake(log) });
    expect(log[0]).toBe('mount:{"hz":220,"label":"y"}');
    L.set('track.A.param.freq', 330);
    expect(log).toContain('update:{"hz":330,"label":"y"}');
    layout.frame(1);
    expect(log).toContain('frame');
    expect(L.subs.size).toBe(1);
    layout.destroy();
    expect(log).toContain('destroy');
    expect(L.subs.size).toBe(0);
  });

  it('replaces a throwing widget with an error tile while siblings keep framing', () => {
    const log: string[] = [];
    const L = makeLab();
    const host = document.createElement('div');
    const bad = fake([], { type: 'bad', mount: () => { throw new Error('boom'); } });
    const badFrame = fake([], { type: 'badf', mount: () => ({ update() {}, frame() { throw new Error('f'); }, destroy() {} }) });
    const layout = mountLayout(host, [
      { id: 'b', type: 'bad' }, { id: 'c', type: 'badf' }, { id: 'a', type: 'fake' }, { id: 'z', type: 'missing' },
    ], { lab: L.lab, dispatch: vi.fn(), theme: DEFAULT_TOKENS }, { fake: fake(log), bad, badf: badFrame });
    layout.frame(1);
    layout.frame(2);
    expect(host.querySelectorAll('.widget-error').length).toBe(3);
    expect(log.filter((l) => l === 'frame').length).toBe(2);
    layout.destroy();
  });

  it('schemas() exposes widget prop schemas', () => {
    expect(schemas({ fake: fake([]) }).fake.props.hz.kind).toBe('number');
  });
});
