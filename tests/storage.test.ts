import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../src/session/session';
import {
  AUTOSAVE_KEY,
  ProjectFormatError,
  createAutosaver,
  parseProject,
  restoreProject,
  serializeProject,
  type KeyValueStorage,
} from '../src/session/storage';
import type { Clip, Project } from '../src/types';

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

const clip = (over: Partial<Clip> = {}): Clip => ({
  length: 2,
  events: [{ t: 0.25, dur: 0.5, note: 60, vel: 100 }],
  volume: 0.8,
  sync: true,
  quantize: 16,
  lengthScale: 2,
  transpose: -3,
  ...over,
});

const populated = (): Project => {
  const p = createProject();
  p.tempo = 96;
  p.tracks[0].clips[0] = clip();
  p.tracks[2].instrument = { id: 'pad', params: { cutoff: 0.4 } };
  p.tracks[2].effects[1] = { id: 'delay', params: { mix: 0.5 } };
  p.tracks[7].volume = 0.25;
  return p;
};

describe('serializeProject / parseProject', () => {
  it('round-trips a project exactly', () => {
    const p = populated();
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it('round-trips an empty project', () => {
    const p = createProject();
    expect(parseProject(serializeProject(p))).toEqual(p);
  });

  it('writes version 1 at the top level', () => {
    const json = JSON.parse(serializeProject(createProject()));
    expect(json.version).toBe(1);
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
    const { version: _v, ...noVersion } = JSON.parse(serializeProject(createProject()));
    expect(() => parseProject(JSON.stringify(noVersion))).toThrow(/corrupt.*version/i);
    expect(() => parseProject(JSON.stringify({ ...noVersion, version: 0 }))).toThrow(/corrupt.*version/i);
    expect(() => parseProject(JSON.stringify({ ...noVersion, version: '1' }))).toThrow(/corrupt.*version/i);
  });

  it('rejects a project with the wrong number of tracks', () => {
    const json = JSON.parse(serializeProject(createProject()));
    json.tracks = json.tracks.slice(0, 7);
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*tracks/i);
  });

  it('rejects a clip with a field of the wrong type', () => {
    const json = JSON.parse(serializeProject(populated()));
    json.tracks[0].clips[0].volume = 'loud';
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*volume/i);
  });

  it('rejects a clip with an out-of-set quantize value', () => {
    const json = JSON.parse(serializeProject(populated()));
    json.tracks[0].clips[0].quantize = 4;
    expect(() => parseProject(JSON.stringify(json))).toThrow(/corrupt.*quantize/i);
  });

  it('rejects a newer version with a descriptive error', () => {
    const json = JSON.parse(serializeProject(populated()));
    json.version = 2;
    let caught: unknown;
    try {
      parseProject(JSON.stringify(json));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ProjectFormatError);
    expect((caught as Error).message).toMatch(/newer version \(2\)/);
    expect((caught as Error).message).toMatch(/version 1/);
  });

  it('reports a newer version even when the rest of the shape is unknown', () => {
    expect(() => parseProject(JSON.stringify({ version: 9, somethingElse: true }))).toThrow(/newer version \(9\)/);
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

  it('throws a ProjectFormatError for corrupt stored data', () => {
    const store = memoryStorage();
    store.setItem(AUTOSAVE_KEY, '{"version":1,');
    expect(() => restoreProject(store)).toThrow(ProjectFormatError);
  });

  it('throws for a newer-version stored project', () => {
    const store = memoryStorage();
    store.setItem(AUTOSAVE_KEY, JSON.stringify({ ...createProject(), version: 5 }));
    expect(() => restoreProject(store)).toThrow(/newer version \(5\)/);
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
