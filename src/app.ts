// App wiring (spec §4). One direction:
//   midi-input + screen-input -> input-router -> control-map (gated by capabilities from
//   features + progress + lesson) -> actions -> session -> scheduler / engine -> lab-state -> ui + widgets.
// Live key notes skip the reducer: they go straight to the engine (and to the live recorder,
// the lab-state note log and the lesson log). The lesson runtime ticks each animation frame and
// its effects (apply / restore / complete) are carried out here. Everything with side effects
// (audio context, MIDI access, storage, clocks, frame loop) is injected so the flow runs in tests.
import {
  BINDABLE_ACTIONS,
  LOCKED_LABEL,
  createControlMap,
  deserializeBindings,
  handleControl,
  handleNote,
  knobLabels,
  padLabels,
  serializeBindings,
  type ControlMapContext,
  type ControlMapState,
  type KnobAssign,
} from './control-map/control-map';
import { mergedHighlight } from './lesson/highlight';
import { createEngine, type Engine } from './engine/engine';
import { createPluginRegistry, type PluginRegistry } from './engine/plugins';
import { createScheduler, type PatternSwitchInfo, type Scheduler, type WrapInfo } from './engine/scheduler';
import { buildRegistry, capabilities, type Capabilities } from './features/features';
import { createInputRouter, type InputRouter, type InputSource } from './input/input-router';
import { createScreenInput, type ScreenInput } from './input/screen-input';
import { createLabState, type LabState, type Scheduler as LabScheduler } from './lab-state/lab-state';
import { introducedBy } from './lesson/concepts';
import { loadLibrary, type Library } from './lesson/library';
import {
  canAdvance,
  initialLessonState,
  lessonGrants,
  lessonScope,
  reduceLesson,
  type LessonEffect,
  type LessonEvent,
  type LessonState,
} from './lesson/runtime';
import type { Lesson } from './lesson/types';
import { createMidiDevice, type DeviceStatus, type MidiAccessLike, type MidiDevice } from './midi-input/device';
import { factoryProfileFor } from './midi-input/factory';
import type { DecodeResult } from './midi-input/profile';
import { STEPS_PER_BAR, VIEWS, type Action, type Param, type StepEvent, type View } from './model';
import {
  clearStep,
  complete,
  createProgress,
  loadProgress,
  recordAnswer,
  recordStep,
  resumeStep,
  saveProgress,
  type Progress,
} from './progress/progress';
import {
  commitQueuedPattern,
  createSession,
  MAX_TEMPO,
  MIN_TEMPO,
  recordInto,
  reduce,
  TRACK_LETTERS,
  type Catalog,
  type SessionState,
} from './session/session';
import { createAutosaver, restoreProject, type Autosaver, type KeyValueStorage } from './session/storage';
import { createScreen, defaultWidgets, learnList, notLearnedMask, type LessonIndex, type Screen, type ScreenHandlers, type ScreenModel } from './ui/render';
import { mountSetup, type SetupScreen } from './ui/setup';
import { themeTokens } from './ui/theme';
import { createActivity } from './ui/mpk-activity';
import { HIT_MS } from './ui/mpk-map';
import type { Caps, KnobValue } from './ui/screen-types';
import { formatTargetValue } from './ui/value-format';
import { TRANSPORT_CONTROLS, type ControlName } from './types';
import { discoverWidgets, type WidgetRegistry, type WidgetSpec } from './widgets/registry';

export const BINDINGS_KEY = 'acai.bindings';
export const MPK_MAP_KEY = 'acai.ui.mpkMap';
export const DEFAULT_TICK_MS = 25;

/**
 * Sees every action after it has been applied. This is the seam for side effects that live
 * outside the reducer (save / load / export): a sink reacts to e.g. `exportMidi` using
 * `app.getState()`, and feeds results back with `app.dispatch`.
 */
export type ActionSink = (action: Action, app: App) => void;

export type AppOptions = {
  root: HTMLElement;
  /** Created by the caller on the click-to-start gesture. */
  ctx: BaseAudioContext;
  /** Web MIDI access. Omit to use the browser's; pass undefined to mean "not supported". */
  requestAccess?: () => Promise<MidiAccessLike>;
  /** Profile, bindings, progress and autosave. Omit to run without persistence. */
  storage?: KeyValueStorage;
  /** Audio timeline for recording and scheduling, in seconds (default: ctx.currentTime). */
  clock?: () => number;
  /** Wall clock in ms for the lesson runtime (default: performance.now). */
  now?: () => number;
  registry?: PluginRegistry;
  /** Lessons and course (default: the bundled, validated library). */
  library?: Library;
  widgets?: WidgetRegistry;
  /** Scheduler tick interval in ms (default 25). 0 = no timer; the caller drives tick(). */
  tickMs?: number;
  /** How to run a redraw (default: at once). The browser entry passes requestAnimationFrame. */
  scheduleRender?: (draw: () => void) => void;
  /** Animation-frame loop driver (lesson tick, widget frames). Omit: the caller drives frame(). */
  requestFrame?: (cb: (now: number) => void) => void;
  /** Batches lab-state notifications (default: next animation frame). */
  labScheduler?: LabScheduler;
  /** Where the computer keyboard is read (default: the root's window). */
  keyTarget?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  sinks?: ActionSink[];
};

export type AppStatus = {
  source: InputSource;
  device: DeviceStatus['state'];
  failedPlugins: string[];
  warnings: string[];
  recording: boolean;
  lesson: { id: string; step: number } | null;
};

export type App = {
  /** Loads plugins, restores the autosave, connects MIDI and draws. Runs setup for a new controller. */
  start(): Promise<void>;
  dispatch(action: Action): void;
  getState(): SessionState;
  status(): AppStatus;
  capabilities(): Capabilities;
  progress(): Progress;
  lesson(): LessonState;
  /** RMS of the live output (master, or one track letter): a diagnostic for "is anything sounding". */
  level(track?: string): number;
  /** A lab-state path's live value (what widget binds and lesson checks read): a diagnostic. */
  read(path: string): unknown;
  /** One scheduler lookahead window (called by the timer unless tickMs is 0). */
  tick(): void;
  /** One animation frame: transport position, lesson tick, widget frames. */
  frame(now?: number): void;
  /** Write any pending autosave now. */
  flush(): void;
  dispose(): void;
};

/** Modifiers of the current lesson step (they do not carry between steps). */
type Mods = {
  limits: Record<string, [number, number]>;
  knobAssign: Record<number, string>;
  ghosts: Record<string, Record<string, unknown>>;
  /** tracks holding a lesson drone */
  drones: Set<number>;
  /** lesson metronome (clicks while the transport plays) */
  metronome: { on: boolean; accent: boolean };
};

/** A live-record pass: notes held now, keyed by note. */
type RecPass = {
  track: number;
  wasEmpty: boolean;
  held: Map<number, { step: number; vel: number; on: number; stepDur: number }>;
};

const DEVICE_MESSAGES: Partial<Record<DeviceStatus['state'], string>> = {
  unsupported: 'This browser has no Web MIDI support: using the on-screen controls. For the MPK, open Açaí in Chrome or Edge.',
  denied: 'MIDI permission was denied: using the on-screen controls. Allow MIDI access for this page, then reload.',
};

const noMods = (): Mods => ({ limits: {}, knobAssign: {}, ghosts: {}, drones: new Set(), metronome: { on: false, accent: true } });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function createApp(options: AppOptions): App {
  const { root, ctx } = options;
  const clock = options.clock ?? (() => ctx.currentTime);
  const nowMs = options.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const storage = options.storage;
  const registry = options.registry ?? createPluginRegistry();
  const widgetRegistry = options.widgets ?? discoverWidgets();
  const library = options.library ?? loadLibrary();
  const scheduleRender = options.scheduleRender ?? ((draw: () => void) => draw());
  const sinks = options.sinks ?? [];

  const doc = root.ownerDocument;
  const bannerHost = doc.createElement('div');
  bannerHost.className = 'banners';
  const screenHost = doc.createElement('div');
  screenHost.className = 'screen-host';
  const setupHost = doc.createElement('div');
  setupHost.className = 'setup-host';
  setupHost.hidden = true;
  root.replaceChildren(bannerHost, screenHost, setupHost);

  let state: SessionState = createSession();
  let controlMap: ControlMapState = createControlMap(loadBindings());
  let catalog: Catalog = { instruments: [], effects: [] };
  let featureIds: string[] = [];
  let progress: Progress = storage ? loadProgress(storage) : createProgress();
  let lessonState: LessonState = initialLessonState();
  let mods: Mods = noMods();
  /** view at lesson start, restored on exit */
  let lessonView: View | null = null;
  /** One-line notice after a lesson was exited mid-way; cleared when a lesson starts. */
  let lessonNotice: string | null = null;
  /** Lesson A/B snapshots of the selected track's params (cleared when the lesson ends). */
  let snapshots: Partial<Record<'A' | 'B', { track: number; params: Record<string, number> }>> = {};

  let engine: Engine | null = null;
  let scheduler: Scheduler | null = null;
  let device: MidiDevice | null = null;
  let screenInput: ScreenInput | null = null;
  let screen: Screen | null = null;
  let autosaver: Autosaver | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let deviceStatus: DeviceStatus = { state: 'disconnected' };
  let everConnected = false;
  // MPK map: what is being pressed, and whether the map is shown (remembered per browser).
  const activity = createActivity();
  let mpkMapVisible = readMpkMapPref();
  let hitTimer: ReturnType<typeof setTimeout> | null = null;
  function readMpkMapPref(): boolean {
    try {
      return storage?.getItem(MPK_MAP_KEY) !== 'off';
    } catch {
      return true;
    }
  }
  function noteActivity(): void {
    // redraw now, and once more after the hit glow has expired
    requestDraw();
    if (hitTimer !== null) clearTimeout(hitTimer);
    hitTimer = setTimeout(() => {
      hitTimer = null;
      requestDraw();
    }, HIT_MS + 30);
  }
  let setup: SetupScreen | null = null;
  let disposed = false;
  const appWarnings: string[] = [];

  /** What the engine, scheduler, lab and autosave last saw. */
  let synced: SessionState | null = null;
  let stopAllPending = false;
  let drawQueued = false;
  let lastTransport = '';

  let rec: RecPass | null = null;
  /** True while the rec press that armed the current pass is still held (hold rec + pad cancels it). */
  let recPressArmed = false;
  /** Keys held now: the key pressed -> the note it is sounding (after the track's transpose at press time). */
  const liveHeld = new Map<number, number>();

  const lab: LabState = createLabState({ session: state, paramDefault: (inst, id) => paramsOf(catalog.instruments, inst).find((q) => q.id === id)?.default, ...(options.labScheduler ? { scheduler: options.labScheduler } : {}) });
  const labReader = { get: (path: string) => lab.get(path) };

  const router: InputRouter = createInputRouter({ onEvent: onInput });
  router.onChange(() => {
    releaseLiveNotes();
    requestDraw();
  });

  // ---- lessons: library index ----

  const courseLessonIds = (library.course.stages ?? []).flatMap((s) => (s.units ?? []).flatMap((u) => u.lessons ?? []));
  const startable = (id: string) => {
    const e = library.lessons[id];
    return !!e && e.errors.length === 0;
  };
  const lessonIndex: LessonIndex = Object.fromEntries(
    Object.values(library.lessons).map((e) => [e.id, e.errors.length ? { error: e.errors.join('; ') } : e.lesson]),
  );
  let learnSelection: string | null = courseLessonIds.find(startable) ?? null;

  const activeLesson = (): Lesson | null =>
    lessonState.lessonId ? (library.lessons[lessonState.lessonId]?.lesson ?? null) : null;

  /** What control-map needs of the running lesson (null when none runs). */
  function lessonControl() {
    const lesson = activeLesson();
    if (!lesson) return null;
    const step = lesson.steps[lessonState.stepIndex];
    return {
      knobAssign: knobAssigns(),
      quizOpen: !!step?.quiz && lessonState.quizAnswer === null,
      canAdvance: canAdvance(lessonState, lesson),
    };
  }

  function loadBindings() {
    try {
      const raw = storage?.getItem(BINDINGS_KEY);
      return raw ? deserializeBindings(JSON.parse(raw)) : undefined;
    } catch {
      return undefined;
    }
  }

  function persistProgress(): void {
    if (!storage) return;
    try {
      saveProgress(storage, progress);
    } catch {
      // progress stays in memory
    }
  }

  // ---- capabilities and control context ----

  function caps(learnedOnly = false): Capabilities {
    const lesson = activeLesson();
    return capabilities({
      baseline: library.course.baseline ?? [],
      unlocked: progress.unlocked,
      exploreAll: learnedOnly ? false : state.exploreAll,
      lessonScope: lesson?.scope ? lessonScope(lesson, lessonState.stepIndex, []) : null,
      grants: lesson ? lessonGrants(lesson, lessonState.stepIndex) : [],
      all: featureIds,
    });
  }

  const paramsOf = (entries: Catalog['instruments'], id: string | undefined): Param[] =>
    entries.find((e) => e.id === id)?.params ?? [];

  /** The instrument param a `track.X.param.p` / `selected.param.p` path names, if declared. */
  function paramOf(path: string): Param | null {
    const m = /^track\.([A-H])\.param\.([A-Za-z0-9_-]+)$/.exec(path) ?? /^selected\.param\.([A-Za-z0-9_-]+)$/.exec(path);
    if (!m) return null;
    const track = m.length === 3 ? TRACK_LETTERS.indexOf(m[1]) : state.selectedTrack;
    const id = m.length === 3 ? m[2] : m[1];
    return paramsOf(catalog.instruments, state.project.tracks[track]?.instrument.id).find((q) => q.id === id) ?? null;
  }

  /** Declared range of a writable numeric target, used to scale an assigned knob. */
  function paramRange(path: string): [number, number] | null {
    if (path === 'transport.tempo') return [MIN_TEMPO, MAX_TEMPO];
    const p = paramOf(path);
    return p ? [p.min, p.max] : null;
  }

  const rangeOf = (path: string): [number, number] => mods.limits[path] ?? paramRange(path) ?? [0, 1];

  /** Assigned knobs with their live, formatted values, for the lesson card. */
  function lessonKnobValues(labels: string[]): KnobValue[] {
    return knobAssigns()
      .sort((a, b) => a.knob - b.knob)
      .map((a) => ({ knob: a.knob, label: labels[a.knob - 1] || a.target.split('.').pop()!.toUpperCase(), text: formatTargetValue(a.target, lab.get(a.target)) }));
  }

  function knobAssigns(): KnobAssign[] {
    return Object.entries(mods.knobAssign).map(([k, target]) => {
      const [min, max] = rangeOf(target);
      return { knob: Number(k), target, min, max };
    });
  }

  function controlContext(c: Capabilities = caps()): ControlMapContext {
    const track = state.project.tracks[state.selectedTrack];
    const effect = track?.effects[state.selectedEffectSlot] ?? null;
    return {
      caps: c,
      selectedTrack: state.selectedTrack,
      stepPage: state.stepPage,
      patternBars: state.project.patterns[state.project.current]?.bars ?? 1,
      instrumentId: track?.instrument.id ?? '',
      instrumentParams: paramsOf(catalog.instruments, track?.instrument.id),
      effectId: effect?.id ?? null,
      effectParams: effect ? paramsOf(catalog.effects, effect.id) : [],
      instruments: catalog.instruments.map((e) => e.id),
      effects: catalog.effects.map((e) => e.id),
      learnSelection,
      lesson: lessonControl(),
    };
  }

  // ---- target writes (lesson sets, restores, limits) ----

  function withInstrument(s: SessionState, track: number, id: string): SessionState {
    const t = s.project.tracks[track];
    if (!t || t.instrument.id === id) return s;
    const params = Object.fromEntries(paramsOf(catalog.instruments, id).map((p) => [p.id, p.default]));
    const tracks = s.project.tracks.map((x, i) => (i === track ? { ...x, instrument: { id, params } } : x));
    return { ...s, project: { ...s.project, tracks } };
  }

  function writeTarget(path: string, value: number): void {
    const lim = mods.limits[path];
    const v = lim ? clamp(value, lim[0], lim[1]) : value;
    if (path === 'transport.playing' && v < 0.5 && state.recording) {
      // Stopping the transport ends a record pass, as the stop button does.
      finishRecording();
      state = { ...state, recording: false };
    }
    state = reduce(state, { type: 'setTarget', path, value: v }, catalog);
  }

  /** Apply a lesson set / restore value (numbers, booleans, track letters, instrument ids). */
  function applySet(path: string, value: unknown): void {
    // A lesson-local value holds numbers or text as given (a circle's selected key, say).
    if (path.startsWith('lesson.var.')) {
      if (typeof value === 'number' || typeof value === 'string') lab.setVar(path.slice('lesson.var.'.length), value);
      return;
    }
    // A param the project never stored plays at its default, so restoring "absent" means the default.
    if (value === undefined || value === null) value = paramOf(path)?.default;
    if (value === undefined || value === null) return;
    const inst = /^track\.([A-H])\.instrument$/.exec(path);
    if (inst) {
      if (typeof value === 'string') state = withInstrument(state, TRACK_LETTERS.indexOf(inst[1]), value);
      return;
    }
    let v: number;
    if (typeof value === 'number') v = value;
    else if (typeof value === 'boolean') v = value ? 1 : 0;
    else if (typeof value === 'string') v = path === 'selected.track' ? TRACK_LETTERS.indexOf(value) : Number(value);
    else return;
    if (!Number.isFinite(v) || (path === 'selected.track' && v < 0)) return;
    writeTarget(path, v);
  }

  // ---- lesson runtime ----

  /** `snapshot` modifier: store the selected track's params in a slot, or (compare) recall that slot. */
  function applySnapshot(slot: 'A' | 'B', compare: boolean): void {
    if (!compare) {
      const t = state.selectedTrack;
      snapshots[slot] = { track: t, params: { ...(state.project.tracks[t]?.instrument.params ?? {}) } };
      return;
    }
    const snap = snapshots[slot];
    if (!snap) return;
    const letter = TRACK_LETTERS[snap.track];
    for (const [k, v] of Object.entries(snap.params)) applySet(`track.${letter}.param.${k}`, v);
  }

  function setDrone(track: number, on: boolean): void {
    if (on) mods.drones.add(track);
    else mods.drones.delete(track);
    engine?.hold(track, on, clock());
  }

  function releaseDrones(): void {
    for (const t of [...mods.drones]) setDrone(t, false);
  }

  function setMetronome(on: boolean, accent = true): void {
    mods.metronome = { on, accent };
    engine?.setMetronome(on, accent);
    lab.setMetronome(on);
  }

  function applyEffect(e: LessonEffect): void {
    switch (e.type) {
      case 'apply': {
        const { plan } = e;
        const drones = new Map<number, boolean>();
        for (const [letter, on] of Object.entries(plan.drones)) {
          const t = TRACK_LETTERS.indexOf(letter);
          if (t >= 0 && on !== undefined) drones.set(t, on);
        }
        for (const t of [...mods.drones]) if (!drones.get(t)) setDrone(t, false);
        mods = { ...mods, limits: { ...plan.limits }, knobAssign: { ...plan.knobAssign }, ghosts: { ...plan.ghosts } };
        for (const s of plan.sets) applySet(s.path, s.value);
        for (const sn of plan.snapshots) applySnapshot(sn.slot, sn.compare);
        for (const [t, on] of drones) setDrone(t, on);
        setMetronome(plan.metronome?.on ?? false, plan.metronome?.accent);
        if (plan.view && (VIEWS as string[]).includes(plan.view)) state = reduce(state, { type: 'setView', view: plan.view as View });
        break;
      }
      case 'restore':
        releaseDrones();
        setMetronome(false);
        mods = noMods();
        snapshots = {};
        for (const s of e.plan.sets) applySet(s.path, s.value);
        if (lessonView) state = reduce(state, { type: 'setView', view: lessonView });
        lessonView = null;
        break;
      case 'complete':
        progress = clearStep(complete(progress, e.complete, e.unlocks), e.complete);
        persistProgress();
        break;
    }
  }

  function runLesson(event: LessonEvent, lesson: Lesson | null = activeLesson()): void {
    lab.setSession(state); // the runtime reads the live state
    const before = lessonState;
    const r = reduceLesson(lessonState, event, lesson ?? undefined);
    lessonState = r.state;
    for (const e of r.effects) applyEffect(e);
    const id = lessonState.lessonId;
    const now = activeLesson();
    if (id && now && (before.lessonId !== id || before.stepIndex !== lessonState.stepIndex)) {
      progress = recordStep(progress, id, lessonState.stepIndex, now.steps.length);
      persistProgress();
    }
  }

  /** Exit mid-lesson: restore, stop drones, keep the saved step, and say how to come back. */
  function pauseLesson(): void {
    if (!lessonState.lessonId) return;
    const n = lessonState.stepIndex + 1;
    runLesson({ type: 'exit' });
    lessonNotice = `Lesson paused at step ${n} · the tone stopped · resume from LEARN`;
  }

  function startLesson(id: string): void {
    const entry = library.lessons[id];
    if (!entry || entry.errors.length > 0) return;
    const lesson = entry.lesson;
    const done = new Set(progress.completed);
    if (!state.exploreAll && !lesson.prerequisites.every((p) => done.has(p))) return;
    if (lessonState.lessonId) runLesson({ type: 'exit' });
    const view = state.view;
    const at = resumeStep(progress, id, lesson.steps.length);
    lessonNotice = null;
    runLesson({ type: 'start', lesson, now: nowMs(), lab: labReader, at }, lesson);
    if (lessonState.lessonId) lessonView = view;
    learnSelection = id;
  }

  function abandonLesson(): void {
    releaseDrones();
    setMetronome(false);
    mods = noMods();
    snapshots = {};
    lessonState = initialLessonState();
    lessonView = null;
  }

  // ---- live record ----

  /** Absolute step (within the playing pattern) nearest to `time`, and the step length. */
  function stepAt(time: number): { step: number; dur: number } | null {
    const p = scheduler?.position(time);
    if (!p) return null;
    const total = Math.max(1, p.bars) * STEPS_PER_BAR;
    return { step: (p.step + Math.round((time - p.time) / p.stepDur)) % total, dur: p.stepDur };
  }

  function commitRecorded(events: StepEvent[]): void {
    if (!rec || events.length === 0) return;
    const selected = state.selectedTrack;
    state = { ...recordInto({ ...state, selectedTrack: rec.track }, events), selectedTrack: selected };
  }

  function finishRecording(): void {
    if (!rec) return;
    const now = clock();
    const events = [...rec.held.entries()].map(([note, h]) => ({
      step: h.step,
      note,
      vel: h.vel,
      len: Math.max(1, Math.round((now - h.on) / h.stepDur)),
    }));
    commitRecorded(events);
    rec = null;
  }

  function onWrap(info: WrapInfo): void {
    if (!state.recording || !rec?.wasEmpty || info.pattern !== state.project.current) return;
    state = recordInto(state, [], info.bars + 1);
    afterSchedulerChange();
  }

  function onPatternSwitch(_info: PatternSwitchInfo): void {
    state = commitQueuedPattern(state);
    afterSchedulerChange();
  }

  /** Scheduler callbacks run inside a tick: hand the state back without re-entering it. */
  function afterSchedulerChange(): void {
    scheduler?.setState(state);
    lab.setSession(state);
    autosaver?.schedule(state.project);
    requestDraw();
  }

  // ---- actions ----

  function apply(action: Action): void {
    switch (action.type) {
      case 'recPress':
        if (state.recording) {
          finishRecording();
          state = reduce(state, action, catalog);
          recPressArmed = false;
        } else {
          const wasEmpty = state.project.patterns[state.project.current].lanes.every((l) => l.length === 0);
          state = reduce(state, action, catalog);
          if (!state.playing) state = reduce(state, { type: 'play' }, catalog);
          rec = { track: state.selectedTrack, wasEmpty, held: new Map() };
          recPressArmed = true;
        }
        break;
      case 'recHold':
        if (!action.held) recPressArmed = false;
        state = reduce(state, action, catalog);
        break;
      case 'clearLane':
        // The rec press that began this hold armed a pass: drop it and its undo entry.
        if (recPressArmed && rec) {
          rec = null;
          state = { ...state, recording: false, undo: state.undo.slice(0, -1) };
        }
        recPressArmed = false;
        state = reduce(state, action, catalog);
        break;
      case 'stop':
        finishRecording();
        state = reduce(state, action, catalog);
        stopAllPending = true;
        break;
      case 'setTarget':
        if (action.path.startsWith('lesson.var.')) lab.setVar(action.path.slice('lesson.var.'.length), action.value);
        else if (/^track\.[A-H]\.instrument$/.test(action.path)) applySet(action.path, action.value);
        else if (typeof action.value === 'number') writeTarget(action.path, action.value);
        break;
      case 'setInstrumentParam': {
        // A limited param's knob range rescales to the limit.
        const path = `track.${TRACK_LETTERS[state.selectedTrack]}.param.${action.param}`;
        const lim = mods.limits[path];
        if (lim) writeTarget(path, lim[0] + clamp(action.value, 0, 1) * (lim[1] - lim[0]));
        else state = reduce(state, action, catalog);
        break;
      }
      case 'loadProject':
        if (!action.project) break; // picker request, handled by the file sink
        rec = null;
        recPressArmed = false;
        abandonLesson();
        stopAllPending = true;
        state = { ...reduce(state, action, catalog), view: state.view, exploreAll: state.exploreAll };
        break;
      case 'lessonStart':
        startLesson(action.lessonId);
        break;
      case 'lessonNext':
        runLesson({ type: 'next', now: nowMs(), lab: labReader });
        break;
      case 'lessonBack':
        runLesson({ type: 'back', now: nowMs(), lab: labReader });
        break;
      case 'lessonAnswer': {
        const lesson = activeLesson();
        const step = lesson?.steps[lessonState.stepIndex];
        if (!lesson || !step?.quiz) break;
        runLesson({ type: 'answer', choice: action.choice, now: nowMs(), lab: labReader });
        if (action.choice >= 0 && action.choice < step.quiz.choices.length) {
          progress = recordAnswer(progress, lesson.id, step.id, action.choice);
          lab.setAnswer(step.id, action.choice);
          persistProgress();
        }
        break;
      }
      case 'lessonExit':
        pauseLesson();
        break;
      case 'learnScroll': {
        const ids = courseLessonIds.filter(startable);
        if (ids.length) learnSelection = ids[Math.min(ids.length - 1, Math.floor(clamp(action.value, 0, 1) * ids.length))];
        break;
      }
      case 'mapBind':
      case 'mapResetDefaults':
        try {
          storage?.setItem(BINDINGS_KEY, JSON.stringify(serializeBindings(controlMap.bindings)));
        } catch {
          // bindings stay in memory
        }
        break;
      case 'note':
        if (action.on) screenInput?.noteOn(action.note, action.velocity);
        else screenInput?.noteOff(action.note);
        break;
      case 'rerunSetup':
        runSetup(true);
        break;
      default:
        state = reduce(state, action, catalog);
    }
    // The control map follows the session's view when an action changed it from outside.
    if (state.view !== controlMap.view) {
      controlMap = { ...controlMap, view: state.view, learn: null, heldStep: null, heldNotes: [], heldEdited: false };
    }
    for (const sink of sinks) sink(action, app);
  }

  /** Push the current state to the engine, scheduler, lab-state, autosave and screen. */
  function commit(): void {
    if (state !== synced) {
      const prev = synced;
      synced = state;
      engine?.setState(state, clock());
      // A rebuilt instrument does not know about the drone it replaced.
      for (const t of mods.drones) {
        if (prev && prev.project.tracks[t]?.instrument.id !== state.project.tracks[t]?.instrument.id) engine?.hold(t, true, clock());
      }
      scheduler?.setState(state);
      lab.setSession(state);
      if (prev && prev.project !== state.project) autosaver?.schedule(state.project);
      if (state.playing) scheduler?.tick();
    }
    if (stopAllPending) {
      stopAllPending = false;
      liveHeld.clear();
      engine?.stopAll();
    }
    requestDraw();
  }

  function dispatch(action: Action): void {
    apply(action);
    commit();
  }

  // ---- input ----

  function liveNoteOn(note: number, velocity: number): void {
    const now = clock();
    const vel = clamp(Math.round(velocity), 1, 127);
    const sounding = clamp(note + (state.project.tracks[state.selectedTrack]?.transpose ?? 0), 0, 127);
    liveHeld.set(note, sounding);
    engine?.liveNoteOn(sounding, vel, now);
    lab.noteOn(sounding, undefined, state.selectedTrack);
    if (state.recording && rec) {
      const at = stepAt(now);
      if (at) {
        const prev = rec.held.get(note);
        if (prev) commitRecorded([{ step: prev.step, note, vel: prev.vel, len: Math.max(1, Math.round((now - prev.on) / prev.stepDur)) }]);
        rec.held.set(note, { step: at.step, vel, on: now, stepDur: at.dur });
      }
    }
    // lessons check what you hear; recording above keeps the key pressed (transpose is a playback offset)
    if (lessonState.lessonId) runLesson({ type: 'noteOn', note: sounding });
  }

  function liveNoteOff(note: number): void {
    const now = clock();
    const sounding = liveHeld.get(note) ?? note;
    liveHeld.delete(note);
    engine?.liveNoteOff(sounding, now);
    lab.noteOff(sounding);
    const h = rec?.held.get(note);
    if (rec && h) {
      rec.held.delete(note);
      commitRecorded([{ step: h.step, note, vel: h.vel, len: Math.max(1, Math.round((now - h.on) / h.stepDur)) }]);
    }
  }

  function releaseLiveNotes(): void {
    for (const note of [...liveHeld.keys()]) liveNoteOff(note);
  }

  function onInput(r: DecodeResult): void {
    if (setup) return;
    activity.feed(r, nowMs());
    noteActivity();
    switch (r.kind) {
      case 'noteOn': {
        liveNoteOn(r.note, r.velocity);
        const result = handleNote(controlMap, r.note, controlContext());
        controlMap = result.state;
        for (const action of result.actions) apply(action);
        commit();
        break;
      }
      case 'noteOff':
        liveNoteOff(r.note);
        commit();
        break;
      case 'control': {
        const result = handleControl(controlMap, r.event, controlContext());
        controlMap = result.state;
        for (const action of result.actions) apply(action);
        commit();
        break;
      }
      case 'pitchBend':
        engine?.livePitchBend(r.value, clock());
        break;
      case 'mod':
        engine?.liveMod(r.value, clock());
        break;
      default:
        break;
    }
  }

  function onStatus(s: DeviceStatus): void {
    deviceStatus = s;
    if (s.state === 'connected') everConnected = true;
    // Input pauses while unplugged: a key held at that moment would never send its note-off.
    if (s.state !== 'connected' && router.source === 'mpk') releaseLiveNotes();
    if (s.state !== 'connected') activity.reset();
    router.setDeviceStatus(s);
    if (s.state === 'connected' && device && !setup && !device.loadProfile()) runSetup(false);
    requestDraw();
  }

  // ---- setup ----

  function runSetup(capture: boolean): void {
    if (setup || !device) return;
    const dev = device;
    if (capture) dev.setCapture(true);
    // A recognised controller gets one-touch checks against its factory layout.
    const factory = deviceStatus.state === 'connected' ? factoryProfileFor(deviceStatus.name) : null;
    setupHost.hidden = false;
    screenHost.hidden = true;
    const s = mountSetup(setupHost, factory ? { candidate: factory.profile, deviceLabel: factory.label } : {});
    setup = s;
    void s.done.then((profile) => {
      if (setup !== s) return;
      try {
        dev.saveProfile(profile);
      } catch {
        dev.setProfile(profile); // storage refused: keep the profile for this session
      }
      if (capture) dev.setCapture(false);
      setup = null;
      setupHost.hidden = true;
      setupHost.replaceChildren();
      screenHost.hidden = false;
      requestDraw();
    });
  }

  // ---- screen ----

  const handlers: ScreenHandlers = {
    knob: (n, value) => screenInput?.knob(n, value),
    padDown: (pad) => screenInput?.padDown(pad),
    padUp: (pad) => screenInput?.padUp(pad),
    step: (i) => screenInput?.step(i),
    view: (view) => {
      if (caps().has(`view.${view}`)) dispatch({ type: 'setView', view });
    },
    exploreAll: () => dispatch({ type: 'toggleExploreAll' }),
    toggleMpkMap: () => {
      mpkMapVisible = !mpkMapVisible;
      try {
        storage?.setItem(MPK_MAP_KEY, mpkMapVisible ? 'on' : 'off');
      } catch {
        // preference stays in memory
      }
      requestDraw();
    },
    learnSelect: (id) => {
      learnSelection = id;
      requestDraw();
    },
    lesson: {
      answer: (choice) => dispatch({ type: 'lessonAnswer', choice }),
      back: () => dispatch({ type: 'lessonBack' }),
      next: () => dispatch({ type: 'lessonNext' }),
      exit: () => dispatch({ type: 'lessonExit' }),
    },
  };

  /** Concept ids known from the course baseline plus every step of each completed lesson. */
  function knownConcepts(): Set<string> {
    const known = new Set<string>(library.course.baselineConcepts ?? []);
    for (const id of progress.completed) {
      const entry = library.lessons[id];
      if (entry) for (const c of introducedBy(entry.lesson)) known.add(c);
    }
    return known;
  }

  /**
   * Outside lessons the readout shows only fields whose concept is known. With none known (the
   * readout was unlocked some other way) it falls back to Hz alone, the one number a beginner
   * can read without any new vocabulary.
   */
  function defaultReadoutFields(): string[] | null {
    const mod = widgetRegistry.readout;
    const all = mod?.props.fields?.values;
    if (!mod?.concepts || !all) return null;
    const known = knownConcepts();
    const fields = all.filter((f) => mod.concepts?.({ fields: [f] }).every((c) => known.has(c)));
    return fields.length ? fields : all.slice(0, 1);
  }

  function readoutProps(): Record<string, Record<string, unknown>> {
    const fields = defaultReadoutFields();
    return fields ? { readout: { fields } } : {};
  }

  function lessonWidgets(lesson: Lesson): WidgetSpec[] {
    for (let i = lessonState.stepIndex; i >= 0; i--) {
      const ws = lesson.steps[i]?.widgets;
      if (!ws) continue;
      return ws.map((w) => ({
        id: w.id,
        type: w.type,
        props: { ...(w.props ?? {}), ...(mods.ghosts[w.id] ?? {}) },
        ...(w.bind ? { bind: w.bind } : {}),
      }));
    }
    return [];
  }

  /** What each transport button is bound to (defaults or Map-mode rebinding). */
  function transportLabels(c: Caps): Partial<Record<ControlName, string>> {
    const out: Partial<Record<ControlName, string>> = {};
    for (const t of TRANSPORT_CONTROLS) {
      const action = controlMap.bindings[t];
      if (!action) continue;
      const bindable = BINDABLE_ACTIONS.find((b) => JSON.stringify(b.action) === JSON.stringify(action));
      const view = action.type === 'prevView' || action.type === 'nextView';
      const locked = action.type === 'recPress' && !c.has('rec.live');
      out[t] = locked ? LOCKED_LABEL : view ? (action.type === 'prevView' ? '◂ view' : 'view ▸') : (bindable?.label ?? action.type);
    }
    return out;
  }

  function model(): ScreenModel {
    const c = caps();
    const cmCtx = controlContext(c);
    const view = state.view;
    const knobs = knobLabels(view, cmCtx, controlMap.bindings);
    const pads = padLabels(view, cmCtx, controlMap.bindings);
    let knobsNL: boolean[] | undefined;
    let padsNL: boolean[] | undefined;
    if (state.exploreAll) {
      const learned = { ...cmCtx, caps: caps(true) };
      knobsNL = notLearnedMask(knobs, knobLabels(view, learned, controlMap.bindings));
      padsNL = notLearnedMask(pads, padLabels(view, learned, controlMap.bindings));
    }
    const pos = scheduler?.position() ?? null;
    const lesson = activeLesson();
    const advance = lesson ? canAdvance(lessonState, lesson) : false;
    return {
      session: state,
      source: router.source,
      caps: c,
      playhead: pos ? { bar: pos.bar, step: pos.step } : null,
      knobs: { labels: knobs, ...(knobsNL ? { notLearned: knobsNL } : {}) },
      pads: { labels: pads, ...(padsNL ? { notLearned: padsNL } : {}) },
      highlight: lesson ? mergedHighlight(lesson, lessonState.stepIndex, lessonState, advance) : [],
      lesson: lesson ? { lesson, state: lessonState, canAdvance: advance, knobValues: lessonKnobValues(knobs) } : null,
      learn: learnList(library.course, lessonIndex, progress.completed, resumeSteps()),
      learnSelection,
      widgets: lesson ? lessonWidgets(lesson) : defaultWidgets(c, readoutProps()),
      mpk: { visible: mpkMapVisible, activity: activity.snapshot(), transport: transportLabels(c), now: nowMs() },
    };
  }

  /** Saved resume step per startable course lesson (0 = start from step 1). */
  function resumeSteps(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const id of courseLessonIds) {
      const l = startable(id) ? library.lessons[id].lesson : null;
      if (l) out[id] = resumeStep(progress, id, l.steps.length);
    }
    return out;
  }

  function status(): AppStatus {
    return {
      source: router.source,
      device: deviceStatus.state,
      failedPlugins: registry.failures().map((f) => f.name),
      warnings: [...appWarnings, ...(engine?.warnings() ?? [])],
      recording: state.recording,
      lesson: lessonState.lessonId ? { id: lessonState.lessonId, step: lessonState.stepIndex } : null,
    };
  }

  function renderBanners(): void {
    const s = status();
    const items: [string, string][] = [];
    const message = DEVICE_MESSAGES[deviceStatus.state];
    if (message) items.push(['banner midi', message]);
    else if (everConnected && deviceStatus.state !== 'connected') {
      items.push(['banner disconnected', 'MIDI controller disconnected: using the on-screen controls (SCREEN).']);
    }
    if (s.failedPlugins.length) items.push(['banner plugins', `Plugins that failed to load: ${s.failedPlugins.join(', ')}`]);
    for (const w of s.warnings) items.push(['banner warning', w]);
    if (lessonNotice) items.push(['banner lesson-paused', lessonNotice]);
    bannerHost.replaceChildren(
      ...items.map(([cls, text]) => {
        const el = doc.createElement('div');
        el.className = cls;
        el.textContent = text;
        return el;
      }),
    );
  }

  function draw(): void {
    drawQueued = false;
    if (disposed) return;
    renderBanners();
    if (setup || !screen) return; // the setup screen owns the display until it finishes
    screen.update(model());
  }

  function requestDraw(): void {
    if (drawQueued) return;
    drawQueued = true;
    scheduleRender(draw);
  }

  // ---- frame loop ----

  function frame(now: number = nowMs()): void {
    if (disposed) return;
    const pos = scheduler?.position() ?? null;
    const key = pos ? `${pos.pattern}:${pos.step}` : '';
    if (key !== lastTransport) {
      lastTransport = key;
      lab.setTransport(pos?.bar ?? 0, pos?.stepInBar ?? 0);
      requestDraw();
    }
    if (lessonState.lessonId) {
      const before = lessonState;
      runLesson({ type: 'tick', now, lab: labReader });
      const after = lessonState;
      if (
        before.lessonId !== after.lessonId ||
        before.stepIndex !== after.stepIndex ||
        before.passed !== after.passed ||
        before.hintsShown !== after.hintsShown
      ) {
        commit();
      } else if (state !== synced) commit();
    }
    screen?.frame(now);
  }

  // ---- lifecycle ----

  async function start(): Promise<void> {
    await registry.load(ctx);
    const plugins = registry.list();
    const instruments = plugins.filter((p) => p.kind === 'instrument');
    const effects = plugins.filter((p) => p.kind === 'effect');
    catalog = {
      instruments: instruments.map((p) => ({ id: p.id, params: p.params })),
      effects: effects.map((p) => ({ id: p.id, params: p.params })),
    };
    featureIds = buildRegistry({ instruments, effects, widgets: Object.keys(widgetRegistry) }).all;

    if (storage) {
      try {
        const project = restoreProject(storage);
        if (project) state = createSession(project);
      } catch (e) {
        appWarnings.push(`Saved project could not be restored: ${e instanceof Error ? e.message : String(e)}`);
      }
      autosaver = createAutosaver(storage);
    }

    engine = createEngine(ctx, registry);
    lab.setAnalysis(engine.analysis);
    scheduler = createScheduler({ clock, sink: engine.sink, onWrap, onPatternSwitch });
    const tickMs = options.tickMs ?? DEFAULT_TICK_MS;
    if (tickMs > 0) timer = setInterval(() => scheduler?.tick(), tickMs);

    screen = createScreen(screenHost, handlers, { lab, dispatch, theme: themeTokens(root) }, widgetRegistry);
    const keyTarget = options.keyTarget ?? doc.defaultView ?? undefined;
    screenInput = createScreenInput({ onEvent: (r) => router.screen(r), ...(keyTarget ? { target: keyTarget } : {}) });
    commit();

    device = createMidiDevice({
      ...('requestAccess' in options ? { requestAccess: options.requestAccess } : {}),
      storage,
      onStatus,
      onEvent: (r) => router.midi(r),
      onRaw: (bytes) => setup?.feed(bytes),
      onUnmapped: (raw) => {
        if (setup) return;
        activity.unmapped(raw, nowMs());
        noteActivity();
      },
    });
    await device.start();
    if (deviceStatus.state === 'connected' && !setup && !device.loadProfile()) runSetup(false);
    requestDraw();

    const requestFrame = options.requestFrame;
    if (requestFrame) {
      const loop = (t: number) => {
        if (disposed) return;
        frame(t);
        requestFrame(loop);
      };
      requestFrame(loop);
    }
  }

  const app: App = {
    start,
    dispatch,
    getState: () => state,
    status,
    capabilities: () => caps(),
    progress: () => progress,
    lesson: () => lessonState,
    level(track) {
      const buf = engine?.analysis.timeDomain(track);
      if (!buf || !buf.length) return 0;
      let sum = 0;
      for (const v of buf) sum += v * v;
      return Math.sqrt(sum / buf.length);
    },
    read: (path) => lab.get(path),
    tick: () => scheduler?.tick(),
    frame,
    flush: () => autosaver?.flush(),
    dispose() {
      disposed = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      device?.stop();
      screenInput?.stop();
      autosaver?.flush();
      scheduler?.stop();
      engine?.dispose();
      screen?.destroy();
      setup = null;
    },
  };
  return app;
}
