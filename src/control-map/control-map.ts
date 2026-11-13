// control-map: named control events -> actions. Pure: no MIDI numbers, no I/O, no hidden state.
// See docs/mvp/specs/2026-11-13-acai-design.md#default-control-layout.
import {
  ALL_CONTROLS,
  KNOB_CONTROLS,
  MODES,
  NUM_SCENES,
  NUM_TRACKS,
  type Action,
  type ControlEvent,
  type ControlName,
  type KnobControl,
  type Mode,
  type Param,
} from '../types';

/**
 * What each control is bound to. Pads and transport buttons hold a trigger action.
 * A knob normally has no entry and does whatever the current mode says; a knob with an
 * entry (learned in Map mode) is overridden in every mode. Plain JSON.
 */
export type Bindings = Partial<Record<ControlName, Action>>;

export type ControlMapState = {
  mode: Mode;
  bindings: Bindings;
  /** True while the control bound to recPress is held down. */
  recHeld: boolean;
  /** Index into BINDABLE_ACTIONS shown as selected in Map mode. */
  mapIndex: number;
  /** Id of the bindable action waiting for a control to be touched, or null. */
  learn: string | null;
};

/** What control-map needs to know about the session to resolve an event. */
export type ControlMapContext = {
  selectedTrack: number;
  currentScene: number;
  /** Declared params of the selected track's instrument. */
  instrumentParams: Param[];
  /** Declared params of the effect in the selected slot (empty if none). */
  effectParams: Param[];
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

export const BINDABLE_ACTIONS: readonly BindableAction[] = [
  ...range(NUM_TRACKS).map((i): BindableAction => ({
    id: `selectTrack.${i + 1}`,
    label: `Track ${i + 1}`,
    kind: 'trigger',
    action: { type: 'selectTrack', track: i },
  })),
  ...range(NUM_SCENES).map((i): BindableAction => ({
    id: `launchScene.${i + 1}`,
    label: `Scene ${i + 1}`,
    kind: 'trigger',
    action: { type: 'launchScene', scene: i },
  })),
  { id: 'recPress', label: 'Record', kind: 'trigger', action: { type: 'recPress' } },
  { id: 'play', label: 'Play', kind: 'trigger', action: { type: 'play' } },
  { id: 'stop', label: 'Stop', kind: 'trigger', action: { type: 'stop' } },
  { id: 'prevMode', label: 'Previous mode', kind: 'trigger', action: { type: 'prevMode' } },
  { id: 'nextMode', label: 'Next mode', kind: 'trigger', action: { type: 'nextMode' } },
  { id: 'undo', label: 'Undo', kind: 'trigger', action: { type: 'undo' } },
  { id: 'tempoFromClip', label: 'Tempo from clip', kind: 'trigger', action: { type: 'tempoFromClip' } },
  { id: 'saveProject', label: 'Save project', kind: 'trigger', action: { type: 'saveProject' } },
  { id: 'exportMidi', label: 'Export MIDI', kind: 'trigger', action: { type: 'exportMidi' } },
  { id: 'exportWav', label: 'Export WAV', kind: 'trigger', action: { type: 'exportWav' } },
  { id: 'loadProject', label: 'Load project', kind: 'trigger', action: { type: 'loadProject' } },
  { id: 'setTempo', label: 'Tempo', kind: 'value', action: { type: 'setTempo', value: 0 } },
  { id: 'setClipVolume', label: 'Clip volume', kind: 'value', action: { type: 'setClipVolume', value: 0 } },
  { id: 'setClipSync', label: 'Clip sync', kind: 'value', action: { type: 'setClipSync', value: 0 } },
  { id: 'setClipQuantize', label: 'Clip quantize', kind: 'value', action: { type: 'setClipQuantize', value: 0 } },
  { id: 'setClipLength', label: 'Clip length', kind: 'value', action: { type: 'setClipLength', value: 0 } },
  { id: 'setClipTranspose', label: 'Clip transpose', kind: 'value', action: { type: 'setClipTranspose', value: 0 } },
  { id: 'rerunSetup', label: 'Re-run setup', kind: 'command', action: { type: 'rerunSetup' } },
  { id: 'mapResetDefaults', label: 'Reset to defaults', kind: 'command', action: { type: 'mapResetDefaults' } },
];

const isKnob = (c: ControlName): c is KnobControl => c.startsWith('knob.');
const knobNumber = (c: KnobControl) => KNOB_CONTROLS.indexOf(c) + 1;
const sameAction = (a: Action, b: Action) => JSON.stringify(a) === JSON.stringify(b);
const findBindable = (action: Action) => BINDABLE_ACTIONS.find((b) => sameAction(b.action, action));

export function defaultBindings(): Bindings {
  const b: Bindings = {};
  for (const i of range(NUM_TRACKS)) {
    b[`pad.a${i + 1}` as ControlName] = { type: 'selectTrack', track: i };
  }
  for (const i of range(NUM_SCENES)) {
    b[`pad.b${i + 1}` as ControlName] = { type: 'launchScene', scene: i };
  }
  b.rec = { type: 'recPress' };
  b.play = { type: 'play' };
  b.stop = { type: 'stop' };
  b.rew = { type: 'prevMode' };
  b.ff = { type: 'nextMode' };
  return b;
}

export function createControlMap(bindings: Bindings = defaultBindings()): ControlMapState {
  return { mode: 'clip', bindings, recHeld: false, mapIndex: 0, learn: null };
}

export function resetBindings(state: ControlMapState): ControlMapState {
  return { ...state, bindings: defaultBindings(), learn: null };
}

/** Without a control that changes mode, Map mode (and so reset) would be unreachable. */
function canChangeMode(bindings: Bindings): boolean {
  return Object.values(bindings).some((a) => a.type === 'prevMode' || a.type === 'nextMode');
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
  return canChangeMode(out) ? out : defaultBindings();
}

function modeKnobAction(mode: Mode, n: number, value: number, ctx: ControlMapContext): Action | null {
  switch (mode) {
    case 'clip':
      switch (n) {
        case 1: return { type: 'setClipVolume', value };
        case 2: return { type: 'setClipSync', value };
        case 3: return { type: 'setClipQuantize', value };
        case 4: return { type: 'setClipLength', value };
        case 5: return { type: 'setClipTranspose', value };
        case 8: return { type: 'setTempo', value };
        default: return null;
      }
    case 'mixer':
      return { type: 'setTrackVolume', track: n - 1, value };
    case 'instrument':
      if (n === 1) return { type: 'chooseInstrument', value };
      return n - 2 < ctx.instrumentParams.length
        ? { type: 'setInstrumentParam', index: n - 2, value }
        : null;
    case 'fx':
      if (n === 1) return { type: 'chooseEffectSlot', value };
      if (n === 2) return { type: 'chooseEffect', value };
      return n - 3 < ctx.effectParams.length ? { type: 'setEffectParam', index: n - 3, value } : null;
    case 'map':
      return null; // knob 1 (scroll) is handled before bindings are consulted
  }
}

type Result = { state: ControlMapState; actions: Action[] };

/** Resolve one control event. Returns the next state and the actions to dispatch. */
export function handleControl(
  state: ControlMapState,
  event: ControlEvent,
  ctx: ControlMapContext,
): Result {
  const { control } = event;
  const bound = state.bindings[control];

  if (event.type === 'release') {
    if (state.recHeld && bound?.type === 'recPress') {
      return { state: { ...state, recHeld: false }, actions: [{ type: 'recHold', held: false }] };
    }
    return { state, actions: [] };
  }

  // Map mode: knob 1 scrolls the bindable actions and arms learn for the one it lands on.
  if (state.mode === 'map' && control === 'knob.1') {
    if (event.type !== 'value') return { state, actions: [] };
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
  if ((event.type === 'value') !== isKnob(control)) return { state, actions: [] };

  // Map mode, armed: this touch binds (or runs the command) instead of acting.
  if (state.mode === 'map' && state.learn !== null) {
    const target = BINDABLE_ACTIONS.find((b) => b.id === state.learn);
    if (!target) return { state: { ...state, learn: null }, actions: [] };
    if (target.kind === 'command') {
      const next =
        target.action.type === 'mapResetDefaults' ? resetBindings(state) : { ...state, learn: null };
      return { state: next, actions: [target.action] };
    }
    if (target.kind !== (isKnob(control) ? 'value' : 'trigger')) return { state, actions: [] };
    const bindings: Bindings = { ...state.bindings, [control]: target.action };
    if (!canChangeMode(bindings)) return { state, actions: [] };
    return {
      state: { ...state, bindings, learn: null },
      actions: [{ type: 'mapBind', control, action: target.action }],
    };
  }

  if (event.type === 'value') {
    const action =
      bound && 'value' in bound
        ? { ...bound, value: event.value }
        : modeKnobAction(state.mode, knobNumber(control as KnobControl), event.value, ctx);
    return { state, actions: action ? [action] : [] };
  }

  if (!bound) return { state, actions: [] };
  switch (bound.type) {
    case 'recPress':
      // recPress goes out at once so recording starts at the press, not the release.
      return {
        state: { ...state, recHeld: true },
        actions: [{ type: 'recPress' }, { type: 'recHold', held: true }],
      };
    case 'selectTrack':
      if (state.recHeld) {
        return { state, actions: [{ type: 'clearClip', track: bound.track, scene: ctx.currentScene }] };
      }
      if (bound.track === ctx.selectedTrack) {
        return { state, actions: [{ type: 'toggleTrackClip', track: bound.track }] };
      }
      return { state, actions: [bound] };
    case 'prevMode':
    case 'nextMode': {
      const step = bound.type === 'nextMode' ? 1 : MODES.length - 1;
      const mode = MODES[(MODES.indexOf(state.mode) + step) % MODES.length];
      return { state: { ...state, mode, learn: null }, actions: [{ type: 'setMode', mode }] };
    }
    default:
      return { state, actions: [bound] };
  }
}

const CLIP_LABELS = ['Volume', 'Sync', 'Quantize', 'Length', 'Transpose', '', '', 'Tempo'];

/** Eight labels, one per knob, for the UI. Pass bindings to show learned knob overrides. */
export function knobLabels(mode: Mode, ctx: ControlMapContext, bindings: Bindings = {}): string[] {
  let labels: string[];
  switch (mode) {
    case 'clip':
      labels = [...CLIP_LABELS];
      break;
    case 'mixer':
      labels = range(8).map((i) => `Track ${i + 1}`);
      break;
    case 'instrument':
      labels = ['Instrument', ...range(7).map((i) => ctx.instrumentParams[i]?.label ?? '')];
      break;
    case 'fx':
      labels = ['Slot', 'Effect', ...range(6).map((i) => ctx.effectParams[i]?.label ?? '')];
      break;
    case 'map':
      labels = ['Action', '', '', '', '', '', '', ''];
      break;
  }
  return labels.map((label, i) => {
    if (mode === 'map' && i === 0) return label;
    const bound = bindings[KNOB_CONTROLS[i]];
    return bound ? (findBindable(bound)?.label ?? label) : label;
  });
}
