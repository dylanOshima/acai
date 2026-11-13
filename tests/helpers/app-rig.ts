// The real-app test rig: createApp on an OfflineAudioContext with spy instruments, a fake MIDI
// controller, in-memory storage and a manual clock. Shared by tests/app.test.ts and the lesson
// walker (tests/lesson-walk.test.ts). Needs the jsdom environment.
import { OfflineAudioContext } from 'node-web-audio-api';
import lab from '../../plugins/lab';
import { createApp, type App } from '../../src/app';
import type { Library } from '../../src/lesson/library';
import { createPluginRegistry, type PluginRegistry } from '../../src/engine/plugins';
import { PROFILE_KEY } from '../../src/midi-input/device';
import type { MidiAccessLike, MidiInputLike } from '../../src/midi-input/device';
import type { DeviceProfile } from '../../src/midi-input/profile';
import { ALL_CONTROLS, type Action, type ControlName, type InstrumentPlugin, type RawMidiBinding } from '../../src/model';
import type { WidgetRegistry } from '../../src/widgets/registry';

// jsdom has no canvas: widgets draw nothing (and do not log a warning per mount).
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];

// ---- fakes ----
export type FakeInput = MidiInputLike & { emit(b: number[]): void; state: 'connected' | 'disconnected' };
export function fakeInput(): FakeInput {
  return {
    id: 'in', name: 'MPK Mini Plus', state: 'connected', onmidimessage: null,
    emit(b) { this.onmidimessage?.({ data: new Uint8Array(b) }); },
  };
}
export function fakeAccess(input: FakeInput) {
  return {
    inputs: new Map([[input.id, input]]),
    onstatechange: null as null | (() => void),
    change() { this.onstatechange?.(); },
  } satisfies MidiAccessLike & { change(): void };
}
export const memStorage = (init: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...init };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

// A made-up controller: pads are notes on channel 10, knobs and transport are CCs on channel 1.
export const bindings: Partial<Record<ControlName, RawMidiBinding>> = {};
ALL_CONTROLS.forEach((c, i) => {
  bindings[c] = c.startsWith('pad.')
    ? { type: 'note', channel: 9, number: 36 + i }
    : { type: 'cc', channel: 0, number: 20 + i };
});
export const profile: DeviceProfile = { version: 1, bindings };

/**
 * Instrument calls. `track` is set by the default spies; `inst` is the plugin id on the default
 * spies' note-ons and the instance id on the walker's.
 */
export type Log = { track: number; inst?: string | number; what: string; note?: number; vel?: number; time: number }[];
export type Counters = { allNotesOff: number };

/**
 * Spy instruments. The registry trial-creates one instance per plugin on load, then the engine
 * creates one per track in track order, so instance n - 2 is track n. `lab` keeps the real param
 * list (knob ranges).
 */
export function spies(log: Log, counters: Counters): InstrumentPlugin[] {
  let next = -2;
  const spy = (id: string, params: InstrumentPlugin['params']): InstrumentPlugin => ({
    kind: 'instrument', id, name: `Spy ${id}`, params,
    create(c) {
      const track = next++;
      const g = c.createGain();
      return {
        output: g,
        noteOn: (note, vel, time) => log.push({ track, inst: id, what: 'on', note, vel, time }),
        noteOff: (note, time) => log.push({ track, what: 'off', note, time }),
        setParam: () => {},
        allNotesOff: () => { counters.allNotesOff++; },
        hold: (on, time) => log.push({ track, what: on ? 'hold' : 'release', time: time ?? 0 }),
        dispose: () => g.disconnect(),
      };
    },
  });
  return [spy('lab', lab.params), spy('fm4', [{ id: 'level', label: 'Level', min: 0, max: 1, default: 0.5 }])];
}

export type Rig = {
  app: App; root: HTMLElement; input: FakeInput; access: ReturnType<typeof fakeAccess>;
  storage: ReturnType<typeof memStorage>; log: Log; counters: Counters; seen: Action[];
  at(t: number): void;
  ms(t: number): void;
  press(c: ControlName): void; release(c: ControlName): void; tap(c: ControlName): void;
  knob(c: ControlName, v: number): void;
  noteOn(n: number): void; noteOff(n: number): void;
  keyDown(key: string): void; keyUp(key: string): void;
};

export type RigOptions = {
  stored?: Record<string, string>;
  noProfile?: boolean;
  requestAccess?: (() => Promise<MidiAccessLike>) | null;
  library?: Library;
  ctx?: BaseAudioContext;
  /** Plugin registry (default: the spies above). */
  registry?: (log: Log, counters: Counters) => PluginRegistry;
  widgets?: WidgetRegistry;
};

export async function rig(opts: RigOptions = {}): Promise<Rig> {
  const root = document.createElement('div');
  const input = fakeInput();
  const access = fakeAccess(input);
  const storage = memStorage({ ...(opts.noProfile ? {} : { [PROFILE_KEY]: JSON.stringify(profile) }), ...opts.stored });
  const log: Log = [];
  const counters = { allNotesOff: 0 };
  const seen: Action[] = [];
  const keyTarget = new EventTarget();
  let now = 0;
  let wall = 0;
  const app = createApp({
    root,
    ctx: opts.ctx ?? (new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext),
    requestAccess: opts.requestAccess === null ? undefined : (opts.requestAccess ?? (async () => access)),
    storage,
    clock: () => now,
    now: () => wall,
    registry: opts.registry ? opts.registry(log, counters) : createPluginRegistry(spies(log, counters)),
    tickMs: 0,
    ...(opts.library ? { library: opts.library } : {}),
    ...(opts.widgets ? { widgets: opts.widgets } : {}),
    labScheduler: (cb) => { cb(); return () => {}; },
    keyTarget,
    sinks: [(a) => { seen.push(a); }],
  });
  await app.start();
  const send = (c: ControlName, v: number) => {
    const { type, channel, number } = bindings[c]!;
    input.emit([(type === 'note' ? (v ? 0x90 : 0x80) : 0xb0) | channel, number, v]);
  };
  return {
    app, root, input, access, storage, log, counters, seen,
    at: (t) => { now = t; },
    ms: (t) => { wall = t; app.frame(t); },
    press: (c) => send(c, 127),
    release: (c) => send(c, 0),
    tap(c) { send(c, 127); send(c, 0); },
    knob: (c, v) => send(c, Math.round(v * 127)),
    keyDown: (key) => keyTarget.dispatchEvent(Object.assign(new Event('keydown'), { key })),
    keyUp: (key) => keyTarget.dispatchEvent(Object.assign(new Event('keyup'), { key })),
    noteOn: (n) => input.emit([0x90, n, 100]),
    noteOff: (n) => input.emit([0x80, n, 0]),
  };
}

export const ons = (log: Log) => log.filter((e) => e.what === 'on').map((e) => [e.track, e.note]);
export const drone = (log: Log, track: number) => log.filter((e) => e.track === track && (e.what === 'hold' || e.what === 'release')).at(-1)?.what;
export const freqA = (app: App) => app.getState().project.tracks[0].instrument.params.freq;
