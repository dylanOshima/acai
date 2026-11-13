// App wiring. One-directional flow:
//   device -> control-map -> actions -> session reducer -> engine + scheduler + render.
// Live key notes skip the reducer: they go straight to the engine, and to the recorder while
// recording or overdubbing. Everything with side effects (audio context, MIDI access, storage,
// clock) is injected so the whole flow runs in tests.
import {
  BINDABLE_ACTIONS,
  createControlMap,
  deserializeBindings,
  handleControl,
  knobLabels,
  serializeBindings,
  type ControlMapContext,
  type ControlMapState,
} from './control-map/control-map';
import { createEngine, type Engine } from './engine/engine';
import { createPluginRegistry, type PluginRegistry } from './engine/plugins';
import { createScheduler, type Scheduler } from './engine/scheduler';
import { createMidiDevice, type DeviceStatus, type MidiAccessLike, type MidiDevice } from './midi-input/device';
import type { DecodeResult } from './midi-input/profile';
import {
  createRecorder,
  overdub,
  undoLastOverdub,
  type OverdubStack,
  type Recorder,
} from './recorder/recorder';
import { clipView } from './recorder/view';
import { createSession, reduce, type Catalog, type SessionState } from './session/session';
import { createAutosaver, restoreProject, type Autosaver, type KeyValueStorage } from './session/storage';
import { render, type CellRef, type RenderStatus } from './ui/render';
import { mountSetup, type SetupScreen } from './ui/setup';
import type { Action, Clip, NoteEvent, Param } from './types';

export const BINDINGS_KEY = 'acai.bindings';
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
  /** Profile, bindings and autosave. Omit to run without persistence. */
  storage?: KeyValueStorage;
  /** Timeline for recording and scheduling, in seconds (default: ctx.currentTime). */
  clock?: () => number;
  registry?: PluginRegistry;
  /** Scheduler tick interval in ms (default 25). 0 = no timer; the caller drives tick(). */
  tickMs?: number;
  /** How to run a redraw (default: at once). The browser entry passes requestAnimationFrame. */
  scheduleRender?: (draw: () => void) => void;
  sinks?: ActionSink[];
};

export type App = {
  /** Loads plugins, restores the autosave, connects MIDI and draws. Runs setup if no profile exists. */
  start(): Promise<void>;
  dispatch(action: Action): void;
  getState(): SessionState;
  status(): RenderStatus;
  /** One scheduler lookahead window (called by the timer unless tickMs is 0). */
  tick(): void;
  /** Write any pending autosave now. */
  flush(): void;
  dispose(): void;
};

type OverdubPass = {
  track: number;
  scene: number;
  events: NoteEvent[];
  /** notes still held: the pass event and the clock time it started */
  held: Map<number, { ev: NoteEvent; on: number }>;
};

type PlayStart = { scene: number; sync: boolean; start: number };

const cellKey = (track: number, scene: number) => `${track}:${scene}`;

const DEVICE_MESSAGES: Partial<Record<DeviceStatus['state'], string>> = {
  unsupported: 'This browser has no Web MIDI support. Open Açaí in a browser that has it, such as Chrome or Edge.',
  denied: 'MIDI permission was denied. Allow MIDI access for this page, then reload.',
};

export function createApp(options: AppOptions): App {
  const { root, ctx } = options;
  const clock = options.clock ?? (() => ctx.currentTime);
  const storage = options.storage;
  const registry = options.registry ?? createPluginRegistry();
  const scheduleRender = options.scheduleRender ?? ((draw: () => void) => draw());
  const sinks = options.sinks ?? [];

  let state: SessionState = createSession();
  let controlMap: ControlMapState = createControlMap(loadBindings());
  let catalog: Catalog = { instruments: [], effects: [] };
  let engine: Engine | null = null;
  let scheduler: Scheduler | null = null;
  let device: MidiDevice | null = null;
  let autosaver: Autosaver | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let deviceStatus: DeviceStatus = { state: 'disconnected' };
  let setup: SetupScreen | null = null;
  const appWarnings: string[] = [];

  // What the engine, scheduler and autosave last saw.
  let synced: SessionState | null = null;
  let stopAllPending = false;
  let drawQueued = false;

  // Recording state. All times are clock() seconds.
  let recording: { track: number; scene: number; recorder: Recorder } | null = null;
  let pass: OverdubPass | null = null;
  /** What the rec press that is still held down started (hold rec + pad must cancel it). */
  let pressStarted: 'record' | 'overdub' | null = null;
  const stacks = new Map<string, OverdubStack>();
  /** Cell whose overdub pass the next undo removes, if overdub was the last undoable thing. */
  let overdubUndo: CellRef | null = null;
  const liveHeld = new Set<number>();

  // Mirrors when the scheduler started each track's clip, to know the loop position for overdub.
  let transportStart: number | null = null;
  const playStart: (PlayStart | null)[] = [];

  function loadBindings() {
    try {
      const raw = storage?.getItem(BINDINGS_KEY);
      return raw ? deserializeBindings(JSON.parse(raw)) : undefined;
    } catch {
      return undefined;
    }
  }

  const paramsOf = (entries: Catalog['instruments'], id: string | undefined): Param[] =>
    entries.find((e) => e.id === id)?.params ?? [];

  function controlContext(): ControlMapContext {
    const track = state.project.tracks[state.selectedTrack];
    return {
      selectedTrack: state.selectedTrack,
      currentScene: state.currentScene,
      instrumentParams: paramsOf(catalog.instruments, track?.instrument.id),
      effectParams: paramsOf(catalog.effects, track?.effects[state.selectedEffectSlot]?.id),
    };
  }

  const clipAt = (track: number, scene: number): Clip | null =>
    state.project.tracks[track]?.clips[scene] ?? null;

  // ---- recording ----

  /** Make the cell's clip the one playing on its track, starting the transport if needed. */
  function playCell(track: number, scene: number): void {
    if (state.playing && state.clipPlay[track] === scene) return;
    state = { ...state, playing: true, clipPlay: state.clipPlay.map((p, i) => (i === track ? scene : p)) };
  }

  /** Put a clip in a cell without touching the session's clear/record undo slot. */
  function replaceClip(track: number, scene: number, clip: Clip): void {
    const { undo } = state;
    state = { ...reduce(state, { type: 'setClip', track, scene, clip }, catalog), undo };
  }

  function finishRecording(now: number): void {
    if (!recording) return;
    const { track, scene, recorder } = recording;
    recording = null;
    stacks.delete(cellKey(track, scene));
    overdubUndo = null;
    state = reduce(state, { type: 'setClip', track, scene, clip: recorder.stop(now) }, catalog);
    playCell(track, scene); // the loop closes and starts playing at this press
  }

  function finishOverdub(now: number): void {
    if (!pass) return;
    const { track, scene, events, held } = pass;
    pass = null;
    for (const h of held.values()) h.ev.dur = Math.max(0, now - h.on);
    const clip = clipAt(track, scene);
    if (!clip || events.length === 0) return;
    const key = cellKey(track, scene);
    const result = overdub(clip, stacks.get(key) ?? [], events);
    stacks.set(key, result.stack);
    overdubUndo = { track, scene };
    replaceClip(track, scene, result.clip);
  }

  function onRecPress(now: number): void {
    pressStarted = null;
    if (recording) return finishRecording(now);
    if (pass) return finishOverdub(now);
    const track = state.selectedTrack;
    const scene = state.currentScene;
    if (clipAt(track, scene)) {
      playCell(track, scene);
      pass = { track, scene, events: [], held: new Map() };
      pressStarted = 'overdub';
    } else {
      recording = { track, scene, recorder: createRecorder(now) };
      pressStarted = 'record';
    }
  }

  /** Position inside the playing loop of the cell being overdubbed. */
  function loopPosition(p: OverdubPass, now: number): number {
    const clip = clipAt(p.track, p.scene);
    const started = playStart[p.track];
    if (!clip || !started) return 0;
    const length = clipView(clip, state.project.tempo).loopLength;
    if (!(length > 0)) return 0;
    return (((now - started.start) % length) + length) % length;
  }

  function undo(): void {
    if (overdubUndo) {
      const { track, scene } = overdubUndo;
      const key = cellKey(track, scene);
      const stack = stacks.get(key);
      const clip = clipAt(track, scene);
      if (clip && stack && stack.length > 0) {
        const result = undoLastOverdub(clip, stack);
        if (result.stack.length > 0) stacks.set(key, result.stack);
        else {
          stacks.delete(key);
          overdubUndo = null;
        }
        replaceClip(track, scene, result.clip);
        return;
      }
      overdubUndo = null;
    }
    state = reduce(state, { type: 'undo' }, catalog);
    stacks.clear();
  }

  // ---- actions ----

  function apply(action: Action): void {
    const now = clock();
    switch (action.type) {
      case 'recPress':
        onRecPress(now);
        break;
      case 'recHold':
        if (!action.held) pressStarted = null;
        state = reduce(state, action, catalog);
        break;
      case 'clearClip':
        // The rec press that began this hold already started a recording or an overdub: drop it.
        if (pressStarted === 'record') recording = null;
        if (pressStarted === 'overdub') pass = null;
        pressStarted = null;
        if (pass && pass.track === action.track && pass.scene === action.scene) pass = null;
        stacks.delete(cellKey(action.track, action.scene));
        overdubUndo = null;
        state = reduce(state, action, catalog);
        break;
      case 'undo':
        undo();
        break;
      case 'stop':
        finishOverdub(now); // a stopped clip has no loop position to overdub at
        state = reduce(state, action, catalog);
        stopAllPending = true;
        break;
      case 'loadProject': {
        if (!action.project) break; // picker request, handled by the file sink
        recording = null;
        pass = null;
        pressStarted = null;
        stacks.clear();
        overdubUndo = null;
        stopAllPending = true;
        state = { ...reduce(state, action, catalog), mode: controlMap.mode };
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
      case 'rerunSetup':
        runSetup(true);
        break;
      default:
        state = reduce(state, action, catalog);
    }
    // The control map owns the mode; follow the session if an action changed it from outside.
    if (state.mode !== controlMap.mode) controlMap = { ...controlMap, mode: state.mode, learn: null };
    for (const sink of sinks) sink(action, app);
  }

  function nextBar(now: number, tempo: number): number {
    if (transportStart === null) return now;
    const bar = 240 / tempo;
    return transportStart + Math.max(0, Math.ceil((now - transportStart) / bar - 1e-9)) * bar;
  }

  function trackPlayStarts(now: number): void {
    if (!state.playing) {
      transportStart = null;
      playStart.length = 0;
      return;
    }
    if (transportStart === null) transportStart = now;
    state.clipPlay.forEach((scene, i) => {
      const clip = scene === null ? null : clipAt(i, scene);
      if (scene === null || !clip) {
        playStart[i] = null;
        return;
      }
      const cur = playStart[i];
      if (cur && cur.scene === scene && cur.sync === clip.sync) return;
      playStart[i] = { scene, sync: clip.sync, start: clip.sync ? nextBar(now, state.project.tempo) : now };
    });
  }

  /** Push the current state to the engine, scheduler, autosave and screen. */
  function commit(): void {
    if (state !== synced) {
      const now = clock();
      const projectChanged = synced !== null && synced.project !== state.project;
      synced = state;
      engine?.setState(state, now);
      scheduler?.setState(state);
      trackPlayStarts(now);
      if (state.playing) scheduler?.tick();
      if (projectChanged) autosaver?.schedule(state.project);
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
    liveHeld.add(note);
    engine?.liveNoteOn(note, velocity, now);
    recording?.recorder.noteOn(note, velocity, now);
    if (pass) {
      const prev = pass.held.get(note);
      if (prev) prev.ev.dur = Math.max(0, now - prev.on);
      const ev: NoteEvent = { t: loopPosition(pass, now), dur: 0, note, vel: velocity };
      pass.events.push(ev);
      pass.held.set(note, { ev, on: now });
    }
  }

  function liveNoteOff(note: number): void {
    const now = clock();
    liveHeld.delete(note);
    engine?.liveNoteOff(note, now);
    recording?.recorder.noteOff(note, now);
    const h = pass?.held.get(note);
    if (pass && h) {
      h.ev.dur = Math.max(0, now - h.on);
      pass.held.delete(note);
    }
  }

  function onEvent(r: DecodeResult): void {
    switch (r.kind) {
      case 'noteOn':
        liveNoteOn(r.note, r.velocity);
        break;
      case 'noteOff':
        liveNoteOff(r.note);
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
    // Input pauses while unplugged: a key held at that moment would never send its note-off.
    if (s.state !== 'connected') for (const note of [...liveHeld]) liveNoteOff(note);
    requestDraw();
  }

  // ---- setup ----

  function runSetup(capture: boolean): void {
    if (setup || !device) return;
    const dev = device;
    if (capture) dev.setCapture(true);
    const screen = mountSetup(root);
    setup = screen;
    void screen.done.then((profile) => {
      if (setup !== screen) return;
      try {
        dev.saveProfile(profile);
      } catch {
        dev.setProfile(profile); // storage refused: keep the profile for this session
      }
      if (capture) dev.setCapture(false);
      setup = null;
      requestDraw();
    });
  }

  // ---- screen ----

  function status(): RenderStatus {
    return {
      deviceConnected: deviceStatus.state === 'connected',
      failedPlugins: registry.failures().map((f) => f.name),
      warnings: [...appWarnings, ...(engine?.warnings() ?? [])],
      started: true,
      recording: recording ? { track: recording.track, scene: recording.scene } : null,
      overdubbing: pass ? { track: pass.track, scene: pass.scene } : null,
      mapActions: BINDABLE_ACTIONS.map((b) => b.label),
      mapIndex: controlMap.mapIndex,
    };
  }

  function draw(): void {
    drawQueued = false;
    if (setup) return; // the setup screen owns the root until it finishes
    const message = DEVICE_MESSAGES[deviceStatus.state];
    if (message) {
      const el = root.ownerDocument.createElement('div');
      el.className = 'fatal';
      el.textContent = message;
      root.replaceChildren(el);
      return;
    }
    render(root, state, knobLabels(controlMap.mode, controlContext(), controlMap.bindings), status());
  }

  function requestDraw(): void {
    if (drawQueued) return;
    drawQueued = true;
    scheduleRender(draw);
  }

  // ---- lifecycle ----

  async function start(): Promise<void> {
    await registry.load(ctx);
    const plugins = registry.list();
    catalog = {
      instruments: plugins.filter((p) => p.kind === 'instrument').map((p) => ({ id: p.id, params: p.params })),
      effects: plugins.filter((p) => p.kind === 'effect').map((p) => ({ id: p.id, params: p.params })),
    };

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
    scheduler = createScheduler({ clock, sink: engine.sink });
    const tickMs = options.tickMs ?? DEFAULT_TICK_MS;
    if (tickMs > 0) timer = setInterval(() => scheduler?.tick(), tickMs);
    commit();

    device = createMidiDevice({
      ...('requestAccess' in options ? { requestAccess: options.requestAccess } : {}),
      storage,
      onStatus,
      onEvent,
      onRaw: (bytes) => setup?.feed(bytes),
    });
    const s = await device.start();
    if (s.state !== 'unsupported' && s.state !== 'denied' && !device.loadProfile()) runSetup(false);
    requestDraw();
  }

  const app: App = {
    start,
    dispatch,
    getState: () => state,
    status,
    tick: () => scheduler?.tick(),
    flush: () => autosaver?.flush(),
    dispose() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      device?.stop();
      autosaver?.flush();
      scheduler?.stop();
      engine?.dispose();
      setup = null;
    },
  };
  return app;
}
