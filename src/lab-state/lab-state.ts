// Single live state store: session snapshot + live data, with frame-batched notifications.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §3 "lab-state".

import { createSession, type SessionState } from '../session/session';
import { resolve, type LiveState, type PathValue } from './paths';

export type AnalysisReader = {
  timeDomain(track?: string): Float32Array;
  spectrum(track?: string): Float32Array;
  sampleRate: number;
};

export type NoteEvent = { note: number; time: number };

/** Schedules one callback (e.g. next animation frame); returns a cancel function. */
export type Scheduler = (cb: () => void) => () => void;

const ANALYSIS_SIZE = 1024;

export const defaultAnalysis: AnalysisReader = {
  timeDomain: () => new Float32Array(ANALYSIS_SIZE),
  spectrum: () => new Float32Array(ANALYSIS_SIZE / 2),
  sampleRate: 44100,
};

export const rafScheduler: Scheduler = (cb) => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(() => cb());
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
};

export type LabStateOptions = {
  scheduler?: Scheduler;
  session?: SessionState;
  now?: () => number;
  maxLog?: number;
  /** Plugin default of an instrument param the project never stored. */
  paramDefault?: LiveState['paramDefault'];
};

/** Structurally compatible with the widget registry's LabApi. */
export type LabState = {
  get(path: string): PathValue | undefined;
  subscribe(fn: () => void): () => void;
  analysis: AnalysisReader;
  setAnalysis(reader: AnalysisReader): void;
  session(): SessionState;
  noteLog(): readonly NoteEvent[];
  setSession(s: SessionState): void;
  /** `track` is the track the key went to (default: the selected track). */
  noteOn(note: number, time?: number, track?: number): void;
  noteOff(note: number): void;
  setTransport(bar: number, step: number): void;
  setMetronome(on: boolean): void;
  setAnswer(id: string, value: number): void;
  /** Lesson-local value readable at `lesson.var.<name>`. */
  setVar(name: string, value: number | string): void;
};

export function createLabState(opts: LabStateOptions = {}): LabState {
  const schedule = opts.scheduler ?? rafScheduler;
  const now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const maxLog = opts.maxLog ?? 256;
  let session = opts.session ?? createSession();
  const active = new Set<number>();
  let held: { note: number; track: number }[] = [];
  let metronome = false;
  let bar = 0;
  let step = 0;
  let answers: Record<string, number> = {};
  let vars: Record<string, number | string> = {};
  let log: NoteEvent[] = [];
  const subs = new Set<() => void>();
  let pending = false;

  const flush = () => {
    pending = false;
    for (const fn of [...subs]) fn();
  };
  const dirty = () => {
    if (pending) return;
    pending = true;
    schedule(flush);
  };

  // `analysis` is a stable object delegating to the injected reader, so widgets may hold it.
  let reader: AnalysisReader = defaultAnalysis;
  const analysis: AnalysisReader = {
    timeDomain: (t) => reader.timeDomain(t),
    spectrum: (t) => reader.spectrum(t),
    get sampleRate() { return reader.sampleRate; },
  };

  const live = (): LiveState => ({ activeNotes: [...active].sort((a, b) => a - b), bar, step, answers, vars, held, recent: log.slice(-16).map((e) => e.note), metronome, paramDefault: opts.paramDefault });

  return {
    get: (path) => resolve(path, session, live()),
    subscribe(fn) {
      subs.add(fn);
      return () => { subs.delete(fn); };
    },
    analysis,
    setAnalysis(r) { reader = r; },
    session: () => session,
    noteLog: () => log,
    setSession(s) { session = s; dirty(); },
    noteOn(note, time, track) {
      active.add(note);
      held = [...held.filter((h) => h.note !== note), { note, track: track ?? session.selectedTrack }];
      log = [...log, { note, time: time ?? now() }].slice(-maxLog);
      dirty();
    },
    noteOff(note) { active.delete(note); held = held.filter((h) => h.note !== note); dirty(); },
    setMetronome(on) { metronome = on; dirty(); },
    setTransport(b, s) { bar = b; step = s; dirty(); },
    setAnswer(id, value) { answers = { ...answers, [id]: value }; dirty(); },
    setVar(name, value) { vars = { ...vars, [name]: value }; dirty(); },
  };
}
