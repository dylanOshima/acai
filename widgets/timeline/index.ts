// Timeline widget (spec §6): piano-roll/rhythm view of a track's pattern lane with a beat grid,
// a playhead that follows the transport, and live hits from notes.recent.
import type { WidgetModule, WidgetContext, WidgetInstance } from '../../src/widgets/registry';
import type { StepEvent } from '../../src/model';
import { fitCanvas } from '../../src/ui/fit-canvas';
import type { ThemeTokens } from '../../src/ui/theme';

export const STEPS_PER_BAR = 16;
export const STEPS_PER_BEAT = 4;
const HIT_MS = 700;
const PAD = { l: 8, r: 8, t: 8, b: 16 };

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** x (CSS px) of a step position, given the plot's left edge and width over `totalSteps`. */
export function stepX(step: number, totalSteps: number, left: number, width: number): number {
  return left + (step / Math.max(1, totalSteps)) * width;
}

/** Steps (0-based) that start a beat: every 4 steps, excluding the end edge. */
export function beatSteps(totalSteps: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < totalSteps; s += STEPS_PER_BEAT) out.push(s);
  return out;
}

/** Absolute playhead step from the transport's bar and step-in-bar. */
export function playheadStep(bar: number, stepInBar: number, bars: number): number {
  const b = ((Math.round(bar) % bars) + bars) % bars;
  return b * STEPS_PER_BAR + stepInBar;
}

/** Pitch range (inclusive) shown on the vertical axis: covers events and hits, at least an octave. */
export function pitchRange(notes: number[]): { lo: number; hi: number } {
  if (notes.length === 0) return { lo: 48, hi: 72 };
  let lo = Math.min(...notes) - 1, hi = Math.max(...notes) + 1;
  while (hi - lo < 12) { lo--; if (hi - lo < 12) hi++; }
  return { lo, hi };
}

/** New note-ons in `next` relative to `prev` (both oldest-first, capped lists). */
export function newHits(prev: number[], next: number[]): number[] {
  if (next.length === 0) return [];
  for (let k = 0; k <= prev.length; k++) {
    const kept = prev.length - k;
    if (kept > next.length) continue;
    let same = true;
    for (let i = 0; i < kept; i++) if (prev[k + i] !== next[i]) { same = false; break; }
    if (same) return next.slice(kept);
  }
  return next.slice();
}

type Hit = { note: number; step: number; at: number };

function letterOf(props: Record<string, unknown>, lab: WidgetContext['lab']): string {
  if (typeof props.track === 'string' && props.track) return props.track;
  const sel = lab.get('selected.track');
  return typeof sel === 'number' ? 'ABCDEFGH'[sel] ?? 'A' : 'A';
}

function mount(el: HTMLElement, ctx: WidgetContext): WidgetInstance {
  let props = { ...ctx.props };
  const theme: ThemeTokens = ctx.theme;
  const root = document.createElement('div');
  root.className = 'widget-timeline';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Timeline of the pattern with beat grid and playhead');
  root.appendChild(canvas);
  el.appendChild(root);
  const fit = fitCanvas(canvas, root, { aspect: 3, maxH: 260, onResize: () => draw(performance.now()) });

  let hits: Hit[] = [];
  let prevRecent: number[] = [];

  const bars = (): number => {
    const b = typeof props.bars === 'number' ? props.bars : num(ctx.lab.get('pattern.bars'), 1);
    return Math.max(1, Math.round(b));
  };

  function draw(now: number): void {
    const nBars = bars();
    const total = nBars * STEPS_PER_BAR;
    const lane = (ctx.lab.get(`pattern.lane.${letterOf(props, ctx.lab)}`) as StepEvent[] | undefined) ?? [];
    const step = playheadStep(num(ctx.lab.get('transport.bar'), 0), num(ctx.lab.get('transport.step'), 0), nBars);
    const recent = ((Array.isArray(props.recent) ? props.recent : ctx.lab.get('notes.recent')) as number[] | undefined ?? []).slice();
    for (const note of newHits(prevRecent, recent)) hits.push({ note, step, at: now });
    prevRecent = recent;
    hits = hits.filter((h) => now - h.at < HIT_MS);

    const { w: W, h: H } = fit.size();
    const left = PAD.l, width = W - PAD.l - PAD.r, top = PAD.t, height = H - PAD.t - PAD.b;
    const { lo, hi } = pitchRange([...lane.map((e) => e.note), ...hits.map((h) => h.note)]);
    const rowH = height / (hi - lo + 1);
    const Y = (note: number) => top + (hi - note) * rowH;
    const X = (s: number) => stepX(s, total, left, width);

    const events = lane.map((e) => ({ x: X(e.step), w: Math.max(2, X(e.step + e.len) - X(e.step) - 1), y: Y(e.note), step: e.step, note: e.note }));
    canvas.dataset.bars = String(nBars);
    canvas.dataset.playheadX = X(step).toFixed(2);
    canvas.dataset.events = JSON.stringify(events.map((e) => ({ x: +e.x.toFixed(2), step: e.step, note: e.note })));
    canvas.dataset.beatXs = JSON.stringify(beatSteps(total).map((s) => +X(s).toFixed(2)));
    canvas.dataset.hits = JSON.stringify(hits.map((h) => ({ x: +X(h.step).toFixed(2), note: h.note })));

    const g = fit.context();
    if (!g) return;
    g.clearRect(0, 0, W, H);
    g.fillStyle = theme.bg;
    g.fillRect(0, 0, W, H);
    g.font = `10px ${theme.fontMono}`;
    for (let s = 0; s <= total; s++) {
      const x = Math.round(X(s)) + 0.5;
      const bar = s % STEPS_PER_BAR === 0, beat = s % STEPS_PER_BEAT === 0;
      g.strokeStyle = bar ? theme.dim : beat ? theme.teal2 : theme.line;
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + height); g.stroke();
      if (beat && s < total) {
        g.fillStyle = theme.dim;
        g.fillText(bar && nBars > 1 ? `bar ${s / STEPS_PER_BAR + 1}` : String((s % STEPS_PER_BAR) / STEPS_PER_BEAT + 1), x + 3, H - 4);
      }
    }
    g.strokeStyle = theme.line;
    g.strokeRect(left + 0.5, top + 0.5, width, height);
    g.fillStyle = theme.teal;
    for (const e of events) g.fillRect(e.x, e.y + 1, e.w, Math.max(3, rowH - 2));
    for (const h of hits) {
      const a = 1 - (now - h.at) / HIT_MS;
      g.globalAlpha = Math.max(0.1, a);
      g.fillStyle = theme.txt;
      g.beginPath();
      g.arc(X(h.step), Y(h.note) + rowH / 2, Math.max(4, rowH / 2 + 1), 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    g.strokeStyle = theme.txt;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(step), top - 3); g.lineTo(X(step), top + height + 3); g.stroke();
  }

  draw(performance.now());
  return {
    update(next) { props = { ...props, ...next }; draw(performance.now()); },
    frame(now) { draw(now); },
    destroy() { fit.disconnect(); root.remove(); },
  };
}

const timeline: WidgetModule = {
  type: 'timeline',
  name: 'Timeline',
  props: {
    track: { kind: 'string' },
    bars: { kind: 'number', bindable: true },
    // The live note-ons shown as hits; bind to notes.recent (read from the lab when unbound).
    recent: { kind: 'enum', bindable: true },
  },
  // The grid shows beats; bar lines and labels appear when more than one bar is shown.
  concepts: (props) => (typeof props.bars === 'number' && props.bars > 1 ? ['beat', 'bar'] : ['beat']),
  mount,
};

export default timeline;
