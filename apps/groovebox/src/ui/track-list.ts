// Left track list: letter, instrument, mute/solo state and a 16-step mini preview of the shown bar.
import { NUM_TRACKS, STEPS_PER_BAR, type StepEvent } from '../model';
import { TRACK_LETTERS } from '../session/session';
import { el } from './dom';
import type { ScreenModel } from './screen-types';

/** Which of the 16 steps of `bar` hold at least one event. */
export function barSteps(lane: readonly StepEvent[] | undefined, bar: number): boolean[] {
  const on = new Array<boolean>(STEPS_PER_BAR).fill(false);
  const start = bar * STEPS_PER_BAR;
  for (const e of lane ?? []) {
    const i = e.step - start;
    if (i >= 0 && i < STEPS_PER_BAR) on[i] = true;
  }
  return on;
}

export function renderTrackList(m: ScreenModel, shownBar: number): HTMLElement {
  const s = m.session;
  const pattern = s.project.patterns[s.project.current];
  const list = el('div', 'tracks');
  for (let t = 0; t < NUM_TRACKS; t++) {
    const track = s.project.tracks[t];
    const lane = pattern?.lanes[t] ?? [];
    let cls = 'trk';
    if (t === s.selectedTrack) cls += ' sel';
    if (lane.length === 0) cls += ' empty';
    if (track?.mute) cls += ' muted';
    if (track?.solo) cls += ' solo';
    const row = el('div', cls, undefined, { 'data-track': String(t) });
    row.append(el('b', '', TRACK_LETTERS[t]), el('span', 'nm', track?.instrument.id ?? ''));
    const mini = el('div', 'mini');
    for (const on of barSteps(lane, shownBar)) mini.append(el('i', on ? 'on' : ''));
    row.append(mini);
    if (track?.mute) row.append(el('span', 'dim', 'M'));
    list.append(row);
  }
  return list;
}
