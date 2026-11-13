import { NUM_SCENES, NUM_TRACKS } from '../types';
import type { SessionState } from '../session/session';

export type CellRef = { track: number; scene: number };

/** Non-session facts the screen shows. Display only. */
export type RenderStatus = {
  deviceConnected: boolean;
  failedPlugins: string[];
  warnings: string[];
  /** false until the user clicks to start audio: shows the overlay */
  started: boolean;
  recording: CellRef | null;
  overdubbing: CellRef | null;
  /** labels of bindable actions (Map mode) and the highlighted index */
  mapActions: string[];
  mapIndex: number;
};

function el(tag: string, cls: string, text?: string, attrs: Record<string, string> = {}): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

const same = (r: CellRef | null, t: number, s: number) => !!r && r.track === t && r.scene === s;

export function render(root: HTMLElement, state: SessionState, knobLabels: string[], status: RenderStatus): void {
  const frag = document.createDocumentFragment();

  if (!status.deviceConnected) frag.append(el('div', 'banner disconnected', 'MIDI device disconnected'));
  if (status.failedPlugins.length) {
    frag.append(el('div', 'banner plugins', `Plugins failed to load: ${status.failedPlugins.join(', ')}`));
  }
  for (const w of status.warnings) frag.append(el('div', 'banner warning', w));

  const bar = el('div', 'status-bar');
  bar.append(el('span', 'mode', `Mode: ${state.mode}`), el('span', 'tempo', `${Math.round(state.project.tempo)} BPM`));
  frag.append(bar);

  const grid = el('div', 'grid');
  grid.append(el('div', 'corner'));
  for (let t = 0; t < NUM_TRACKS; t++) {
    const sel = t === state.selectedTrack ? ' selected' : '';
    grid.append(el('div', `track-head${sel}`, String(t + 1), { 'data-track': String(t) }));
  }
  for (let s = 0; s < NUM_SCENES; s++) {
    const cur = s === state.currentScene ? ' current' : '';
    grid.append(el('div', `scene-head${cur}`, String(s + 1), { 'data-scene': String(s) }));
    for (let t = 0; t < NUM_TRACKS; t++) {
      let st = 'empty';
      if (same(status.recording, t, s)) st = 'recording';
      else if (same(status.overdubbing, t, s)) st = 'overdubbing';
      else if (state.project.tracks[t].clips[s]) st = state.clipPlay[t] === s ? 'playing' : 'stopped';
      let cls = `cell ${st}`;
      if (t === state.selectedTrack) cls += ' selected';
      if (s === state.currentScene) cls += ' current';
      grid.append(el('div', cls, '', { 'data-track': String(t), 'data-scene': String(s) }));
    }
  }
  frag.append(grid);

  const knobs = el('div', 'knobs');
  knobLabels.forEach((l, i) => knobs.append(el('div', 'knob-label', l, { 'data-knob': String(i + 1) })));
  frag.append(knobs);

  if (state.mode === 'map' && status.mapActions.length) {
    const list = el('ul', 'map-actions');
    status.mapActions.forEach((a, i) => list.append(el('li', `map-action${i === status.mapIndex ? ' selected' : ''}`, a)));
    frag.append(list);
  }

  if (!status.started) frag.append(el('div', 'start-overlay', 'Click to start'));

  root.replaceChildren(frag);
}
