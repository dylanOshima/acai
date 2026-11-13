// Spectrum widget (spec §6, contract C): computed partials from lab describe() or measured FFT bins.
import type { WidgetModule, WidgetContext, WidgetInstance } from '../../src/widgets/registry';
import { fitCanvas } from '../../src/ui/fit-canvas';
import type { ThemeTokens } from '../../src/ui/theme';
import { describe } from '../../plugins/lab/index';

export type Bar = { hz: number; amp: number };
export type Scale = 'linear' | 'log';

const MIN_HZ = 20;
const FLOOR_DB = -100;

function num(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

/** Bars (Hz, linear amplitude) of the lab voice, from the pure describe() partials. */
export function computedBars(p: {
  frequencyHz: number; amplitude: number; wave: number; harmonics: number; rolloff: number;
}): Bar[] {
  const { partials } = describe({
    wave: p.wave, follow: 0, freq: Math.max(p.frequencyHz, 0.001), amp: p.amplitude, phase: 0,
    harmonics: p.harmonics, rolloff: p.rolloff,
  });
  return partials.map((q) => ({ hz: q.freq, amp: q.amp }));
}

/** Measured bins (dB per bin, 0..Nyquist) to bars with linear amplitude; bins at/below the floor are dropped. */
export function measuredBars(bins: Float32Array, sampleRate: number): Bar[] {
  const out: Bar[] = [];
  if (bins.length === 0) return out;
  const binHz = sampleRate / 2 / bins.length;
  for (let i = 0; i < bins.length; i++) {
    if (bins[i] > FLOOR_DB) out.push({ hz: i * binHz, amp: Math.pow(10, bins[i] / 20) });
  }
  return out;
}

/** Horizontal position as a fraction 0..1 of the axis for a frequency. */
export function xFraction(hz: number, scale: Scale, maxHz: number): number {
  const f = Math.max(0, Math.min(hz, maxHz));
  if (scale === 'log') {
    const lo = Math.log10(MIN_HZ), hi = Math.log10(Math.max(maxHz, MIN_HZ * 2));
    return Math.max(0, (Math.log10(Math.max(f, MIN_HZ)) - lo) / (hi - lo));
  }
  return f / maxHz;
}

/** Bar height as a fraction 0..1 on a dB axis (FLOOR_DB..0, relative to amplitude 1). */
export function heightFraction(amp: number): number {
  const db = amp > 0 ? 20 * Math.log10(amp) : FLOOR_DB;
  return Math.max(0, Math.min(1, (db - FLOOR_DB) / -FLOOR_DB));
}

export function tagText(mode: unknown): string {
  return mode === 'measured' ? 'MEASURED' : 'COMPUTED';
}

/** Label for the lowest partial: the fundamental frequency, not a claim about perceived pitch. */
export function fundamentalLabel(hz: number): string {
  return `fundamental ${Math.round(hz)} Hz`;
}

function mount(el: HTMLElement, ctx: WidgetContext): WidgetInstance {
  let props = { ...ctx.props };
  const theme: ThemeTokens = ctx.theme;
  const root = document.createElement('div');
  root.className = 'widget-spectrum';
  const tag = document.createElement('span');
  tag.className = 'spec-tag';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Spectrum plot, frequency in Hz against level in dB');
  root.append(tag, canvas);
  el.appendChild(root);
  const fit = fitCanvas(canvas, root, { onResize: () => draw() });

  const scale = (): Scale => (props.scale === 'log' ? 'log' : 'linear');
  const maxHz = () => Math.max(num(props.maxHz, 4000), MIN_HZ * 2);

  const silent = () => props.frequencyHz === null && props.mode !== 'measured';

  function bars(): Bar[] {
    if (silent()) return [];
    if (props.mode === 'measured') {
      const track = typeof props.track === 'string' && props.track ? props.track : undefined;
      return measuredBars(ctx.lab.analysis.spectrum(track), ctx.lab.analysis.sampleRate);
    }
    return computedBars({
      frequencyHz: num(props.frequencyHz, 220), amplitude: num(props.amplitude, 1), wave: num(props.wave, 0),
      harmonics: num(props.harmonics, 1), rolloff: num(props.rolloff, 1),
    });
  }

  function draw(): void {
    tag.textContent = silent() ? 'play a key' : tagText(props.mode);
    const g = fit.context();
    if (!g) return;
    const { w: WIDTH, h: HEIGHT } = fit.size();
    const padL = 36, padB = 18, padT = 8, padR = 8;
    const w = WIDTH - padL - padR, h = HEIGHT - padT - padB;
    const mh = maxHz();
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle = theme.bg;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    g.strokeStyle = theme.line;
    g.lineWidth = 1;
    g.strokeRect(padL, padT, w, h);
    g.fillStyle = theme.dim;
    g.font = `10px ${theme.fontMono}`;
    g.fillText('Hz', padL + w - 14, HEIGHT - 4);
    g.fillText('dB', 4, padT + 8);
    g.fillText('0', 20, padT + 8);
    g.fillText(String(FLOOR_DB), 4, padT + h);
    const ticks = scale() === 'log' ? [100, 1000, 10000].filter((t) => t < mh) : [0, mh / 2];
    for (const t of ticks) g.fillText(String(t), padL + xFraction(t, scale(), mh) * w, HEIGHT - 4);

    const list = bars().filter((b) => b.hz <= mh);
    g.fillStyle = theme.txt;
    for (const b of list) {
      const x = padL + xFraction(b.hz, scale(), mh) * w;
      const bh = heightFraction(b.amp) * h;
      g.fillRect(x - 1, padT + h - bh, 2, bh);
    }
    if (props.mode !== 'measured' && list.length) {
      const f = list[0];
      g.fillStyle = theme.dim;
      g.fillText(fundamentalLabel(f.hz), padL + xFraction(f.hz, scale(), mh) * w + 4, padT + 12);
    }
  }

  draw();
  return {
    update(next) { props = { ...props, ...next }; draw(); },
    frame() { if (props.mode === 'measured') draw(); },
    destroy() { fit.disconnect(); root.remove(); },
  };
}

const spectrum: WidgetModule = {
  type: 'spectrum',
  name: 'Spectrum',
  props: {
    mode: { kind: 'enum', values: ['measured', 'computed'], default: 'computed' },
    scale: { kind: 'enum', values: ['linear', 'log'], default: 'linear' },
    maxHz: { kind: 'number', default: 4000 },
    track: { kind: 'string' },
    frequencyHz: { kind: 'number', default: 220, bindable: true },
    amplitude: { kind: 'number', default: 1, bindable: true },
    wave: { kind: 'number', default: 0, bindable: true },
    harmonics: { kind: 'number', default: 1, bindable: true },
    rolloff: { kind: 'number', default: 1, bindable: true },
  },
  concepts: () => ['harmonic', 'spectrum'],
  mount,
};

export default spectrum;
