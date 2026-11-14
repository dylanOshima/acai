// Experiment controls widget: sliders bound to targets, presets, reset, A/B compare (spec §6).
import type { WidgetModule } from '../../src/widgets/registry';

export type SliderSpec = { target: string; label: string; min: number; max: number; unit?: string; scale?: 'lin' | 'exp' };
export type PresetSpec = { label: string; values: Record<string, number> };

const STEPS = 1000;

export function toValue(s: SliderSpec, t: number): number {
  const c = Math.min(1, Math.max(0, t));
  if (s.scale === 'exp' && s.min > 0 && s.max > 0) return s.min * Math.pow(s.max / s.min, c);
  return s.min + (s.max - s.min) * c;
}

export function toPosition(s: SliderSpec, v: number): number {
  const span = s.max - s.min;
  if (span === 0) return 0;
  let t: number;
  if (s.scale === 'exp' && s.min > 0 && s.max > 0 && v > 0) t = Math.log(v / s.min) / Math.log(s.max / s.min);
  else t = (v - s.min) / span;
  return Math.min(1, Math.max(0, t));
}

function list<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[];
  if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } }
  return [];
}

const fmt = (n: number): string => (Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2));

const widget: WidgetModule = {
  type: 'controls',
  name: 'Experiment controls',
  props: {
    sliders: { kind: 'string' },
    presets: { kind: 'string' },
  },
  displays: (w) => list<SliderSpec>(w.props?.sliders).map((s) => s?.target).filter((t): t is string => typeof t === 'string'),
  mount(el, ctx) {
    const doc = el.ownerDocument;
    let sliders = list<SliderSpec>(ctx.props.sliders);
    let presets = list<PresetSpec>(ctx.props.presets);
    let initial: Record<string, number> = {};
    const values: Record<string, number> = {};
    const slots: { A: Record<string, number>; B: Record<string, number> } = { A: {}, B: {} };
    let active: 'A' | 'B' = 'A';
    let inputs = new Map<string, { input: HTMLInputElement; out: HTMLElement; spec: SliderSpec }>();
    let abBtn: HTMLButtonElement | null = null;

    const send = (path: string, value: number): void => {
      values[path] = value;
      ctx.dispatch({ type: 'setTarget', path, value });
    };
    const show = (path: string): void => {
      const e = inputs.get(path);
      if (!e) return;
      const v = values[path];
      const text = `${fmt(v)}${e.spec.unit ? ' ' + e.spec.unit : ''}`;
      e.input.value = String(Math.round(toPosition(e.spec, v) * STEPS));
      e.input.setAttribute('aria-valuetext', text);
      e.out.textContent = text;
    };
    const button = (text: string, label: string, fn: () => void): HTMLButtonElement => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', fn);
      return b;
    };

    const build = (): void => {
      el.replaceChildren();
      inputs = new Map();
      const root = doc.createElement('div');
      root.className = 'controls';
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', 'Experiment controls');
      initial = {};
      for (const s of sliders) {
        const cur = ctx.lab.get(s.target);
        const v = typeof cur === 'number' ? cur : s.min;
        initial[s.target] = v;
        values[s.target] = v;
        const row = doc.createElement('label');
        row.className = 'controls-row';
        const name = doc.createElement('span');
        name.textContent = s.label;
        const input = doc.createElement('input');
        input.type = 'range';
        input.min = '0';
        input.max = String(STEPS);
        input.step = '1';
        input.setAttribute('aria-label', `${s.label}${s.unit ? ' (' + s.unit + ')' : ''}`);
        const out = doc.createElement('output');
        input.addEventListener('input', () => {
          send(s.target, toValue(s, Number(input.value) / STEPS));
          show(s.target);
        });
        row.append(name, input, out);
        root.appendChild(row);
        inputs.set(s.target, { input, out, spec: s });
        show(s.target);
      }
      const bar = doc.createElement('div');
      bar.className = 'controls-bar';
      for (const p of presets) {
        bar.appendChild(button(p.label, `Preset ${p.label}`, () => {
          for (const [path, value] of Object.entries(p.values)) { send(path, value); show(path); }
        }));
      }
      bar.appendChild(button('Reset', 'Reset to initial values', () => {
        for (const s of sliders) { send(s.target, initial[s.target]); show(s.target); }
      }));
      slots.A = { ...initial };
      slots.B = { ...initial };
      active = 'A';
      abBtn = button('A', 'A/B compare: currently A', () => {
        slots[active] = { ...values };
        active = active === 'A' ? 'B' : 'A';
        for (const [path, value] of Object.entries(slots[active])) { send(path, value); show(path); }
        if (abBtn) { abBtn.textContent = active; abBtn.setAttribute('aria-label', `A/B compare: currently ${active}`); }
      });
      bar.appendChild(abBtn);
      root.appendChild(bar);
      el.appendChild(root);
    };

    build();
    return {
      update(p) {
        sliders = list<SliderSpec>(p.sliders);
        presets = list<PresetSpec>(p.presets);
        build();
      },
      destroy() { el.replaceChildren(); },
    };
  },
};

export default widget;
