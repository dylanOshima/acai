// Metronome widget: a beat lamp that flashes on each beat of the transport (accent on beat 1), and the tempo in BPM.
import type { WidgetModule } from '../../src/widgets/registry';

/** Steps per beat on the 16-step grid (4 beats in a bar). */
const STEPS_PER_BEAT = 4;

/** Whether a transport step (0–15 within the bar) falls on a beat. */
const isBeat = (step: unknown): boolean =>
  typeof step === 'number' && Number.isInteger(step) && step >= 0 && step % STEPS_PER_BEAT === 0;

const metronome: WidgetModule = {
  type: 'metronome',
  name: 'Metronome',
  props: {
    tempo: { kind: 'number', default: 120, bindable: true },
    // Transport step within the bar (0–15), bound to transport.step.
    step: { kind: 'number', default: null, bindable: true },
    // 1 while the transport plays, 0 when stopped, bound to transport.playing.
    playing: { kind: 'number', default: 1, bindable: true },
  },
  concepts: () => ['bpm', 'beat'],
  mount(el, ctx) {
    const doc = el.ownerDocument;
    el.style.fontFamily = ctx.theme.fontMono;
    el.style.color = ctx.theme.txt;

    const row = doc.createElement('div');
    row.className = 'metronome-row';
    // Fill the tile: a big lamp and tempo, centred, so the beat reads from across the room.
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.justifyContent = 'center';
    row.style.gap = '0.6em';
    row.style.fontSize = '2.4em';
    el.style.display = 'flex';
    el.style.alignItems = 'center';
    el.style.justifyContent = 'center';

    const lamp = doc.createElement('span');
    lamp.className = 'metronome-lamp';
    lamp.setAttribute('aria-label', 'beat');
    lamp.style.display = 'inline-block';
    lamp.style.width = '1.4em';
    lamp.style.height = '1.4em';
    lamp.style.borderRadius = '50%';
    lamp.style.border = `3px solid ${ctx.theme.line}`;
    lamp.style.background = ctx.theme.chip;

    const bpm = doc.createElement('span');
    bpm.className = 'metronome-bpm';

    row.append(lamp, bpm);
    el.appendChild(row);

    const render = (props: Record<string, unknown>): void => {
      const playing = Number(props.playing) !== 0;
      const lit = playing && isBeat(props.step);
      const accent = lit && props.step === 0;
      lamp.classList.toggle('on', lit);
      lamp.classList.toggle('accent', accent);
      lamp.style.background = lit ? (accent ? ctx.theme.teal : ctx.theme.teal2) : ctx.theme.chip;

      const tempo = Number(props.tempo);
      bpm.textContent = Number.isFinite(tempo) && tempo > 0 ? `${Math.round(tempo)} BPM` : '— BPM';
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

export default metronome;
