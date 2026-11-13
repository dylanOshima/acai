import { describe, it, expect } from 'vitest';
import { loadLibrary } from '../src/lesson/library';
import { initialLessonState, reduceLesson, type LessonEffect, type LessonEvent, type LessonState } from '../src/lesson/runtime';
import type { Lesson } from '../src/lesson/types';

const U01 = 'u01-sound-as-a-wave';

describe('bundled lesson library', () => {
  const lib = loadLibrary();

  it('loads the course with all 5 stages and 22 units', () => {
    expect(lib.courseErrors).toEqual([]);
    expect(lib.course.stages).toHaveLength(5);
    const units = lib.course.stages.flatMap((s) => s.units);
    expect(units.map((u) => u.id)).toEqual(Array.from({ length: 22 }, (_, i) => `u${String(i + 1).padStart(2, '0')}`));
    expect(units.filter((u) => (u.lessons ?? []).length > 0).map((u) => u.id)).toEqual(['u01']);
    expect(lib.course.baseline).toEqual(['view.track', 'view.learn', 'view.map', 'track.select', 'instrument.lab']);
  });

  it('validates every bundled lesson with zero errors', () => {
    const entries = Object.values(lib.lessons);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) expect({ id: entry.id, errors: entry.errors }).toEqual({ id: entry.id, errors: [] });
    expect(lib.lessons[U01]?.lesson).toBeTruthy();
  });

  // Expected to fail until T070 rewrites U01 to introduce its concepts (lessons spec §4.1):
  // the current U01 uses terms such as "cycle", "Hz" and a full readout before introducing them.
  // T070: flip this to `it` once U01 passes.
  it.fails('every bundled lesson passes the concept rules (T070)', () => {
    for (const entry of Object.values(lib.lessons))
      expect({ id: entry.id, conceptErrors: entry.conceptErrors }).toEqual({ id: entry.id, conceptErrors: [] });
  });

  it('reports a course lesson without a file and an unlisted lesson file', () => {
    const l = loadLibrary({
      courseJson: { ...lib.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'y', lessons: ['missing'] }] }] },
      lessonJson: { [U01]: lib.lessons[U01].lesson },
    });
    expect(l.courseErrors.some((e) => e.includes('"missing"'))).toBe(true);
    expect(l.lessons[U01].errors.some((e) => e.includes('not listed in the course'))).toBe(true);
  });
});

describe('u01 walk-through', () => {
  const lesson = loadLibrary().lessons[U01].lesson as Lesson;

  function harness() {
    const values: Record<string, unknown> = {
      'track.A.param.freq': 330,
      'track.A.param.amp': 0.9,
      'track.A.param.phase': 1,
      'track.A.param.wave': 2,
      'track.A.param.follow': 1,
      'selected.track': 'C',
      'transport.playing': true,
    };
    const initial = { ...values };
    const lab = { get: (p: string) => values[p] };
    let state: LessonState = initialLessonState();
    let limits: Record<string, [number, number]> = {};
    const completed: { complete: string; unlocks: string[] }[] = [];
    let now = 0;
    const apply = (effects: LessonEffect[]) => {
      for (const e of effects) {
        if (e.type === 'apply') {
          limits = e.plan.limits;
          for (const s of e.plan.sets) values[s.path] = s.value;
        } else if (e.type === 'restore') {
          for (const s of e.plan.sets) values[s.path] = s.value;
        } else completed.push({ complete: e.complete, unlocks: e.unlocks });
      }
    };
    const send = (ev: LessonEvent) => {
      const r = reduceLesson(state, ev, lesson);
      state = r.state;
      apply(r.effects);
    };
    return {
      values,
      initial,
      completed,
      get state() { return state; },
      stepId: () => lesson.steps[state.stepIndex].id,
      start: () => send({ type: 'start', lesson, now, lab }),
      next: () => send({ type: 'next', now, lab }),
      answer: (choice: number) => send({ type: 'answer', choice, now, lab }),
      note: (n: number) => send({ type: 'noteOn', note: n }),
      tick: (dtMs = 16) => { now += dtMs; send({ type: 'tick', now, lab }); },
      /** Simulates a knob turn: clamps to the active limit like the UI does. */
      turn: (path: string, v: number) => {
        const lim = limits[path];
        values[path] = lim ? Math.min(lim[1], Math.max(lim[0], v)) : v;
      },
    };
  }

  it('completes end to end and unlocks the Unit 1 features', () => {
    const h = harness();
    h.start();
    expect(h.stepId()).toBe('hear');
    expect(h.values['track.A.param.freq']).toBe(220);
    expect(h.values['track.A.param.follow']).toBe(0);
    expect(h.values['selected.track']).toBe('A');
    expect(h.values['transport.playing']).toBe(false);
    h.next();
    expect(h.stepId()).toBe('cycle');
    h.next();

    // predict (pure prediction): cannot skip, any answer passes
    expect(h.stepId()).toBe('predict-freq');
    h.next();
    expect(h.stepId()).toBe('predict-freq');
    h.answer(0);
    h.next();

    // modify FREQ: small turn is not enough, ratio 1.5 is
    expect(h.stepId()).toBe('freq');
    h.turn('track.A.param.freq', 300);
    h.tick();
    h.next();
    expect(h.stepId()).toBe('freq');
    h.turn('track.A.param.freq', 2000); // clamped to 880
    expect(h.values['track.A.param.freq']).toBe(880);
    h.tick();
    expect(h.state.passed).toBe(true);
    h.next();

    expect(h.stepId()).toBe('hz-period');
    h.next();
    expect(h.stepId()).toBe('predict-amp');
    h.answer(0);
    h.next();

    expect(h.stepId()).toBe('amp');
    h.turn('track.A.param.amp', 0.9);
    h.tick();
    h.next();

    expect(h.stepId()).toBe('phase');
    h.turn('track.A.param.phase', Math.PI);
    h.tick();
    h.next();

    // graded quiz: wrong answer blocks, right answer passes
    expect(h.stepId()).toBe('which-knob');
    h.answer(0);
    h.next();
    expect(h.stepId()).toBe('which-knob');
    h.answer(1);
    h.next();

    // apply: match 440 / 0.5 / π/2 and hold for 1 s
    expect(h.stepId()).toBe('match');
    h.turn('track.A.param.freq', 441);
    h.turn('track.A.param.amp', 0.52);
    h.tick();
    h.turn('track.A.param.phase', Math.PI / 2 + 0.05);
    h.tick();
    h.tick(500);
    h.next();
    expect(h.stepId()).toBe('match');
    h.tick(600);
    expect(h.state.passed).toBe(true);
    h.next();

    // play: follow on, a note-on passes
    expect(h.stepId()).toBe('play');
    expect(h.values['track.A.param.follow']).toBe(1);
    h.next();
    expect(h.stepId()).toBe('play');
    h.note(60);
    h.note(64);
    h.tick();
    h.next();

    expect(h.completed).toHaveLength(1);
    expect(h.completed[0].complete).toBe(U01);
    expect([...h.completed[0].unlocks].sort()).toEqual(
      ['view.sound', 'param.lab.freq', 'param.lab.amp', 'param.lab.phase', 'param.lab.follow', 'widget.oscilloscope', 'widget.readout'].sort(),
    );
    // lesson exit restores the snapshot taken at start
    expect(h.state.lessonId).toBeNull();
    expect(h.values).toEqual(h.initial);
  });
});
