// Project persistence: the .acai.json format and debounced autosave.
// See docs/mvp/specs/2026-11-13-acai-design.md#saving-and-export and #errors.

import { EFFECT_SLOTS, NUM_SCENES, NUM_TRACKS, type Clip, type Project } from '../types';

export const PROJECT_FILE_VERSION = 1;
export const AUTOSAVE_KEY = 'acai.project';
export const AUTOSAVE_DELAY_MS = 500;

const QUANTIZE_VALUES = [0, 8, 16, 32];
const LENGTH_SCALES = [0.5, 1, 2];

/** Raised for corrupt or newer-version project data. The message is safe to show the user. */
export class ProjectFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectFormatError';
  }
}

/** The subset of the Web `Storage` API that autosave needs (localStorage satisfies it). */
export type KeyValueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

type Rec = Record<string, unknown>;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function corrupt(detail: string): never {
  throw new ProjectFormatError(`Project file is corrupt: ${detail}.`);
}

function expectRecord(v: unknown, where: string): Rec {
  if (!isRecord(v)) corrupt(`${where} is not an object`);
  return v as Rec;
}

function expectNum(v: unknown, where: string): number {
  if (!isNum(v)) corrupt(`${where} must be a number`);
  return v as number;
}

function expectArray(v: unknown, length: number, where: string): unknown[] {
  if (!Array.isArray(v) || v.length !== length) corrupt(`${where} must have ${length} entries`);
  return v as unknown[];
}

function expectOneOf<T>(v: unknown, allowed: readonly T[], where: string): T {
  if (!allowed.includes(v as T)) corrupt(`${where} has an unsupported value`);
  return v as T;
}

function checkParams(v: unknown, where: string): Record<string, number> {
  const params = expectRecord(v, `${where}.params`);
  for (const [k, val] of Object.entries(params)) expectNum(val, `${where}.params.${k}`);
  return params as Record<string, number>;
}


function checkPlugin(v: unknown, where: string): { id: string; params: Record<string, number> } {
  const o = expectRecord(v, where);
  if (typeof o.id !== 'string') corrupt(`${where}.id must be a string`);
  return { id: o.id as string, params: checkParams(o.params, where) };
}

function checkClip(v: unknown, where: string): Clip {
  const o = expectRecord(v, where);
  const events = o.events;
  if (!Array.isArray(events)) corrupt(`${where}.events must be an array`);
  for (const [i, e] of (events as unknown[]).entries()) {
    const ev = expectRecord(e, `${where}.events[${i}]`);
    for (const k of ['t', 'dur', 'note', 'vel']) expectNum(ev[k], `${where}.events[${i}].${k}`);
  }
  if (typeof o.sync !== 'boolean') corrupt(`${where}.sync must be a boolean`);
  return {
    length: expectNum(o.length, `${where}.length`),
    events: events as Clip['events'],
    volume: expectNum(o.volume, `${where}.volume`),
    sync: o.sync,
    quantize: expectOneOf(o.quantize, QUANTIZE_VALUES, `${where}.quantize`) as Clip['quantize'],
    lengthScale: expectOneOf(o.lengthScale, LENGTH_SCALES, `${where}.lengthScale`) as Clip['lengthScale'],
    transpose: expectNum(o.transpose, `${where}.transpose`),
  };
}

function checkTrack(v: unknown, index: number): Project['tracks'][number] {
  const where = `track ${index}`;
  const o = expectRecord(v, where);
  const effects = expectArray(o.effects, EFFECT_SLOTS, `${where}.effects`).map((e, i) =>
    e === null ? null : checkPlugin(e, `${where}.effects[${i}]`),
  );
  const clips = expectArray(o.clips, NUM_SCENES, `${where}.clips`).map((c, i) =>
    c === null ? null : checkClip(c, `${where}.clips[${i}]`),
  );
  return {
    instrument: checkPlugin(o.instrument, `${where}.instrument`),
    effects,
    volume: expectNum(o.volume, `${where}.volume`),
    clips,
  };
}

/**
 * Parse an .acai.json document. Throws ProjectFormatError with a user-facing message when the
 * text is corrupt or was written by a newer version of the format.
 */
export function parseProject(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return corrupt('the file is not valid JSON');
  }
  const o = expectRecord(raw, 'top level');
  if (!Number.isInteger(o.version) || (o.version as number) < 1) corrupt('missing or invalid version');
  if ((o.version as number) > PROJECT_FILE_VERSION) {
    throw new ProjectFormatError(
      `This project was saved by a newer version (${o.version}) of Açaí. This app reads version ${PROJECT_FILE_VERSION}; the current project was kept.`,
    );
  }
  const tempo = expectNum(o.tempo, 'tempo');
  const tracks = expectArray(o.tracks, NUM_TRACKS, 'tracks').map((t, i) => checkTrack(t, i));
  return { version: PROJECT_FILE_VERSION, tempo, tracks };
}

/**
 * Load the autosaved project. Returns null when nothing is saved; throws ProjectFormatError
 * when the stored data is corrupt or newer than this app, so the caller can keep its project.
 */
export function restoreProject(store: KeyValueStorage, key: string = AUTOSAVE_KEY): Project | null {
  const raw = store.getItem(key);
  return raw === null ? null : parseProject(raw);
}

export type Autosaver = {
  /** Queue a save of `project`; a later call within the delay replaces it. */
  schedule(project: Project): void;
  /** Write any pending project now. */
  flush(): void;
  /** Drop any pending project without writing it. */
  cancel(): void;
};

export type AutosaveOptions = { key?: string; delayMs?: number };

/** Debounced autosave: writes the latest scheduled project once changes have settled. */
export function createAutosaver(store: KeyValueStorage, options: AutosaveOptions = {}): Autosaver {
  const key = options.key ?? AUTOSAVE_KEY;
  const delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Project | null = null;

  const write = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (pending === null) return;
    const project = pending;
    pending = null;
    store.setItem(key, serializeProject(project));
  };

  return {
    schedule(project) {
      pending = project;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(write, delayMs);
    },
    flush: write,
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}
