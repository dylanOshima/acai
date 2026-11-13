import { describe, it, expect } from 'vitest';
import {
  BINDABLE_ACTIONS,
  createControlMap,
  defaultBindings,
  deserializeBindings,
  handleControl,
  knobLabels,
  resetBindings,
  serializeBindings,
  type ControlMapContext,
  type ControlMapState,
} from '../src/control-map/control-map';
import {
  ALL_CONTROLS,
  KNOB_CONTROLS,
  MODES,
  type Action,
  type ControlEvent,
  type ControlName,
  type Mode,
  type Param,
} from '../src/types';

const param = (id: string): Param => ({ id, label: id.toUpperCase(), min: 0, max: 1, default: 0 });
const params = (n: number, prefix: string): Param[] =>
  Array.from({ length: n }, (_, i) => param(`${prefix}${i + 1}`));

const ctx: ControlMapContext = {
  selectedTrack: 0,
  currentScene: 2,
  instrumentParams: params(9, 'i'),
  effectParams: params(8, 'e'),
};

const press = (control: ControlName): ControlEvent => ({ control, type: 'press', velocity: 100 });
const release = (control: ControlName): ControlEvent => ({ control, type: 'release' });
const turn = (control: ControlName, value: number): ControlEvent => ({ control, type: 'value', value });

/** Feed events in order; returns final state and the actions of the last event. */
function run(state: ControlMapState, events: ControlEvent[], context = ctx) {
  let actions: Action[] = [];
  for (const e of events) ({ state, actions } = handleControl(state, e, context));
  return { state, actions };
}

function inMode(mode: Mode): ControlMapState {
  let state = createControlMap();
  while (state.mode !== mode) state = run(state, [press('ff')]).state;
  return state;
}

/** Scroll knob 1 in Map mode to the bindable action with the given id (arms learn). */
function scrollTo(state: ControlMapState, id: string) {
  const i = BINDABLE_ACTIONS.findIndex((b) => b.id === id);
  expect(i).toBeGreaterThanOrEqual(0);
  return run(state, [turn('knob.1', (i + 0.5) / BINDABLE_ACTIONS.length)]);
}

describe('default control layout', () => {
  it('starts in Clip mode with default bindings', () => {
    const s = createControlMap();
    expect(s.mode).toBe('clip');
    expect(s.bindings).toEqual(defaultBindings());
  });

  it('pad.a1-a8 select tracks 1-8', () => {
    for (let n = 1; n <= 8; n++) {
      const { actions } = run(createControlMap(), [press(`pad.a${n}` as ControlName)], {
        ...ctx,
        selectedTrack: n === 1 ? 7 : 0,
      });
      expect(actions).toEqual([{ type: 'selectTrack', track: n - 1 }]);
    }
  });

  it('tapping the already-selected track stops/restarts its clip', () => {
    const { actions } = run(createControlMap(), [press('pad.a4')], { ...ctx, selectedTrack: 3 });
    expect(actions).toEqual([{ type: 'toggleTrackClip', track: 3 }]);
  });

  it('pad.b1-b8 launch scenes 1-8', () => {
    for (let n = 1; n <= 8; n++) {
      const { actions } = run(createControlMap(), [press(`pad.b${n}` as ControlName)]);
      expect(actions).toEqual([{ type: 'launchScene', scene: n - 1 }]);
    }
  });

  it('rec press emits recPress immediately plus the hold modifier; release ends the hold', () => {
    const a = run(createControlMap(), [press('rec')]);
    expect(a.actions).toEqual([{ type: 'recPress' }, { type: 'recHold', held: true }]);
    expect(a.state.recHeld).toBe(true);
    const b = run(a.state, [release('rec')]);
    expect(b.actions).toEqual([{ type: 'recHold', held: false }]);
    expect(b.state.recHeld).toBe(false);
  });

  it('hold rec + track pad clears that track\'s clip in the current scene', () => {
    const { actions } = run(createControlMap(), [press('rec'), press('pad.a6')]);
    expect(actions).toEqual([{ type: 'clearClip', track: 5, scene: 2 }]);
    // also for the selected track: clear, not toggle
    expect(run(createControlMap(), [press('rec'), press('pad.a1')]).actions).toEqual([
      { type: 'clearClip', track: 0, scene: 2 },
    ]);
    // after release the pad selects again
    expect(run(createControlMap(), [press('rec'), release('rec'), press('pad.a6')]).actions).toEqual([
      { type: 'selectTrack', track: 5 },
    ]);
  });

  it('play / stop drive the transport', () => {
    expect(run(createControlMap(), [press('play')]).actions).toEqual([{ type: 'play' }]);
    expect(run(createControlMap(), [press('stop')]).actions).toEqual([{ type: 'stop' }]);
  });

  it('ff / rew cycle the five modes forwards and backwards, wrapping', () => {
    let s = createControlMap();
    const seen: Mode[] = [s.mode];
    for (let i = 0; i < 5; i++) {
      const r = run(s, [press('ff')]);
      s = r.state;
      expect(r.actions).toEqual([{ type: 'setMode', mode: s.mode }]);
      seen.push(s.mode);
    }
    expect(seen).toEqual([...MODES, 'clip']);
    const back = run(createControlMap(), [press('rew')]);
    expect(back.state.mode).toBe('map');
    expect(back.actions).toEqual([{ type: 'setMode', mode: 'map' }]);
    expect(run(back.state, [press('rew')]).state.mode).toBe('fx');
  });

  it('ignores releases of ordinary controls, presses on knobs and values on pads', () => {
    const s = createControlMap();
    expect(run(s, [release('pad.a2')]).actions).toEqual([]);
    expect(run(s, [release('play')]).actions).toEqual([]);
    expect(run(s, [press('knob.1')]).actions).toEqual([]);
    expect(run(s, [turn('pad.a2', 0.5)]).actions).toEqual([]);
  });

  it('does not mutate the input state', () => {
    const s = createControlMap();
    const snapshot = JSON.stringify(s);
    run(s, [press('ff'), press('rec'), turn('knob.1', 0.3)]);
    expect(JSON.stringify(s)).toBe(snapshot);
  });
});

describe('mode knobs', () => {
  it('Clip: 1 volume, 2 sync, 3 quantize, 4 length, 5 transpose, 8 tempo; 6-7 unused', () => {
    const s = inMode('clip');
    const expected: (Action | null)[] = [
      { type: 'setClipVolume', value: 0.25 },
      { type: 'setClipSync', value: 0.25 },
      { type: 'setClipQuantize', value: 0.25 },
      { type: 'setClipLength', value: 0.25 },
      { type: 'setClipTranspose', value: 0.25 },
      null,
      null,
      { type: 'setTempo', value: 0.25 },
    ];
    KNOB_CONTROLS.forEach((k, i) => {
      expect(run(s, [turn(k, 0.25)]).actions).toEqual(expected[i] ? [expected[i]] : []);
    });
  });

  it('Mixer: knobs 1-8 set the volume of tracks 1-8', () => {
    const s = inMode('mixer');
    KNOB_CONTROLS.forEach((k, i) => {
      expect(run(s, [turn(k, 0.6)]).actions).toEqual([{ type: 'setTrackVolume', track: i, value: 0.6 }]);
    });
  });

  it('Instrument: 1 chooses the instrument, 2-8 are its first seven params', () => {
    const s = inMode('instrument');
    expect(run(s, [turn('knob.1', 0.9)]).actions).toEqual([{ type: 'chooseInstrument', value: 0.9 }]);
    for (let n = 2; n <= 8; n++) {
      expect(run(s, [turn(`knob.${n}` as ControlName, 0.4)]).actions).toEqual([
        { type: 'setInstrumentParam', index: n - 2, value: 0.4 },
      ]);
    }
  });

  it('Instrument: knobs past the declared params do nothing', () => {
    const s = inMode('instrument');
    const few = { ...ctx, instrumentParams: params(2, 'i') };
    expect(run(s, [turn('knob.3', 0.4)], few).actions).toEqual([
      { type: 'setInstrumentParam', index: 1, value: 0.4 },
    ]);
    expect(run(s, [turn('knob.4', 0.4)], few).actions).toEqual([]);
  });

  it('FX: 1 chooses the slot, 2 the effect, 3-8 are its first six params', () => {
    const s = inMode('fx');
    expect(run(s, [turn('knob.1', 0.1)]).actions).toEqual([{ type: 'chooseEffectSlot', value: 0.1 }]);
    expect(run(s, [turn('knob.2', 0.2)]).actions).toEqual([{ type: 'chooseEffect', value: 0.2 }]);
    for (let n = 3; n <= 8; n++) {
      expect(run(s, [turn(`knob.${n}` as ControlName, 0.7)]).actions).toEqual([
        { type: 'setEffectParam', index: n - 3, value: 0.7 },
      ]);
    }
    const none = { ...ctx, effectParams: [] };
    expect(run(s, [turn('knob.3', 0.7)], none).actions).toEqual([]);
    expect(run(s, [turn('knob.2', 0.7)], none).actions).toEqual([{ type: 'chooseEffect', value: 0.7 }]);
  });

  it('Map: knob 1 scrolls the bindable actions and arms learn; knobs 2-8 do nothing', () => {
    const s = inMode('map');
    const n = BINDABLE_ACTIONS.length;
    const first = run(s, [turn('knob.1', 0)]);
    expect(first.actions).toEqual([
      { type: 'mapScroll', value: 0 },
      { type: 'mapLearnStart', actionId: BINDABLE_ACTIONS[0].id },
    ]);
    expect(first.state.mapIndex).toBe(0);
    expect(first.state.learn).toBe(BINDABLE_ACTIONS[0].id);
    const last = run(s, [turn('knob.1', 1)]);
    expect(last.state.mapIndex).toBe(n - 1);
    expect(last.state.learn).toBe(BINDABLE_ACTIONS[n - 1].id);
    for (let k = 2; k <= 8; k++) {
      expect(run(s, [turn(`knob.${k}` as ControlName, 0.5)]).actions).toEqual([]);
    }
  });
});

describe('Map-mode learn', () => {
  it('lists unique ids covering the default layout, extras and the two commands', () => {
    const ids = BINDABLE_ACTIONS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [
      'selectTrack.1', 'selectTrack.8', 'launchScene.1', 'launchScene.8', 'recPress', 'play', 'stop',
      'prevMode', 'nextMode', 'undo', 'tempoFromClip', 'exportMidi', 'exportWav', 'saveProject',
      'loadProject', 'setTempo', 'rerunSetup', 'mapResetDefaults',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('entering Map mode does not arm learn, so rew/ff still leave it', () => {
    const s = inMode('map');
    expect(s.learn).toBeNull();
    expect(run(s, [press('ff')]).state.mode).toBe('clip');
  });

  it('the next touched control binds the scrolled-to action, then learn disarms', () => {
    const armed = scrollTo(inMode('map'), 'undo').state;
    const bound = run(armed, [press('pad.b8')]);
    expect(bound.actions).toEqual([{ type: 'mapBind', control: 'pad.b8', action: { type: 'undo' } }]);
    expect(bound.state.learn).toBeNull();
    expect(bound.state.bindings['pad.b8']).toEqual({ type: 'undo' });
    // the binding works, in Map mode and after leaving it
    expect(run(bound.state, [release('pad.b8'), press('pad.b8')]).actions).toEqual([{ type: 'undo' }]);
    expect(run(bound.state, [press('ff'), press('pad.b8')]).actions).toEqual([{ type: 'undo' }]);
    // other controls are untouched
    expect(run(bound.state, [press('pad.b7')]).actions).toEqual([{ type: 'launchScene', scene: 6 }]);
  });

  it('learning loadProject onto a pad makes that pad emit a bare loadProject action', () => {
    const armed = scrollTo(inMode('map'), 'loadProject').state;
    const bound = run(armed, [press('pad.b8')]);
    expect(bound.actions).toEqual([{ type: 'mapBind', control: 'pad.b8', action: { type: 'loadProject' } }]);
    expect(bound.state.bindings['pad.b8']).toEqual({ type: 'loadProject' });
    expect(run(bound.state, [release('pad.b8'), press('pad.b8')]).actions).toEqual([{ type: 'loadProject' }]);
  });

  it('binding rec while armed does not start recording or a hold', () => {
    const armed = scrollTo(inMode('map'), 'undo').state;
    const bound = run(armed, [press('rec')]);
    expect(bound.actions).toEqual([{ type: 'mapBind', control: 'rec', action: { type: 'undo' } }]);
    expect(bound.state.recHeld).toBe(false);
    expect(run(bound.state, [release('rec')]).actions).toEqual([]);
  });

  it('a value action binds to a knob and then overrides it in every mode', () => {
    const armed = scrollTo(inMode('map'), 'setTempo').state;
    // a pad cannot take a value action: ignored, still armed
    const ignored = run(armed, [press('pad.a1')]);
    expect(ignored.actions).toEqual([]);
    expect(ignored.state.learn).toBe('setTempo');
    const bound = run(ignored.state, [turn('knob.3', 0.5)]);
    expect(bound.actions).toEqual([
      { type: 'mapBind', control: 'knob.3', action: { type: 'setTempo', value: 0 } },
    ]);
    const mixer = run(bound.state, [press('ff'), press('ff')]).state;
    expect(mixer.mode).toBe('mixer');
    expect(run(mixer, [turn('knob.3', 0.8)]).actions).toEqual([{ type: 'setTempo', value: 0.8 }]);
    expect(run(mixer, [turn('knob.2', 0.8)]).actions).toEqual([
      { type: 'setTrackVolume', track: 1, value: 0.8 },
    ]);
  });

  it('a trigger action cannot bind to a knob', () => {
    const armed = scrollTo(inMode('map'), 'undo').state;
    const r = run(armed, [turn('knob.4', 0.5)]);
    expect(r.actions).toEqual([]);
    expect(r.state.learn).toBe('undo');
  });

  it('knob 1 always scrolls in Map mode and is never bound', () => {
    const armed = scrollTo(inMode('map'), 'setTempo').state;
    const r = scrollTo(armed, 'setClipVolume');
    expect(r.state.learn).toBe('setClipVolume');
    expect(r.state.bindings['knob.1']).toBeUndefined();
  });

  it('a remapped rec control still acts as the hold-to-clear modifier', () => {
    const armed = scrollTo(inMode('map'), 'recPress').state;
    const s = run(armed, [press('pad.b1'), release('pad.b1')]).state;
    const held = run(s, [press('pad.b1')]);
    expect(held.actions).toEqual([{ type: 'recPress' }, { type: 'recHold', held: true }]);
    expect(run(held.state, [press('pad.a3')]).actions).toEqual([{ type: 'clearClip', track: 2, scene: 2 }]);
    expect(run(held.state, [release('pad.b1')]).actions).toEqual([{ type: 'recHold', held: false }]);
  });

  it('refuses a bind that would leave no control for changing mode', () => {
    let s = scrollTo(inMode('map'), 'undo').state;
    s = run(s, [press('rew')]).state; // ff still cycles modes
    expect(s.bindings.rew).toEqual({ type: 'undo' });
    s = scrollTo(s, 'undo').state;
    const r = run(s, [press('ff')]);
    expect(r.actions).toEqual([]);
    expect(r.state.bindings.ff).toEqual({ type: 'nextMode' });
    expect(r.state.learn).toBe('undo');
  });

  it('"re-run setup" runs on the next touch without binding anything', () => {
    const armed = scrollTo(inMode('map'), 'rerunSetup').state;
    const r = run(armed, [press('pad.a1')]);
    expect(r.actions).toEqual([{ type: 'rerunSetup' }]);
    expect(r.state.learn).toBeNull();
    expect(r.state.bindings).toEqual(defaultBindings());
  });
});

describe('reset to defaults', () => {
  it('"reset to defaults" in Map mode restores the default bindings', () => {
    let s = scrollTo(inMode('map'), 'undo').state;
    s = run(s, [press('pad.b8')]).state;
    s = scrollTo(s, 'setTempo').state;
    s = run(s, [turn('knob.3', 0.5)]).state;
    expect(s.bindings).not.toEqual(defaultBindings());
    s = scrollTo(s, 'mapResetDefaults').state;
    const r = run(s, [press('pad.b8')]);
    expect(r.actions).toEqual([{ type: 'mapResetDefaults' }]);
    expect(r.state.bindings).toEqual(defaultBindings());
    expect(r.state.learn).toBeNull();
    expect(r.state.mode).toBe('map');
    expect(run(r.state, [release('pad.b8'), press('pad.b8')]).actions).toEqual([
      { type: 'launchScene', scene: 7 },
    ]);
  });

  it('resetBindings() restores defaults and keeps the mode', () => {
    let s = scrollTo(inMode('map'), 'undo').state;
    s = run(s, [press('pad.b8')]).state;
    const r = resetBindings(s);
    expect(r.bindings).toEqual(defaultBindings());
    expect(r.mode).toBe('map');
  });
});

describe('serialisable bindings', () => {
  it('round-trips through JSON', () => {
    let s = scrollTo(inMode('map'), 'undo').state;
    s = run(s, [press('pad.b8')]).state;
    s = scrollTo(s, 'setTempo').state;
    s = run(s, [turn('knob.3', 0.5)]).state;
    const json = JSON.stringify(serializeBindings(s.bindings));
    const restored = createControlMap(deserializeBindings(JSON.parse(json)));
    expect(restored.bindings).toEqual(s.bindings);
    expect(run(restored, [press('pad.b8')]).actions).toEqual([{ type: 'undo' }]);
    expect(run(restored, [turn('knob.3', 0.2)]).actions).toEqual([{ type: 'setTempo', value: 0.2 }]);
  });

  it('default bindings cover every pad and transport control, and no knob', () => {
    const d = defaultBindings();
    for (const c of ALL_CONTROLS) {
      if (c.startsWith('knob.')) expect(d[c]).toBeUndefined();
      else expect(d[c]).toBeDefined();
    }
  });

  it('falls back to defaults for garbage and drops unknown controls or actions', () => {
    expect(deserializeBindings(null)).toEqual(defaultBindings());
    expect(deserializeBindings('nope')).toEqual(defaultBindings());
    expect(deserializeBindings([])).toEqual(defaultBindings());
    const cleaned = deserializeBindings({
      'pad.a1': { type: 'undo' },
      'pad.a2': { type: 'launchMissiles' },
      'pad.a3': { type: 'setTempo', value: 0 }, // value action on a pad
      'knob.2': { type: 'undo' }, // trigger action on a knob
      'knob.4': { type: 'setTempo', value: 0 },
      bogus: { type: 'play' },
      rew: { type: 'prevMode' },
    });
    expect(cleaned).toEqual({
      'pad.a1': { type: 'undo' },
      'knob.4': { type: 'setTempo', value: 0 },
      rew: { type: 'prevMode' },
    });
  });

  it('falls back to defaults when stored bindings have no mode control', () => {
    expect(deserializeBindings({ 'pad.a1': { type: 'undo' } })).toEqual(defaultBindings());
  });
});

describe('knobLabels', () => {
  it('always returns eight labels', () => {
    for (const m of MODES) expect(knobLabels(m, ctx)).toHaveLength(8);
  });

  it('labels each mode', () => {
    expect(knobLabels('clip', ctx)).toEqual([
      'Volume', 'Sync', 'Quantize', 'Length', 'Transpose', '', '', 'Tempo',
    ]);
    expect(knobLabels('mixer', ctx)).toEqual([
      'Track 1', 'Track 2', 'Track 3', 'Track 4', 'Track 5', 'Track 6', 'Track 7', 'Track 8',
    ]);
    expect(knobLabels('instrument', ctx)).toEqual(['Instrument', 'I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7']);
    expect(knobLabels('fx', ctx)).toEqual(['Slot', 'Effect', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6']);
    expect(knobLabels('map', ctx)).toEqual(['Action', '', '', '', '', '', '', '']);
  });

  it('leaves knobs past the declared params blank', () => {
    expect(knobLabels('instrument', { ...ctx, instrumentParams: params(1, 'i') })).toEqual([
      'Instrument', 'I1', '', '', '', '', '', '',
    ]);
    expect(knobLabels('fx', { ...ctx, effectParams: [] })).toEqual(['Slot', 'Effect', '', '', '', '', '', '']);
  });

  it('shows a learned knob binding in every mode, except Map-mode knob 1', () => {
    const bindings = { ...defaultBindings(), 'knob.1': { type: 'setTempo', value: 0 } as Action };
    expect(knobLabels('mixer', ctx, bindings)[0]).toBe('Tempo');
    expect(knobLabels('mixer', ctx, bindings)[1]).toBe('Track 2');
    expect(knobLabels('map', ctx, bindings)[0]).toBe('Action');
  });
});
