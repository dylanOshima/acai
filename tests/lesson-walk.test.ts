// @vitest-environment jsdom
// Lesson walker (lessons spec §4.2): every bundled lesson is walked through the real app.
// A failure names the lesson, the step and the check; see tests/helpers/lesson-walker.ts.
import { describe, expect, it } from 'vitest';
import { loadLibrary, type Library } from '../src/lesson/library';
import type { Condition, Lesson, Modifier, Step } from '../src/lesson/types';
import { walkLesson } from './helpers/lesson-walker';

const TIMEOUT = 60_000;
const library = loadLibrary();
const bundled = Object.keys(library.lessons).sort();

describe('lesson walker: bundled lessons', () => {
  it('enumerates the lessons from the library', () => {
    expect(bundled).toContain('u01-sound-as-a-wave');
  });

  for (const id of bundled) {
    it(`walks ${id}: solvable, responsive, clean exit at every step and after completion`, async () => {
      const failures = await walkLesson(library, id);
      expect(failures, `\n${failures.join('\n')}\n`).toEqual([]);
    }, TIMEOUT);
  }
});

// ---- fixture library (walker self-test) ----

function fixtureLibrary(lessons: Lesson[]): Library {
  const base = loadLibrary();
  const lib = loadLibrary({
    courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'y', lessons: lessons.map((l) => l.id) }] }] },
    lessonJson: Object.fromEntries(lessons.map((l) => [l.id, l])),
    widgetConcepts: {},
  });
  for (const l of lessons) expect(lib.lessons[l.id].errors, l.id).toEqual([]);
  return lib;
}

const scope = {
  id: 'scope', type: 'oscilloscope', props: { mode: 'computed', windowMs: 10 },
  bind: { frequencyHz: 'track.A.sounding.hz', amplitude: 'track.A.param.amp', phaseRad: 'track.A.param.phase' },
};
const follow: Modifier = { type: 'set', target: 'track.A.param.follow', value: 1 };
const knob = (n: number, target: string): Modifier => ({ type: 'knobAssign', knob: n, target });
const freqKnob: Modifier[] = [knob(2, 'track.A.param.freq'), { type: 'limit', target: 'track.A.param.freq', min: 110, max: 880 }];
const ampKnob: Modifier[] = [knob(3, 'track.A.param.amp'), { type: 'limit', target: 'track.A.param.amp', min: 0, max: 1 }];

let n = 0;
const step = (check: Condition | undefined, modifiers: Modifier[] = [], extra: Partial<Step> = {}): Step => {
  n++;
  return { id: `s${n}`, kind: 'apply', title: `Step ${n}`, body: 'Do it.', modifiers, ...(check ? { check } : {}), ...extra };
};

const lessonOf = (id: string, steps: Step[], extra: Partial<Lesson> = {}): Lesson => ({
  protocol: 1, id, unit: 'u01', title: id, objective: 'o', concepts: [], prerequisites: [], competence: 'explore', unlocks: [],
  setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { wave: 0, follow: 0, freq: 220, amp: 0.5, phase: 0 } }, transport: 'stopped' },
  steps,
  ...extra,
});

describe('lesson walker: self-test on a fixture library', () => {
  it('solves every condition op and completes', async () => {
    n = 0;
    const lesson = lessonOf('all-ops', [
      { ...step(undefined, [{ type: 'drone', track: 'A', on: true }]), kind: 'hear', widgets: [scope] },
      step({ op: 'between', target: 'track.A.param.freq', min: 400, max: 500 }, freqKnob),
      step({ op: 'equals', target: 'track.A.param.amp', value: 0.8, tolerance: 0.05 }, ampKnob),
      step({ op: 'changed', target: 'track.A.param.phase' }, [knob(4, 'track.A.param.phase'), { type: 'limit', target: 'track.A.param.phase', min: 0, max: 6.283185 }]),
      step({ op: 'changedBy', target: 'track.A.param.freq', ratio: 2 }, [{ type: 'set', target: 'track.A.param.freq', value: 220 }]),
      step({ op: 'changedBy', target: 'track.A.param.amp', delta: 0.3 }, ampKnob),
      { ...step({ op: 'quiz', result: 'correct' }), kind: 'predict', quiz: { question: 'Which?', choices: ['a', 'b', 'c'], answer: 2 } },
      step({ op: 'noteOn', count: 2 }, [follow]),
      step({ op: 'notesPlayed', notes: [60, 64, 67], ordered: true }, [follow]),
      step({ op: 'notesPlayed', pitchClasses: [0, 4, 7], count: 4 }, [follow]),
      step({ op: 'interval', semitones: 7 }, [follow]),
      step({ op: 'interval', semitones: 4, simultaneous: true }, [follow]),
      step({ op: 'pitchClasses', set: [0, 2, 4], exact: true }, [follow]),
      step({ op: 'equals', target: 'selected.sounding.note', value: 69 }, [follow]),
      step({ op: 'stepsOn', track: 'A', steps: [0, 4, 8, 12], exact: true }, [{ type: 'set', target: 'track.A.param.follow', value: 0 }]),
      step({ op: 'rhythm', track: 'A', steps: [2, 6], toleranceSteps: 1 }),
      step({ op: 'elapsed', s: 2 }),
      step({ op: 'holdFor', s: 1, cond: { op: 'all', conds: [
        { op: 'equals', target: 'track.A.param.freq', value: 330, tolerance: 5 },
        { op: 'between', target: 'track.A.param.amp', min: 0.2, max: 0.4 },
      ] } }, [...freqKnob, ...ampKnob]),
      step({ op: 'any', conds: [
        { op: 'equals', target: 'track.A.param.freq', value: 999 },
        { op: 'between', target: 'track.A.param.amp', min: 0.9, max: 1 },
      ] }, [...freqKnob, ...ampKnob]),
      step({ op: 'not', cond: { op: 'between', target: 'track.A.param.freq', min: 100, max: 300 } }, [...freqKnob, { type: 'set', target: 'track.A.param.freq', value: 220 }]),
      { ...step({ op: 'noteOn', count: 1 }, [follow, { type: 'drone', track: 'A', on: false }]), kind: 'play', advance: 'manual' },
    ], { finish: { keep: ['track.A.param.follow'], set: [{ target: 'track.A.param.follow', value: 1 }] } });
    const failures = await walkLesson(fixtureLibrary([lesson]), 'all-ops');
    expect(failures, `\n${failures.join('\n')}\n`).toEqual([]);
  }, TIMEOUT);

  it('fails responsiveness when a follow = 1 play step binds the scope to param.freq', async () => {
    const u01 = structuredClone(library.lessons['u01-sound-as-a-wave'].lesson);
    const broken: Lesson = { ...u01, id: 'broken' };
    const play = broken.steps[broken.steps.length - 1];
    expect(play.kind).toBe('play');
    play.widgets = [{ ...scope, bind: { ...scope.bind, frequencyHz: 'track.A.param.freq' } }];
    const failures = await walkLesson(fixtureLibrary([broken]), 'broken');
    expect(failures).toEqual([expect.stringMatching(/^broken step \d+\/\d+ "play" \(play\): responsiveness \(keys\): .*frequencyHz←track\.A\.param\.freq/)]);
  }, TIMEOUT);

  it('fails responsiveness when an assigned knob moves nothing on screen', async () => {
    n = 0;
    const lesson = lessonOf('mute-knob', [
      { ...step({ op: 'changed', target: 'track.A.param.wave' }, [knob(4, 'track.A.param.wave'), { type: 'set', target: 'track.A.param.wave', value: 0 }]), widgets: [scope] },
      { ...step({ op: 'noteOn' }, [follow]), kind: 'play' },
    ]);
    const failures = await walkLesson(fixtureLibrary([lesson]), 'mute-knob');
    expect(failures).toEqual([expect.stringMatching(/^mute-knob step 1\/2 "s1" \(apply\): responsiveness \(K4 → track\.A\.param\.wave\): turning the knob changed no bound prop/)]);
  }, TIMEOUT);

  it('fails lifecycle when a knob moves a param the lesson never snapshots', async () => {
    n = 0;
    const lesson = lessonOf('leaky', [
      { ...step({ op: 'changed', target: 'track.A.param.amp' }, ampKnob), widgets: [scope] },
      { ...step({ op: 'noteOn' }, [follow]), kind: 'play' },
    ], { setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { follow: 0 } } } });
    const failures = await walkLesson(fixtureLibrary([lesson]), 'leaky');
    expect(failures).toContainEqual(expect.stringMatching(/^leaky step 1\/2 "s1" \(apply\): lifecycle \(exit here\): track\.A\.param\.amp is .*expected .*\(start value\)/));
    expect(failures).toContainEqual(expect.stringMatching(/^leaky lifecycle \(after completion\): track\.A\.param\.amp is/));
  }, TIMEOUT);

  it('passes changedBy on a param neither setup nor modifiers set (reads the plugin default)', async () => {
    n = 0;
    const lesson = lessonOf('unset-param', [
      { ...step({ op: 'changedBy', target: 'track.A.param.amp', delta: 0.3 }, ampKnob), widgets: [scope] },
      { ...step({ op: 'noteOn' }, [follow]), kind: 'play' },
    ], { setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { follow: 0 } } } });
    const failures = await walkLesson(fixtureLibrary([lesson]), 'unset-param');
    expect(failures.filter((f) => /walk:|undefined|NaN/.test(f))).toEqual([]);
  }, TIMEOUT);

  it('reports the step whose check the solver cannot satisfy', async () => {
    n = 0;
    const lesson = lessonOf('stuck', [
      { ...step({ op: 'equals', target: 'track.A.param.freq', value: 1000 }, freqKnob), widgets: [scope] },
      { ...step({ op: 'noteOn' }, [follow]), kind: 'play' },
    ]);
    const failures = await walkLesson(fixtureLibrary([lesson]), 'stuck');
    expect(failures[0]).toMatch(/^stuck step 1\/2 "s1" \(apply\): walk: the check equals track\.A\.param\.freq = 1000 did not pass.*K2 \(→ track\.A\.param\.freq, range 110\.\.880\) has no position/);
  }, TIMEOUT);
});
