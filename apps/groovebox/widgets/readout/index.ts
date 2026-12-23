// Readout widget: live numbers for a frequency (Hz, note name, cents, MIDI number, period).
import type { WidgetModule } from '../../src/widgets/registry';
import { centsOff, ftom, noteName, periodMs } from '../../src/theory/theory';

const FIELDS = ['hz', 'note', 'cents', 'midi', 'period'] as const;
type Field = (typeof FIELDS)[number];

const LABELS: Record<Field, string> = {
  hz: 'Hz',
  note: 'Note',
  cents: 'Cents',
  midi: 'MIDI',
  period: 'Period',
};

/** Concept (lessons/concepts.json) each field's label names. */
const CONCEPTS: Record<Field, string> = {
  hz: 'hertz',
  note: 'note-name',
  cents: 'cent',
  midi: 'midi-number',
  period: 'period',
};

const PLACEHOLDER = '—';

const visibleFields = (props: Record<string, unknown>): Field[] => {
  const requested = Array.isArray(props.fields) ? (props.fields as unknown[]) : [...FIELDS];
  return requested.filter((f): f is Field => (FIELDS as readonly string[]).includes(f as string));
};

/** Formats one field for a positive, finite frequency; placeholder otherwise. */
function formatField(field: Field, hz: number): string {
  if (!(Number.isFinite(hz) && hz > 0)) return PLACEHOLDER;
  switch (field) {
    case 'hz':
      return `${Math.round(hz * 100) / 100} Hz`;
    case 'note':
      return noteName(Math.round(ftom(hz)));
    case 'cents':
      // `+ 0` turns -0 into 0 so a perfectly in-tune pitch never reads "-0 ¢".
      return `${Math.round(centsOff(hz)) + 0} ¢`;
    case 'midi':
      return String(Math.round(ftom(hz)));
    case 'period':
      return `${periodMs(hz).toFixed(2)} ms`;
  }
}

const readout: WidgetModule = {
  type: 'readout',
  name: 'Readout',
  props: {
    frequencyHz: { kind: 'number', default: 440, bindable: true },
    // Which fields to show, in display order. Declared as an enum list: PropSchema has no array kind.
    fields: { kind: 'enum', values: [...FIELDS], default: [...FIELDS] },
    // Optional heading that says what the number is (e.g. "Cutoff"). Plain text.
    title: { kind: 'string' },
  },
  displays: (w) => (w.bind?.frequencyHz ? [w.bind.frequencyHz] : []),
  concepts: (props) => [...new Set(visibleFields(props).map((f) => CONCEPTS[f]))],
  mount(el, ctx) {
    const doc = el.ownerDocument;
    el.style.fontFamily = ctx.theme.fontMono;
    el.style.color = ctx.theme.txt;

    const render = (props: Record<string, unknown>): void => {
      const idle = props.frequencyHz === null;
      const hz = idle ? NaN : Number(props.frequencyHz);
      const fields = visibleFields(props);
      el.replaceChildren();
      if (typeof props.title === 'string' && props.title) {
        const title = doc.createElement('div');
        title.className = 'readout-title';
        title.style.color = ctx.theme.dim;
        title.textContent = props.title;
        el.appendChild(title);
      }
      for (const field of fields) {
        const row = doc.createElement('div');
        row.className = 'readout-field';
        row.dataset.field = field;
        const label = doc.createElement('span');
        label.className = 'readout-label';
        label.style.color = ctx.theme.dim;
        label.textContent = LABELS[field];
        const value = doc.createElement('span');
        value.className = 'readout-value';
        value.textContent = idle ? (field === fields[0] ? 'play a key' : PLACEHOLDER) : formatField(field, hz);
        row.append(label, ' ', value);
        el.appendChild(row);
      }
    };

    let current: Record<string, unknown> = { ...ctx.props };
    render(current);
    return {
      update(next) {
        current = { ...current, ...next };
        render(current);
      },
      destroy() {
        el.replaceChildren();
      },
    };
  },
};

export default readout;
