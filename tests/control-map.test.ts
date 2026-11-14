import { describe, it, expect } from 'vitest';
import {
  BINDABLE_ACTIONS,
  LOCKED_LABEL,
  createControlMap,
  defaultBindings,
  deserializeBindings,
  handleControl,
  handleNote,
  knobLabels,
  padLabels,
  serializeBindings,
  type ControlMapContext,
  type ControlMapState,
} from '../src/control-map/control-map';
import { ALL_CONTROLS, KNOB_CONTROLS, VIEWS, type Action, type ControlEvent, type ControlName, type Param, type View } from '../src/model';

const param = (id: string, min = 0, max = 1): Param => ({ id, label: id.toUpperCase(), min, max, default: min });

const LAB_PARAMS = ['wave', 'follow', 'freq', 'amp', 'phase', 'harmonics', 'rolloff', 'attack', 'decay'].map((id) =>
  param(id),
);
const DELAY_PARAMS = ['time', 'feedback', 'mix', 'tone', 'width', 'sync', 'extra'].map((id) => param(id));

/** Every feature, as with Explore-all. */
const ALL_FEATURES = new Set<string>([
  ...VIEWS.map((v) => `view.${v}`),
  'track.select', 'track.mute', 'track.volume', 'track.solo', 'track.transpose',
  'pattern.select', 'pattern.bars',
  'step.edit', 'step.vel', 'step.len',
  'rec.live', 'transport.tempo', 'ui.explore-all',
  'instrument.lab', 'instrument.acid', 'instrument.fm4',
  'effect.delay', 'effect.reverb',
  ...LAB_PARAMS.map((p) => `param.lab.${p.id}`),
  ...DELAY_PARAMS.map((p) => `param.delay.${p.id}`),
]);

const capsOf = (ids: Iterable<string>) => {
  const set = new Set(ids);
  return { has: (id: string) => set.has(id) };
};
const without = (...ids: string[]) => capsOf([...ALL_FEATURES].filter((id) => !ids.includes(id)));

function makeCtx(over: Partial<ControlMapContext> = {}): ControlMapContext {
  return {
    caps: capsOf(ALL_FEATURES),
    selectedTrack: 0,
    stepPage: 0,
    patternBars: 2,
    instrumentId: 'lab',
    instrumentParams: LAB_PARAMS,
    effectId: 'delay',
    effectParams: DELAY_PARAMS,
    instruments: ['lab', 'acid', 'fm4', 'drums808'],
    effects: ['delay', 'reverb', 'filter'],
    learnSelection: null,
    lesson: null,
    ...over,
  };
}

const press = (control: ControlName): ControlEvent => ({ control, type: 'press', velocity: 100 });
const release = (control: ControlName): ControlEvent => ({ control, type: 'release' });
const turn = (control: ControlName, value: number): ControlEvent => ({ control, type: 'value', value });

function run(state: ControlMapState, events: ControlEvent[], ctx = makeCtx()) {
  let actions: Action[] = [];
  for (const e of events) ({ state, actions } = handleControl(state, e, ctx));
  return { state, actions };
}

const inView = (view: View): ControlMapState => ({ ...createControlMap(), view });
const act = (view: View, e: ControlEvent, ctx = makeCtx()) => handleControl(inView(view), e, ctx).actions;

describe('view cycling (Rew / FF)', () => {
  it('starts in TRACK view and cycles through every view with ff', () => {
    let state = createControlMap();
    expect(state.view).toBe('track');
    const seen: View[] = [];
    for (let i = 0; i < VIEWS.length; i++) {
      const r = run(state, [press('ff')]);
      state = r.state;
      expect(r.actions).toEqual([{ type: 'setView', view: state.view }]);
      seen.push(state.view);
    }
    expect(seen).toEqual(['step', 'sound', 'fx', 'learn', 'map', 'track']);
  });

  it('rew goes backwards and wraps', () => {
    const { state } = run(createControlMap(), [press('rew')]);
    expect(state.view).toBe('map');
  });

  it('ff skips a locked view', () => {
    const ctx = makeCtx({ caps: without('view.step', 'view.sound') });
    const { state } = run(createControlMap(), [press('ff')], ctx);
    expect(state.view).toBe('fx');
  });

  it('stays put (no action) when no other view is unlocked', () => {
    const ctx = makeCtx({ caps: capsOf(['view.track']) });
    const r = run(createControlMap(), [press('ff')], ctx);
    expect(r.state.view).toBe('track');
    expect(r.actions).toEqual([]);
  });
});

describe('TRACK view', () => {
  it('bank A selects tracks; tapping the selected track mutes it', () => {
    expect(act('track', press('pad.a3'))).toEqual([{ type: 'selectTrack', track: 2 }]);
    expect(act('track', press('pad.a1'))).toEqual([{ type: 'toggleMute', track: 0 }]);
  });

  it('bank B queues patterns', () => {
    expect(act('track', press('pad.b5'))).toEqual([{ type: 'queuePattern', pattern: 4 }]);
  });

  it('knobs set track volumes', () => {
    expect(act('track', turn('knob.6', 0.4))).toEqual([{ type: 'setTrackVolume', track: 5, value: 0.4 }]);
  });

  it('pad releases do nothing', () => {
    expect(act('track', release('pad.a3'))).toEqual([]);
  });

  it('hold Rec + track pad clears that lane', () => {
    const r = run(inView('track'), [press('rec'), press('pad.a4')]);
    expect(r.actions).toEqual([{ type: 'clearLane', track: 3 }]);
    const after = run(r.state, [release('rec'), press('pad.a4')]);
    expect(after.actions).toEqual([{ type: 'selectTrack', track: 3 }]);
  });
});

describe('STEP view', () => {
  it('press holds a step (absolute within the pattern); release toggles it', () => {
    const ctx = makeCtx({ stepPage: 1 });
    const down = run(inView('step'), [press('pad.a3')], ctx);
    expect(down.actions).toEqual([{ type: 'holdStep', step: 18, held: true }]);
    expect(down.state.heldStep).toBe(18);
    const up = run(down.state, [release('pad.a3')], ctx);
    expect(up.actions).toEqual([
      { type: 'holdStep', step: 18, held: false },
      { type: 'toggleStep', track: 0, step: 18 },
    ]);
    expect(up.state.heldStep).toBeNull();
  });

  it('bank B covers steps 9–16', () => {
    expect(act('step', press('pad.b8'))).toEqual([{ type: 'holdStep', step: 15, held: true }]);
  });

  it('held step + keys sets the step notes (chord); release does not toggle', () => {
    const ctx = makeCtx({ selectedTrack: 2 });
    let { state } = run(inView('step'), [press('pad.a2')], ctx);
    let r = handleNote(state, 60, ctx);
    expect(r.actions).toEqual([{ type: 'setStepNotes', track: 2, step: 1, notes: [60] }]);
    r = handleNote(r.state, 64, ctx);
    expect(r.actions).toEqual([{ type: 'setStepNotes', track: 2, step: 1, notes: [60, 64] }]);
    state = r.state;
    const up = run(state, [release('pad.a2')], ctx);
    expect(up.actions).toEqual([{ type: 'holdStep', step: 1, held: false }]);
  });

  it('keys without a held step produce no control actions', () => {
    expect(handleNote(inView('step'), 60, makeCtx()).actions).toEqual([]);
  });

  it('K1 bar page, K2 pattern bars, K8 tempo', () => {
    expect(act('step', turn('knob.1', 0.99))).toEqual([{ type: 'setStepPage', page: 1 }]);
    expect(act('step', turn('knob.1', 0))).toEqual([{ type: 'setStepPage', page: 0 }]);
    expect(act('step', turn('knob.2', 0))).toEqual([{ type: 'setPatternBars', bars: 1 }]);
    expect(act('step', turn('knob.2', 1))).toEqual([{ type: 'setPatternBars', bars: 16 }]);
    expect(act('step', turn('knob.8', 0.5))).toEqual([{ type: 'setTempo', value: 0.5 }]);
  });

  it('K3 / K4 set held-step vel / len (absolute) and nothing without a held step', () => {
    expect(act('step', turn('knob.3', 1))).toEqual([]);
    const { state } = run(inView('step'), [press('pad.a5')]);
    expect(run(state, [turn('knob.3', 1)]).actions).toEqual([{ type: 'setStepVel', track: 0, step: 4, vel: 127 }]);
    expect(run(state, [turn('knob.3', 0)]).actions).toEqual([{ type: 'setStepVel', track: 0, step: 4, vel: 1 }]);
    expect(run(state, [turn('knob.4', 0)]).actions).toEqual([{ type: 'setStepLen', track: 0, step: 4, len: 1 }]);
    expect(run(state, [turn('knob.4', 1)]).actions).toEqual([{ type: 'setStepLen', track: 0, step: 4, len: 16 }]);
    // editing vel suppresses the toggle on release
    const edited = run(state, [turn('knob.3', 0.5), release('pad.a5')]);
    expect(edited.actions).toEqual([{ type: 'holdStep', step: 4, held: false }]);
  });

  it('unassigned knobs do nothing', () => {
    expect(act('step', turn('knob.6', 0.5))).toEqual([]);
  });
});

describe('SOUND view', () => {
  it('pads select track / queue pattern', () => {
    expect(act('sound', press('pad.a2'))).toEqual([{ type: 'selectTrack', track: 1 }]);
    expect(act('sound', press('pad.b2'))).toEqual([{ type: 'queuePattern', pattern: 1 }]);
  });

  it('K2–K8 are the first 7 unlocked params of the instrument', () => {
    const ctx = makeCtx({ caps: without('param.lab.follow', 'param.lab.phase') });
    expect(act('sound', turn('knob.2', 0.3), ctx)).toEqual([{ type: 'setInstrumentParam', param: 'wave', value: 0.3 }]);
    expect(act('sound', turn('knob.3', 0.3), ctx)).toEqual([{ type: 'setInstrumentParam', param: 'freq', value: 0.3 }]);
    expect(act('sound', turn('knob.5', 0.3), ctx)).toEqual([
      { type: 'setInstrumentParam', param: 'harmonics', value: 0.3 },
    ]);
    expect(act('sound', turn('knob.8', 0.3), ctx)).toEqual([{ type: 'setInstrumentParam', param: 'decay', value: 0.3 }]);
  });

  it('a locked knob yields no action and label "· · ·"', () => {
    const ctx = makeCtx({ caps: capsOf(['view.sound', 'instrument.lab', 'param.lab.freq', 'param.lab.amp']) });
    expect(act('sound', turn('knob.2', 0.5), ctx)).toEqual([{ type: 'setInstrumentParam', param: 'freq', value: 0.5 }]);
    expect(act('sound', turn('knob.4', 0.5), ctx)).toEqual([]);
    const labels = knobLabels('sound', ctx);
    expect(labels).toEqual(['Instrument', 'FREQ', 'AMP', LOCKED_LABEL, LOCKED_LABEL, LOCKED_LABEL, LOCKED_LABEL, LOCKED_LABEL]);
    expect(LOCKED_LABEL).toBe('· · ·');
  });

  it('K1 chooses among unlocked instruments only (value maps to the catalog index)', () => {
    const ctx = makeCtx({ caps: without('instrument.acid') }); // unlocked: lab, fm4 (drums808 unknown => locked)
    expect(act('sound', turn('knob.1', 0), ctx)).toEqual([{ type: 'chooseInstrument', value: 0.5 / 4 }]);
    expect(act('sound', turn('knob.1', 1), ctx)).toEqual([{ type: 'chooseInstrument', value: 2.5 / 4 }]);
    const none = makeCtx({ caps: capsOf(['view.sound']) });
    expect(act('sound', turn('knob.1', 1), none)).toEqual([]);
    expect(knobLabels('sound', none)[0]).toBe(LOCKED_LABEL);
  });
});

describe('FX view', () => {
  it('K1 slot, K2 effect (unlocked only, index 0 = empty), K3–K8 effect params', () => {
    expect(act('fx', turn('knob.1', 0.7))).toEqual([{ type: 'chooseEffectSlot', value: 0.7 }]);
    // options: none, delay, reverb (filter locked) → catalog positions 0, 1, 2 of 4
    expect(act('fx', turn('knob.2', 0))).toEqual([{ type: 'chooseEffect', value: 0.5 / 4 }]);
    expect(act('fx', turn('knob.2', 1))).toEqual([{ type: 'chooseEffect', value: 2.5 / 4 }]);
    expect(act('fx', turn('knob.3', 0.2))).toEqual([{ type: 'setEffectParam', param: 'time', value: 0.2 }]);
    expect(act('fx', turn('knob.8', 0.2))).toEqual([{ type: 'setEffectParam', param: 'sync', value: 0.2 }]);
  });

  it('effect params of an empty slot do nothing', () => {
    const ctx = makeCtx({ effectId: null, effectParams: [] });
    expect(act('fx', turn('knob.3', 0.2), ctx)).toEqual([]);
    expect(knobLabels('fx', ctx).slice(2)).toEqual(['', '', '', '', '', '']);
  });

  it('pads select track / queue pattern', () => {
    expect(act('fx', press('pad.a8'))).toEqual([{ type: 'selectTrack', track: 7 }]);
    expect(act('fx', press('pad.b8'))).toEqual([{ type: 'queuePattern', pattern: 7 }]);
  });
});

describe('LEARN view', () => {
  it('B1–B4 answer, B7 back, B8 starts the selected lesson; K1 scrolls the list', () => {
    const ctx = makeCtx({ learnSelection: 'u01-sound-as-a-wave' });
    expect(act('learn', press('pad.b2'), ctx)).toEqual([{ type: 'lessonAnswer', choice: 1 }]);
    expect(act('learn', press('pad.b7'), ctx)).toEqual([{ type: 'lessonBack' }]);
    expect(act('learn', press('pad.b8'), ctx)).toEqual([{ type: 'lessonStart', lessonId: 'u01-sound-as-a-wave' }]);
    expect(act('learn', turn('knob.1', 0.25), ctx)).toEqual([{ type: 'learnScroll', value: 0.25 }]);
    expect(act('learn', press('pad.a2'), ctx)).toEqual([{ type: 'selectTrack', track: 1 }]);
  });

  it('B8 is next while a lesson runs', () => {
    expect(act('learn', press('pad.b8'), makeCtx({ lesson: {} }))).toEqual([{ type: 'lessonNext' }]);
  });
});

describe('gating', () => {
  it('drops events for locked features', () => {
    const ctx = makeCtx({ caps: without('track.volume', 'pattern.select', 'track.mute', 'step.edit') });
    expect(act('track', turn('knob.1', 0.5), ctx)).toEqual([]);
    expect(act('track', press('pad.b1'), ctx)).toEqual([]);
    expect(act('track', press('pad.a1'), ctx)).toEqual([]); // mute of the selected track
    expect(act('track', press('pad.a2'), ctx)).toEqual([{ type: 'selectTrack', track: 1 }]);
    expect(act('step', press('pad.a1'), ctx)).toEqual([]);
    expect(knobLabels('track', ctx)).toEqual(Array(8).fill(LOCKED_LABEL));
  });

  it('Rec does nothing without rec.live', () => {
    expect(act('track', press('rec'), makeCtx({ caps: without('rec.live') }))).toEqual([]);
    expect(act('track', press('rec'))).toEqual([{ type: 'recPress' }, { type: 'recHold', held: true }]);
  });

  it('events in a locked current view are dropped', () => {
    const ctx = makeCtx({ caps: without('view.sound') });
    expect(act('sound', turn('knob.2', 0.5), ctx)).toEqual([]);
  });

  it('play / stop are always allowed', () => {
    const ctx = makeCtx({ caps: capsOf([]) });
    expect(act('track', press('play'), ctx)).toEqual([{ type: 'play' }]);
    expect(act('track', press('stop'), ctx)).toEqual([{ type: 'stop' }]);
  });
});

describe('lesson overrides', () => {
  const lessonCtx = makeCtx({ lesson: {} });

  it('B1–B4 answer, B7 back, B8 next in every view, winning over the view mapping', () => {
    for (const view of ['track', 'sound', 'fx', 'map'] as View[]) {
      expect(act(view, press('pad.b1'), lessonCtx)).toEqual([{ type: 'lessonAnswer', choice: 0 }]);
      expect(act(view, press('pad.b4'), lessonCtx)).toEqual([{ type: 'lessonAnswer', choice: 3 }]);
      expect(act(view, press('pad.b7'), lessonCtx)).toEqual([{ type: 'lessonBack' }]);
      expect(act(view, press('pad.b8'), lessonCtx)).toEqual([{ type: 'lessonNext' }]);
    }
    // B5/B6 keep the view mapping
    expect(act('track', press('pad.b5'), lessonCtx)).toEqual([{ type: 'queuePattern', pattern: 4 }]);
  });

  it('in STEP view the B pads stay step pads unless the lesson needs them (open quiz, can advance)', () => {
    const step = (pad: ControlName, ctx: ControlMapContext) => act('step', press(pad), ctx);
    for (const pad of ['pad.b1', 'pad.b4', 'pad.b7', 'pad.b8'] as ControlName[]) {
      expect(step(pad, lessonCtx), pad).toEqual([{ type: 'holdStep', step: 8 + Number(pad.slice(5)) - 1, held: true }]);
    }
    const quiz = makeCtx({ lesson: { quizOpen: true } });
    expect(step('pad.b1', quiz)).toEqual([{ type: 'lessonAnswer', choice: 0 }]);
    expect(step('pad.b4', quiz)).toEqual([{ type: 'lessonAnswer', choice: 3 }]);
    const next = makeCtx({ lesson: { canAdvance: true } });
    expect(step('pad.b8', next)).toEqual([{ type: 'lessonNext' }]);
    expect(step('pad.b7', next)).toEqual([{ type: 'holdStep', step: 14, held: true }]);
    expect(padLabels('step', next).slice(8)).toEqual(['9', '10', '11', '12', '13', '14', '15', 'Next']);
  });

  it('knobAssign emits setTarget with the knob value scaled to the limit range', () => {
    const ctx = makeCtx({
      caps: capsOf(['view.track']), // even a locked knob: the lesson assigned it
      lesson: { knobAssign: [{ knob: 2, target: 'track.A.param.freq', min: 110, max: 880, label: 'FREQ' }] },
    });
    expect(act('track', turn('knob.2', 0), ctx)).toEqual([{ type: 'setTarget', path: 'track.A.param.freq', value: 110 }]);
    expect(act('track', turn('knob.2', 0.5), ctx)).toEqual([
      { type: 'setTarget', path: 'track.A.param.freq', value: 495 },
    ]);
    expect(act('track', turn('knob.2', 1), ctx)).toEqual([{ type: 'setTarget', path: 'track.A.param.freq', value: 880 }]);
    expect(knobLabels('track', ctx)[1]).toBe('FREQ');
    expect(knobLabels('track', ctx)[0]).toBe(LOCKED_LABEL);
  });

  it('knobAssign without a label uses the last path segment', () => {
    const ctx = makeCtx({ lesson: { knobAssign: [{ knob: 3, target: 'track.A.param.amp', min: 0, max: 1 }] } });
    expect(knobLabels('sound', ctx)[2]).toBe('AMP');
  });
});

describe('Map view: learn and bindings', () => {
  const scrollTo = (state: ControlMapState, id: string) => {
    const i = BINDABLE_ACTIONS.findIndex((b) => b.id === id);
    expect(i).toBeGreaterThanOrEqual(0);
    return run(state, [turn('knob.1', (i + 0.5) / BINDABLE_ACTIONS.length)]);
  };

  it('K1 scrolls and arms learn; the next pad press binds', () => {
    const armed = scrollTo(inView('map'), 'play');
    expect(armed.state.learn).toBe('play');
    expect(armed.actions).toEqual([
      { type: 'mapScroll', value: expect.any(Number) },
      { type: 'mapLearnStart', actionId: 'play' },
    ]);
    const bound = run(armed.state, [press('pad.a1')]);
    expect(bound.actions).toEqual([{ type: 'mapBind', control: 'pad.a1', action: { type: 'play' } }]);
    expect(bound.state.bindings['pad.a1']).toEqual({ type: 'play' });
    expect(bound.state.learn).toBeNull();
    // the learned pad overrides the view mapping
    const back = { ...bound.state, view: 'track' as View };
    expect(run(back, [press('pad.a1')]).actions).toEqual([{ type: 'play' }]);
  });

  it('a value action binds to a knob, which then overrides every view', () => {
    const armed = scrollTo(inView('map'), 'setTempo');
    const bound = run(armed.state, [turn('knob.5', 0.1)]);
    expect(bound.state.bindings['knob.5']).toEqual({ type: 'setTempo', value: 0 });
    const inTrack = { ...bound.state, view: 'track' as View };
    expect(run(inTrack, [turn('knob.5', 0.7)]).actions).toEqual([{ type: 'setTempo', value: 0.7 }]);
    expect(knobLabels('track', makeCtx(), inTrack.bindings)[4]).toBe('Tempo');
  });

  it('refuses a kind mismatch and a binding that removes all view changes', () => {
    const armed = scrollTo(inView('map'), 'setTempo');
    expect(run(armed.state, [press('pad.a1')]).actions).toEqual([]);
    const play = scrollTo(inView('map'), 'play');
    let state = run(play.state, [press('ff')]).state;
    expect(state.bindings.ff).toEqual({ type: 'play' });
    state = scrollTo(state, 'play').state;
    expect(run(state, [press('rew')]).actions).toEqual([]);
  });

  it('commands run instead of binding; reset restores defaults', () => {
    const armed = scrollTo(inView('map'), 'play');
    const custom = run(armed.state, [press('pad.a1')]).state;
    const reset = run(scrollTo(custom, 'mapResetDefaults').state, [press('pad.a2')]);
    expect(reset.actions).toEqual([{ type: 'mapResetDefaults' }]);
    expect(reset.state.bindings).toEqual(defaultBindings());
    const rerun = run(scrollTo(inView('map'), 'rerunSetup').state, [press('pad.a2')]);
    expect(rerun.actions).toEqual([{ type: 'rerunSetup' }]);
  });

  it('labels show Action on K1', () => {
    expect(knobLabels('map', makeCtx())[0]).toBe('Action');
  });

  it('bindings round-trip and invalid entries are dropped', () => {
    const b = { ...defaultBindings(), 'pad.a1': { type: 'play' } as Action, 'knob.2': { type: 'setTempo', value: 0 } as Action };
    expect(deserializeBindings(serializeBindings(b))).toEqual(b);
    const bad = deserializeBindings({ ...b, 'knob.3': { type: 'play' }, nonsense: { type: 'stop' }, 'pad.a2': 5 });
    expect(bad).toEqual(b);
    expect(deserializeBindings(null)).toEqual(defaultBindings());
    expect(deserializeBindings({ play: { type: 'play' } })).toEqual(defaultBindings());
  });

  it('every bindable id is unique and default bindings cover transport only', () => {
    expect(new Set(BINDABLE_ACTIONS.map((b) => b.id)).size).toBe(BINDABLE_ACTIONS.length);
    expect(Object.keys(defaultBindings()).sort()).toEqual(['ff', 'play', 'rec', 'rew', 'stop']);
    expect(ALL_CONTROLS.length).toBe(29);
    expect(KNOB_CONTROLS.length).toBe(8);
  });
});

describe('knobLabels', () => {
  it('labels each view', () => {
    const ctx = makeCtx();
    expect(knobLabels('track', ctx)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(knobLabels('step', ctx)).toEqual(['Page', 'Bars', 'Vel', 'Len', 'Transp', '', '', 'Tempo']);
    expect(knobLabels('sound', ctx)).toEqual(['Instrument', ...LAB_PARAMS.slice(0, 7).map((p) => p.label)]);
    expect(knobLabels('fx', ctx)).toEqual(['Slot', 'Effect', ...DELAY_PARAMS.slice(0, 6).map((p) => p.label)]);
    expect(knobLabels('learn', ctx)).toEqual(['Lessons', '', '', '', '', '', '', '']);
  });

  it('locks step knobs whose features are missing', () => {
    const ctx = makeCtx({ caps: without('step.vel', 'transport.tempo') });
    expect(knobLabels('step', ctx)).toEqual(['Page', 'Bars', LOCKED_LABEL, 'Len', 'Transp', '', '', LOCKED_LABEL]);
    expect(act('step', turn('knob.8', 0.5), ctx)).toEqual([]);
  });
});

describe('padLabels', () => {
  const A = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const P = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `P${n}`);

  it('labels 16 pads (A1-A8, B1-B8) for TRACK, SOUND and FX', () => {
    const track = padLabels('track', makeCtx());
    expect(track).toHaveLength(16);
    expect(track.slice(0, 8)).toEqual(['Mute', ...A.slice(1)]); // selected track taps to mute
    expect(track.slice(8)).toEqual(P);
    expect(padLabels('track', makeCtx({ selectedTrack: 2 }))[2]).toBe('Mute');
    for (const v of ['sound', 'fx'] as const) {
      expect(padLabels(v, makeCtx())).toEqual([...A, ...P]);
    }
  });

  it('labels STEP pads with absolute step numbers for the current bar', () => {
    expect(padLabels('step', makeCtx())).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 1)));
    expect(padLabels('step', makeCtx({ stepPage: 1 }))[0]).toBe('17');
  });

  it('labels LEARN bank B with quiz, back and next/start', () => {
    const labels = padLabels('learn', makeCtx());
    expect(labels.slice(0, 8)).toEqual(A);
    expect(labels.slice(8)).toEqual(['Ans 1', 'Ans 2', 'Ans 3', 'Ans 4', '', '', 'Back', '']);
    expect(padLabels('learn', makeCtx({ learnSelection: 'u01' }))[15]).toBe('Start');
  });

  it('labels MAP pads as empty', () => {
    expect(padLabels('map', makeCtx())).toEqual(Array(16).fill(''));
  });

  it('shows locked pads as the locked label', () => {
    const ctx = makeCtx({ caps: without('track.select', 'pattern.select') });
    expect(padLabels('sound', ctx)).toEqual(Array(16).fill(LOCKED_LABEL));
    expect(padLabels('step', makeCtx({ caps: without('step.edit') }))).toEqual(Array(16).fill(LOCKED_LABEL));
    expect(padLabels('track', makeCtx({ caps: without('track.mute') }))[0]).toBe(LOCKED_LABEL);
    expect(padLabels('track', makeCtx({ caps: without('view.track') }))).toEqual(Array(16).fill(LOCKED_LABEL));
  });

  it('reflects the lesson B1-B4/B7/B8 overrides in every view', () => {
    const ctx = makeCtx({ lesson: {} });
    for (const v of ['track', 'sound', 'fx', 'learn'] as const) {
      const b = padLabels(v, ctx).slice(8);
      expect([b[0], b[3], b[6], b[7]]).toEqual(['Ans 1', 'Ans 4', 'Back', 'Next']);
    }
    expect(padLabels('track', ctx)[8 + 4]).toBe('P5'); // other bank B pads untouched
  });

  it('shows learned pad bindings, locked when their action is locked', () => {
    expect(padLabels('sound', makeCtx(), { 'pad.a1': { type: 'play' } })[0]).toBe('Play');
    const locked = makeCtx({ caps: without('rec.live') });
    expect(padLabels('sound', locked, { 'pad.a1': { type: 'recPress' } })[0]).toBe(LOCKED_LABEL);
  });
});
