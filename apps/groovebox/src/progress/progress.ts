// Learner progress for the lesson protocol: unlocks, completions, step positions, quiz answers
// and notebook bookmarks. Pure helpers return new objects; load/save persist under 'acai.progress'.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §6 (Runtime) and §9 (Saving and export).

import type { KeyValueStorage } from '../session/storage';

export type { KeyValueStorage };

export const PROGRESS_KEY = 'acai.progress';
export const PROGRESS_VERSION = 1;

export type NotebookEntry = { lessonId: string; stepId: string; text: string; at: number };

export type Progress = {
  version: number;
  unlocked: string[];
  completed: string[];
  /** Step index where each unfinished lesson was left. */
  started: Record<string, number>;
  /** Step count of the lesson when `started` was recorded (a changed length restarts it). */
  startedSteps: Record<string, number>;
  answers: Record<string, Record<string, number>>;
  snapshots: Record<string, Record<string, number>>;
  notebook: NotebookEntry[];
};

export function createProgress(): Progress {
  return {
    version: PROGRESS_VERSION,
    unlocked: [],
    completed: [],
    started: {},
    startedSteps: {},
    answers: {},
    snapshots: {},
    notebook: [],
  };
}

/** Union of `current` and `extra`, keeping first-seen order and dropping duplicates. */
function union(current: readonly string[], extra: readonly string[]): string[] {
  return [...new Set([...current, ...extra])];
}

export function unlock(progress: Progress, ids: readonly string[]): Progress {
  return { ...progress, unlocked: union(progress.unlocked, ids) };
}

/** Mark a lesson completed and unlock its unlocks. Completing twice does not duplicate. */
export function complete(
  progress: Progress,
  lessonId: string,
  unlocks: readonly string[] = [],
): Progress {
  return {
    ...progress,
    completed: union(progress.completed, [lessonId]),
    unlocked: union(progress.unlocked, unlocks),
  };
}

/** Remember the step a lesson is at (and its length, to detect a changed lesson). */
export function recordStep(progress: Progress, lessonId: string, stepIndex: number, steps: number): Progress {
  return {
    ...progress,
    started: { ...progress.started, [lessonId]: stepIndex },
    startedSteps: { ...progress.startedSteps, [lessonId]: steps },
  };
}

/** Forget a lesson's saved step (it was completed). */
export function clearStep(progress: Progress, lessonId: string): Progress {
  const { [lessonId]: _s, ...started } = progress.started;
  const { [lessonId]: _n, ...startedSteps } = progress.startedSteps;
  return { ...progress, started, startedSteps };
}

/**
 * Step index to resume a lesson of `steps` steps at: the saved step, or 0 when nothing is saved,
 * it is out of range, or the lesson changed length since it was saved.
 */
export function resumeStep(progress: Progress, lessonId: string, steps: number): number {
  const at = progress.started[lessonId];
  if (at === undefined || !Number.isInteger(at) || at < 0 || at >= steps) return 0;
  const was = progress.startedSteps[lessonId];
  if (was !== undefined && was !== steps) return 0;
  return at;
}

export function recordAnswer(
  progress: Progress,
  lessonId: string,
  stepId: string,
  choice: number,
): Progress {
  return {
    ...progress,
    answers: {
      ...progress.answers,
      [lessonId]: { ...progress.answers[lessonId], [stepId]: choice },
    },
  };
}

export function bookmark(
  progress: Progress,
  lessonId: string,
  stepId: string,
  text: string,
  at: number,
): Progress {
  return {
    ...progress,
    notebook: [...progress.notebook, { lessonId, stepId, text, at }],
  };
}

export function serializeProgress(progress: Progress): string {
  return JSON.stringify(progress, null, 2);
}

type Rec = Record<string, unknown>;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function stringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function numberRecord(v: unknown): Record<string, number> {
  if (!isRecord(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v)) if (isFiniteNum(val)) out[k] = val;
  return out;
}

function nestedNumberRecord(v: unknown): Record<string, Record<string, number>> {
  if (!isRecord(v)) return {};
  const out: Record<string, Record<string, number>> = {};
  for (const [k, inner] of Object.entries(v)) out[k] = numberRecord(inner);
  return out;
}

function notebookEntries(v: unknown): NotebookEntry[] {
  if (!Array.isArray(v)) return [];
  const out: NotebookEntry[] = [];
  for (const e of v) {
    if (!isRecord(e)) continue;
    if (typeof e.lessonId !== 'string' || typeof e.stepId !== 'string') continue;
    if (typeof e.text !== 'string' || !isFiniteNum(e.at)) continue;
    out.push({ lessonId: e.lessonId, stepId: e.stepId, text: e.text, at: e.at });
  }
  return out;
}

/**
 * Parse stored progress. Never throws: corrupt JSON, non-object data or a newer version yields a
 * fresh Progress, and malformed fields are dropped individually so valid parts survive.
 */
export function parseProgress(text: string): Progress {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return createProgress();
  }
  if (!isRecord(raw)) return createProgress();
  if (raw.version !== PROGRESS_VERSION) return createProgress();
  return {
    version: PROGRESS_VERSION,
    unlocked: stringArray(raw.unlocked),
    completed: stringArray(raw.completed),
    started: numberRecord(raw.started),
    startedSteps: numberRecord(raw.startedSteps),
    answers: nestedNumberRecord(raw.answers),
    snapshots: nestedNumberRecord(raw.snapshots),
    notebook: notebookEntries(raw.notebook),
  };
}

/** Load progress from storage. Returns a fresh Progress when nothing is stored or reads fail. */
export function loadProgress(store: KeyValueStorage, key: string = PROGRESS_KEY): Progress {
  try {
    const raw = store.getItem(key);
    return raw === null ? createProgress() : parseProgress(raw);
  } catch {
    return createProgress();
  }
}

export function saveProgress(
  store: KeyValueStorage,
  progress: Progress,
  key: string = PROGRESS_KEY,
): void {
  store.setItem(key, serializeProgress(progress));
}
