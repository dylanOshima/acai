// Bottom strips: step row of the shown bar, knob strip and pad strip.
// Elements are built once and updated in place so drags and focus survive re-renders.
// On-screen interaction is live only while the input source is SCREEN.
import { PAD_CONTROLS, STEPS_PER_BAR, type PadControl } from '../model';
import { LOCKED_LABEL } from '../control-map/control-map';
import { el } from './dom';
import type { ScreenHandlers, ScreenModel } from './screen-types';

const KNOB_STEP = 1 / 64;
const DRAG_PX = 150; // pixels for a full 0..1 sweep
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export type Strips = {
  root: HTMLElement;
  update(m: ScreenModel, shownBar: number, hl: Set<string>): void;
};

export function createStrips(h: ScreenHandlers): Strips {
  let interactive = false;
  const root = el('div', 'bottom');

  // ---- step row ----
  const seq = el('div', 'seq');
  const seqHead = el('div', 'seq-h');
  const stepsBox = el('div', 'steps');
  const steps = Array.from({ length: STEPS_PER_BAR }, (_, i) => {
    const s = el('div', i % 4 === 0 ? 'st beat' : 'st', undefined, { 'data-step': String(i) });
    s.addEventListener('click', () => { if (interactive) h.step?.(i); });
    stepsBox.append(s);
    return s;
  });
  seq.append(seqHead, stepsBox);

  // ---- knobs ----
  const knobsBox = el('div', 'knobs');
  const knobValues = new Array<number>(8).fill(0);
  const knobLocked = new Array<boolean>(8).fill(false);
  const knobs = Array.from({ length: 8 }, (_, i) => {
    const n = i + 1;
    const k = el('div', 'kn', undefined, { 'data-knob': String(n) });
    k.append(el('div', 'cap'), el('div', 'kl'), el('div', 'kn-n', `K${n}`), el('div', 'nl', 'not learned yet'));
    const set = (v: number) => {
      if (!interactive || knobLocked[i]) return;
      knobValues[i] = clamp01(v);
      paintKnob(i);
      h.knob?.(n, knobValues[i]);
    };
    k.addEventListener('keydown', (e) => {
      const big = e.shiftKey ? 8 : 1;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') set(knobValues[i] + KNOB_STEP * big);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') set(knobValues[i] - KNOB_STEP * big);
      else if (e.key === 'Home') set(0);
      else if (e.key === 'End') set(1);
      else return;
      e.preventDefault();
    });
    k.addEventListener('wheel', (e) => {
      if (!interactive || knobLocked[i]) return;
      e.preventDefault();
      set(knobValues[i] + (e.deltaY < 0 ? KNOB_STEP : -KNOB_STEP) * 2);
    });
    let drag: { y: number; v: number } | null = null;
    k.addEventListener('pointerdown', (e) => {
      if (!interactive || knobLocked[i]) return;
      drag = { y: e.clientY, v: knobValues[i] };
      try { k.setPointerCapture?.(e.pointerId); } catch { /* jsdom / synthetic events */ }
      k.focus();
    });
    k.addEventListener('pointermove', (e) => { if (drag) set(drag.v + (drag.y - e.clientY) / DRAG_PX); });
    const end = () => { drag = null; };
    k.addEventListener('pointerup', end);
    k.addEventListener('pointercancel', end);
    knobsBox.append(k);
    return k;
  });
  const paintKnob = (i: number) => {
    knobs[i].style.setProperty('--a', `${Math.round(-135 + knobValues[i] * 270)}deg`);
    knobs[i].setAttribute('aria-valuenow', String(Math.round(knobValues[i] * 100)));
  };

  // ---- pads ----
  const padsBox = el('div', 'pads');
  const padLocked = new Array<boolean>(16).fill(false);
  const pads = PAD_CONTROLS.map((c: PadControl, i) => {
    const p = el('div', 'pd', undefined, { 'data-pad': c });
    p.append(el('span', 'pl'), el('span', 'pd-n', c.slice(4).toUpperCase()), el('span', 'nl', 'not learned yet'));
    let down = false;
    p.addEventListener('pointerdown', () => {
      if (!interactive || padLocked[i]) return;
      down = true;
      h.padDown?.(c);
    });
    const up = () => {
      if (!down) return;
      down = false;
      h.padUp?.(c);
    };
    p.addEventListener('pointerup', up);
    p.addEventListener('pointerleave', up);
    padsBox.append(p);
    return p;
  });

  const ctl = el('div', 'ctl');
  ctl.append(knobsBox, padsBox);
  root.append(seq, ctl);

  return {
    root,
    update(m, shownBar, hl) {
      interactive = m.source === 'screen';
      const s = m.session;
      const pattern = s.project.patterns[s.project.current];
      const bars = pattern?.bars ?? 1;
      const explore = s.exploreAll;

      // step row
      const lane = pattern?.lanes[s.selectedTrack] ?? [];
      const start = shownBar * STEPS_PER_BAR;
      const on = new Set(lane.filter((e) => e.step >= start && e.step < start + STEPS_PER_BAR).map((e) => e.step - start));
      const ph = m.playhead && Math.floor(m.playhead.step / STEPS_PER_BAR) % bars === shownBar ? m.playhead.step % STEPS_PER_BAR : -1;
      seqHead.textContent = `TRACK ${'ABCDEFGH'[s.selectedTrack]} · BAR ${shownBar + 1}/${bars}`;
      steps.forEach((st, i) => {
        st.classList.toggle('on', on.has(i));
        st.classList.toggle('ph', i === ph);
        st.classList.toggle('held', s.heldStep === start + i);
        st.classList.toggle('clickable', interactive);
      });

      // knobs
      knobs.forEach((k, i) => {
        const label = m.knobs.labels[i] ?? '';
        const locked = label === LOCKED_LABEL;
        knobLocked[i] = locked;
        const v = m.knobs.values?.[i];
        if (typeof v === 'number') knobValues[i] = clamp01(v);
        paintKnob(i);
        k.querySelector('.kl')!.textContent = label;
        k.classList.toggle('locked', locked);
        k.classList.toggle('empty', label === '');
        k.classList.toggle('hl', hl.has(`knob.${i + 1}`));
        k.classList.toggle('not-learned', explore && !!m.knobs.notLearned?.[i]);
        if (interactive) {
          k.tabIndex = 0;
          k.setAttribute('role', 'slider');
          k.setAttribute('aria-label', label || `K${i + 1}`);
          k.setAttribute('aria-valuemin', '0');
          k.setAttribute('aria-valuemax', '100');
          k.toggleAttribute('aria-disabled', locked);
        } else {
          k.removeAttribute('tabindex');
          k.removeAttribute('role');
          k.removeAttribute('aria-disabled');
        }
      });

      // pads
      pads.forEach((p, i) => {
        const label = m.pads.labels[i] ?? '';
        const locked = label === LOCKED_LABEL;
        padLocked[i] = locked;
        p.querySelector('.pl')!.textContent = label;
        p.classList.toggle('locked', locked);
        p.classList.toggle('hl', hl.has(PAD_CONTROLS[i]));
        p.classList.toggle('not-learned', explore && !!m.pads.notLearned?.[i]);
        p.classList.toggle('clickable', interactive && !locked);
      });
    },
  };
}
