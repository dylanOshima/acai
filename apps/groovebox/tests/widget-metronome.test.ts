// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import metronome from '../widgets/metronome/index';
import { discoverWidgets } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';

function mountMetronome(props: Record<string, unknown>) {
  const el = document.createElement('div');
  const inst = metronome.mount(el, {
    props: { ...Object.fromEntries(Object.entries(metronome.props).map(([k, p]) => [k, p.default])), ...props },
    lab: { get: () => undefined, subscribe: () => () => {}, analysis: { timeDomain: () => new Float32Array(), spectrum: () => new Float32Array(), sampleRate: 48000 } },
    dispatch: vi.fn(),
    theme: DEFAULT_TOKENS,
  });
  return { el, inst };
}

const lamp = (el: HTMLElement) => el.querySelector<HTMLElement>('.metronome-lamp')!;
const bpmText = (el: HTMLElement) => el.querySelector('.metronome-bpm')?.textContent ?? '';

describe('metronome widget', () => {
  it('is discovered by the widget registry under type "metronome"', () => {
    expect(discoverWidgets().metronome).toBeDefined();
  });

  it('lights the lamp on the four beats of a bar and accents beat 1 only', () => {
    const { el, inst } = mountMetronome({ playing: 1 });
    for (const step of [0, 4, 8, 12]) {
      inst.update({ tempo: 120, playing: 1, step });
      expect(lamp(el).classList.contains('on'), `step ${step}`).toBe(true);
      expect(lamp(el).classList.contains('accent'), `step ${step}`).toBe(step === 0);
    }
  });

  it('keeps the lamp off between beats', () => {
    const { el, inst } = mountMetronome({ playing: 1 });
    for (const step of [1, 2, 3, 5, 15]) {
      inst.update({ tempo: 120, playing: 1, step });
      expect(lamp(el).classList.contains('on'), `step ${step}`).toBe(false);
    }
  });

  it('keeps the lamp off while the transport is stopped', () => {
    const { el } = mountMetronome({ tempo: 120, playing: 0, step: 0 });
    expect(lamp(el).classList.contains('on')).toBe(false);
  });

  it('shows the bound tempo and follows it when it changes', () => {
    const { el, inst } = mountMetronome({ tempo: 120 });
    expect(bpmText(el)).toContain('120');
    inst.update({ tempo: 90, playing: 1, step: 0 });
    expect(bpmText(el)).toContain('90');
    expect(bpmText(el)).not.toContain('120');
  });

  it('clears its element on destroy', () => {
    const { el, inst } = mountMetronome({});
    inst.destroy();
    expect(el.childElementCount).toBe(0);
  });
});
