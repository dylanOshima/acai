// Oscilloscope widget (spec §6): time-domain plot, computed from lab describe() or measured from the analyser.
import type { WidgetModule, WidgetContext, WidgetInstance } from '../../src/widgets/registry';
import { fitCanvas } from '../../src/ui/fit-canvas';
import { drawTrace, type ThemeTokens } from '../../src/ui/theme';
import { describe, filterResponse } from '../../plugins/lab/index';

export type ScopePoint = { t: number; v: number }; // t in ms, v in amplitude units

export type ScopeParams = {
  frequencyHz: number;
  amplitude: number;
  phaseRad: number;
  wave: number;
  harmonics: number;
  rolloff: number;
  /** Lab filter (optional; defaults are the lab's fully open low-pass). */
  cutoff?: number;
  reso?: number;
  ftype?: number;
};

const TAU = Math.PI * 2;
const POINTS = 1024;

function num(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

function signFor(wave: number, n: number): number {
  if (wave === 1) return ((n - 1) / 2) % 2 ? -1 : 1;
  if (wave === 3) return n % 2 ? 1 : -1;
  return 1;
}

/** Samples of the lab voice over `windowMs`, from the pure describe() partials, through the lab filter. */
export function computedPoints(p: ScopeParams, windowMs: number, count = POINTS): ScopePoint[] {
  const f = Math.max(p.frequencyHz, 0.001);
  // describe() leaves the filter open; its magnitude and phase are applied per partial below.
  const { partials } = describe({
    wave: p.wave, follow: 0, freq: f, amp: p.amplitude, phase: p.phaseRad,
    harmonics: p.harmonics, rolloff: p.rolloff,
  });
  const filter = { cutoff: p.cutoff ?? 20000, reso: p.reso ?? 0, ftype: p.ftype ?? 0 };
  const open = { cutoff: 20000, reso: 0, ftype: 0 };
  const terms = partials.map((q) => {
    const n = Math.max(1, Math.round(q.freq / f));
    const h = filterResponse(q.freq, filter), h0 = filterResponse(q.freq, open);
    const gain = h0.mag > 0 ? h.mag / h0.mag : 0;
    return { freq: q.freq, amp: q.amp * signFor(p.wave, n) * gain, n, shift: h.phase - h0.phase };
  });
  const out: ScopePoint[] = [];
  for (let i = 0; i < count; i++) {
    const t = (windowMs * i) / (count - 1);
    let v = 0;
    for (const q of terms) v += q.amp * Math.sin(TAU * q.freq * (t / 1000) + q.n * p.phaseRad + q.shift);
    out.push({ t, v });
  }
  return out;
}

/** Window of the analyser buffer starting at the first rising zero crossing (stable trigger). */
export function measuredPoints(data: Float32Array, sampleRate: number, windowMs: number): ScopePoint[] {
  const need = Math.max(2, Math.round((windowMs / 1000) * sampleRate));
  let start = 0;
  const limit = Math.max(0, data.length - need);
  for (let i = 1; i <= limit; i++) {
    if (data[i - 1] < 0 && data[i] >= 0) { start = i; break; }
  }
  const out: ScopePoint[] = [];
  const end = Math.min(data.length, start + need);
  for (let i = start; i < end; i++) out.push({ t: ((i - start) / sampleRate) * 1000, v: data[i] });
  return out;
}

/** Number of rising zero crossings (negative to non-negative) in a point list. */
export function risingCrossings(points: ScopePoint[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) if (points[i - 1].v < 0 && points[i].v >= 0) n++;
  return n;
}

/** One-period marker: starts at t=0, one period wide. */
export function periodMarker(frequencyHz: number): { startMs: number; widthMs: number } {
  return { startMs: 0, widthMs: frequencyHz > 0 ? 1000 / frequencyHz : 0 };
}

export function tagText(mode: unknown): string {
  return mode === 'measured' ? 'MEASURED' : 'COMPUTED';
}

function mount(el: HTMLElement, ctx: WidgetContext): WidgetInstance {
  let props = { ...ctx.props };
  const theme: ThemeTokens = ctx.theme;
  const root = document.createElement('div');
  root.className = 'widget-oscilloscope';
  const tag = document.createElement('span');
  tag.className = 'osc-tag';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Oscilloscope time-domain plot');
  root.append(tag, canvas);
  el.appendChild(root);
  const fit = fitCanvas(canvas, root, { onResize: () => draw() });

  let frozenPoints: ScopePoint[] | null = null;

  const params = (p: Record<string, unknown>): ScopeParams => ({
    frequencyHz: num(p.frequencyHz, 220), amplitude: num(p.amplitude, 1), phaseRad: num(p.phaseRad, 0),
    wave: num(p.wave, 0), harmonics: num(p.harmonics, 1), rolloff: num(p.rolloff, 1),
    cutoff: num(p.cutoff, 20000), reso: num(p.reso, 0), ftype: num(p.ftype, 0),
  });

  const silent = () => props.frequencyHz === null && props.mode !== 'measured';

  function currentPoints(): ScopePoint[] {
    const windowMs = num(props.windowMs, 10);
    if (silent()) return [{ t: 0, v: 0 }, { t: windowMs, v: 0 }];
    if (props.mode === 'measured') {
      const track = typeof props.track === 'string' && props.track ? props.track : undefined;
      return measuredPoints(ctx.lab.analysis.timeDomain(track), ctx.lab.analysis.sampleRate, windowMs);
    }
    return computedPoints(params(props), windowMs);
  }

  function ghostPoints(): ScopePoint[] | null {
    const f = props.ghostFrequencyHz;
    if (typeof f !== 'number' || !(f > 0)) return null;
    const g = params({
      ...props, frequencyHz: f, amplitude: num(props.ghostAmplitude, num(props.amplitude, 1)),
      phaseRad: num(props.ghostPhaseRad, 0),
    });
    return computedPoints(g, num(props.windowMs, 10));
  }

  function draw(): void {
    tag.textContent = silent() ? 'play a key' : tagText(props.mode);
    const g = fit.context();
    if (!g) return;
    const { w: WIDTH, h: HEIGHT } = fit.size();
    const windowMs = num(props.windowMs, 10);
    const padL = 36, padB = 18, padT = 8, padR = 8;
    const w = WIDTH - padL - padR, h = HEIGHT - padT - padB;
    const X = (t: number) => padL + (t / windowMs) * w;
    const Y = (v: number) => padT + h / 2 - (Math.max(-1, Math.min(1, v)) * h) / 2;
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle = theme.bg;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    g.strokeStyle = theme.line;
    g.lineWidth = 1;
    g.strokeRect(padL, padT, w, h);
    g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(padL + w, Y(0)); g.stroke();
    g.fillStyle = theme.dim;
    g.font = `10px ${theme.fontMono}`;
    g.fillText('ms', padL + w - 14, HEIGHT - 4);
    g.fillText('0', padL, HEIGHT - 4);
    g.fillText(String(windowMs), padL + w / 2 - 6, HEIGHT - 4);
    g.fillText('+1', 6, padT + 8);
    g.fillText(' 0', 6, Y(0) + 3);
    g.fillText('-1', 6, padT + h);
    g.fillText('amp', 4, padT + h / 2 - 12);

    if (props.showPeriod && !silent()) {
      const m = periodMarker(num(props.frequencyHz, 220));
      const x0 = X(m.startMs), x1 = X(Math.min(m.startMs + m.widthMs, windowMs));
      g.fillStyle = theme.chip;
      g.fillRect(x0, padT, x1 - x0, h);
      g.fillStyle = theme.txt;
      g.fillText(`T = ${m.widthMs.toFixed(2)} ms`, x0 + 4, padT + 12);
    }

    const ghost = silent() ? null : ghostPoints();
    if (ghost) {
      g.save();
      g.globalAlpha = 0.35;
      drawTrace(g, ghost.map((p) => ({ x: X(p.t), y: Y(p.v) })), theme);
      g.restore();
    }
    const pts = frozenPoints ?? currentPoints();
    drawTrace(g, pts.map((p) => ({ x: X(p.t), y: Y(p.v) })), theme);
  }

  function setFrozen(): void {
    frozenPoints = props.frozen ? (frozenPoints ?? currentPoints()) : null;
  }

  setFrozen();
  draw();
  return {
    update(next) { props = { ...props, ...next }; setFrozen(); draw(); },
    frame() { if (props.mode === 'measured' && !props.frozen) draw(); },
    destroy() { fit.disconnect(); root.remove(); },
  };
}

const oscilloscope: WidgetModule = {
  type: 'oscilloscope',
  name: 'Oscilloscope',
  props: {
    mode: { kind: 'enum', values: ['measured', 'computed'], default: 'computed' },
    windowMs: { kind: 'number', default: 10 },
    showPeriod: { kind: 'boolean', default: false },
    frozen: { kind: 'boolean', default: false },
    track: { kind: 'string' },
    frequencyHz: { kind: 'number', default: 220, bindable: true },
    amplitude: { kind: 'number', default: 1, bindable: true },
    phaseRad: { kind: 'number', default: 0, bindable: true },
    wave: { kind: 'number', default: 0, bindable: true },
    harmonics: { kind: 'number', default: 1, bindable: true },
    rolloff: { kind: 'number', default: 1, bindable: true },
    cutoff: { kind: 'number', default: 20000, bindable: true },
    reso: { kind: 'number', default: 0, bindable: true },
    ftype: { kind: 'number', default: 0, bindable: true },
    ghostFrequencyHz: { kind: 'number' },
    ghostAmplitude: { kind: 'number' },
    ghostPhaseRad: { kind: 'number' },
  },
  // The period marker ("T = … ms") names the period.
  concepts: (props) => (props.showPeriod ? ['period'] : []),
  mount,
};

export default oscilloscope;
