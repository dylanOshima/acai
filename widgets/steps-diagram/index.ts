// Steps diagram: the W/H step pattern of a scale, with the spelled notes under each step.
import type { WidgetModule } from '../../src/widgets/registry';
import { SCALE_IDS, parseNoteName, scaleIntervals, scaleSteps, spell, type ScaleId, type Step } from '../../src/theory/theory';

const DEFAULT_SCALE: ScaleId = 'major';

/** Scale id, or the major scale when the prop is not a known scale. */
const scaleOf = (props: Record<string, unknown>): ScaleId =>
  (SCALE_IDS as string[]).includes(props.scale as string) ? (props.scale as ScaleId) : DEFAULT_SCALE;

/** Root pitch class, or C when the prop is not a valid note name. */
const rootPcOf = (props: Record<string, unknown>): number => {
  try {
    return parseNoteName(String(props.root ?? 'C')).pc;
  } catch {
    return 0;
  }
};

/**
 * Notes of the scale from its root, one per step plus the octave repeat (C D E F G A B C),
 * spelled with the key's signature.
 */
export function stepNotes(props: Record<string, unknown>): string[] {
  const rootPc = rootPcOf(props);
  const key = typeof props.key === 'string' && props.key.trim() ? props.key : 'C major';
  const pcs = [...scaleIntervals(scaleOf(props)), 12].map((i) => (rootPc + i) % 12);
  return pcs.map((p) => spell(60 + p, key));
}

const patternOf = (props: Record<string, unknown>): Step[] => scaleSteps(scaleOf(props));

const steps: WidgetModule = {
  type: 'steps-diagram',
  name: 'Steps diagram',
  props: {
    scale: { kind: 'enum', values: [...SCALE_IDS], default: DEFAULT_SCALE },
    root: { kind: 'string', default: 'C' },
    key: { kind: 'string', default: 'C major' },
  },
  concepts: (props) => {
    const out: string[] = [];
    const used = new Set(patternOf(props));
    if (used.has('W')) out.push('whole-step');
    if (used.has('H')) out.push('half-step');
    return out;
  },
  mount(el, ctx) {
    const doc = el.ownerDocument;
    el.style.fontFamily = ctx.theme.fontMono;
    el.style.color = ctx.theme.txt;

    const render = (props: Record<string, unknown>): void => {
      const pattern = patternOf(props);
      const names = stepNotes(props);
      el.replaceChildren();
      const row = doc.createElement('div');
      row.className = 'steps-diagram-row';
      row.style.display = 'flex';
      row.style.gap = '0.5em';
      row.style.flexWrap = 'wrap';
      names.forEach((name, k) => {
        const col = doc.createElement('div');
        col.className = 'steps-diagram-col';
        col.style.display = 'flex';
        col.style.flexDirection = 'column';
        col.style.alignItems = 'center';
        const step = doc.createElement('span');
        step.className = 'steps-diagram-step';
        step.style.color = ctx.theme.teal;
        if (k < pattern.length) {
          step.dataset.step = pattern[k];
          step.textContent = pattern[k];
        }
        const note = doc.createElement('span');
        note.className = 'steps-diagram-note';
        note.dataset.note = name;
        note.style.color = ctx.theme.dim;
        note.textContent = name;
        col.append(step, note);
        row.appendChild(col);
      });
      el.appendChild(row);
    };

    render(ctx.props);
    return {
      update: render,
      destroy() {
        el.replaceChildren();
      },
    };
  },
};

export default steps;
