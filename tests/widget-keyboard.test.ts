// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import keyboard from '../widgets/keyboard/index';
import { discoverWidgets } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import registry from '../lessons/concepts.json';

function mountKb(props: Record<string, unknown> = {}, active: number[] = []) {
  const el = document.createElement('div');
  const dispatch = vi.fn();
  let listener = () => {};
  const lab = {
    get: (p: string) => (p === 'notes.active' ? active : undefined),
    subscribe: (fn: () => void) => { listener = fn; return () => {}; },
    analysis: { timeDomain: () => new Float32Array(), spectrum: () => new Float32Array(), sampleRate: 48000 },
  };
  const inst = keyboard.mount(el, {
    props: { ...Object.fromEntries(Object.entries(keyboard.props).map(([k, p]) => [k, p.default])), ...props },
    lab,
    dispatch,
    theme: DEFAULT_TOKENS,
  });
  return { el, inst, dispatch, active, refresh: () => listener() };
}

const keyEl = (el: HTMLElement, note: number) => el.querySelector<HTMLElement>(`.key[data-note="${note}"]`)!;
const labelOf = (el: HTMLElement, note: number) => keyEl(el, note).querySelector('.key-label')?.textContent ?? '';

describe('keyboard widget', () => {
  it('is discovered by the registry', () => {
    expect(discoverWidgets().keyboard).toBeDefined();
  });

  it('renders 2 octaves from C3 by default (25 keys incl. closing C)', () => {
    const { el } = mountKb();
    const notes = [...el.querySelectorAll<HTMLElement>('.key')].map((k) => Number(k.dataset.note));
    expect(notes[0]).toBe(48);
    expect(notes[notes.length - 1]).toBe(72);
    expect(notes.length).toBe(25);
  });

  it('honours startNote and octaves', () => {
    const { el } = mountKb({ startNote: 60, octaves: 1 });
    expect(el.querySelectorAll('.key').length).toBe(13);
  });

  it('renders live active notes from the lab as down', () => {
    const { el, active, refresh } = mountKb({}, [60]);
    expect(keyEl(el, 60).dataset.state).toBe('down');
    expect(keyEl(el, 62).dataset.state).toBe('up');
    active.push(62);
    refresh();
    expect(keyEl(el, 62).dataset.state).toBe('down');
  });

  it('marks 7 keys per octave for the C major highlightPcs', () => {
    const { el } = mountKb({ highlightPcs: [0, 2, 4, 5, 7, 9, 11], root: 0 });
    const lit = [...el.querySelectorAll<HTMLElement>('.key[data-highlight="true"]')].map((k) => Number(k.dataset.note));
    expect(lit.filter((n) => n < 60).length).toBe(7);
    expect(lit.filter((n) => n >= 60 && n < 72).length).toBe(7);
    expect(el.querySelectorAll('.key[data-root="true"]').length).toBe(3);
  });

  it('labels=degrees shows 1..7 relative to the root', () => {
    const { el } = mountKb({ labels: 'degrees', root: 7 }); // G
    const degs = [55, 57, 59, 60, 62, 64, 66].map((n) => labelOf(el, n));
    expect(degs).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(labelOf(el, 56)).toBe('');
  });

  it('labels=degrees with a key labels by that key\'s notes (A minor: A..G = 1..7)', () => {
    const { el } = mountKb({ labels: 'degrees', root: 9, key: 'A minor' });
    expect([57, 59, 60, 62, 64, 65, 67].map((n) => labelOf(el, n))).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(labelOf(el, 58)).toBe('');
  });

  it('labels=names spells key-aware', () => {
    const { el } = mountKb({ labels: 'names', key: 'F major' });
    expect(labelOf(el, 58)).toBe('Bb');
    expect(labelOf(el, 59)).toBe('B'); // outside the key: natural name, not 'Cb'
    const sharp = mountKb({ labels: 'names', key: 'G major' });
    expect(labelOf(sharp.el, 54)).toBe('F#');
  });

  it('labels=intervals names distance from the root, none shows nothing', () => {
    const { el } = mountKb({ labels: 'intervals', root: 0 });
    expect(labelOf(el, 55)).toBe('P5');
    expect(labelOf(el, 52)).toBe('M3');
    // the root an octave (and two) above the lowest root key is P8 / P15, not unison again
    expect(labelOf(el, 48)).toBe('P1');
    expect(labelOf(el, 60)).toBe('P8');
    expect(labelOf(el, 72)).toBe('P15');
    expect(el.querySelectorAll('.key-label').length).toBe(25);
    expect(mountKb({ labels: 'none' }).el.querySelectorAll('.key-label').length).toBe(0);
  });

  it('shift (the track transpose) relabels keys with the note they sound, and lights the pressed key', () => {
    // +7: the C4 key sounds G4; lab notes.active holds sounding notes
    const { el } = mountKb({ labels: 'names', shift: 7 }, [67]);
    expect(labelOf(el, 60)).toBe('G');
    expect(keyEl(el, 60).dataset.state).toBe('down');
    expect(keyEl(el, 67).dataset.state).toBe('up');
  });

  it('shows the interval name for two held notes only', () => {
    expect(mountKb({}, [60, 67]).el.querySelector('.interval-name')?.textContent).toBe('perfect 5th');
    expect(mountKb({}, [60]).el.querySelector('.interval-name')).toBeNull();
    expect(mountKb({}, [60, 64, 67]).el.querySelector('.interval-name')).toBeNull();
  });

  it('clicking a key emits note on, release emits note off', () => {
    const { el, dispatch } = mountKb();
    keyEl(el, 60).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'note', note: 60, on: true });
    expect(keyEl(el, 60).dataset.state).toBe('down');
    el.querySelector('.kb')!.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'note', note: 60, on: false });
    expect(keyEl(el, 60).dataset.state).toBe('up');
  });

  it('is not clickable when interactive is false', () => {
    const { el, dispatch } = mountKb({ interactive: false });
    keyEl(el, 60).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('declares concepts from labels', () => {
    expect(keyboard.concepts!({ labels: 'degrees' })).toContain('scale-degree');
    expect(keyboard.concepts!({ labels: 'names' })).toEqual(['note-name']);
    expect(keyboard.concepts!({ labels: 'intervals' })).toEqual(['interval']);
    expect(keyboard.concepts!({ labels: 'none' })).toEqual([]);
    const ids = new Set(registry.concepts.map((c: { id: string }) => c.id));
    for (const l of ['names', 'degrees', 'intervals']) for (const c of keyboard.concepts!({ labels: l })) expect(ids.has(c)).toBe(true);
  });
});
