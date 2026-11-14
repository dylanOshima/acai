// Target-path resolution shared by widgets, modifiers and conditions.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §4 "Target paths". Pure.

import type { Action, StepEvent } from '../model';
import { ftom, mtof } from '../theory/theory';
import { TRACK_LETTERS, type SessionState } from '../session/session';

/** Non-session live state a path can read. */
export type LiveState = {
  activeNotes: number[];
  bar: number;
  step: number;
  /** lesson answers keyed by step id */
  answers: Record<string, number>;
  /** lesson-local values (e.g. the circle widget's selected key), keyed by name */
  vars?: Record<string, number | string>;
  /** keys currently held, oldest first, with the track each note-on went to */
  held?: { note: number; track: number }[];
  /** the last note-ons, oldest first */
  recent?: number[];
  metronome?: boolean;
  /** Plugin default of an instrument param, read when the project never stored it. */
  paramDefault?: (instrumentId: string, paramId: string) => number | undefined;
};

/** `null` means "no value right now" (e.g. sounding.hz with no key held). */
export type PathValue = number | string | number[] | StepEvent[] | null;

const ID = /^[A-Za-z0-9_-]+$/;
const letter = (s: string | undefined) => TRACK_LETTERS.indexOf(s ?? '');
const num = (b: boolean) => (b ? 1 : 0);

/** Resolve a target path to its current value, or undefined if malformed / unavailable. */
export function resolve(path: string, state: SessionState, live: LiveState): PathValue | undefined {
  const p = path.split('.');
  const trackValue = (i: number, rest: string[]): PathValue | undefined => {
    const t = state.project.tracks[i];
    if (!t) return undefined;
    if (rest[0] === 'param' && rest.length === 2 && ID.test(rest[1])) return t.instrument.params[rest[1]] ?? live.paramDefault?.(t.instrument.id, rest[1]);
    if (rest[0] === 'sounding' && rest.length === 2 && (rest[1] === 'hz' || rest[1] === 'note')) {
      const param = (id: string) => t.instrument.params[id] ?? live.paramDefault?.(t.instrument.id, id);
      if ((param('follow') ?? 0) !== 0) {
        const held = live.held ?? [];
        for (let k = held.length - 1; k >= 0; k--) {
          if (held[k].track !== i) continue;
          return rest[1] === 'note' ? held[k].note : mtof(held[k].note);
        }
        return null;
      }
      const freq = param('freq');
      if (rest[1] === 'hz') return typeof freq === 'number' ? freq : null;
      return typeof freq === 'number' && freq > 0 ? Math.round(ftom(freq)) : null;
    }
    if (rest.length !== 1) return undefined;
    switch (rest[0]) {
      case 'volume': return t.volume;
      case 'mute': return num(t.mute);
      case 'transpose': return t.transpose ?? 0;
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
      if (p.length !== 2) return undefined;
      if (p[1] === 'active') return live.activeNotes;
      if (p[1] === 'recent') return (live.recent ?? []).slice(-16);
      return undefined;
    case 'metronome':
      return p.length === 2 && p[1] === 'on' ? num(live.metronome ?? false) : undefined;
    case 'lesson':
      if (p[1] === 'var' && p.length === 3 && ID.test(p[2])) return live.vars?.[p[2]];
      return p[1] === 'answer' && p.length === 3 && ID.test(p[2]) ? live.answers[p[2]] : undefined;
    default:
      return undefined;
  }
}

/** The v2 setTarget action for a writable path; undefined for read-only or malformed paths. */
export function toAction(path: string, value: number | string): Action | undefined {
  const p = path.split('.');
  const ok = (() => {
    switch (p[0]) {
      case 'track':
        if (letter(p[1]) < 0) return false;
        if (p[2] === 'param') return p.length === 4 && ID.test(p[3]);
        return p.length === 3 && (p[2] === 'volume' || p[2] === 'mute' || p[2] === 'instrument' || p[2] === 'transpose');
      case 'selected':
        if (p[1] === 'param') return p.length === 3 && ID.test(p[2]);
        return p.length === 2 && p[1] === 'track';
      case 'transport':
        return p.length === 2 && (p[1] === 'tempo' || p[1] === 'playing');
      case 'pattern':
        return p.length === 2 && p[1] === 'bars';
      case 'lesson':
        return p.length === 3 && p[1] === 'var' && ID.test(p[2]);
      default:
        return false;
    }
  })();
  return ok ? { type: 'setTarget', path, value } : undefined;
}
