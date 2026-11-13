import { describe, it, expect } from 'vitest';
import type { Lesson, Step } from '../src/lesson/types';
import {
  initialLessonState,
  reduceLesson,
  modifiersFor,
  lessonScope,
  canAdvance,
  touchedPaths,
  type LessonState,
  type LessonEvent,
  type LessonEffect,
} from '../src/lesson/runtime';

function makeLab(init: Record<string, unknown>) {
  const values: Record<string, unknown> = { ...init };
  return { values, get: (p: string) => values[p] };
}

const steps: Step[] = [
  {
    id: 'hear',
    kind: 'hear',
    title: 'Hear',
    body: 'Listen.',
    grant: ['view.sound'],
    modifiers: [
      { type: 'drone', track: 'A', on: true },
      { type: 'view', view: 'sound' },
    ],
  },
  {
    id: 'predict',
    kind: 'predict',
    title: 'Predict',
    body: '?',
    quiz: { question: 'q', choices: ['a', 'b', 'c'], answer: 1 },
  },
  {
    id: 'freq',
    kind: 'modify',
    title: 'Freq',
    body: 'Turn K2',
    grant: ['param.lab.freq'],
    modifiers: [
      { type: 'knobAssign', knob: 2, target: 'track.A.param.freq' },
      { type: 'limit', target: 'track.A.param.freq', min: 110, max: 880 },
      { type: 'set', target: 'track.A.param.freq', value: 220 },
      { type: 'drone', track: 'A', on: true },
      { type: 'ghost', widget: 'scope', props: { frequencyHz: 440 } },
    ],
    check: { op: 'changedBy', target: 'track.A.param.freq', ratio: 1.5 },
    hints: [
      { afterS: 20, text: 'K2 is the second knob.' },
      { afterS: 40, text: 'Turn it a lot.' },
    ],
  },
  {
    id: 'auto',
    kind: 'modify',
    title: 'Amp',
    body: 'Turn amp',
    grant: ['param.lab.amp'],
    modifiers: [{ type: 'preset', track: 'A', id: 'lab', params: { amp: 0.5, wave: 0 } }],
    check: { op: 'changed', target: 'track.A.param.amp' },
    advance: 'auto',
  },
  { id: 'done', kind: 'explain', title: 'Done', body: 'Bye' },
];

const lesson: Lesson = {
  protocol: 1,
  id: 'u01-test',
  unit: 'u01',
  title: 'Test',
  objective: 'o',
  concepts: [],
  prerequisites: [],
  competence: 'explore',
  setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { freq: 220, amp: 0.5 } }, transport: 'stopped' },
  scope: ['view.track'],
  unlocks: ['param.lab.freq', 'param.lab.amp'],
  steps,
};

function run(state: LessonState, ev: LessonEvent) {
  return reduceLesson(state, ev, lesson);
}

function startedAt(stepIndex: number, lab = makeLab({})) {
  let r = run(initialLessonState(), { type: 'start', lesson, now: 0, lab });
  while (r.state.stepIndex < stepIndex) {
    // force pass to walk forward
    r = run({ ...r.state, passed: true }, { type: 'next', now: 0, lab });
  }
  return r;
}

const applyOf = (effects: LessonEffect[]) => effects.find((e) => e.type === 'apply');

describe('lesson runtime', () => {
  it('start enters step 0 and applies setup + step modifiers', () => {
    const lab = makeLab({ 'track.A.param.freq': 440 });
    const { state, effects } = run(initialLessonState(), { type: 'start', lesson, now: 1000, lab });
    expect(state.lessonId).toBe('u01-test');
    expect(state.stepIndex).toBe(0);
    expect(state.enteredAt).toBe(1000);
    const apply = applyOf(effects);
    expect(apply && apply.type === 'apply' && apply.plan.drones).toEqual({ A: true });
    expect(apply && apply.type === 'apply' && apply.plan.view).toBe('sound');
    expect(apply && apply.type === 'apply' && apply.plan.sets).toContainEqual({ path: 'track.A.param.freq', value: 220 });
    expect(apply && apply.type === 'apply' && apply.plan.sets).toContainEqual({ path: 'selected.track', value: 'A' });
  });

  it('next is refused until the check passes', () => {
    const lab = makeLab({ 'track.A.param.freq': 300 });
    const r0 = startedAt(2, lab);
    expect(r0.state.stepIndex).toBe(2);
    // entry value is the set value (220), not the pre-step value
    expect(r0.state.entryValues['track.A.param.freq']).toBe(220);
    lab.values['track.A.param.freq'] = 220;
    expect(canAdvance(r0.state, lesson)).toBe(false);
    const refused = run(r0.state, { type: 'next', now: 10, lab });
    expect(refused.state.stepIndex).toBe(2);
    expect(refused.effects).toEqual([]);

    lab.values['track.A.param.freq'] = 250;
    const t1 = run(r0.state, { type: 'tick', now: 100, lab });
    expect(t1.state.passed).toBe(false);
    lab.values['track.A.param.freq'] = 440;
    const t2 = run(t1.state, { type: 'tick', now: 200, lab });
    expect(t2.state.passed).toBe(true);
    expect(t2.state.stepIndex).toBe(2); // manual advance
    const n = run(t2.state, { type: 'next', now: 300, lab });
    expect(n.state.stepIndex).toBe(3);
  });

  it('a passed check stays passed', () => {
    const lab = makeLab({});
    const r0 = startedAt(2, lab);
    lab.values['track.A.param.freq'] = 440;
    const t = run(r0.state, { type: 'tick', now: 1, lab });
    lab.values['track.A.param.freq'] = 220;
    expect(run(t.state, { type: 'tick', now: 2, lab }).state.passed).toBe(true);
  });

  it('kinds hear/observe/explain/play without a check can always advance', () => {
    const r = startedAt(0);
    expect(canAdvance({ ...r.state, passed: false }, lesson)).toBe(true);
  });

  it('quiz answer advances a quiz-gated step', () => {
    const lab = makeLab({});
    const r0 = startedAt(1, lab);
    expect(r0.state.passed).toBe(false);
    expect(run(r0.state, { type: 'next', now: 0, lab }).state.stepIndex).toBe(1);
    const a = run(r0.state, { type: 'answer', choice: 2, now: 5, lab });
    expect(a.state.quizAnswer).toBe(2);
    expect(a.state.passed).toBe(true);
    expect(run(a.state, { type: 'next', now: 6, lab }).state.stepIndex).toBe(2);
  });

  it('auto advance happens on check pass', () => {
    const lab = makeLab({ 'track.A.param.amp': 0.5 });
    const r0 = startedAt(3, lab);
    expect(r0.state.entryValues['track.A.param.amp']).toBe(0.5);
    lab.values['track.A.param.amp'] = 0.8;
    const t = run(r0.state, { type: 'tick', now: 50, lab });
    expect(t.state.stepIndex).toBe(4);
    expect(t.state.enteredAt).toBe(50);
    expect(applyOf(t.effects)).toBeTruthy();
  });

  it('hints appear after afterS', () => {
    const lab = makeLab({});
    const r0 = startedAt(2, lab);
    const enter = r0.state.enteredAt;
    expect(r0.state.hintsShown).toBe(0);
    expect(run(r0.state, { type: 'tick', now: enter + 19_999, lab }).state.hintsShown).toBe(0);
    const h1 = run(r0.state, { type: 'tick', now: enter + 20_000, lab });
    expect(h1.state.hintsShown).toBe(1);
    expect(run(h1.state, { type: 'tick', now: enter + 41_000, lab }).state.hintsShown).toBe(2);
  });

  it('noteOn events are logged since step entry', () => {
    const lab = makeLab({});
    const r0 = startedAt(0, lab);
    const n = run(r0.state, { type: 'noteOn', note: 60 });
    expect(n.state.log).toEqual([{ type: 'noteOn', note: 60 }]);
    const next = run(n.state, { type: 'next', now: 1, lab });
    expect(next.state.log).toEqual([]);
  });

  it('back re-applies the previous step modifiers', () => {
    const lab = makeLab({});
    const r3 = startedAt(3, lab);
    const b = run(r3.state, { type: 'back', now: 70, lab });
    expect(b.state.stepIndex).toBe(2);
    expect(b.state.passed).toBe(false);
    expect(b.state.enteredAt).toBe(70);
    const apply = applyOf(b.effects);
    expect(apply).toEqual({ type: 'apply', plan: modifiersFor(steps[2]) });
    // back on step 0 is a no-op
    const s0 = startedAt(0, lab);
    expect(run(s0.state, { type: 'back', now: 1, lab }).state.stepIndex).toBe(0);
  });

  it('exit returns a restore plan equal to the start snapshot', () => {
    const before = {
      'track.A.param.freq': 330,
      'track.A.param.amp': 0.9,
      'track.A.param.wave': 3,
      'track.A.instrument': 'fm4',
      'selected.track': 'C',
      'transport.playing': true,
    };
    const lab = makeLab(before);
    const r0 = run(initialLessonState(), { type: 'start', lesson, now: 0, lab });
    expect(r0.state.snapshot).toEqual(before);
    lab.values['track.A.param.freq'] = 500;
    const e = run(r0.state, { type: 'exit' });
    const restore = e.effects.find((x) => x.type === 'restore');
    expect(restore && restore.type === 'restore' && Object.fromEntries(restore.plan.sets.map((s) => [s.path, s.value]))).toEqual(before);
    expect(e.state.lessonId).toBeNull();
  });

  it('touchedPaths covers setup, set and preset targets', () => {
    expect(touchedPaths(lesson).sort()).toEqual(
      ['selected.track', 'track.A.instrument', 'track.A.param.amp', 'track.A.param.freq', 'track.A.param.wave', 'transport.playing'].sort(),
    );
  });

  it('finishing the last step emits unlocks and restores', () => {
    const lab = makeLab({ 'track.A.param.freq': 100 });
    const r4 = startedAt(4, lab);
    const f = run(r4.state, { type: 'next', now: 1, lab });
    expect(f.effects).toContainEqual({ type: 'complete', complete: 'u01-test', unlocks: ['param.lab.freq', 'param.lab.amp'] });
    expect(f.effects.some((x) => x.type === 'restore')).toBe(true);
    expect(f.state.lessonId).toBeNull();
  });

  it('completion restores the snapshot, then re-applies finish.keep final values, then finish.set', () => {
    const fin: Lesson = {
      ...lesson,
      finish: { keep: ['track.A.param.freq'], set: [{ target: 'track.A.param.follow', value: 1 }] },
    };
    const lab = makeLab({ 'track.A.param.freq': 330, 'track.A.param.amp': 0.9, 'track.A.param.follow': 0 });
    let r = reduceLesson(initialLessonState(), { type: 'start', lesson: fin, now: 0, lab }, fin);
    while (r.state.stepIndex < 4) r = reduceLesson({ ...r.state, passed: true }, { type: 'next', now: 0, lab }, fin);
    lab.values['track.A.param.freq'] = 660; // the learner's final value
    lab.values['track.A.param.amp'] = 0.2;
    const f = reduceLesson(r.state, { type: 'next', now: 1, lab }, fin);
    const restore = f.effects.find((x) => x.type === 'restore');
    const sets = restore && restore.type === 'restore' ? restore.plan.sets : [];
    const final = Object.fromEntries(sets.map((s) => [s.path, s.value])); // later sets win
    expect(final['track.A.param.amp']).toBe(0.9); // restored
    expect(final['track.A.param.freq']).toBe(660); // kept
    expect(final['track.A.param.follow']).toBe(1); // set
    expect(sets.at(-1)).toEqual({ path: 'track.A.param.follow', value: 1 });
  });

  it('start can resume at a saved step, applying the sets of the earlier steps', () => {
    const lab = makeLab({ 'track.A.param.freq': 440 });
    const r = run(initialLessonState(), { type: 'start', lesson, now: 5, lab, at: 3 });
    expect(r.state.stepIndex).toBe(3);
    expect(r.state.snapshot['track.A.param.freq']).toBe(440);
    const apply = applyOf(r.effects);
    const sets = apply && apply.type === 'apply' ? apply.plan.sets : [];
    expect(sets).toContainEqual({ path: 'selected.track', value: 'A' }); // setup
    expect(sets).toContainEqual({ path: 'track.A.param.freq', value: 220 }); // step 2 set
    expect(sets).toContainEqual({ path: 'track.A.param.wave', value: 0 }); // step 3 preset
    // out of range restarts from step 1
    expect(run(initialLessonState(), { type: 'start', lesson, now: 5, lab, at: 9 }).state.stepIndex).toBe(0);
  });

  it('grants accumulate across steps', () => {
    const base = ['view.learn'];
    expect(lessonScope(lesson, 0, base)).toEqual(['view.track', 'view.sound']);
    expect(lessonScope(lesson, 1, base)).toEqual(['view.track', 'view.sound']);
    expect(lessonScope(lesson, 2, base)).toEqual(['view.track', 'view.sound', 'param.lab.freq']);
    expect(lessonScope(lesson, 3, base)).toEqual(['view.track', 'view.sound', 'param.lab.freq', 'param.lab.amp']);
    // default scope = baseCaps when lesson.scope is absent
    expect(lessonScope({ ...lesson, scope: undefined }, 0, base)).toEqual(['view.learn', 'view.sound']);
  });

  it('modifiersFor builds a plan', () => {
    const plan = modifiersFor(steps[2]);
    expect(plan.sets).toEqual([{ path: 'track.A.param.freq', value: 220 }]);
    expect(plan.limits).toEqual({ 'track.A.param.freq': [110, 880] });
    expect(plan.knobAssign).toEqual({ 2: 'track.A.param.freq' });
    expect(plan.drones).toEqual({ A: true });
    expect(plan.ghosts).toEqual({ scope: { frequencyHz: 440 } });
    expect(plan.view).toBeNull();
    expect(modifiersFor(steps[3]).sets).toEqual([
      { path: 'track.A.instrument', value: 'lab' },
      { path: 'track.A.param.amp', value: 0.5 },
      { path: 'track.A.param.wave', value: 0 },
    ]);
  });

  it('modifiersFor: metronome plans a click (accent defaults on); transport and tempo become sets', () => {
    const step: Step = {
      id: 'm', kind: 'hear', title: 'm', body: 'm',
      modifiers: [{ type: 'metronome', on: true }, { type: 'transport', play: true }, { type: 'tempo', bpm: 90 }],
    };
    const plan = modifiersFor(step);
    expect(plan.metronome).toEqual({ on: true, accent: true });
    expect(plan.sets).toEqual([{ path: 'transport.playing', value: true }, { path: 'transport.tempo', value: 90 }]);
    expect(modifiersFor({ ...step, modifiers: [{ type: 'metronome', on: true, accent: false }] }).metronome)
      .toEqual({ on: true, accent: false });
    expect(modifiersFor(steps[2]).metronome).toBeNull();
    const lesson = { protocol: 1, id: 'x', unit: 'u', title: 't', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [], steps: [step] } as Lesson;
    expect(touchedPaths(lesson)).toEqual(expect.arrayContaining(['transport.playing', 'transport.tempo']));
  });
});
