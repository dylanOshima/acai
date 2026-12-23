// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import readout from '../widgets/readout/index';
import { discoverWidgets } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';

function mountReadout(props: Record<string, unknown>) {
  const el = document.createElement('div');
  const inst = readout.mount(el, {
    props: { ...Object.fromEntries(Object.entries(readout.props).map(([k, p]) => [k, p.default])), ...props },
    lab: { get: () => undefined, subscribe: () => () => {}, analysis: { timeDomain: () => new Float32Array(), spectrum: () => new Float32Array(), sampleRate: 48000 } },
    dispatch: vi.fn(),
    theme: DEFAULT_TOKENS,
  });
  return { el, inst };
}

const valueOf = (el: HTMLElement, field: string) =>
  el.querySelector(`[data-field="${field}"] .readout-value`)?.textContent;

describe('readout widget', () => {
  it('is discovered by the widget registry under type "readout"', () => {
    expect(discoverWidgets().readout).toBeDefined();
  });

  it('renders note, cents, MIDI number and period for 440 Hz', () => {
    const { el } = mountReadout({ frequencyHz: 440 });
    expect(el.textContent).toContain('A4');
    expect(el.textContent).toContain('0 ¢');
    expect(el.textContent).toContain('69');
    expect(el.textContent).toContain('2.27 ms');
  });

  it('reports signed cents for a flat pitch', () => {
    const { el } = mountReadout({ frequencyHz: 430 });
    expect(valueOf(el, 'cents')).toMatch(/^-\d+ ¢$/);
  });

  it('shows an optional title above the fields, and none by default', () => {
    const titled = mountReadout({ frequencyHz: 2, fields: ['hz'], title: 'Wobbles per second' });
    expect(titled.el.querySelector('.readout-title')?.textContent).toBe('Wobbles per second');
    expect(valueOf(titled.el, 'hz')).toBe('2 Hz');
    titled.inst.update({ frequencyHz: 3 });
    expect(titled.el.querySelector('.readout-title')?.textContent).toBe('Wobbles per second');
    expect(mountReadout({ frequencyHz: 440 }).el.querySelector('.readout-title')).toBeNull();
  });

  it('limits output to the requested fields, in the order given', () => {
    const { el } = mountReadout({ frequencyHz: 440, fields: ['period', 'note'] });
    const fields = [...el.querySelectorAll('[data-field]')].map((n) => n.getAttribute('data-field'));
    expect(fields).toEqual(['period', 'note']);
    expect(el.textContent).not.toContain('69');
    expect(el.textContent).not.toContain('¢');
  });

  it('updates in place when the bound frequency changes', () => {
    const { el, inst } = mountReadout({ frequencyHz: 440 });
    inst.update({ frequencyHz: 220, fields: readout.props.fields.default });
    expect(valueOf(el, 'note')).toBe('A3');
    expect(valueOf(el, 'midi')).toBe('57');
  });

  it('shows a placeholder rather than Infinity for a non-positive frequency', () => {
    const { el } = mountReadout({ frequencyHz: 0 });
    expect(el.textContent).not.toMatch(/Infinity|NaN/);
  });

  it('clears its element on destroy', () => {
    const { el, inst } = mountReadout({ frequencyHz: 440 });
    inst.destroy();
    expect(el.childElementCount).toBe(0);
  });

  it('shows "play a key" for a null (nothing sounding) frequency', () => {
    const { el, inst } = mountReadout({ frequencyHz: null });
    expect(el.textContent).toContain('play a key');
    expect(valueOf(el, 'hz')).toBe('play a key');
    expect(valueOf(el, 'note')).toBe('—');
    inst.update({ frequencyHz: 440, fields: ['hz', 'note'] });
    expect(valueOf(el, 'note')).toBe('A4');
  });
});
