// control-map: named control events -> actions, per view, gated by capabilities.
// Pure: no MIDI numbers, no I/O, no hidden state.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §3 and §5.
//
// Conventions (shared with session): steps are absolute within the pattern (stepPage * 16
// is added here); `bars` / `vel` / `len` / `page` are absolute; knob `value`s are 0..1.
import {
  ALL_CONTROLS,
  KNOB_CONTROLS,
  NUM_PATTERNS,
  NUM_TRACKS,
  STEPS_PER_BAR,
  VIEWS,
  type Action,
  type ControlEvent,
  type ControlName,
  type KnobControl,
  type Param,
  type View,
} from '../model';

/** Label shown for a knob whose function is locked. */
export const LOCKED_LABEL = '· · ·';
/** Highest pattern length reachable from the STEP view bars knob. */
export const MAX_KNOB_BARS = 16;
/** Longest step length reachable from the STEP view len knob. */
export const MAX_KNOB_LEN = 16;

/**
 * Learned overrides. Transport buttons hold their trigger action by default; a pad or knob
 * with an entry (learned in Map view) is overridden in every view. Plain JSON.
 */
export type Bindings = Partial<Record<ControlName, Action>>;

export type ControlMapState = {
  view: View;
  bindings: Bindings;
  /** True while the control bound to recPress is held down. */
  recHeld: boolean;
  /** Absolute step held in STEP view, or null. */
  heldStep: number | null;
  /** Keys pressed while the current step is held (its chord). */
  heldNotes: number[];
  /** True once the held step was edited (keys, vel, len): release then does not toggle. */
  heldEdited: boolean;
  /** Index into BINDABLE_ACTIONS shown as selected in Map view. */
  mapIndex: number;
  /** Id of the bindable action waiting for a control to be touched, or null. */
  learn: string | null;
};

/** A lesson `knobAssign` modifier, resolved: knob n (1-based) drives `target` over [min, max]. */
export type KnobAssign = { knob: number; target: string; min: number; max: number; label?: string };

/** Present while a lesson is running. */
export type LessonControlContext = {
  knobAssign?: KnobAssign[];
  /** The step has a quiz that is not answered yet (B1–B4 answer it, even in STEP view). */
  quizOpen?: boolean;
  /** The step can advance (B8 is next, even in STEP view). */
  canAdvance?: boolean;
};

/** What control-map needs to know about the app to resolve an event. */
export type ControlMapContext = {
  caps: { has(id: string): boolean };
  selectedTrack: number;
  /** Bar shown in STEP view (0-based). */
  stepPage: number;
  /** Bars of the current pattern. */
  patternBars: number;
  /** Selected track's instrument plugin id and its declared params. */
  instrumentId: string;
  instrumentParams: Param[];
  /** Effect in the selected slot (null if empty) and its declared params. */
  effectId: string | null;
  effectParams: Param[];
  /** Catalog order of instrument / effect plugin ids (as the session reducer sees them). */
  instruments: string[];
  effects: string[];
  /** Lesson highlighted in the LEARN list (B8 starts it), or null. */
  learnSelection: string | null;
  lesson: LessonControlContext | null;
};

/**
 * trigger: binds to a pad or button. value: binds to a knob (the template's value is
 * replaced by the knob position). command: runs on the next touch instead of binding.
 */
export type BindableAction = {
  id: string;
  label: string;
  kind: 'trigger' | 'value' | 'command';
  action: Action;
};

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const TRACK_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export const BINDABLE_ACTIONS: readonly BindableAction[] = [
  ...range(NUM_TRACKS).map((i): BindableAction => ({
    id: `selectTrack.${i + 1}`,
    label: `Track ${TRACK_LETTERS[i]}`,
    kind: 'trigger',
    action: { type: 'selectTrack', track: i },
  })),
  ...range(NUM_PATTERNS).map((i): BindableAction => ({
    id: `queuePattern.${i + 1}`,
    label: `Pattern ${i + 1}`,
    kind: 'trigger',
    action: { type: 'queuePattern', pattern: i },
  })),
  { id: 'recPress', label: 'Record', kind: 'trigger', action: { type: 'recPress' } },
  { id: 'play', label: 'Play', kind: 'trigger', action: { type: 'play' } },
  { id: 'stop', label: 'Stop', kind: 'trigger', action: { type: 'stop' } },
  { id: 'prevView', label: 'Previous view', kind: 'trigger', action: { type: 'prevView' } },
  { id: 'nextView', label: 'Next view', kind: 'trigger', action: { type: 'nextView' } },
  { id: 'undo', label: 'Undo', kind: 'trigger', action: { type: 'undo' } },
  { id: 'lessonBack', label: 'Lesson back', kind: 'trigger', action: { type: 'lessonBack' } },
  { id: 'lessonNext', label: 'Lesson next', kind: 'trigger', action: { type: 'lessonNext' } },
  { id: 'toggleExploreAll', label: 'Explore all', kind: 'trigger', action: { type: 'toggleExploreAll' } },
  { id: 'saveProject', label: 'Save project', kind: 'trigger', action: { type: 'saveProject' } },
  { id: 'loadProject', label: 'Load project', kind: 'trigger', action: { type: 'loadProject' } },
  { id: 'exportMidi', label: 'Export MIDI', kind: 'trigger', action: { type: 'exportMidi' } },
  { id: 'exportWav', label: 'Export WAV', kind: 'trigger', action: { type: 'exportWav' } },
  { id: 'setTempo', label: 'Tempo', kind: 'value', action: { type: 'setTempo', value: 0 } },
  { id: 'rerunSetup', label: 'Re-run setup', kind: 'command', action: { type: 'rerunSetup' } },
  { id: 'mapResetDefaults', label: 'Reset to defaults', kind: 'command', action: { type: 'mapResetDefaults' } },
];

const isKnob = (c: ControlName): c is KnobControl => c.startsWith('knob.');
const knobNumber = (c: KnobControl) => KNOB_CONTROLS.indexOf(c) + 1;
const sameAction = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b);
const findBindable = (action: Action) => BINDABLE_ACTIONS.find((b) => sameAction(b.action, action));
const unit = (v: number) => Math.min(1, Math.max(0, v));
/** Map 0..1 onto an index 0..n-1. */
const pick = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));

/** Pad position: bank 'a' | 'b' and index 0..7, or null for non-pads. */
function padOf(c: ControlName): { bank: 'a' | 'b'; i: number } | null {
  const m = /^pad\.([ab])([1-8])$/.exec(c);
  return m ? { bank: m[1] as 'a' | 'b', i: Number(m[2]) - 1 } : null;
}

/** The feature an action needs, or null when it is always allowed. */
export function featureOf(action: Action): string | null {
  switch (action.type) {
    case 'selectTrack': return 'track.select';
    case 'toggleMute': return 'track.mute';
    case 'toggleSolo': return 'track.solo';
    case 'setTrackVolume': return 'track.volume';
    case 'setTrackTranspose': return 'track.transpose';
    case 'queuePattern': return 'pattern.select';
    case 'setPatternBars': return 'pattern.bars';
    case 'toggleStep':
    case 'setStepNotes':
    case 'holdStep':
    case 'setStepPage': return 'step.edit';
    case 'setStepVel': return 'step.vel';
    case 'setStepLen': return 'step.len';
    case 'recPress':
    case 'recHold':
    case 'clearLane': return 'rec.live';
    case 'setTempo': return 'transport.tempo';
    case 'setView': return `view.${action.view}`;
    case 'toggleExploreAll': return 'ui.explore-all';
    default: return null;
  }
}

const allowed = (action: Action, ctx: ControlMapContext) => {
  const f = featureOf(action);
  return f === null || ctx.caps.has(f);
};

export function defaultBindings(): Bindings {
  return {
    rec: { type: 'recPress' },
    play: { type: 'play' },
    stop: { type: 'stop' },
    rew: { type: 'prevView' },
    ff: { type: 'nextView' },
  };
}

export function createControlMap(bindings: Bindings = defaultBindings()): ControlMapState {
  return {
    view: 'track',
    bindings,
    recHeld: false,
    heldStep: null,
    heldNotes: [],
    heldEdited: false,
    mapIndex: 0,
    learn: null,
  };
}

export function resetBindings(state: ControlMapState): ControlMapState {
  return { ...state, bindings: defaultBindings(), learn: null };
}

/** Without a control that changes view, Map view (and so reset) would be unreachable. */
function canChangeView(bindings: Bindings): boolean {
  return Object.values(bindings).some((a) => a.type === 'prevView' || a.type === 'nextView');
}

export function serializeBindings(bindings: Bindings): Bindings {
  return JSON.parse(JSON.stringify(bindings)) as Bindings;
}

/** Validates stored bindings; drops entries that are not a known control + compatible action. */
export function deserializeBindings(data: unknown): Bindings {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return defaultBindings();
  const stored = data as Record<string, unknown>;
  const out: Bindings = {};
  for (const control of ALL_CONTROLS) {
    const raw = stored[control];
    if (typeof raw !== 'object' || raw === null) continue;
    const bindable = findBindable(raw as Action);
    if (!bindable) continue;
    if (bindable.kind !== (isKnob(control) ? 'value' : 'trigger')) continue;
    out[control] = bindable.action;
  }
  return canChangeView(out) ? out : defaultBindings();
}

// ---- knob functions per view ----

/**
 * What a knob does in a view: `act` builds the action from the knob value, `feature` is
 * what must be unlocked (null = always). A null result means the knob is unassigned.
 */
type KnobFn = { label: string; feature: string | null; act: (value: number) => Action | null };

const unlockedParams = (pluginId: string | null, params: Param[], ctx: ControlMapContext) =>
  pluginId === null ? [] : params.filter((p) => ctx.caps.has(`param.${pluginId}.${p.id}`));

/**
 * Choose among unlocked plugins only. `options` is the reducer's option list (catalog order),
 * the returned value lands in the middle of the chosen option's slot of that list.
 */
function chooser(options: (string | null)[], unlocked: number[], type: 'chooseInstrument' | 'chooseEffect') {
  return (value: number): Action => {
    const idx = unlocked[pick(value, unlocked.length)];
    return { type, value: (idx + 0.5) / options.length };
  };
}

function viewKnob(view: View, n: number, ctx: ControlMapContext, state: ControlMapState): KnobFn | null {
  const held = state.heldStep;
  const track = ctx.selectedTrack;
  switch (view) {
    case 'track':
      return {
        label: TRACK_LETTERS[n - 1],
        feature: 'track.volume',
        act: (value) => ({ type: 'setTrackVolume', track: n - 1, value }),
      };
    case 'step':
      switch (n) {
        case 1:
          return {
            label: 'Page',
            feature: 'step.edit',
            act: (v) => ({ type: 'setStepPage', page: pick(v, Math.max(1, ctx.patternBars)) }),
          };
        case 2:
          return {
            label: 'Bars',
            feature: 'pattern.bars',
            act: (v) => ({ type: 'setPatternBars', bars: 1 + pick(v, MAX_KNOB_BARS) }),
          };
        case 3:
          return {
            label: 'Vel',
            feature: 'step.vel',
            act: (v) => (held === null ? null : { type: 'setStepVel', track, step: held, vel: Math.round(1 + unit(v) * 126) }),
          };
        case 4:
          return {
            label: 'Len',
            feature: 'step.len',
            act: (v) => (held === null ? null : { type: 'setStepLen', track, step: held, len: 1 + pick(v, MAX_KNOB_LEN) }),
          };
        case 5:
          return {
            label: 'Transp',
            feature: 'track.transpose',
            act: (v) => ({ type: 'setTrackTranspose', track, semitones: Math.round(-24 + unit(v) * 48) }),
          };
        case 8:
          return { label: 'Tempo', feature: 'transport.tempo', act: (value) => ({ type: 'setTempo', value }) };
        default:
          return null;
      }
    case 'sound': {
      if (n === 1) {
        const unlocked = ctx.instruments.flatMap((id, i) => (ctx.caps.has(`instrument.${id}`) ? [i] : []));
        return {
          label: 'Instrument',
          feature: unlocked.length > 0 ? null : 'instrument.*',
          act: unlocked.length > 0 ? chooser(ctx.instruments, unlocked, 'chooseInstrument') : () => null,
        };
      }
      const p = unlockedParams(ctx.instrumentId, ctx.instrumentParams, ctx)[n - 2];
      if (p) return { label: p.label, feature: null, act: (value) => ({ type: 'setInstrumentParam', param: p.id, value }) };
      // a declared but locked param slot shows as locked; past the declared list, unassigned
      return n - 2 < ctx.instrumentParams.length ? { label: '', feature: 'param.*', act: () => null } : null;
    }
    case 'fx': {
      if (n === 1) return { label: 'Slot', feature: null, act: (value) => ({ type: 'chooseEffectSlot', value }) };
      if (n === 2) {
        const options = [null, ...ctx.effects];
        const unlocked = options.flatMap((id, i) => (id === null || ctx.caps.has(`effect.${id}`) ? [i] : []));
        return {
          label: 'Effect',
          feature: unlocked.length > 1 ? null : 'effect.*',
          act: chooser(options, unlocked, 'chooseEffect'),
        };
      }
      const p = unlockedParams(ctx.effectId, ctx.effectParams, ctx)[n - 3];
      if (p) return { label: p.label, feature: null, act: (value) => ({ type: 'setEffectParam', param: p.id, value }) };
      return n - 3 < ctx.effectParams.length ? { label: '', feature: 'param.*', act: () => null } : null;
    }
    case 'learn':
      return n === 1 ? { label: 'Lessons', feature: null, act: (value) => ({ type: 'learnScroll', value }) } : null;
    case 'map':
      return null; // knob 1 (scroll) is handled before views are consulted
  }
}

const assignOf = (n: number, ctx: ControlMapContext) => ctx.lesson?.knobAssign?.find((a) => a.knob === n);
const viewOpen = (view: View, ctx: ControlMapContext) => ctx.caps.has(`view.${view}`);

// ---- pads per view ----

function viewPad(pad: { bank: 'a' | 'b'; i: number }, state: ControlMapState, ctx: ControlMapContext): Action | null {
  const { view } = state;
  if (view === 'map' || view === 'step') return null; // STEP pads are press/release, handled separately
  if (pad.bank === 'a') {
    if (state.recHeld) return { type: 'clearLane', track: pad.i };
    if (view === 'track' && pad.i === ctx.selectedTrack) return { type: 'toggleMute', track: pad.i };
    return { type: 'selectTrack', track: pad.i };
  }
  if (view !== 'learn') return { type: 'queuePattern', pattern: pad.i };
  if (pad.i < 4) return { type: 'lessonAnswer', choice: pad.i };
  if (pad.i === 6) return { type: 'lessonBack' };
  if (pad.i === 7) {
    if (ctx.lesson) return { type: 'lessonNext' };
    return ctx.learnSelection ? { type: 'lessonStart', lessonId: ctx.learnSelection } : null;
  }
  return null;
}

/**
 * While a lesson runs, B1–B4 answer, B7 = back, B8 = next, in every view. In STEP view the B pads
 * are steps 9–16, so there they answer only while the step's quiz is open, B8 is next only once
 * the step can advance, and B7 stays a step pad.
 */
function lessonPad(pad: { bank: 'a' | 'b'; i: number }, view: View, lesson: LessonControlContext): Action | null {
  if (pad.bank !== 'b') return null;
  const step = view === 'step';
  if (pad.i < 4) return !step || lesson.quizOpen ? { type: 'lessonAnswer', choice: pad.i } : null;
  if (pad.i === 6) return step ? null : { type: 'lessonBack' };
  if (pad.i === 7) return !step || lesson.canAdvance ? { type: 'lessonNext' } : null;
  return null;
}

function cycleView(state: ControlMapState, dir: 1 | -1, ctx: ControlMapContext): View | null {
  const start = VIEWS.indexOf(state.view);
  for (let k = 1; k < VIEWS.length; k++) {
    const v = VIEWS[(start + dir * k + VIEWS.length * k) % VIEWS.length];
    if (viewOpen(v, ctx)) return v;
  }
  return null;
}

type Result = { state: ControlMapState; actions: Action[] };

const none = (state: ControlMapState): Result => ({ state, actions: [] });
const gate = (state: ControlMapState, actions: Action[], ctx: ControlMapContext): Result => ({
  state,
  actions: actions.filter((a) => allowed(a, ctx)),
});

/** Resolve one control event. Returns the next state and the actions to dispatch. */
export function handleControl(state: ControlMapState, event: ControlEvent, ctx: ControlMapContext): Result {
  const { control } = event;
  const bound = state.bindings[control];
  const pad = padOf(control);

  if (event.type === 'release') {
    if (state.recHeld && bound?.type === 'recPress') {
      return { state: { ...state, recHeld: false }, actions: [{ type: 'recHold', held: false }] };
    }
    if (pad && !bound && state.heldStep !== null && state.view === 'step') {
      const step = ctx.stepPage * STEPS_PER_BAR + (pad.bank === 'b' ? 8 : 0) + pad.i;
      if (step !== state.heldStep) return none(state);
      const actions: Action[] = [{ type: 'holdStep', step, held: false }];
      if (!state.heldEdited) actions.push({ type: 'toggleStep', track: ctx.selectedTrack, step });
      return gate({ ...state, heldStep: null, heldNotes: [], heldEdited: false }, actions, ctx);
    }
    return none(state);
  }

  // Map view: knob 1 scrolls the bindable actions and arms learn for the one it lands on.
  if (state.view === 'map' && control === 'knob.1') {
    if (event.type !== 'value') return none(state);
    const n = BINDABLE_ACTIONS.length;
    const mapIndex = Math.max(0, Math.min(n - 1, Math.floor(event.value * n)));
    const actionId = BINDABLE_ACTIONS[mapIndex].id;
    return {
      state: { ...state, mapIndex, learn: actionId },
      actions: [
        { type: 'mapScroll', value: event.value },
        { type: 'mapLearnStart', actionId },
      ],
    };
  }

  // A press only means something on pads/buttons, a value only on knobs.
  if ((event.type === 'value') !== isKnob(control)) return none(state);

  // Map view, armed: this touch binds (or runs the command) instead of acting.
  if (state.view === 'map' && state.learn !== null) {
    const target = BINDABLE_ACTIONS.find((b) => b.id === state.learn);
    if (!target) return none({ ...state, learn: null });
    if (target.kind === 'command') {
      const next = target.action.type === 'mapResetDefaults' ? resetBindings(state) : { ...state, learn: null };
      return { state: next, actions: [target.action] };
    }
    if (target.kind !== (isKnob(control) ? 'value' : 'trigger')) return none(state);
    const bindings: Bindings = { ...state.bindings, [control]: target.action };
    if (!canChangeView(bindings)) return none(state);
    return {
      state: { ...state, bindings, learn: null },
      actions: [{ type: 'mapBind', control, action: target.action }],
    };
  }

  if (event.type === 'value') {
    const n = knobNumber(control as KnobControl);
    const assign = assignOf(n, ctx);
    if (assign) {
      const value = assign.min + unit(event.value) * (assign.max - assign.min);
      return { state, actions: [{ type: 'setTarget', path: assign.target, value }] };
    }
    if (bound && 'value' in bound) return gate(state, [{ ...bound, value: event.value }], ctx);
    if (!viewOpen(state.view, ctx)) return none(state);
    const fn = viewKnob(state.view, n, ctx, state);
    if (!fn || (fn.feature !== null && !ctx.caps.has(fn.feature))) return none(state);
    const action = fn.act(event.value);
    if (!action || !allowed(action, ctx)) return none(state);
    const edited = action.type === 'setStepVel' || action.type === 'setStepLen';
    return { state: edited ? { ...state, heldEdited: true } : state, actions: [action] };
  }

  // press
  if (pad && ctx.lesson) {
    const lesson = lessonPad(pad, state.view, ctx.lesson);
    if (lesson) return { state, actions: [lesson] };
  }

  if (bound) {
    switch (bound.type) {
      case 'recPress':
        if (!ctx.caps.has('rec.live')) return none(state);
        // recPress goes out at once so recording starts at the press, not the release.
        return {
          state: { ...state, recHeld: true },
          actions: [{ type: 'recPress' }, { type: 'recHold', held: true }],
        };
      case 'prevView':
      case 'nextView': {
        const view = cycleView(state, bound.type === 'nextView' ? 1 : -1, ctx);
        if (view === null) return none(state);
        return {
          state: { ...state, view, learn: null, heldStep: null, heldNotes: [], heldEdited: false },
          actions: [{ type: 'setView', view }],
        };
      }
      default:
        return gate(state, [bound], ctx);
    }
  }

  if (!pad || !viewOpen(state.view, ctx)) return none(state);

  if (state.view === 'step') {
    if (!ctx.caps.has('step.edit')) return none(state);
    const step = ctx.stepPage * STEPS_PER_BAR + (pad.bank === 'b' ? 8 : 0) + pad.i;
    return {
      state: { ...state, heldStep: step, heldNotes: [], heldEdited: false },
      actions: [{ type: 'holdStep', step, held: true }],
    };
  }

  const action = viewPad(pad, state, ctx);
  return action ? gate(state, [action], ctx) : none(state);
}

/**
 * A key (note-on) from the keyboard. Keys always play the selected track (handled outside
 * control-map); here a key only matters while a step is held in STEP view, where the keys
 * pressed during the hold become that step's notes (several keys = chord).
 */
export function handleNote(state: ControlMapState, note: number, ctx: ControlMapContext): Result {
  if (state.heldStep === null || state.view !== 'step') return none(state);
  if (!ctx.caps.has('step.edit')) return none(state);
  const heldNotes = state.heldNotes.includes(note) ? state.heldNotes : [...state.heldNotes, note];
  return {
    state: { ...state, heldNotes, heldEdited: true },
    actions: [{ type: 'setStepNotes', track: ctx.selectedTrack, step: state.heldStep, notes: heldNotes }],
  };
}

/**
 * Eight labels, one per knob, for the current view. Locked knobs show LOCKED_LABEL;
 * unassigned knobs are ''. Pass bindings to show learned knob overrides.
 */
export function knobLabels(view: View, ctx: ControlMapContext, bindings: Bindings = {}): string[] {
  const state = { ...createControlMap(bindings), view };
  return range(8).map((i) => {
    const n = i + 1;
    if (view === 'map' && n === 1) return 'Action';
    const assign = assignOf(n, ctx);
    if (assign) return assign.label ?? (assign.target.split('.').pop() ?? '').toUpperCase();
    const bound = bindings[KNOB_CONTROLS[i]];
    if (bound) {
      const label = findBindable(bound)?.label ?? '';
      return allowed(bound, ctx) ? label : LOCKED_LABEL;
    }
    const fn = viewKnob(view, n, ctx, state);
    if (!fn) return '';
    if (!viewOpen(view, ctx)) return LOCKED_LABEL;
    return fn.feature !== null && !ctx.caps.has(fn.feature) ? LOCKED_LABEL : fn.label;
  });
}

/** Short pad-strip text for an action a pad performs. */
function padActionLabel(action: Action): string {
  switch (action.type) {
    case 'selectTrack': return TRACK_LETTERS[action.track];
    case 'toggleMute': return 'Mute';
    case 'queuePattern': return `P${action.pattern + 1}`;
    case 'clearLane': return 'Clr';
    case 'lessonAnswer': return `Ans ${action.choice + 1}`;
    case 'lessonBack': return 'Back';
    case 'lessonNext': return 'Next';
    case 'lessonStart': return 'Start';
    default: return findBindable(action)?.label ?? '';
  }
}

/**
 * Sixteen labels for the pad strip, A1-A8 then B1-B8, for the current view. Locked pads show
 * LOCKED_LABEL; unassigned pads are ''. Mirrors handleControl: lesson B1-B4/B7/B8 win, then
 * learned bindings, then the view's own pad function.
 */
export function padLabels(view: View, ctx: ControlMapContext, bindings: Bindings = {}): string[] {
  const state = { ...createControlMap(bindings), view };
  return (['a', 'b'] as const).flatMap((bank) =>
    range(8).map((i) => {
      const pad = { bank, i };
      const lesson = ctx.lesson ? lessonPad(pad, view, ctx.lesson) : null;
      if (lesson) return padActionLabel(lesson);
      const bound = bindings[`pad.${bank}${i + 1}` as ControlName];
      if (bound) return allowed(bound, ctx) ? padActionLabel(bound) : LOCKED_LABEL;
      if (!viewOpen(view, ctx)) return LOCKED_LABEL;
      if (view === 'step') {
        if (!ctx.caps.has('step.edit')) return LOCKED_LABEL;
        return String(ctx.stepPage * STEPS_PER_BAR + (bank === 'b' ? 8 : 0) + i + 1);
      }
      const action = viewPad(pad, state, ctx);
      if (!action) return '';
      return allowed(action, ctx) ? padActionLabel(action) : LOCKED_LABEL;
    }),
  );
}
