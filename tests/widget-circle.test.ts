// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import circle from '../widgets/circle/index';
import { discoverWidgets } from '../src/widgets/registry';
import { DEFAULT_TOKENS } from '../src/ui/theme';
import { resolve, toAction, type LiveState } from '../src/lab-state/paths';
import { createSession } from '../src/session/session';
import { createLabState } from '../src/lab-state/lab-state';
import { isWritableTarget } from '../src/lesson/validate';

function setup(props: Record<string, unknown> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const dispatch = vi.fn();
  const defaults = Object.fromEntries(Object.entries(circle.props).map(([k, p]) => [k, p.default]));
  const lab = { get: () => undefined, subscribe: () => () => {}, analysis: { timeDomain: () => new Float32Array(), spectrum: () => new Float32Array(), sampleRate: 48000 } };
  const inst = circle.mount(el, { props: { ...defaults, ...props }, lab, dispatch, theme: DEFAULT_TOKENS });
  const node = (k: string) => el.querySelector(`[data-key="${k}"]`) as SVGElement | null;
  return { el, dispatch, inst, node, defaults };
}

const majorOrder = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-ring="major"]')].map((n) => n.querySelector('.circle-name')?.textContent);

describe('circle widget', () => {
  it('is discovered as type circle', () => {
    expect(discoverWidgets().circle).toBeDefined();
  });

  it('lists the 12 major keys clockwise by fifths with correct spelling', () => {
    const { el } = setup();
    expect(majorOrder(el)).toEqual(['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F']);
  });

  it('marks the selected key and its neighbours', () => {
    const { el } = setup({ key: 'C major' });
    expect(el.querySelector('[data-key="C major"]')?.getAttribute('data-state')).toBe('selected');
    expect(el.querySelector('[data-key="F major"]')?.getAttribute('data-state')).toBe('neighbor');
    expect(el.querySelector('[data-key="G major"]')?.getAttribute('data-state')).toBe('neighbor');
    expect(el.querySelector('[data-key="D major"]')?.getAttribute('data-state')).toBe('none');
  });

  it('shows key-signature counts', () => {
    const { node } = setup();
    expect(node('C major')?.textContent).toContain('0');
    expect(node('G major')?.textContent).toContain('1♯');
    expect(node('F major')?.textContent).toContain('1♭');
    expect(node('Db major')?.textContent).toContain('5♭');
  });

  it('hides key-signature counts and drops the key-signature concept when signatures is off', () => {
    const { el, node } = setup({ signatures: false });
    expect(el.querySelectorAll('.circle-sig')).toHaveLength(0);
    expect(node('G major')?.textContent).toBe('G');
    expect(node('G major')?.getAttribute('aria-label')).toBe('G major');
    expect(circle.concepts!({ signatures: false })).toEqual(['circle-of-fifths']);
    expect(circle.concepts!({})).toContain('key-signature');
  });

  it('shows the relative minors ring only when minors is on', () => {
    expect(setup().el.querySelector('[data-ring="minor"]')).toBeNull();
    const { el, node } = setup({ minors: true });
    expect(node('A minor')?.textContent).toContain('Am');
    expect(node('A minor')?.getAttribute('data-ring')).toBe('minor');
    expect(el.querySelectorAll('[data-ring="minor"]')).toHaveLength(12);
  });

  it('clicking a key dispatches setTarget on the bound key path', () => {
    const { node, dispatch } = setup();
    node('G major')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'setTarget', path: 'lesson.var.key', value: 'G major' });
  });

  it('clicking a minor dispatches the minor key; keyPath is configurable', () => {
    const { node, dispatch } = setup({ minors: true, keyPath: 'lesson.var.pick' });
    node('E minor')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'setTarget', path: 'lesson.var.pick', value: 'E minor' });
  });

  it('is not clickable when interactive is false', () => {
    const { node, dispatch } = setup({ interactive: false });
    node('G major')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('updates the highlight in place and tolerates an unset bound key', () => {
    const { node, inst, defaults } = setup();
    inst.update({ ...defaults, key: 'G major' });
    expect(node('G major')?.getAttribute('data-state')).toBe('selected');
    expect(node('D major')?.getAttribute('data-state')).toBe('neighbor');
    inst.update({ ...defaults, key: undefined });
    expect(node('C major')?.getAttribute('data-state')).toBe('selected');
  });

  it('declares concepts', () => {
    expect(circle.concepts!({ minors: false })).toEqual(['circle-of-fifths', 'key-signature']);
    expect(circle.concepts!({ minors: true })).toContain('relative-key');
  });
});

describe('lesson.var paths', () => {
  it('are writable targets, resolvable, and set via lab state', () => {
    expect(isWritableTarget('lesson.var.key')).toBe(true);
    expect(toAction('lesson.var.key', 'G major')).toEqual({ type: 'setTarget', path: 'lesson.var.key', value: 'G major' });
    const live: LiveState = { activeNotes: [], bar: 0, step: 0, answers: {}, vars: { key: 'D major' } };
    expect(resolve('lesson.var.key', createSession(), live)).toBe('D major');
    const lab = createLabState({ scheduler: (f) => { f(); return () => {}; } });
    expect(lab.get('lesson.var.key')).toBeUndefined();
    lab.setVar('key', 'A major');
    expect(lab.get('lesson.var.key')).toBe('A major');
  });
});
