// Circle-of-fifths widget: 12 major keys clockwise by fifths, optional relative-minor ring,
// selected key + neighbours highlighted, key-signature counts (unless signatures is off); click selects a key.
import type { WidgetModule } from '../../src/widgets/registry';
import { fifthsOrder, keySignature, neighbors, parseKey, relative } from '../../src/theory/theory';

const NS = 'http://www.w3.org/2000/svg';
const DEFAULT_KEY = 'C major';
const pretty = (s: string): string => s.replace(/#/g, '♯').replace(/(?<=.)b/g, '♭');
const tonicOf = (k: string): string => pretty(k.split(' ')[0]);
const sigLabel = (key: string): string => {
  const { kind, count } = keySignature(key);
  return kind === 'none' ? '0' : `${count}${kind === 'sharps' ? '♯' : '♭'}`;
};

/** Selected key, and the major key sharing its position on the circle (a minor maps to its relative major). */
function selectedKey(raw: unknown): { key: string; major: string; minor: boolean } {
  let key = DEFAULT_KEY;
  if (typeof raw === 'string') {
    try {
      const k = raw.trim().includes(' ') ? raw.trim() : `${raw.trim()} major`;
      parseKey(k);
      key = k;
    } catch { /* keep default */ }
  }
  const minor = parseKey(key).mode === 'minor';
  return { key, minor, major: minor ? relative(key) : key };
}

const circle: WidgetModule = {
  type: 'circle',
  name: 'Circle of fifths',
  props: {
    key: { kind: 'string', default: DEFAULT_KEY, bindable: true },
    keyPath: { kind: 'string', default: 'lesson.var.key' },
    minors: { kind: 'boolean', default: false },
    signatures: { kind: 'boolean', default: true },
    interactive: { kind: 'boolean', default: true },
  },
  concepts: (props) => [
    'circle-of-fifths',
    ...(props.signatures === false ? [] : ['key-signature']),
    ...(props.minors ? ['relative-key'] : []),
  ],
  mount(el, ctx) {
    const doc = el.ownerDocument;
    const t = ctx.theme;
    const majors = fifthsOrder().map((k) => `${k} major`);
    let props = ctx.props;

    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-170 -170 340 340');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', 'Circle of fifths');
    // Fit the tile both ways (left-aligned, so a lesson card over the top-right corner stays clear).
    svg.setAttribute('preserveAspectRatio', 'xMinYMid meet');
    svg.style.display = 'block';
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.maxHeight = '420px';
    svg.style.fontFamily = t.fontMono;
    el.replaceChildren(svg);

    const make = (name: string, attrs: Record<string, string>, text?: string): SVGElement => {
      const n = doc.createElementNS(NS, name) as SVGElement;
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      if (text !== undefined) n.textContent = text;
      return n;
    };

    const onPick = (key: string): void => {
      if (props.interactive === false) return;
      const path = typeof props.keyPath === 'string' && props.keyPath ? props.keyPath : 'lesson.var.key';
      ctx.dispatch({ type: 'setTarget', path, value: key });
    };

    const place = (list: string[], ring: 'major' | 'minor', radius: number, r: number, sel: ReturnType<typeof selectedKey>): void => {
      const [ccw, cw] = neighbors(sel.major);
      const clickable = props.interactive !== false;
      const sigs = props.signatures !== false;
      list.forEach((k, i) => {
        const a = (i / 12) * 2 * Math.PI - Math.PI / 2;
        const x = radius * Math.cos(a);
        const y = radius * Math.sin(a);
        const pos = ring === 'major' ? k : relative(k);
        const isSel = k === sel.key;
        const state = isSel ? 'selected' : (pos === ccw || pos === cw) ? 'neighbor' : 'none';
        const lit = state !== 'none';
        const g = make('g', {
          class: 'circle-key', 'data-key': k, 'data-ring': ring, 'data-state': state,
          ...(clickable ? { role: 'button', tabindex: '0', 'aria-label': `${tonicOf(k)} ${k.split(' ')[1]}${sigs ? `, ${sigLabel(k)}` : ''}`, 'aria-pressed': String(isSel) } : {}),
        });
        if (clickable) g.style.cursor = 'pointer';
        g.appendChild(make('circle', {
          cx: String(x), cy: String(y), r: String(r),
          fill: isSel ? t.teal : state === 'neighbor' ? t.teal2 : t.chip,
          stroke: lit ? t.teal : t.line, 'stroke-width': '1.5',
        }));
        const fg = lit ? t.bg : t.txt;
        g.appendChild(make('text', {
          class: 'circle-name', x: String(x), y: String(ring === 'major' && sigs ? y - 3 : y), 'text-anchor': 'middle',
          'dominant-baseline': 'central', 'font-size': ring === 'major' ? '15' : '11', 'font-weight': '700', fill: fg,
        }, ring === 'major' ? tonicOf(k) : `${tonicOf(k)}m`));
        if (ring === 'major' && sigs) {
          g.appendChild(make('text', {
            class: 'circle-sig', x: String(x), y: String(y + 10), 'text-anchor': 'middle',
            'dominant-baseline': 'central', 'font-size': '9', fill: lit ? t.bg : t.dim,
          }, sigLabel(k)));
        }
        if (clickable) {
          g.addEventListener('click', () => onPick(k));
          g.addEventListener('keydown', (e) => {
            const ev = e as KeyboardEvent;
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onPick(k); }
          });
        }
        svg.appendChild(g);
      });
    };

    const render = (next: Record<string, unknown>): void => {
      props = next;
      const sel = selectedKey(props.key);
      const showMinors = props.minors === true;
      svg.replaceChildren();
      place(majors, 'major', showMinors ? 135 : 128, showMinors ? 25 : 28, sel);
      if (showMinors) place(majors.map((k) => relative(k)), 'minor', 82, 18, sel);
    };

    render(ctx.props);
    return {
      update: render,
      destroy() { el.replaceChildren(); },
    };
  },
};

export default circle;
