// Envelope widget (spec §6, contract B): ADSR over time from bound params, note-on/off regions, live marker.
import type { WidgetModule, WidgetContext, WidgetInstance } from '../../src/widgets/registry';
import { fitCanvas } from '../../src/ui/fit-canvas';
import { drawTrace, type ThemeTokens } from '../../src/ui/theme';

export type EnvPoint = { t: number; v: number }; // t in seconds, v in 0..1
export type EnvParams = { attack: number; decay: number; sustain: number; release: number; noteOffS?: number };

function num(v: unknown, d: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

/** Note-off time: explicit, or attack + decay + a 0.5 s sustain hold. */
export function noteOffTime(p: EnvParams): number {
  return typeof p.noteOffS === 'number' && p.noteOffS >= 0 ? p.noteOffS : Math.max(p.attack, 0) + Math.max(p.decay, 0) + 0.5;
}

/** Envelope level at time t (seconds). Release starts from the level reached at note-off. */
export function levelAt(p: EnvParams, t: number): number {
  const a = Math.max(p.attack, 0), d = Math.max(p.decay, 0), r = Math.max(p.release, 0);
  const s = Math.min(1, Math.max(0, p.sustain));
  const off = noteOffTime(p);
  const held = (x: number): number => {
    if (x < a) return a > 0 ? x / a : 1;
    if (x < a + d) return d > 0 ? 1 - ((1 - s) * (x - a)) / d : s;
    return s;
  };
  if (t < 0) return 0;
  if (t < off) return held(t);
  const from = held(off);
  if (r <= 0) return 0;
  return Math.max(0, from * (1 - (t - off) / r));
}

/** Plot points covering note-on through the end of release, with exact breakpoints included. */
export function envelopePoints(p: EnvParams, count = 256): EnvPoint[] {
  const off = noteOffTime(p);
  const end = off + Math.max(p.release, 0);
  const ts = new Set<number>([0, end]);
  for (const t of [p.attack, p.attack + p.decay, off]) if (t >= 0 && t <= end) ts.add(t);
  for (let i = 0; i <= count; i++) ts.add((end * i) / count);
  return [...ts].sort((x, y) => x - y).map((t) => ({ t, v: levelAt(p, t) }));
}

const STAGES = [['attack', 'A'], ['decay', 'D'], ['sustain', 'S'], ['release', 'R']] as const;
type Stage = (typeof STAGES)[number][0];

/** Times in seconds ("0.05 s"), sustain as a level ("0.80"). */
export function formatStage(stage: Stage, v: number): string {
  return stage === 'sustain' ? Math.min(1, Math.max(0, v)).toFixed(2) : `${v.toFixed(2)} s`;
}

function paramsOf(props: Record<string, unknown>): EnvParams {
  return {
    attack: num(props.attack, 0.05), decay: num(props.decay, 0.2),
    sustain: num(props.sustain, 0.6), release: num(props.release, 0.4),
    noteOffS: typeof props.noteOffS === 'number' ? props.noteOffS : undefined,
  };
}

function mount(el: HTMLElement, ctx: WidgetContext): WidgetInstance {
  let props = { ...ctx.props };
  const theme: ThemeTokens = ctx.theme;
  const root = document.createElement('div');
  root.className = 'widget-envelope';
  const tag = document.createElement('span');
  tag.className = 'env-tag';
  tag.textContent = 'COMPUTED';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'ADSR envelope plot');
  // The stage values as numbers: a lesson that asks for "decay 0.2–0.6 s" must show the decay.
  const values = document.createElement('div');
  values.className = 'env-values';
  values.style.cssText = `display:flex;gap:16px;font-family:${theme.fontMono};font-size:12px;color:${theme.txt};padding:2px 0 4px 36px;`;
  const cells = STAGES.map(([key, letter]) => {
    const c = document.createElement('span');
    c.dataset.stage = key;
    c.title = key;
    values.appendChild(c);
    return { key, letter, el: c };
  });
  const renderValues = (): void => {
    const p = paramsOf(props);
    for (const c of cells) c.el.textContent = `${c.letter} ${formatStage(c.key, p[c.key])}`;
  };
  root.append(tag, values, canvas);
  el.appendChild(root);
  const fit = fitCanvas(canvas, root, { onResize: () => draw(lastNow) });

  let noteOnAt: number | null = null; // ms timestamp from frame()
  let lastNow = 0;

  const isActive = (): boolean => {
    const a = ctx.lab.get('notes.active');
    return Array.isArray(a) ? a.length > 0 : typeof a === 'number' ? a > 0 : false;
  };

  function draw(now?: number): void {
    const g = fit.context();
    if (!g) return;
    const { w: WIDTH, h: HEIGHT } = fit.size();
    const p = paramsOf(props);
    const off = noteOffTime(p);
    const end = Math.max(off + Math.max(p.release, 0), 0.001);
    const padL = 36, padB = 18, padT = 8, padR = 8;
    const w = WIDTH - padL - padR, h = HEIGHT - padT - padB;
    const X = (t: number) => padL + (t / end) * w;
    const Y = (v: number) => padT + h - v * h;
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle = theme.bg;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    // note-on region (0..off) and note-off region (off..end)
    g.fillStyle = theme.chip;
    g.fillRect(X(0), padT, X(off) - X(0), h);
    g.strokeStyle = theme.line;
    g.strokeRect(padL, padT, w, h);
    g.beginPath(); g.moveTo(X(off), padT); g.lineTo(X(off), padT + h); g.stroke();
    g.fillStyle = theme.dim;
    g.font = `10px ${theme.fontMono}`;
    // Region labels sit near the bottom, clear of the held level, and stay inside the plot.
    const labelY = padT + h - 6;
    const offW = g.measureText('NOTE OFF').width;
    g.fillText('NOTE ON', padL + 8, labelY);
    g.fillText('NOTE OFF', Math.min(X(off) + 6, padL + w - offW - 4), labelY);
    g.fillText('0', padL, HEIGHT - 4);
    // The axis end is the whole note's length, labelled as such so it is not read as a stage value.
    const endLabel = `total ${end.toFixed(2)} s`;
    g.fillText(endLabel, padL + w - g.measureText(endLabel).width - 2, HEIGHT - 4);
    g.fillText('1', 22, padT + 8);
    g.fillText('0', 22, padT + h);
    g.fillText('level', 2, padT + h / 2);
    drawTrace(g, envelopePoints(p).map((q) => ({ x: X(q.t), y: Y(q.v) })), theme);
    if (noteOnAt !== null && now !== undefined) {
      const t = Math.min(Math.max((now - noteOnAt) / 1000, 0), end);
      g.strokeStyle = theme.teal2;
      g.beginPath(); g.moveTo(X(t), padT); g.lineTo(X(t), padT + h); g.stroke();
      g.fillStyle = theme.teal2;
      g.beginPath(); g.arc(X(t), Y(levelAt(p, t)), 4, 0, Math.PI * 2); g.fill();
    }
  }

  draw();
  renderValues();
  return {
    update(next) { props = { ...props, ...next }; renderValues(); draw(lastNow); },
    frame(now) {
      lastNow = now;
      const active = isActive();
      if (active && noteOnAt === null) noteOnAt = now;
      else if (!active && noteOnAt !== null) {
        const p = paramsOf(props);
        if ((now - noteOnAt) / 1000 > noteOffTime(p) + Math.max(p.release, 0)) noteOnAt = null;
      }
      draw(now);
    },
    destroy() { fit.disconnect(); root.remove(); },
  };
}

const envelope: WidgetModule = {
  type: 'envelope',
  name: 'Envelope',
  displays: (w) => STAGES.map(([k]) => w.bind?.[k]).filter((t): t is string => typeof t === 'string'),
  props: {
    attack: { kind: 'number', default: 0.05, bindable: true },
    decay: { kind: 'number', default: 0.2, bindable: true },
    sustain: { kind: 'number', default: 0.6, bindable: true },
    release: { kind: 'number', default: 0.4, bindable: true },
    noteOffS: { kind: 'number', bindable: true },
  },
  concepts: () => ['envelope'],
  mount,
};

export default envelope;
