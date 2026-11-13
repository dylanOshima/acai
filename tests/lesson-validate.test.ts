import { describe, expect, it } from 'vitest';
import type { Course, Lesson } from '../src/lesson/types';
import { isValidTarget, isWritableTarget, validateCourse, validateLesson, type WidgetSchemas } from '../src/lesson/validate';
import type { ConceptRegistry, LessonConceptOptions } from '../src/lesson/concepts';

const featureIds = new Set([
  'view.track', 'view.sound', 'view.learn', 'view.map', 'track.select', 'instrument.lab',
  'param.lab.freq', 'param.lab.amp', 'param.lab.phase', 'widget.oscilloscope', 'widget.readout',
]);

const widgetSchemas: WidgetSchemas = {
  oscilloscope: {
    windowMs: { kind: 'number', default: 10 },
    showPeriod: { kind: 'boolean' },
    mode: { kind: 'enum', values: ['measured', 'computed'] },
    frequencyHz: { kind: 'number', bindable: true },
    amplitude: { kind: 'number', bindable: true },
    phaseRad: { kind: 'number', bindable: true },
  },
  readout: { label: { kind: 'string' }, value: { kind: 'number', bindable: true } },
};

const course: Course = {
  protocol: 1,
  baseline: ['view.track', 'view.learn', 'view.map', 'track.select', 'instrument.lab'],
  stages: [{ id: 'I', title: 'Physics', units: [
    { id: 'u00', title: 'Intro', lessons: ['u00-intro'] },
    { id: 'u01', title: 'Sound as a Wave', lessons: ['u01-sound-as-a-wave'] },
  ] }],
};

const validLesson = (): Lesson => ({
  protocol: 1,
  id: 'u01-sound-as-a-wave',
  unit: 'u01',
  title: 'Sound as a Wave',
  objective: 'Generate a sine wave.',
  concepts: ['oscillation'],
  prerequisites: ['u00-intro'],
  competence: 'explore',
  setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { freq: 220 } }, transport: 'stopped' },
  scope: ['view.track', 'view.sound', 'widget.oscilloscope'],
  unlocks: ['param.lab.freq', 'view.sound'],
  steps: [
    {
      id: 'hear', kind: 'hear', title: 'Listen', body: 'Listen.',
      widgets: [{ id: 'scope', type: 'oscilloscope',
        props: { windowMs: 10, showPeriod: true, mode: 'computed' },
        bind: { frequencyHz: 'track.A.param.freq', amplitude: 'selected.param.amp' } }],
      modifiers: [{ type: 'drone', track: 'A', on: true }, { type: 'view', view: 'sound' }],
    },
    {
      id: 'freq', kind: 'modify', title: 'Turn', body: 'Turn **K2**.',
      grant: ['param.lab.freq'],
      highlight: ['knob.2', 'pad.B1', 'param.lab.freq', 'widget:scope'],
      modifiers: [
        { type: 'knobAssign', knob: 2, target: 'track.A.param.freq' },
        { type: 'limit', target: 'track.A.param.freq', min: 110, max: 880 },
        { type: 'set', target: 'transport.tempo', value: 120 },
        { type: 'ghost', widget: 'scope', props: { frequencyHz: 440 } },
        { type: 'snapshot', slot: 'A' },
        { type: 'preset', track: 'A', id: 'lab', params: { freq: 440 } },
      ],
      quiz: { question: 'Q?', choices: ['a', 'b', 'c'], answer: 1 },
      check: { op: 'all', conds: [
        { op: 'changedBy', target: 'track.A.param.freq', ratio: 1.5 },
        { op: 'holdFor', s: 1, cond: { op: 'between', target: 'track.A.param.amp', min: 0, max: 1 } },
        { op: 'not', cond: { op: 'equals', target: 'lesson.answer.hear', value: 0 } },
        { op: 'any', conds: [{ op: 'noteOn', count: 2 }, { op: 'quiz', result: 'correct' }, { op: 'elapsed', s: 5 }] },
        { op: 'stepsOn', track: 'A', steps: [0, 4] },
        { op: 'changed', target: 'notes.active' },
        { op: 'notesPlayed', notes: [60, 64], ordered: true },
        { op: 'interval', semitones: 7, simultaneous: true },
        { op: 'pitchClasses', set: [0, 4, 7], exact: true },
        { op: 'rhythm', track: 'A', steps: [0, 4], toleranceSteps: 1 },
      ] },
      hints: [{ afterS: 20, text: 'K2.' }],
      reveal: 'Hz.',
      advance: 'manual',
    },
  ],
});

const opts = { featureIds, widgetSchemas, isValidTarget, course };

const expectErrorAt = (errors: string[], path: string) => {
  expect(errors.length).toBeGreaterThan(0);
  expect(errors.some((e) => e.includes(path)), `expected an error at ${path}, got:\n${errors.join('\n')}`).toBe(true);
};

describe('isValidTarget', () => {
  it.each([
    'track.A.param.freq', 'track.H.volume', 'track.C.mute', 'track.B.instrument', 'selected.param.cutoff',
    'selected.track', 'transport.tempo', 'transport.playing', 'transport.bar', 'transport.step',
    'lesson.var.key', 'pattern.bars', 'pattern.lane.D', 'notes.active', 'lesson.answer.freq',
    'track.A.sounding.hz', 'track.H.sounding.note', 'selected.sounding.hz', 'selected.sounding.note', 'notes.recent', 'metronome.on',
  ])('accepts %s', (p) => expect(isValidTarget(p)).toBe(true));
  it.each([
    'track.I.volume', 'track.A.solo2', 'track.A.param.', 'selected.foo', 'transport.speed',
    'pattern.lane.Z', 'notes', 'lesson.answer.', 'bogus', '', 'track.A.sounding', 'track.A.sounding.x', 'selected.sounding', 'metronome', 'metronome.bpm',
  ])('rejects %s', (p) => expect(isValidTarget(p)).toBe(false));
});

describe('isWritableTarget', () => {
  it.each(['track.A.sounding.hz', 'selected.sounding.note', 'notes.recent', 'metronome.on', 'transport.bar', 'transport.step'])('rejects writes to %s', (p) =>
    expect(isWritableTarget(p)).toBe(false));
});

describe('validateLesson', () => {
  it('accepts a valid lesson', () => {
    expect(validateLesson(validLesson(), opts)).toEqual([]);
  });

  it('accepts a finish block and rejects a malformed one', () => {
    const l = validLesson();
    l.finish = { keep: ['track.A.param.freq'], set: [{ target: 'track.A.param.amp', value: 1 }] };
    expect(validateLesson(l, opts)).toEqual([]);
    const bad = validLesson() as unknown as Record<string, unknown>;
    bad.finish = { keep: ['notes.active', 3], set: [{ target: 'track.Z.param.x' }] };
    const errs = validateLesson(bad as unknown as Lesson, opts);
    expectErrorAt(errs, '$.finish.keep[0]');
    expectErrorAt(errs, '$.finish.keep[1]');
    expectErrorAt(errs, '$.finish.set[0].target');
    expectErrorAt(errs, '$.finish.set[0].value');
    const bad2 = validLesson() as unknown as Record<string, unknown>;
    bad2.finish = 'yes';
    expectErrorAt(validateLesson(bad2 as unknown as Lesson, opts), '$.finish');
  });

  it('rejects unknown widget type', () => {
    const l = validLesson();
    l.steps[0].widgets![0].type = 'nopescope';
    expectErrorAt(validateLesson(l, opts), '$.steps[0].widgets[0].type');
  });

  it('rejects unknown feature id', () => {
    const l = validLesson();
    l.unlocks = ['param.lab.freq', 'param.lab.warp'];
    expectErrorAt(validateLesson(l, opts), '$.unlocks[1]');
    const l2 = validLesson();
    l2.steps[1].highlight = ['knob.9'];
    expectErrorAt(validateLesson(l2, opts), '$.steps[1].highlight[0]');
  });

  it('rejects bad target path', () => {
    const l = validLesson();
    l.steps[0].widgets![0].bind = { frequencyHz: 'track.Z.param.freq' };
    expectErrorAt(validateLesson(l, opts), '$.steps[0].widgets[0].bind.frequencyHz');
    const l2 = validLesson();
    (l2.steps[1].modifiers![1] as { target: string }).target = 'transport.speed';
    expectErrorAt(validateLesson(l2, opts), '$.steps[1].modifiers[1].target');
  });

  it('rejects unknown condition op', () => {
    const l = validLesson();
    (l.steps[1].check as { conds: unknown[] }).conds[0] = { op: 'wiggled', target: 'track.A.param.freq' };
    expectErrorAt(validateLesson(l, opts), '$.steps[1].check.conds[0].op');
  });

  it('rejects malformed new condition ops', () => {
    const bad = (check: unknown) => {
      const l = validLesson();
      (l.steps[0] as { check?: unknown }).check = check;
      return validateLesson(l, opts);
    };
    expectErrorAt(bad({ op: 'notesPlayed' }), '$.steps[0].check');
    expectErrorAt(bad({ op: 'notesPlayed', notes: ['a'] }), '$.steps[0].check.notes');
    expectErrorAt(bad({ op: 'interval' }), '$.steps[0].check.semitones');
    expectErrorAt(bad({ op: 'pitchClasses', set: 'x' }), '$.steps[0].check.set');
    expectErrorAt(bad({ op: 'rhythm', track: 'Z', steps: [0] }), '$.steps[0].check.track');
    expectErrorAt(bad({ op: 'rhythm', track: 'A', steps: [-1] }), '$.steps[0].check.steps');
  });

  it('rejects duplicate step id', () => {
    const l = validLesson();
    l.steps[1].id = 'hear';
    expectErrorAt(validateLesson(l, opts), '$.steps[1].id');
  });

  it('rejects quiz answer out of range', () => {
    const l = validLesson();
    l.steps[1].quiz!.answer = 3;
    expectErrorAt(validateLesson(l, opts), '$.steps[1].quiz.answer');
  });

  it('rejects wrong protocol', () => {
    const l = validLesson() as unknown as { protocol: number };
    l.protocol = 2;
    expectErrorAt(validateLesson(l as unknown as Lesson, opts), '$.protocol');
  });

  it('rejects unknown step kind, bad enum prop, unknown modifier, missing prerequisite', () => {
    const l = validLesson() as any;
    l.steps[0].kind = 'dance';
    l.steps[0].widgets[0].props.mode = 'sideways';
    l.steps[1].modifiers.push({ type: 'explode' });
    l.prerequisites = ['u99-nope'];
    const errors = validateLesson(l, opts);
    expectErrorAt(errors, '$.steps[0].kind');
    expectErrorAt(errors, '$.steps[0].widgets[0].props.mode');
    expectErrorAt(errors, '$.steps[1].modifiers[6].type');
    expectErrorAt(errors, '$.prerequisites[0]');
  });

  it('rejects highlight of an unknown widget instance and non-bindable binds', () => {
    const l = validLesson() as any;
    l.steps[1].highlight = ['widget:nope'];
    l.steps[0].widgets[0].bind = { windowMs: 'transport.tempo' };
    const errors = validateLesson(l, { ...opts, widgetSchemas: { ...widgetSchemas,
      oscilloscope: { ...widgetSchemas.oscilloscope, windowMs: { kind: 'number', bindable: false } } } });
    expectErrorAt(errors, '$.steps[1].highlight[0]');
    expectErrorAt(errors, '$.steps[0].widgets[0].bind.windowMs');
  });

  it('accepts metronome, transport and tempo modifiers', () => {
    const l = validLesson();
    l.steps[0].modifiers!.push(
      { type: 'metronome', on: true, accent: true },
      { type: 'metronome', on: false },
      { type: 'transport', play: true },
      { type: 'tempo', bpm: 120 },
    );
    expect(validateLesson(l, opts)).toEqual([]);
  });

  it('rejects malformed metronome, transport and tempo modifiers', () => {
    const l = validLesson() as any;
    l.steps[0].modifiers = [
      { type: 'metronome' },
      { type: 'metronome', on: true, accent: 'yes' },
      { type: 'transport', play: 'go' },
      { type: 'tempo' },
      { type: 'tempo', bpm: 10 },
      { type: 'tempo', bpm: 999 },
    ];
    const errors = validateLesson(l, opts);
    expectErrorAt(errors, '$.steps[0].modifiers[0].on');
    expectErrorAt(errors, '$.steps[0].modifiers[1].accent');
    expectErrorAt(errors, '$.steps[0].modifiers[2].play');
    expectErrorAt(errors, '$.steps[0].modifiers[3].bpm');
    expectErrorAt(errors, '$.steps[0].modifiers[4].bpm');
    expectErrorAt(errors, '$.steps[0].modifiers[5].bpm');
  });

  it('rejects non-object input without throwing', () => {
    expectErrorAt(validateLesson(null as unknown as Lesson, opts), '$');
  });
});

describe('validateCourse', () => {
  it('accepts a valid course', () => {
    expect(validateCourse(course, { featureIds })).toEqual([]);
  });
  it('rejects wrong protocol, unknown baseline feature and duplicate unit id', () => {
    const c = JSON.parse(JSON.stringify(course));
    c.protocol = 0;
    c.baseline.push('view.nope');
    c.stages[0].units[1].id = 'u00';
    const errors = validateCourse(c, { featureIds });
    expectErrorAt(errors, '$.protocol');
    expectErrorAt(errors, '$.baseline[5]');
    expectErrorAt(errors, '$.stages[0].units[1].id');
  });

  it('rejects unknown baseline concept ids when concept ids are given', () => {
    const c = { ...course, baselineConcepts: ['cycle', 'wiggle'] };
    expectErrorAt(validateCourse(c, { featureIds, conceptIds: ['cycle'] }), '$.baselineConcepts[1]');
    expect(validateCourse({ ...course, baselineConcepts: ['cycle'] }, { featureIds, conceptIds: ['cycle'] })).toEqual([]);
  });
});

describe('validateLesson concept rules (spec §4.1)', () => {
  const registry: ConceptRegistry = {
    protocol: 1,
    concepts: [
      { id: 'cycle', term: 'cycle', definition: 'One full repetition.' },
      { id: 'period', term: 'period', definition: 'Time of one cycle.' },
      { id: 'hertz', term: 'hertz', aliases: ['Hz'], definition: 'Cycles per second.' },
      { id: 'cent', term: 'cent', definition: 'A hundredth of a semitone.' },
      { id: 'note-name', term: 'note name', definition: 'Letter name.' },
      { id: 'midi-number', term: 'MIDI number', definition: 'Key number.' },
    ],
  };
  const readoutFields = ['hz', 'note', 'cents', 'midi', 'period'];
  const schemas: WidgetSchemas = {
    ...widgetSchemas,
    readout: { frequencyHz: { kind: 'number', bindable: true }, fields: { kind: 'enum', values: readoutFields, default: readoutFields } },
  };
  const fieldConcept: Record<string, string> = { hz: 'hertz', note: 'note-name', cents: 'cent', midi: 'midi-number', period: 'period' };
  const widgetConcepts = {
    readout: (p: Record<string, unknown>) => (p.fields as string[]).map((f) => fieldConcept[f]),
    oscilloscope: (p: Record<string, unknown>) => (p.showPeriod ? ['period'] : []),
  };
  const conceptOpts = (extra: Partial<LessonConceptOptions> = {}) => ({
    featureIds, widgetSchemas: schemas, isValidTarget, course,
    concepts: { registry, widgetConcepts, ...extra },
  });

  const conceptLesson = (): Lesson => ({
    protocol: 1, id: 'u01-sound-as-a-wave', unit: 'u01', title: 'Waves', objective: 'o', concepts: [],
    prerequisites: [], competence: 'explore', unlocks: [],
    steps: [
      { id: 'a', kind: 'hear', title: 'Listen', body: 'Listen to the wave.',
        widgets: [{ id: 'scope', type: 'oscilloscope', props: { showPeriod: false } }] },
      { id: 'b', kind: 'observe', title: 'One cycle', body: 'Find one **cycle**. Its time is the **period**.',
        introduces: ['cycle', 'period'],
        widgets: [{ id: 'scope', type: 'oscilloscope', props: { showPeriod: true } }],
        reveal: 'Each cycle has the same period.' },
      { id: 'c', kind: 'explain', title: 'Hertz', body: 'Cycles per second are **hertz (Hz)**.',
        introduces: ['hertz'],
        widgets: [{ id: 'n', type: 'readout', props: { fields: ['hz', 'period'] }, bind: { frequencyHz: 'track.A.param.freq' } }],
        quiz: { question: 'How many Hz is one cycle per second?', choices: ['1 Hz', '2 Hz'], answer: 0 },
        hints: [{ afterS: 10, text: 'Count cycles per second.' }] },
    ],
  });

  it('accepts a lesson that introduces every concept before use', () => {
    expect(validateLesson(conceptLesson(), conceptOpts())).toEqual([]);
  });

  it('rejects a widget showing a concept not yet known (readout cents before "cent")', () => {
    const l = conceptLesson();
    l.steps[2].widgets![0].props = { fields: ['hz', 'cents'] };
    const errors = validateLesson(l, conceptOpts());
    expect(errors).toEqual(['$.steps[2].widgets[0]: widget "readout" shows concept "cent" before it is introduced']);
    const l2 = conceptLesson();
    l2.steps[0].widgets![0].props = { showPeriod: true }; // period marker before "period"
    expectErrorAt(validateLesson(l2, conceptOpts()), '$.steps[0].widgets[0]');
    const l3 = conceptLesson();
    delete l3.steps[2].widgets![0].props; // default fields show all five
    const all = validateLesson(l3, conceptOpts());
    expect(all.filter((e) => e.startsWith('$.steps[2].widgets[0]'))).toHaveLength(3); // note-name, cent, midi-number
  });

  it('rejects body text "cents" before "cent" is introduced (plural, case-insensitive)', () => {
    const l = conceptLesson();
    l.steps[2].body = 'Cycles per second are **hertz (Hz)**. Small steps are CENTS.';
    expect(validateLesson(l, conceptOpts())).toEqual(['$.steps[2].body: uses "CENTS" (concept "cent") before it is introduced']);
  });

  it('rejects terms in title, quiz and hints before they are known', () => {
    const l = conceptLesson();
    l.steps[0].title = 'Count the cycles';
    l.steps[0].quiz = { question: 'What is a period?', choices: ['x', 'In Hz'], feedback: { correct: 'One cycle.' } };
    l.steps[0].hints = [{ afterS: 5, text: 'Watch the period.' }];
    const errors = validateLesson(l, conceptOpts());
    expectErrorAt(errors, '$.steps[0].title');
    expectErrorAt(errors, '$.steps[0].quiz.question');
    expectErrorAt(errors, '$.steps[0].quiz.choices[1]');
    expectErrorAt(errors, '$.steps[0].quiz.feedback.correct');
    expectErrorAt(errors, '$.steps[0].hints[0].text');
  });

  it("lets reveal use the step's own introductions but not later ones", () => {
    const l = conceptLesson();
    l.steps[1].reveal = 'Each cycle has the same period, about 4.5 ms at 220 Hz.';
    expect(validateLesson(l, conceptOpts())).toEqual(['$.steps[1].reveal: uses "Hz" (concept "hertz") before it is introduced']);
  });

  it('does not match a term inside a longer word', () => {
    const l = conceptLesson();
    l.steps[0].body = 'About ten percent of a recycled tone.';
    expect(validateLesson(l, conceptOpts())).toEqual([]);
  });

  it('treats baseline and earlier-lesson concepts as known, and rejects introducing them again', () => {
    const l = conceptLesson();
    l.steps[0].body = 'One cycle per second is 1 Hz.';
    expect(validateLesson(l, conceptOpts({ baseline: ['hertz'], introducedEarlier: new Map([['cycle', 'u00-intro']]) })))
      .toEqual([
        '$.steps[1].introduces[0]: concept "cycle" is already introduced in lesson "u00-intro"',
        '$.steps[2].introduces[0]: concept "hertz" is already known from the course baseline',
      ]);
  });

  it('rejects an unknown introduces id', () => {
    const l = conceptLesson();
    l.steps[1].introduces = ['cycle', 'period', 'wiggle'];
    expectErrorAt(validateLesson(l, conceptOpts()), '$.steps[1].introduces[2]');
  });

  it('rejects a concept introduced twice in a lesson', () => {
    const l = conceptLesson();
    l.steps[2].introduces = ['hertz', 'cycle'];
    expect(validateLesson(l, conceptOpts())).toEqual(['$.steps[2].introduces[1]: concept "cycle" is already introduced in step "b"']);
  });

  it('skips concept rules when no registry is given', () => {
    const l = conceptLesson();
    l.steps[0].body = 'cents and Hz';
    expect(validateLesson(l, { ...opts, widgetSchemas: schemas })).toEqual([]);
  });
});

describe('keyboard highlightPcs', async () => {
  const { default: keyboard } = await import('../widgets/keyboard');
  const kbLesson = (highlightPcs: unknown): Lesson => ({
    ...validLesson(),
    steps: [{ id: 'a', kind: 'hear', title: 'Keys', body: 'Play the keys.', grant: ['widget.keyboard'],
      widgets: [{ id: 'kb', type: 'keyboard', props: { highlightPcs } }] }],
  });
  const opts = {
    featureIds: new Set([...featureIds, 'widget.keyboard']),
    widgetSchemas: { ...widgetSchemas, keyboard: keyboard.props },
    isValidTarget, course,
  };

  it('accepts a number array', () => {
    expect(validateLesson(kbLesson([0, 4, 7]), opts)).toEqual([]);
  });
  it('accepts a comma string', () => {
    expect(validateLesson(kbLesson('0,4,7'), opts)).toEqual([]);
  });
  it('rejects non-numeric entries', () => {
    expect(validateLesson(kbLesson(['x']), opts)).not.toEqual([]);
  });
});
