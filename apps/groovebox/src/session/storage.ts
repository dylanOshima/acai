// Project persistence: the .acai.json v2 format and debounced autosave.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §8 (errors) and §9 (saving and export).

import { EFFECT_SLOTS, NUM_PATTERNS, NUM_TRACKS, type Project, type StepEvent, type Track } from '../model';
import type { PluginSlot } from '../types';

export const PROJECT_FILE_VERSION = 2;
export const AUTOSAVE_KEY = 'acai.project.v2';
export const AUTOSAVE_DELAY_MS = 500;

/** Raised for corrupt, older (v1) or newer-version project data. The message is safe to show the user. */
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

function expectBool(v: unknown, where: string): boolean {
  if (typeof v !== 'boolean') corrupt(`${where} must be a boolean`);
  return v as boolean;
}

function expectArray(v: unknown, length: number, where: string): unknown[] {
  if (!Array.isArray(v) || v.length !== length) corrupt(`${where} must have ${length} entries`);
  return v as unknown[];
}

function checkParams(v: unknown, where: string): Record<string, number> {
  const params = expectRecord(v, `${where}.params`);
  for (const [k, val] of Object.entries(params)) expectNum(val, `${where}.params.${k}`);
  return params as Record<string, number>;
}

function checkPlugin(v: unknown, where: string): PluginSlot {
  const o = expectRecord(v, where);
  if (typeof o.id !== 'string') corrupt(`${where}.id must be a string`);
  return { id: o.id as string, params: checkParams(o.params, where) };
}

function checkStep(v: unknown, where: string): StepEvent {
  const o = expectRecord(v, where);
  return {
    step: expectNum(o.step, `${where}.step`),
    note: expectNum(o.note, `${where}.note`),
    vel: expectNum(o.vel, `${where}.vel`),
    len: expectNum(o.len, `${where}.len`),
  };
}

function checkTrack(v: unknown, index: number): Track {
  const where = `track ${index}`;
  const o = expectRecord(v, where);
  const effects = expectArray(o.effects, EFFECT_SLOTS, `${where}.effects`).map((e, i) =>
    e === null ? null : checkPlugin(e, `${where}.effects[${i}]`),
  );
  return {
    instrument: checkPlugin(o.instrument, `${where}.instrument`),
    effects,
    volume: expectNum(o.volume, `${where}.volume`),
    mute: expectBool(o.mute, `${where}.mute`),
    solo: expectBool(o.solo, `${where}.solo`),
    // added after v2 shipped: older files have no transpose
    transpose: o.transpose === undefined ? 0 : expectNum(o.transpose, `${where}.transpose`),
  };
}

function checkPattern(v: unknown, index: number): Project['patterns'][number] {
  const where = `pattern ${index}`;
  const o = expectRecord(v, where);
  const lanes = expectArray(o.lanes, NUM_TRACKS, `${where}.lanes`).map((lane, t) => {
    if (!Array.isArray(lane)) corrupt(`${where}.lanes[${t}] must be an array`);
    return (lane as unknown[]).map((s, i) => checkStep(s, `${where}.lanes[${t}][${i}]`));
  });
  return { bars: expectNum(o.bars, `${where}.bars`), lanes };
}

/**
 * Parse an .acai.json document. Throws ProjectFormatError with a user-facing message when the
 * text is corrupt, is an older (v1) format, or was written by a newer version of the format.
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
  const version = o.version as number;
  if (version === 1) {
    throw new ProjectFormatError(
      `This project was saved in an older format (version 1). This app reads version ${PROJECT_FILE_VERSION}, so the project was not loaded.`,
    );
  }
  if (version > PROJECT_FILE_VERSION) {
    throw new ProjectFormatError(
      `This project was saved by a newer version (${version}) of Açaí. This app reads version ${PROJECT_FILE_VERSION}; the current project was kept.`,
    );
  }
  const tempo = expectNum(o.tempo, 'tempo');
  const tracks = expectArray(o.tracks, NUM_TRACKS, 'tracks').map((t, i) => checkTrack(t, i));
  const patterns = expectArray(o.patterns, NUM_PATTERNS, 'patterns').map((p, i) => checkPattern(p, i));
  const current = expectNum(o.current, 'current');
  if (!Number.isInteger(current) || current < 0 || current >= NUM_PATTERNS) {
    corrupt(`current must be a pattern index from 0 to ${NUM_PATTERNS - 1}`);
  }
  return { version: PROJECT_FILE_VERSION, tempo, tracks, patterns, current };
}

/**
 * Load the autosaved project. Returns null when nothing is saved; throws ProjectFormatError
 * when the stored data is corrupt, older or newer than this app, so the caller can keep its project.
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
