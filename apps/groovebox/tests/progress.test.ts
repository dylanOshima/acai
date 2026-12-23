import { describe, expect, it } from 'vitest';
import {
  PROGRESS_KEY,
  bookmark,
  clearStep,
  complete,
  createProgress,
  loadProgress,
  parseProgress,
  recordAnswer,
  recordStep,
  resumeStep,
  saveProgress,
  serializeProgress,
  unlock,
  type KeyValueStorage,
} from '../src/progress/progress';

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

describe('createProgress', () => {
  it('starts empty at version 1', () => {
    expect(createProgress()).toEqual({
      version: 1,
      unlocked: [],
      completed: [],
      started: {},
      startedSteps: {},
      answers: {},
      snapshots: {},
      notebook: [],
    });
  });
});

describe('saved lesson step', () => {
  it('resumes at the recorded step unless the lesson changed length; clearStep forgets it', () => {
    const p = recordStep(createProgress(), 'u02', 3, 10);
    expect(resumeStep(p, 'u02', 10)).toBe(3);
    expect(resumeStep(p, 'u02', 9)).toBe(0); // lesson changed length
    expect(resumeStep(p, 'u03', 10)).toBe(0);
    expect(resumeStep({ ...p, startedSteps: {} }, 'u02', 10)).toBe(3); // legacy: no length stored
    expect(resumeStep({ ...p, startedSteps: {} }, 'u02', 3)).toBe(0); // out of range
    const c = clearStep(p, 'u02');
    expect(c.started).toEqual({});
    expect(c.startedSteps).toEqual({});
    expect(parseProgress(serializeProgress(p)).startedSteps).toEqual({ u02: 10 });
  });
});

describe('complete and unlock', () => {
  it('adds the lesson to completed and unions its unlocks without duplicates', () => {
    const p0 = unlock(createProgress(), ['view.sound', 'param.lab.freq']);
    const p1 = complete(p0, 'u01-sound-as-a-wave', ['param.lab.freq', 'widget.oscilloscope']);
    expect(p1.completed).toEqual(['u01-sound-as-a-wave']);
    expect(p1.unlocked).toEqual(['view.sound', 'param.lab.freq', 'widget.oscilloscope']);
  });

  it('does not duplicate a lesson that is completed twice', () => {
    const p1 = complete(createProgress(), 'u01', ['a']);
    const p2 = complete(p1, 'u01', ['a', 'b']);
    expect(p2.completed).toEqual(['u01']);
    expect(p2.unlocked).toEqual(['a', 'b']);
  });

  it('unlock ignores ids already unlocked', () => {
    const p = unlock(unlock(createProgress(), ['x', 'y']), ['y', 'z', 'x']);
    expect(p.unlocked).toEqual(['x', 'y', 'z']);
  });

  it('does not mutate the input progress', () => {
    const before = createProgress();
    complete(before, 'u01', ['a']);
    expect(before.completed).toEqual([]);
    expect(before.unlocked).toEqual([]);
  });
});

describe('recordAnswer and bookmark', () => {
  it('records a choice per lesson and step', () => {
    const p = recordAnswer(createProgress(), 'u01', 'freq', 1);
    expect(p.answers).toEqual({ u01: { freq: 1 } });
  });

  it('appends notebook entries', () => {
    const p = bookmark(createProgress(), 'u01', 'freq', 'Higher FREQ = more cycles', 1234);
    expect(p.notebook).toEqual([
      { lessonId: 'u01', stepId: 'freq', text: 'Higher FREQ = more cycles', at: 1234 },
    ]);
  });
});

describe('serialize, parse, load and save', () => {
  it('uses the acai.progress storage key', () => {
    expect(PROGRESS_KEY).toBe('acai.progress');
  });

  it('save then load round-trips the progress', () => {
    const store = memoryStorage();
    let p = complete(createProgress(), 'u01', ['view.sound']);
    p = recordAnswer(p, 'u01', 'freq', 1);
    p = bookmark(p, 'u01', 'freq', 'note', 5);
    p = { ...p, started: { u01: 2 }, snapshots: { lab: { freq: 220 } } };
    saveProgress(store, p);
    expect(store.data.has('acai.progress')).toBe(true);
    expect(loadProgress(store)).toEqual(p);
  });

  it('load returns a fresh Progress when nothing is stored', () => {
    expect(loadProgress(memoryStorage())).toEqual(createProgress());
  });

  it('load returns a fresh Progress when the stored JSON is corrupt', () => {
    const store = memoryStorage();
    store.setItem('acai.progress', '{not json');
    expect(loadProgress(store)).toEqual(createProgress());
  });

  it('parse returns a fresh Progress for non-object JSON', () => {
    expect(parseProgress('42')).toEqual(createProgress());
    expect(parseProgress('null')).toEqual(createProgress());
    expect(parseProgress('[]')).toEqual(createProgress());
  });

  it('parse keeps valid fields and drops malformed ones', () => {
    const p = parseProgress(
      JSON.stringify({
        version: 1,
        unlocked: ['a', 3, 'b'],
        completed: 'nope',
        started: { u01: 'x', u02: 4 },
        answers: { u01: { freq: 'bad', amp: 0 } },
        notebook: [{ lessonId: 'u01', stepId: 'freq', text: 'ok', at: 1 }, { bogus: true }],
      }),
    );
    expect(p.unlocked).toEqual(['a', 'b']);
    expect(p.completed).toEqual([]);
    expect(p.started).toEqual({ u02: 4 });
    expect(p.answers).toEqual({ u01: { amp: 0 } });
    expect(p.notebook).toEqual([{ lessonId: 'u01', stepId: 'freq', text: 'ok', at: 1 }]);
  });

  it('serializeProgress produces parseable JSON', () => {
    const p = complete(createProgress(), 'u01', ['a']);
    expect(parseProgress(serializeProgress(p))).toEqual(p);
  });
});
