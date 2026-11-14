// Keyboard widget (spec §7): configurable range, live active notes, highlighted pitch classes,
// key-aware labels, interval arc between two held notes, clickable on screen.
import type { WidgetModule } from '../../src/widgets/registry';
import { intervalName, pc, spell } from '../../src/theory/theory';
import { degreeOf, parseKey } from '../../src/theory/keys';

const LABELS = ['none', 'names', 'degrees', 'intervals'] as const;
type Labels = (typeof LABELS)[number];

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);
const WHITE_NAMES: Record<number, string> = { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' };
const MAJOR_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const SHORT_INTERVALS = ['P1', 'm2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7'];
const LABEL_CONCEPT: Record<Labels, string | null> = { none: null, names: 'note-name', degrees: 'scale-degree', intervals: 'interval' };
const SVG_NS = 'http://www.w3.org/2000/svg';
const PRESSED = '#ffcf5a';

const labelsOf = (props: Record<string, unknown>): Labels =>
  (LABELS as readonly string[]).includes(props.labels as string) ? (props.labels as Labels) : 'none';

const toNumbers = (v: unknown): number[] => {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  return raw.map((x) => (typeof x === 'string' && x.trim() === '' ? NaN : Number(x))).filter((n) => Number.isFinite(n));
};

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function rootPc(props: Record<string, unknown>, key: string): number | null {
  if (typeof props.root === 'number' && props.root >= 0) return pc(props.root);
  if (props.key) {
    try { return parseKey(key).tonicPc; } catch { return null; }
  }
  return null;
}

const keyboard: WidgetModule = {
  type: 'keyboard',
  name: 'Keyboard',
  props: {
    startNote: { kind: 'number', default: 48 }, // C3
    octaves: { kind: 'number', default: 2 },
    // Arrays are declared as enum (PropSchema has no array kind); numbers or a comma list are accepted.
    highlightPcs: { kind: 'enum', default: [] },
    activeNotes: { kind: 'enum', bindable: true },
    root: { kind: 'number', default: -1, bindable: true }, // pitch class or MIDI note; -1 = none
    key: { kind: 'string', bindable: true },
    labels: { kind: 'enum', values: [...LABELS], default: 'none' },
    interactive: { kind: 'boolean', default: true },
    // Track transpose in semitones: names show the note each key sounds, and a key lights for its sounding note.
    shift: { kind: 'number', default: 0, bindable: true },
  },
  concepts: (props) => {
    const c = LABEL_CONCEPT[labelsOf(props)];
    return c ? [c] : [];
  },
  mount(el, ctx) {
    const doc = el.ownerDocument;
    let props = ctx.props;
    const pressed = new Set<number>();
    el.style.fontFamily = ctx.theme.fontMono;
    el.style.color = ctx.theme.txt;

    const activeNow = (): Set<number> => {
      const src = props.activeNotes !== undefined ? props.activeNotes : ctx.lab.get('notes.active');
      return new Set([...toNumbers(src), ...pressed]);
    };

    const press = (note: number, on: boolean): void => {
      if (on === pressed.has(note)) return;
      if (on) pressed.add(note); else pressed.delete(note);
      ctx.dispatch({ type: 'note', note, on });
      render();
    };

    const wrap = doc.createElement('div');
    wrap.className = 'kb';
    wrap.style.cssText = 'position:relative;width:100%;box-sizing:border-box;padding-top:34px;user-select:none;touch-action:none;';
    el.replaceChildren(wrap);

    const releaseAll = (): void => { for (const n of [...pressed]) press(n, false); };
    wrap.addEventListener('pointerup', releaseAll);
    wrap.addEventListener('pointercancel', releaseAll);
    wrap.addEventListener('pointerleave', releaseAll);

    function render(): void {
      const start = Math.round(num(props.startNote, 48));
      const octaves = Math.max(1, Math.round(num(props.octaves, 2)));
      const end = start + 12 * octaves;
      const key = typeof props.key === 'string' && props.key ? props.key : 'C major';
      const labels = labelsOf(props);
      const hl = new Set(toNumbers(props.highlightPcs).map((n) => ((n % 12) + 12) % 12));
      const root = rootPc(props, key);
      const shift = typeof props.shift === 'number' && Number.isFinite(props.shift) ? Math.round(props.shift) : 0;
      const active = activeNow();
      const interactive = props.interactive !== false;
      const keyGiven = typeof props.key === 'string' && props.key !== '';
      let keySafe = key;
      try { parseKey(key); } catch { keySafe = 'C major'; }

      const notes: number[] = [];
      for (let n = start; n <= end; n++) notes.push(n);
      const whiteCount = notes.filter((n) => !BLACK_PCS.has(pc(n))).length;
      const ww = 100 / whiteCount;
      const xOf = new Map<number, number>(); // centre of each key, % of width

      wrap.replaceChildren();
      const board = doc.createElement('div');
      board.className = 'kb-board';
      board.style.cssText = 'position:relative;height:110px;';
      wrap.appendChild(board);

      let w = 0;
      for (const n of notes) {
        const black = BLACK_PCS.has(pc(n));
        const k = doc.createElement('div');
        const down = active.has(n + shift);
        const lit = hl.has(pc(n));
        const isRoot = root !== null && pc(n) === root;
        k.className = `key ${black ? 'black' : 'white'}`;
        k.dataset.note = String(n);
        k.dataset.state = down ? 'down' : 'up';
        if (lit) k.dataset.highlight = 'true';
        if (isRoot) k.dataset.root = 'true';
        const left = black ? w * ww - ww * 0.3 : w * ww;
        const width = black ? ww * 0.6 : ww;
        xOf.set(n, left + width / 2);
        const bg = down ? PRESSED : black ? (lit ? ctx.theme.teal2 : '#0a1614') : lit ? '#8fe3d2' : '#d3ece6';
        k.style.cssText =
          `position:absolute;left:${left}%;width:${width}%;box-sizing:border-box;` +
          `top:0;height:${black ? '62%' : '100%'};z-index:${black ? 2 : 1};` +
          `background:${bg};border:1px solid ${ctx.theme.line};border-radius:0 0 4px 4px;` +
          `display:flex;align-items:flex-end;justify-content:center;padding-bottom:4px;` +
          `font-size:${black ? 9 : 11}px;font-weight:600;cursor:${interactive ? 'pointer' : 'default'};` +
          `color:${black && !down ? (lit ? '#fff' : ctx.theme.txt) : '#06201b'};` +
          (isRoot ? `box-shadow:inset 0 0 0 3px ${ctx.theme.teal};` : '');
        let text = '';
        const off = root === null ? ((n % 12) + 12) % 12 : (((n - root) % 12) + 12) % 12;
        if (labels === 'names') {
          const s = n + shift;
          text = spell(s, keySafe);
          // A white-key pitch outside the key (B in F major) reads "B", not the odd respelling "Cb".
          if (!BLACK_PCS.has(pc(s)) && text.length > 1 && degreeOf(s, keySafe) === null) text = WHITE_NAMES[pc(s)];
        }
        else if (labels === 'degrees') {
          // An explicit key labels by that key's own notes (major or natural minor); otherwise the major pattern from the root.
          if (keyGiven) { const d = degreeOf(n, keySafe); text = d === null ? '' : String(d); }
          else { const i = MAJOR_OFFSETS.indexOf(off); text = i < 0 ? '' : String(i + 1); }
        }
        else if (labels === 'intervals') {
          // Measured up from the lowest root key shown: the root an octave up is P8, not unison.
          const ref = root === null ? null : notes.find((x) => pc(x) === root) ?? null;
          const diff = ref === null ? off : n - ref;
          text = diff > 0 && diff % 12 === 0 ? `P${7 * (diff / 12) + 1}` : SHORT_INTERVALS[off];
        }
        if (text) {
          const lab = doc.createElement('span');
          lab.className = 'key-label';
          lab.textContent = text;
          k.appendChild(lab);
        }
        if (interactive) {
          k.addEventListener('pointerdown', (e) => { e.preventDefault(); press(n, true); });
        }
        board.appendChild(k);
        if (!black) w++;
      }

      // Interval arc between the lowest and highest of exactly two held notes.
      const held = [...active].filter((n) => xOf.has(n)).sort((a, b) => a - b);
      if (held.length === 2 && held[1] - held[0] <= 24) {
        const [lo, hi] = held;
        const semis = hi - lo;
        const x1 = xOf.get(lo)!;
        const x2 = xOf.get(hi)!;
        const svg = doc.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'interval-arc');
        svg.setAttribute('viewBox', '0 0 100 34');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('style', 'position:absolute;left:0;top:0;width:100%;height:34px;overflow:visible;pointer-events:none;z-index:3;');
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', `M ${x1} 34 C ${x1} 8, ${x2} 8, ${x2} 34`);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', PRESSED);
        path.setAttribute('stroke-width', '1.5');
        path.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.appendChild(path);
        wrap.appendChild(svg);
        const tag = doc.createElement('div');
        tag.className = 'interval-name';
        tag.dataset.semitones = String(semis);
        tag.textContent = intervalName(semis);
        tag.style.cssText =
          `position:absolute;top:0;left:${(x1 + x2) / 2}%;transform:translateX(-50%);` +
          `font-size:12px;font-weight:700;color:${PRESSED};background:${ctx.theme.panel};padding:0 6px;border-radius:3px;white-space:nowrap;`;
        wrap.appendChild(tag);
      }
    }

    const unsub = ctx.lab.subscribe(render);
    render();
    return {
      update(next) { props = next; render(); },
      destroy() {
        unsub();
        releaseAll();
        el.replaceChildren();
      },
    };
  },
};

export default keyboard;
