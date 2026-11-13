import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../src/session/session';
import {
  AUTOSAVE_KEY,
  PROJECT_FILE_VERSION,
  ProjectFormatError,
  createAutosaver,
  parseProject,
  restoreProject,
  serializeProject,
  type KeyValueStorage,
} from '../src/session/storage';
import type { Project, StepEvent } from '../src/model';

const memoryStorage = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
};

const step = (over: Partial<StepEvent> = {}): StepEvent => ({ step: 4, note: 60, vel: 100, len: 2, ...over });

const populated = (): Project => {
  const p = createProject();
  p.tempo = 96;
  p.current = 3;
  p.patterns[0].lanes[0] = [step()];
  p.patterns[3].bars = 2;
  p.patterns[3].lanes[5] = [step({ step: 17, note: 64 }), step({ step: 20, vel: 40, len: 1 })];
  p.tracks[1].mute = true;
  p.tracks[2].instrument = { id: 'pad', params: { cutoff: 0.4 } };
  p.tracks[2].effects[1] = { id: 'delay', params: { mix: 0.5 } };
  p.tracks[7].volume = 0.25;
  p.tracks[7].solo = true;
  return p;
};

/** Parse a serialized v2 project into a plain object so a test can corrupt one field. */
const asJson = (p: Project = populated()): Record<string, any> => JSON.parse(serializeProject(p));

describe('serializeProject / parseProject', () => {
  it('round-trips a populated project exactly', () => {
    const p = populated();
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it('round-trips an empty project', () => {
    const p = createProject();
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it('writes version 2 at the top level', () => {
    expect(PROJECT_FILE_VERSION).toBe(2);
    expect(asJson(createProject()).version).toBe(2);
  });

  it('rejects text that is not JSON', () => {
    expect(() => parseProject('{not json')).toThrow(ProjectFormatError);
    expect(() => parseProject('{not json')).toThrow(/corrupt/i);
  });

  it('rejects JSON that is not a project object', () => {
    expect(() => parseProject('null')).toThrow(/corrupt/i);
    expect(() => parseProject('[]')).toThrow(/corrupt/i);
    expect(() => parseProject('"hello"')).toThrow(/corrupt/i);
  });

  it('rejects a missing or invalid version', () => {
    const { version: _v, ...noVersion } = asJson();
    expect(() => parseProject(JSON.stringify(noVersion))).toThrow(/corrupt.*version/i);
    expect(() => parseProject(JSON.stringify({ ...noVersion, version: 0 }))).toThrow(/corrupt.*version/i);
    expect(() => parseProject(JSON.stringify({ ...noVersion, version: '2' }))).toThrow(/corrupt.*version/i);
  });

  it('refuses a version 1 file with a message about the older format', () => {
    const v1 = { version: 1, tempo: 120, tracks: [] };
    let caught: unknown;
    try {
      parseProject(JSON.stringify(v1));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ProjectFormatError);
    expect((caught as Error).message).toMatch(/older format/);
    expect((caught as Error).message).toMatch(/version 1/);
  });

  it('refuses a newer version with a descriptive error', () => {
    const json = asJson();
    json.version = 3;
    let caught: unknown;
    try {
      parseProject(JSON.stringify(json));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ProjectFormatError);
    expect((caught as Error).message).toMatch(/newer version \(3\)/);
    expect((caught as Error).message).toMatch(/version 2/);
  });

  it('reports a newer version even when the rest of the shape is unknown', () => {
    expect(() => parseProject(JSON.stringify({ version: 9, somethingElse: true }))).toThrow(/newer version \(9\)/);
  });

  it('rejects a project with the wrong number of tracks', () => {
    const json = asJson();
    json.tracks = json.tracks.slice(0, 7);
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*tracks/i);
  });

  it('rejects a track with a non-boolean mute flag', () => {
    const json = asJson();
    json.tracks[0].mute = 'yes';
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*mute/i);
  });

  it('rejects a track with the wrong number of effect slots', () => {
    const json = asJson();
    json.tracks[0].effects = [null];
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*effects/i);
  });

  it('rejects a wrong number of patterns', () => {
    const json = asJson();
    json.patterns = json.patterns.slice(0, 4);
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*patterns/i);
  });

  it('rejects a pattern with the wrong number of lanes', () => {
    const json = asJson();
    json.patterns[0].lanes = json.patterns[0].lanes.slice(0, 3);
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*lanes/i);
  });

  it('rejects a step event with a field of the wrong type', () => {
    const json = asJson();
    json.patterns[0].lanes[0][0].vel = 'loud';
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*vel/i);
  });

  it('rejects a current pattern index outside the pattern list', () => {
    const json = asJson();
    json.current = 8;
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*current/i);
  });
});

describe('restoreProject', () => {
  it('returns null when nothing has been saved', () => {
    expect(restoreProject(memoryStorage())).toBeNull();
  });

  it('restores the saved project from the default key', () => {
    const store = memoryStorage();
    const p = populated();
    store.setItem(AUTOSAVE_KEY, serializeProject(p));
    expect(restoreProject(store)).toEqual(p);
  });

  it('uses the acai.project.v2 autosave key', () => {
    expect(AUTOSAVE_KEY).toBe('acai.project.v2');
  });

  it('ignores a v1 project saved under the old key', () => {
    const store = memoryStorage();
    store.setItem('acai.project', JSON.stringify({ version: 1, tempo: 120, tracks: [] }));
    expect(restoreProject(store)).toBeNull();
  });

  it('throws a ProjectFormatError for corrupt stored data', () => {
    const store = memoryStorage();
    store.setItem(AUTOSAVE_KEY, '{"version":2,');
    expect(() => restoreProject(store)).toThrow(ProjectFormatError);
  });

  it('throws for a newer-version stored project', () => {
    const store = memoryStorage();
    store.setItem(AUTOSAVE_KEY, JSON.stringify({ ...createProject(), version: 5 }));
    expect(() => restoreProject(store)).toThrow(/newer version \(5\)/);
  });

  it('throws for a v1 project stored under the v2 key', () => {
    const store = memoryStorage();
    store.setItem(AUTOSAVE_KEY, JSON.stringify({ version: 1, tempo: 120, tracks: [] }));
    expect(() => restoreProject(store)).toThrow(/older format/);
  });
});

describe('createAutosaver', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not write until the debounce delay has passed', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { delayMs: 500 });
    saver.schedule(populated());
    vi.advanceTimersByTime(499);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(true);
  });

  it('coalesces rapid changes into one write of the latest project', () => {
    const store = memoryStorage();
    const setItem = vi.spyOn(store, 'setItem');
    const saver = createAutosaver(store, { delayMs: 500 });
    const first = createProject();
    const latest = populated();
    saver.schedule(first);
    vi.advanceTimersByTime(300);
    saver.schedule(first);
    vi.advanceTimersByTime(300);
    saver.schedule(latest);
    vi.advanceTimersByTime(499);
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(parseProject(store.data.get(AUTOSAVE_KEY)!)).toEqual(latest);
  });

  it('restarts the debounce window on each schedule', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { delayMs: 500 });
    saver.schedule(createProject());
    vi.advanceTimersByTime(400);
    saver.schedule(createProject());
    vi.advanceTimersByTime(400);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(false);
    vi.advanceTimersByTime(100);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(true);
  });

  it('flush writes a pending project immediately', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { delayMs: 500 });
    const p = populated();
    saver.schedule(p);
    saver.flush();
    expect(parseProject(store.data.get(AUTOSAVE_KEY)!)).toEqual(p);
    vi.advanceTimersByTime(1000);
    expect(store.data.size).toBe(1);
  });

  it('cancel drops a pending write', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { delayMs: 500 });
    saver.schedule(populated());
    saver.cancel();
    vi.advanceTimersByTime(1000);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(false);
  });

  it('autosave then restore brings back the last scheduled project', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { delayMs: 500 });
    const p = populated();
    saver.schedule(p);
    vi.advanceTimersByTime(500);
    expect(restoreProject(store)).toEqual(p);
  });

  it('honours a custom key', () => {
    const store = memoryStorage();
    const saver = createAutosaver(store, { key: 'custom', delayMs: 10 });
    saver.schedule(createProject());
    vi.advanceTimersByTime(10);
    expect(store.data.has('custom')).toBe(true);
    expect(store.data.has(AUTOSAVE_KEY)).toBe(false);
  });
});
