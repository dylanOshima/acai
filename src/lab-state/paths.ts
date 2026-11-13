// Target-path resolution shared by widgets, modifiers and conditions.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §4 "Target paths". Pure.

import type { Action, StepEvent } from '../model';
import { TRACK_LETTERS, type SessionState } from '../session/session';

/** Non-session live state a path can read. */
export type LiveState = {
  activeNotes: number[];
  bar: number;
  step: number;
  /** lesson answers keyed by step id */
  answers: Record<string, number>;
};

export type PathValue = number | string | number[] | StepEvent[];

const ID = /^[A-Za-z0-9_-]+$/;
const letter = (s: string | undefined) => TRACK_LETTERS.indexOf(s ?? '');
const num = (b: boolean) => (b ? 1 : 0);

/** Resolve a target path to its current value, or undefined if malformed / unavailable. */
export function resolve(path: string, state: SessionState, live: LiveState): PathValue | undefined {
  const p = path.split('.');
  const trackValue = (i: number, rest: string[]): PathValue | undefined => {
    const t = state.project.tracks[i];
    if (!t) return undefined;
    if (rest[0] === 'param' && rest.length === 2 && ID.test(rest[1])) return t.instrument.params[rest[1]];
    if (rest.length !== 1) return undefined;
    switch (rest[0]) {
      case 'volume': return t.volume;
      case 'mute': return num(t.mute);
      case 'instrument': return t.instrument.id;
      default: return undefined;
    }
  };
  switch (p[0]) {
    case 'track': {
      const i = letter(p[1]);
      return i < 0 ? undefined : trackValue(i, p.slice(2));
    }
    case 'selected':
      if (p[1] === 'track' && p.length === 2) return state.selectedTrack;
      return trackValue(state.selectedTrack, p.slice(1));
    case 'transport':
      if (p.length !== 2) return undefined;
      switch (p[1]) {
        case 'tempo': return state.project.tempo;
        case 'playing': return num(state.playing);
        case 'bar': return live.bar;
        case 'step': return live.step;
        default: return undefined;
      }
    case 'pattern': {
      const pat = state.project.patterns[state.project.current];
      if (p[1] === 'bars' && p.length === 2) return pat.bars;
      if (p[1] === 'lane' && p.length === 3) {
        const i = letter(p[2]);
        return i < 0 ? undefined : pat.lanes[i];
      }
      return undefined;
    }
    case 'notes':
      return p[1] === 'active' && p.length === 2 ? live.activeNotes : undefined;
    case 'lesson':
      return p[1] === 'answer' && p.length === 3 && ID.test(p[2]) ? live.answers[p[2]] : undefined;
    default:
      return undefined;
  }
}

/** The v2 setTarget action for a writable path; undefined for read-only or malformed paths. */
export function toAction(path: string, value: number): Action | undefined {
  const p = path.split('.');
  const ok = (() => {
    switch (p[0]) {
      case 'track':
        if (letter(p[1]) < 0) return false;
        if (p[2] === 'param') return p.length === 4 && ID.test(p[3]);
        return p.length === 3 && (p[2] === 'volume' || p[2] === 'mute');
      case 'selected':
        if (p[1] === 'param') return p.length === 3 && ID.test(p[2]);
        return p.length === 2 && p[1] === 'track';
      case 'transport':
        return p.length === 2 && (p[1] === 'tempo' || p[1] === 'playing');
      case 'pattern':
        return p.length === 2 && p[1] === 'bars';
      default:
        return false;
    }
  })();
  return ok ? { type: 'setTarget', path, value } : undefined;
}
