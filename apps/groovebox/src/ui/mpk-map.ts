// MPK map: a drawing of the AKAI MPK Mini Plus that labels every control for the current
// view and lights up whatever is being pressed. Replaces the knob/pad strip while shown.
// Physical arrangement follows the setup prompts: pads bottom row 1–4, top row 5–8;
// knobs top row 1–4, bottom row 5–8; 37 keys (C to C, three octaves).
import { LOCKED_LABEL } from '../control-map/control-map';
import { noteName } from '../theory/theory';
import type { ControlName } from '../types';
import type { ActivitySnapshot, LastInput } from './mpk-activity';
import { el } from './dom';
import type { ScreenHandlers, ScreenModel } from './screen-types';

export const HIT_MS = 400;
export const KEY_COUNT = 37;
const DEFAULT_BASE = 48; // C3
const TRANSPORT: { c: ControlName; glyph: string }[] = [
  { c: 'rew', glyph: '◀◀' },
  { c: 'ff', glyph: '▶▶' },
  { c: 'stop', glyph: '■' },
  { c: 'play', glyph: '▶' },
  { c: 'rec', glyph: '●' },
];
const BLACK = new Set([1, 3, 6, 8, 10]);
const TRACKS = 'ABCDEFGH';

export type MpkMapModel = {
  visible: boolean;
  activity: ActivitySnapshot;
  /** Label for each transport control in the current view. */
  transport: Partial<Record<ControlName, string>>;
  now: number;
};

const padIndex = (bank: 'a' | 'b', n: number) => (bank === 'b' ? 8 : 0) + n - 1;
const shownLabel = (l: string | undefined) => (!l ? '—' : l === LOCKED_LABEL ? 'locked' : l);

function rawText(m: { type: string; channel: number; number: number }): string {
  const ch = `ch ${m.channel + 1}`;
  if (m.type === 'note') return `note ${m.number} (${ch})`;
  if (m.type === 'cc') return `CC ${m.number} (${ch})`;
  if (m.type === 'pitchbend') return `pitch bend (${ch})`;
  return `program ${m.number} (${ch})`;
}

/** One line describing the most recent input and what it did in this view. */
export function describeLast(last: LastInput | null, m: ScreenModel): string {
  if (!last) return 'Press anything on the MPK: it lights up here with what it does.';
  const s = m.session;
  switch (last.kind) {
    case 'unmapped':
      return `Unmapped: ${rawText(last.raw)} is not in your MPK profile. Re-run setup from MAP to fix it.`;
    case 'note': {
      const track = TRACKS[s.selectedTrack];
      const inst = s.project.tracks[s.selectedTrack]?.instrument.id ?? '';
      return `Key ${noteName(last.note)} → plays track ${track} (${inst})`;
    }
    case 'bend':
      return `Pitch wheel ${last.value >= 0 ? '+' : ''}${last.value.toFixed(2)}`;
    case 'mod':
      return `Mod wheel ${Math.round(last.value * 100)}%`;
    case 'control': {
      const c = last.control;
      const pad = /^pad\.([ab])(\d)$/.exec(c);
      if (pad) {
        const bank = pad[1] as 'a' | 'b';
        const n = Number(pad[2]);
        return `Pad ${n} · Bank ${bank.toUpperCase()} → ${shownLabel(m.pads.labels[padIndex(bank, n)])}`;
      }
      const knob = /^knob\.(\d)$/.exec(c);
      if (knob) return `Knob ${knob[1]} → ${shownLabel(m.knobs.labels[Number(knob[1]) - 1])}`;
      const t = TRANSPORT.find((x) => x.c === c);
      return `${t?.glyph ?? ''} ${c.toUpperCase()} → ${shownLabel(m.mpk?.transport[c])}`;
    }
  }
}

export type MpkMap = { root: HTMLElement; update(m: ScreenModel, hl: Set<string>): void };

export function createMpkMap(h: ScreenHandlers): MpkMap {
  let interactive = false;
  let shownBank: 'a' | 'b' = 'a';
  let base = DEFAULT_BASE;
  const root = el('div', 'mpk-map', undefined, { 'aria-label': 'MPK Mini Plus map' });

  const head = el('div', 'mpk-head');
  const title = el('span', 'mpk-title', 'MPK MINI PLUS');
  const bankChip = el('span', 'chip mpk-bank');
  const last = el('span', 'mpk-last', undefined, { 'aria-live': 'polite' });
  head.append(title, bankChip, last);

  // left: transport + wheels
  const left = el('div', 'mpk-left');
  const transportBox = el('div', 'mpk-transport');
  const transport = TRANSPORT.map(({ c, glyph }) => {
    const b = el('div', 'mpk-btn', undefined, { 'data-control': c });
    b.append(el('span', 'mpk-glyph', glyph), el('span', 'mpk-lbl'));
    transportBox.append(b);
    return b;
  });
  const wheels = el('div', 'mpk-wheels');
  const mkWheel = (name: string) => {
    const w = el('div', 'mpk-wheel', undefined, { 'data-wheel': name });
    const track = el('div', 'mpk-wheel-track');
    const thumb = el('div', 'mpk-wheel-thumb');
    track.append(thumb);
    w.append(track, el('span', 'mpk-lbl', name === 'bend' ? 'PITCH' : 'MOD'));
    wheels.append(w);
    return { w, thumb };
  };
  const bend = mkWheel('bend');
  const mod = mkWheel('mod');
  left.append(transportBox, wheels);

  // pads: top row 5–8, bottom row 1–4
  const padsBox = el('div', 'mpk-pads');
  const padOrder = [5, 6, 7, 8, 1, 2, 3, 4];
  const pads = padOrder.map((n) => {
    const p = el('div', 'mpk-pad', undefined, { 'data-pad': String(n) });
    p.append(el('span', 'mpk-n', `PAD ${n}`), el('span', 'mpk-lbl'), el('span', 'mpk-alt'));
    let down = false;
    p.addEventListener('pointerdown', () => {
      if (!interactive || p.classList.contains('locked')) return;
      down = true;
      h.padDown?.(`pad.${shownBank}${n}` as never);
    });
    const up = () => {
      if (!down) return;
      down = false;
      h.padUp?.(`pad.${shownBank}${n}` as never);
    };
    p.addEventListener('pointerup', up);
    p.addEventListener('pointerleave', up);
    padsBox.append(p);
    return { p, n };
  });

  // knobs: top row 1–4, bottom row 5–8
  const knobsBox = el('div', 'mpk-knobs');
  const knobValues = new Array<number>(8).fill(0);
  const knobs = Array.from({ length: 8 }, (_, i) => {
    const k = el('div', 'mpk-knob', undefined, { 'data-knob': String(i + 1) });
    k.append(el('div', 'cap'), el('span', 'mpk-lbl'), el('span', 'mpk-n', `K${i + 1}`));
    k.addEventListener('wheel', (e) => {
      if (!interactive || k.classList.contains('locked')) return;
      e.preventDefault();
      knobValues[i] = Math.min(1, Math.max(0, knobValues[i] + (e.deltaY < 0 ? 1 : -1) / 32));
      h.knob?.(i + 1, knobValues[i]);
    });
    knobsBox.append(k);
    return k;
  });

  const top = el('div', 'mpk-top');
  top.append(left, padsBox, knobsBox);

  // keys
  const keysBox = el('div', 'mpk-keys');
  const keys = Array.from({ length: KEY_COUNT }, (_, i) => {
    const k = el('div', 'mpk-key');
    keysBox.append(k);
    return k;
  });

  root.append(head, top, keysBox);

  const hit = (a: ActivitySnapshot, id: string, now: number) => now - (a.touchedAt[id] ?? -Infinity) < HIT_MS;

  return {
    root,
    update(m, hl) {
      const mm = m.mpk;
      root.hidden = !mm?.visible;
      if (!mm?.visible) return;
      const a = mm.activity;
      const now = mm.now;
      interactive = m.source === 'screen';
      // The MPK never reports its bank button, so until a pad is heard guess the bank that matters:
      // in a lesson that is bank B (quiz answers, back / next).
      const padHeard = Object.keys(a.touchedAt).some((k) => k.startsWith('pad.'));
      const bank: 'a' | 'b' = padHeard ? a.bank : m.lesson ? 'b' : 'a';
      shownBank = bank;
      root.classList.toggle('interactive', interactive);

      bankChip.textContent = `BANK ${bank.toUpperCase()}`;
      bankChip.title = 'Pad bank of the last pad you hit. The MPK does not report the bank button itself.';
      last.textContent = describeLast(a.last, m);
      last.classList.toggle('warn', a.last?.kind === 'unmapped');

      transport.forEach((b, i) => {
        const c = TRANSPORT[i].c;
        b.querySelector('.mpk-lbl')!.textContent = shownLabel(mm.transport[c]);
        b.classList.toggle('down', a.pressed.has(c));
        b.classList.toggle('hit', hit(a, c, now));
        b.classList.toggle('hl', hl.has(`transport.${c}`));
      });
      bend.thumb.style.setProperty('--pos', String(0.5 - a.bend / 2));
      mod.thumb.style.setProperty('--pos', String(1 - a.mod));
      bend.w.classList.toggle('hit', hit(a, 'bend', now));
      mod.w.classList.toggle('hit', hit(a, 'mod', now));

      const other: 'a' | 'b' = bank === 'a' ? 'b' : 'a';
      for (const { p, n } of pads) {
        const c = `pad.${bank}${n}` as ControlName;
        const label = m.pads.labels[padIndex(bank, n)];
        p.querySelector('.mpk-lbl')!.textContent = shownLabel(label);
        p.querySelector('.mpk-alt')!.textContent = `${other.toUpperCase()}: ${shownLabel(m.pads.labels[padIndex(other, n)])}`;
        p.classList.toggle('locked', label === LOCKED_LABEL);
        p.classList.toggle('down', a.pressed.has(c));
        p.classList.toggle('hit', hit(a, c, now));
        p.classList.toggle('hl', hl.has(`pad.a${n}`) || hl.has(`pad.b${n}`));
      }

      knobs.forEach((k, i) => {
        const c = `knob.${i + 1}`;
        const label = m.knobs.labels[i];
        const v = a.knobs[i] ?? m.knobs.values?.[i] ?? null;
        if (typeof v === 'number') knobValues[i] = v;
        k.style.setProperty('--a', `${Math.round(-135 + knobValues[i] * 270)}deg`);
        k.querySelector('.mpk-lbl')!.textContent = shownLabel(label);
        k.classList.toggle('locked', label === LOCKED_LABEL);
        k.classList.toggle('hit', hit(a, c, now));
        k.classList.toggle('hl', hl.has(c));
      });

      // keep the 37-key window over whatever is being played
      for (const n of a.notes) {
        if (n < base || n >= base + KEY_COUNT) base = Math.floor(n / 12) * 12; // C of that octave
      }
      keys.forEach((k, i) => {
        const note = base + i;
        k.className = BLACK.has(note % 12) ? 'mpk-key black' : 'mpk-key';
        k.textContent = note % 12 === 0 ? noteName(note) : '';
        k.classList.toggle('down', a.notes.has(note));
        k.classList.toggle('hit', hit(a, `note.${note}`, now));
        k.classList.toggle('hl', hl.has('keys') || hl.has(`key.${note}`));
      });
    },
  };
}
