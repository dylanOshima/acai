// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import lab from '../plugins/lab';
import { BINDINGS_KEY, MPK_MAP_KEY, createApp, type App } from '../src/app';
import { loadLibrary, type Library } from '../src/lesson/library';
import type { Lesson } from '../src/lesson/types';
import { createPluginRegistry } from '../src/engine/plugins';
import { PROFILE_KEY } from '../src/midi-input/device';
import type { MidiAccessLike, MidiInputLike } from '../src/midi-input/device';
import type { DeviceProfile } from '../src/midi-input/profile';
import { ALL_CONTROLS, type Action, type ControlName, type InstrumentPlugin, type RawMidiBinding } from '../src/model';
import { PROGRESS_KEY, complete, createProgress, parseProgress, serializeProgress, unlock } from '../src/progress/progress';
import { AUTOSAVE_KEY, parseProject } from '../src/session/storage';

const U01 = 'u01-sound-as-a-wave';

// jsdom has no canvas: widgets draw nothing (and do not log a warning per mount).
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];

// ---- fakes ----
type FakeInput = MidiInputLike & { emit(b: number[]): void; state: 'connected' | 'disconnected' };
function fakeInput(): FakeInput {
  return {
    id: 'in', name: 'MPK Mini Plus', state: 'connected', onmidimessage: null,
    emit(b) { this.onmidimessage?.({ data: new Uint8Array(b) }); },
  };
}
function fakeAccess(input: FakeInput) {
  return {
    inputs: new Map([[input.id, input]]),
    onstatechange: null as null | (() => void),
    change() { this.onstatechange?.(); },
  } satisfies MidiAccessLike & { change(): void };
}
const memStorage = (init: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...init };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

// A made-up controller: pads are notes on channel 10, knobs and transport are CCs on channel 1.
const bindings: Partial<Record<ControlName, RawMidiBinding>> = {};
ALL_CONTROLS.forEach((c, i) => {
  bindings[c] = c.startsWith('pad.')
    ? { type: 'note', channel: 9, number: 36 + i }
    : { type: 'cc', channel: 0, number: 20 + i };
});
const profile: DeviceProfile = { version: 1, bindings };

type Log = { track: number; inst?: string; what: string; note?: number; vel?: number; time: number }[];

/**
 * Spy instruments. The registry trial-creates one instance per plugin on load, then the engine
 * creates one per track in track order, so instance n - 2 is track n. `lab` keeps the real param
 * list (knob ranges).
 */
function spies(log: Log, counters: { allNotesOff: number }): InstrumentPlugin[] {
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

type Rig = {
  app: App; root: HTMLElement; input: FakeInput; access: ReturnType<typeof fakeAccess>;
  storage: ReturnType<typeof memStorage>; log: Log; counters: { allNotesOff: number }; seen: Action[];
  at(t: number): void;
  ms(t: number): void;
  press(c: ControlName): void; release(c: ControlName): void; tap(c: ControlName): void;
  knob(c: ControlName, v: number): void;
  noteOn(n: number): void; noteOff(n: number): void;
  keyDown(key: string): void; keyUp(key: string): void;
};

async function rig(opts: { stored?: Record<string, string>; noProfile?: boolean; requestAccess?: (() => Promise<MidiAccessLike>) | null; library?: Library; ctx?: BaseAudioContext } = {}): Promise<Rig> {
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
    registry: createPluginRegistry(spies(log, counters)),
    tickMs: 0,
    ...(opts.library ? { library: opts.library } : {}),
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

const ons = (log: Log) => log.filter((e) => e.what === 'on').map((e) => [e.track, e.note]);
const drone = (log: Log, track: number) => log.filter((e) => e.track === track && (e.what === 'hold' || e.what === 'release')).at(-1)?.what;
const freqA = (app: App) => app.getState().project.tracks[0].instrument.params.freq;

describe('app wiring (v2)', () => {
  it('keys play the selected track', async () => {
    const r = await rig();
    r.noteOn(60);
    r.noteOff(60);
    r.tap('pad.a3'); // TRACK view: select track C
    expect(r.app.getState().selectedTrack).toBe(2);
    r.noteOn(64);
    r.noteOff(64);
    expect(ons(r.log)).toEqual([[0, 60], [2, 64]]);
    // velocity 100/127 from MIDI reaches the instrument on the 1..127 scale, at the clock time
    r.at(3);
    r.noteOn(67);
    expect(r.log.at(-1)).toMatchObject({ track: 2, what: 'on', note: 67, time: 3 });
  });

  it('a screen-input note and a MIDI note reach the instrument at the same velocity', async () => {
    const screen = await rig({ requestAccess: null }); // no MIDI: the screen is the active source
    screen.keyDown('z'); // default octave 4: note 60
    screen.keyUp('z');
    const midi = await rig();
    midi.noteOn(60); // MIDI velocity 100
    midi.noteOff(60);
    const vels = (r: Rig) => r.log.filter((e) => e.what === 'on').map((e) => [e.note, e.vel]);
    expect(vels(screen)).toEqual([[60, 100]]);
    expect(vels(midi)).toEqual(vels(screen));
  });

  it('ff changes view, skipping locked views; the screen follows', async () => {
    const r = await rig();
    expect(r.app.getState().view).toBe('track');
    r.tap('ff'); // step / sound / fx are locked at baseline
    expect(r.app.getState().view).toBe('learn');
    expect(r.root.querySelector('.view-tab.active')?.getAttribute('data-view')).toBe('learn');
    expect(r.root.querySelector('.learn-panel [data-lesson="u01-sound-as-a-wave"]')).not.toBeNull();
    r.tap('ff');
    expect(r.app.getState().view).toBe('map');
    r.tap('rew');
    expect(r.app.getState().view).toBe('learn');
  });

  it('a lesson start applies its setup and a drone; exiting restores the snapshot', async () => {
    const r = await rig();
    r.app.dispatch({ type: 'setTarget', path: 'track.A.param.freq', value: 330 });
    r.tap('pad.a3');
    expect(r.app.getState().selectedTrack).toBe(2);

    r.tap('ff'); // LEARN
    r.tap('pad.b8'); // start the selected lesson (u01)
    expect(r.app.status().lesson).toEqual({ id: U01, step: 0 });
    const s = r.app.getState();
    expect(s.selectedTrack).toBe(0);
    expect(s.project.tracks[0].instrument.id).toBe('lab');
    expect(s.project.tracks[0].instrument.params).toMatchObject({ wave: 0, follow: 0, freq: 220, amp: 0.5, phase: 0 });
    expect(s.playing).toBe(false);
    expect(drone(r.log, 0)).toBe('hold');
    expect(r.root.querySelector('.lesson-panel')?.textContent).toContain('Sound as a Wave');
    expect(r.root.querySelector('[data-widget="scope"]')).not.toBeNull();
    // step grants are usable while the lesson runs, without being learned
    expect(r.app.capabilities().has('widget.oscilloscope')).toBe(true);
    expect(r.app.capabilities().learned('widget.oscilloscope')).toBe(false);

    r.app.dispatch({ type: 'lessonExit' });
    expect(r.app.status().lesson).toBeNull();
    expect(freqA(r.app)).toBe(330);
    expect(r.app.getState().selectedTrack).toBe(2);
    expect(r.app.getState().view).toBe('learn');
    expect(drone(r.log, 0)).toBe('release');
    expect(r.app.capabilities().has('widget.oscilloscope')).toBe(false);
    expect(r.root.querySelector('.lesson-panel')?.hasAttribute('hidden')).toBe(true);
  });

  it('snapshot modifiers store the track params into A/B and compare recalls them', async () => {
    const base = loadLibrary();
    const step = (id: string, modifiers: Lesson['steps'][number]['modifiers']): Lesson['steps'][number] =>
      ({ id, kind: 'hear', title: id, body: id, modifiers });
    const lesson: Lesson = {
      protocol: 1, id: 'ab', unit: 'u01', title: 'AB', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [],
      steps: [
        step('a', [{ type: 'set', target: 'track.A.param.freq', value: 200 }, { type: 'snapshot', slot: 'A' }]),
        step('b', [{ type: 'set', target: 'track.A.param.freq', value: 400 }, { type: 'snapshot', slot: 'B' }]),
        step('cmpA', [{ type: 'snapshot', slot: 'A', compare: true }]),
        step('cmpB', [{ type: 'snapshot', slot: 'B', compare: true }]),
      ],
    };
    const library = loadLibrary({
      courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'y', lessons: ['ab'] }] }] },
      lessonJson: { ab: lesson },
    });
    expect(library.lessons.ab.errors).toEqual([]);
    const r = await rig({ library });
    r.app.dispatch({ type: 'lessonStart', lessonId: 'ab' });
    expect(freqA(r.app)).toBe(200);
    r.app.dispatch({ type: 'lessonNext' });
    expect(freqA(r.app)).toBe(400);
    r.app.dispatch({ type: 'lessonNext' });
    expect(freqA(r.app)).toBe(200);
    r.app.dispatch({ type: 'lessonNext' });
    expect(freqA(r.app)).toBe(400);
  });

  it('live key presses drive a widget bound to selected.sounding.hz (follow mode)', async () => {
    const base = loadLibrary();
    const lesson: Lesson = {
      protocol: 1, id: 'snd', unit: 'u01', title: 'Snd', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [],
      steps: [{
        id: 'play', kind: 'hear', title: 'play', body: 'play',
        introduces: ['hertz', 'note-name', 'cent', 'midi-number', 'period'],
        modifiers: [{ type: 'set', target: 'track.A.param.follow', value: 1 }],
        widgets: [{ id: 'ro', type: 'readout', bind: { frequencyHz: 'selected.sounding.hz' } }],
      }],
    };
    const library = loadLibrary({
      courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'y', lessons: ['snd'] }] }] },
      lessonJson: { snd: lesson },
    });
    expect(library.lessons.snd.errors).toEqual([]);
    const r = await rig({ library });
    r.app.dispatch({ type: 'lessonStart', lessonId: 'snd' });
    const text = () => r.root.querySelector('[data-widget="ro"]')?.textContent ?? '';
    expect(text()).toContain('play a key');
    r.noteOn(60);
    expect(text()).toContain('261.63 Hz');
    r.noteOn(69);
    expect(text()).toContain('440 Hz');
    expect(text()).toContain('A4');
    r.noteOff(69);
    expect(text()).toContain('261.63 Hz');
    r.noteOff(60);
    expect(text()).toContain('play a key');
  });

  describe('lesson lifecycle (finish, pause, resume)', () => {
    const lifeStep = (id: string, freq: number): Lesson['steps'][number] => ({
      id, kind: 'hear', title: id, body: id,
      modifiers: [{ type: 'set', target: 'track.A.param.freq', value: freq }, { type: 'drone', track: 'A', on: true }],
    });
    const lifeLesson = (n: number, extra: Partial<Lesson> = {}): Lesson => ({
      protocol: 1, id: 'life', unit: 'u01', title: 'Life', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [],
      setup: { selectTrack: 'A', instrument: { track: 'A', id: 'lab', params: { follow: 0 } } },
      steps: Array.from({ length: n }, (_, i) => lifeStep(`s${i + 1}`, 200 + i * 10)),
      ...extra,
    });
    const lifeLibrary = (l: Lesson) => {
      const base = loadLibrary();
      const library = loadLibrary({
        courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u01', title: 'y', lessons: ['life'] }] }] },
        lessonJson: { life: l },
      });
      expect(library.lessons.life.errors).toEqual([]);
      return library;
    };
    const followA = (app: App) => app.getState().project.tracks[0].instrument.params.follow;

    it('completing a lesson with finish.set follow=1 leaves follow=1, no drone, and keys sound', async () => {
      const r = await rig({ library: lifeLibrary(lifeLesson(3, { finish: { keep: ['track.A.param.freq'], set: [{ target: 'track.A.param.follow', value: 1 }] } })) });
      r.app.dispatch({ type: 'setTarget', path: 'track.A.param.freq', value: 330 });
      r.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      expect(drone(r.log, 0)).toBe('hold');
      expect(followA(r.app)).toBe(0);
      r.app.dispatch({ type: 'lessonNext' });
      r.app.dispatch({ type: 'lessonNext' }); // step 3 sets 220
      r.app.dispatch({ type: 'setTarget', path: 'track.A.param.freq', value: 555 });
      r.app.dispatch({ type: 'lessonNext' }); // complete
      expect(r.app.status().lesson).toBeNull();
      expect(followA(r.app)).toBe(1);
      expect(freqA(r.app)).toBe(555); // the learner's final value is kept, not restored to 330
      expect(drone(r.log, 0)).toBe('release');
      expect(parseProgress(r.storage.data[PROGRESS_KEY]).started.life).toBeUndefined();
      expect(r.root.textContent).not.toContain('Lesson paused');
      // audible: a key press reaches the lab instrument on track A
      r.noteOn(64);
      expect(r.log.at(-1)).toMatchObject({ track: 0, what: 'on', note: 64 });
    });

    it('a lesson set and a preset id on track.A.instrument switch the sounding instrument', async () => {
      const l = lifeLesson(2);
      l.steps[0].modifiers = [{ type: 'set', target: 'track.A.instrument', value: 'fm4' }];
      l.steps[1].modifiers = [{ type: 'preset', track: 'A', id: 'lab', params: {} }];
      const r = await rig({ library: lifeLibrary(l) });
      r.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      expect(r.app.getState().project.tracks[0].instrument.id).toBe('fm4');
      r.noteOn(60); r.noteOff(60);
      expect(r.log.filter((e) => e.what === 'on').at(-1)?.inst).toBe('fm4');
      r.app.dispatch({ type: 'lessonNext' });
      expect(r.app.getState().project.tracks[0].instrument.id).toBe('lab');
      r.noteOn(62); r.noteOff(62);
      expect(r.log.filter((e) => e.what === 'on').at(-1)?.inst).toBe('lab');
    });

    it('a setTarget action on track.A.instrument switches the instrument', async () => {
      const r = await rig();
      r.app.dispatch({ type: 'setTarget', path: 'track.A.instrument', value: 'fm4' });
      expect(r.app.getState().project.tracks[0].instrument.id).toBe('fm4');
      r.noteOn(60); r.noteOff(60);
      expect(r.log.filter((e) => e.what === 'on').at(-1)?.inst).toBe('fm4');
    });

    it('exiting at step 4 restores params, stops the drone, shows the banner; lessonStart resumes at step 4', async () => {
      const r = await rig({ library: lifeLibrary(lifeLesson(6)) });
      r.app.dispatch({ type: 'setTarget', path: 'track.A.param.freq', value: 330 });
      r.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      for (let i = 0; i < 3; i++) r.app.dispatch({ type: 'lessonNext' });
      expect(r.app.status().lesson).toEqual({ id: 'life', step: 3 });
      expect(freqA(r.app)).toBe(230);
      r.app.dispatch({ type: 'lessonExit' });
      expect(r.app.status().lesson).toBeNull();
      expect(freqA(r.app)).toBe(330);
      expect(drone(r.log, 0)).toBe('release');
      expect(r.root.querySelector('.banner.lesson-paused')?.textContent).toBe('Lesson paused at step 4 · the tone stopped · resume from LEARN');
      expect(parseProgress(r.storage.data[PROGRESS_KEY]).started.life).toBe(3);
      r.app.dispatch({ type: 'setView', view: 'learn' });
      expect(r.root.querySelector('.learn-panel [data-lesson="life"]')?.textContent).toContain('resume (4/6)');
      // keys still sound after exit
      r.noteOn(62);
      expect(r.log.at(-1)).toMatchObject({ track: 0, what: 'on', note: 62 });

      r.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      expect(r.app.status().lesson).toEqual({ id: 'life', step: 3 });
      expect(freqA(r.app)).toBe(230);
      expect(drone(r.log, 0)).toBe('hold'); // the step's drone is back
      expect(r.root.querySelector('.banner.lesson-paused')).toBeNull();

      // the pause survives a restart; a changed lesson length restarts from step 1
      r.app.dispatch({ type: 'lessonExit' });
      const stored = { [PROGRESS_KEY]: r.storage.data[PROGRESS_KEY] };
      const same = await rig({ stored, library: lifeLibrary(lifeLesson(6)) });
      same.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      expect(same.app.status().lesson).toEqual({ id: 'life', step: 3 });
      const changed = await rig({ stored, library: lifeLibrary(lifeLesson(8)) });
      changed.app.dispatch({ type: 'setView', view: 'learn' });
      expect(changed.root.querySelector('.learn-panel [data-lesson="life"]')?.textContent).not.toContain('resume');
      changed.app.dispatch({ type: 'lessonStart', lessonId: 'life' });
      expect(changed.app.status().lesson).toEqual({ id: 'life', step: 0 });
    });
  });

  it('metronome / transport / tempo modifiers: clicks on beats while playing; exit stops and restores tempo', async () => {
    const base = loadLibrary();
    const lesson: Lesson = {
      protocol: 1, id: 'met', unit: 'u06', title: 'Met', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [],
      steps: [
        { id: 'pulse', kind: 'hear', title: 'pulse', body: 'pulse', introduces: ['pulse'],
          modifiers: [{ type: 'tempo', bpm: 90 }, { type: 'transport', play: true }, { type: 'metronome', on: true }],
          check: { op: 'equals', target: 'metronome.on', value: 1 } },
        { id: 'quiet', kind: 'hear', title: 'quiet', body: 'quiet',
          check: { op: 'equals', target: 'metronome.on', value: 0 } },
      ],
    };
    const library = loadLibrary({
      courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u06', title: 'y', lessons: ['met'] }] }] },
      lessonJson: { met: lesson },
    });
    expect(library.lessons.met.errors).toEqual([]);
    // record the metronome's click oscillators (the spy instruments create none)
    const ctx = new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext;
    const clicks: number[] = [];
    const createOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => {
      const o = createOscillator();
      const start = o.start.bind(o);
      o.start = (when?: number) => { clicks.push(when ?? 0); start(when); };
      return o;
    };
    const r = await rig({ library, ctx });
    // a pattern note on every beat of track A, so the running scheduler shows in the log
    const project = r.app.getState().project;
    const lane = [0, 4, 8, 12].map((step) => ({ step, note: 60, vel: 100, len: 1 }));
    r.app.dispatch({ type: 'loadProject', project: { ...project, tempo: 130,
      patterns: project.patterns.map((p, i) => (i === 0 ? { ...p, lanes: p.lanes.map((l, t) => (t === 0 ? lane : l)) } : p)) } });
    expect(r.app.getState().playing).toBe(false);

    r.at(0);
    r.app.dispatch({ type: 'lessonStart', lessonId: 'met' });
    expect(r.app.getState().playing).toBe(true);
    expect(r.app.getState().project.tempo).toBe(90);
    for (let t = 0.025; t <= 1.5 + 1e-9; t += 0.025) { r.at(t); r.app.tick(); }
    // 90 BPM: a beat every 2/3 s; the 0.1 s lookahead schedules up to 1.6 s
    expect(clicks.length).toBe(3);
    clicks.forEach((c, i) => expect(c).toBeCloseTo((i * 2) / 3, 6));
    expect(ons(r.log).length).toBe(3);
    r.ms(16);
    expect(r.app.lesson().passed).toBe(true); // metronome.on reads 1

    // the next step does not repeat the modifier: the click stops, the transport keeps playing
    r.app.dispatch({ type: 'lessonNext' });
    for (let t = 1.525; t <= 3 + 1e-9; t += 0.025) { r.at(t); r.app.tick(); }
    expect(clicks.length).toBe(3);
    expect(ons(r.log).length).toBeGreaterThan(3);
    r.ms(32);
    expect(r.app.lesson().passed).toBe(true); // metronome.on reads 0

    r.app.dispatch({ type: 'lessonExit' });
    expect(r.app.getState().playing).toBe(false);
    expect(r.app.getState().project.tempo).toBe(130);
    const heard = ons(r.log).length;
    for (let t = 3.025; t <= 4; t += 0.025) { r.at(t); r.app.tick(); }
    expect(ons(r.log).length).toBe(heard);
    expect(clicks.length).toBe(3);
  });

  it('exiting a lesson with the metronome on silences it', async () => {
    const base = loadLibrary();
    const lesson: Lesson = {
      protocol: 1, id: 'met2', unit: 'u06', title: 'Met', objective: 'o', concepts: [], prerequisites: [],
      competence: 'explore', unlocks: [],
      steps: [{ id: 'pulse', kind: 'hear', title: 'pulse', body: 'pulse', introduces: ['pulse'],
        modifiers: [{ type: 'transport', play: true }, { type: 'metronome', on: true, accent: false }] }],
    };
    const library = loadLibrary({
      courseJson: { ...base.course, stages: [{ id: 'I', title: 'x', units: [{ id: 'u06', title: 'y', lessons: ['met2'] }] }] },
      lessonJson: { met2: lesson },
    });
    const ctx = new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext;
    let clicks = 0;
    const createOscillator = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = () => { clicks++; return createOscillator(); };
    const r = await rig({ library, ctx });
    r.at(0);
    r.app.dispatch({ type: 'lessonStart', lessonId: 'met2' });
    expect(clicks).toBe(1);
    r.app.dispatch({ type: 'lessonExit' });
    // the user plays on after the lesson: no click
    r.app.dispatch({ type: 'play' });
    for (let t = 0.025; t <= 2; t += 0.025) { r.at(t); r.app.tick(); }
    expect(r.app.getState().playing).toBe(true);
    expect(clicks).toBe(1);
  });

  it('applies step modifiers: knobAssign with limits, ghost props, and drops them on the next step', async () => {
    const r = await rig();
    r.app.dispatch({ type: 'lessonStart', lessonId: U01 });
    r.app.dispatch({ type: 'lessonNext' }); // cycle
    r.app.dispatch({ type: 'lessonNext' }); // predict-freq
    r.app.dispatch({ type: 'lessonAnswer', choice: 1 });
    r.app.dispatch({ type: 'lessonNext' }); // freq: K2 -> track.A.param.freq over the 110..880 limit
    expect(r.root.querySelector('[data-knob="2"] .kl')?.textContent).toBe('FREQ');
    r.knob('knob.2', 1);
    expect(freqA(r.app)).toBe(880);
    r.knob('knob.2', 0);
    expect(freqA(r.app)).toBe(110);
    // a direct write is clamped to the limit too
    r.app.dispatch({ type: 'setTarget', path: 'track.A.param.freq', value: 5000 });
    expect(freqA(r.app)).toBe(880);
    expect(JSON.parse(r.storage.data[PROGRESS_KEY]).answers[U01]['predict-freq']).toBe(1);
  });

  it('completing u01 persists its unlocks to progress', async () => {
    const r = await rig();
    const a = r.app;
    let t = 0;
    const tick = (dt = 16) => r.ms((t += dt));
    a.dispatch({ type: 'lessonStart', lessonId: U01 });
    a.dispatch({ type: 'lessonNext' }); // hear -> cycle
    a.dispatch({ type: 'lessonNext' }); // -> predict-freq
    r.tap('pad.b1'); // B1 answers while a lesson runs
    r.tap('pad.b8'); // B8 = next -> freq
    r.knob('knob.2', 1); // 880 Hz: ratio 4
    tick();
    r.tap('pad.b8'); // -> hz-period
    r.tap('pad.b8'); // -> predict-amp
    r.tap('pad.b1');
    r.tap('pad.b8'); // -> amp
    r.knob('knob.3', 1);
    tick();
    r.tap('pad.b8'); // -> phase
    r.knob('knob.4', 0.5);
    tick();
    r.tap('pad.b8'); // -> which-knob
    r.tap('pad.b2'); // correct answer
    r.tap('pad.b8'); // -> match: 440 Hz / 0.5 / pi/2 held for 1 s
    expect(r.app.lesson().stepIndex).toBe(9);
    r.knob('knob.2', (440 - 110) / 770);
    r.knob('knob.3', 0.5);
    r.knob('knob.4', 0.25);
    tick();
    tick(1100);
    r.tap('pad.b8'); // -> play
    expect(a.getState().project.tracks[0].instrument.params.follow).toBe(1);
    expect(drone(r.log, 0)).toBe('release');
    r.noteOn(60);
    tick();
    r.tap('pad.b8'); // finish

    expect(a.status().lesson).toBeNull();
    const stored = parseProgress(r.storage.data[PROGRESS_KEY]);
    expect(stored.completed).toContain(U01);
    expect(stored.unlocked).toEqual(expect.arrayContaining(['view.sound', 'param.lab.freq', 'param.lab.amp', 'param.lab.phase', 'param.lab.follow', 'widget.oscilloscope', 'widget.readout']));
    expect(a.capabilities().has('view.sound')).toBe(true);
    expect(a.lesson().lessonId).toBeNull();

    // the unlocks survive a restart, and the scope is offered outside lessons
    const again = await rig({ stored: { [PROGRESS_KEY]: r.storage.data[PROGRESS_KEY] } });
    expect(again.app.capabilities().has('param.lab.freq')).toBe(true);
    expect(again.root.querySelector('[data-widget="default-oscilloscope"]')).not.toBeNull();
  });

  it('MPK disconnect switches the source to SCREEN and back on reconnect', async () => {
    const r = await rig();
    expect(r.app.status().source).toBe('mpk');
    expect(r.root.querySelector('.tb-source')?.textContent).toBe('MPK');
    r.input.state = 'disconnected';
    r.access.change();
    expect(r.app.status().source).toBe('screen');
    expect(r.root.querySelector('.tb-source')?.textContent).toBe('SCREEN');
    expect(r.root.querySelector('.banner.disconnected')).not.toBeNull();
    r.input.state = 'connected';
    r.access.change();
    expect(r.app.status().source).toBe('mpk');
    expect(r.root.querySelector('.banner.disconnected')).toBeNull();
    r.tap('pad.a4');
    expect(r.app.getState().selectedTrack).toBe(3);
  });

  it('MPK map: shows by default, lights up presses, reports unmapped MIDI, and remembers the toggle', async () => {
    const r = await rig();
    const q = (s: string) => r.root.querySelector<HTMLElement>(s)!;
    expect(q('.mpk-map').hidden).toBe(false);
    r.input.emit([0x99, 36, 100]); // pad.a1 in the test profile
    expect(q('.mpk-pad[data-pad="1"]').classList.contains('down')).toBe(true);
    expect(q('.mpk-last').textContent).toMatch(/^Pad 1 · Bank A/);
    r.input.emit([0xb0, 5, 64]); // a CC no control is bound to
    expect(q('.mpk-last').textContent).toContain('CC 5 (ch 1)');
    q('.tb-source').click();
    expect(q('.mpk-map').hidden).toBe(true);
    expect(r.storage.data[MPK_MAP_KEY]).toBe('off');
    const again = await rig({ stored: { [MPK_MAP_KEY]: 'off' } });
    expect(again.root.querySelector<HTMLElement>('.mpk-map')!.hidden).toBe(true);
  });

  it('without Web MIDI it runs on the on-screen controls with a banner', async () => {
    const none = await rig({ requestAccess: null });
    expect(none.app.status().source).toBe('screen');
    expect(none.root.querySelector('.banner.midi')?.textContent).toMatch(/Web MIDI/);
    expect(none.root.querySelector('.screen')).not.toBeNull();
    // on-screen pad strip drives the same control map
    const pad = none.root.querySelector<HTMLElement>('[data-pad="pad.a2"]');
    expect(pad).not.toBeNull();
    const denied = await rig({ requestAccess: () => Promise.reject(new Error('no')) });
    expect(denied.root.querySelector('.banner.midi')?.textContent).toMatch(/permission/i);
  });

  it('live record snaps notes to steps in the selected lane; stop silences everything', async () => {
    const r = await rig({ stored: { [PROGRESS_KEY]: JSON.stringify({ version: 1, unlocked: ['rec.live'] }) } });
    r.at(0);
    r.tap('rec'); // arms and starts the transport at t=0 (120 BPM: 0.125 s per step)
    expect(r.app.getState().recording).toBe(true);
    expect(r.app.getState().playing).toBe(true);
    r.at(0.26); r.app.tick(); r.noteOn(62); // nearest step 2
    r.at(0.52); r.app.tick(); r.noteOff(62); // 2 steps long
    r.tap('rec');
    expect(r.app.getState().recording).toBe(false);
    expect(r.app.getState().project.patterns[0].lanes[0]).toEqual([{ step: 2, note: 62, vel: 100, len: 2 }]);

    r.counters.allNotesOff = 0;
    r.tap('stop');
    expect(r.app.getState().playing).toBe(false);
    expect(r.counters.allNotesOff).toBeGreaterThan(0);
  });

  it('runs first-run setup when no profile is stored, then uses the captured profile', async () => {
    const r = await rig({ noProfile: true });
    expect(r.root.querySelector('[data-role="control"]')?.textContent).toBe('Quick check: pads');
    expect(r.root.querySelector<HTMLElement>('.screen-host')?.hidden).toBe(true);
    for (const c of ALL_CONTROLS) {
      const b = bindings[c]!;
      const n = c.startsWith('knob.') ? 4 : 1;
      for (let i = 0; i < n; i++) r.input.emit([(b.type === 'note' ? 0x90 : 0xb0) | b.channel, b.number, 20 + i * 20]);
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(JSON.parse(r.storage.data[PROFILE_KEY]).bindings['pad.a1']).toEqual(bindings['pad.a1']);
    expect(r.root.querySelector<HTMLElement>('.screen-host')?.hidden).toBe(false);
    r.tap('pad.a5');
    expect(r.app.getState().selectedTrack).toBe(4);
  });

  it('autosaves the v2 project and restores it on the next start', async () => {
    const r = await rig();
    r.app.dispatch({ type: 'setTarget', path: 'transport.tempo', value: 97 });
    r.app.dispatch({ type: 'setTarget', path: 'track.B.param.level', value: 0.25 });
    r.app.flush();
    const saved = parseProject(r.storage.data[AUTOSAVE_KEY]);
    expect(saved.version).toBe(2);
    expect(saved.tempo).toBe(97);

    const again = await rig({ stored: { [AUTOSAVE_KEY]: r.storage.data[AUTOSAVE_KEY] } });
    expect(again.app.getState().project.tempo).toBe(97);
    expect(again.app.getState().playing).toBe(false);
  });

  it('keeps a fresh project and warns when the autosave is corrupt', async () => {
    const r = await rig({ stored: { [AUTOSAVE_KEY]: '{nope' } });
    expect(r.app.getState().project.tracks.length).toBe(8);
    expect(r.root.querySelector('.banner.warning')).not.toBeNull();
  });

  it('learned bindings in MAP view persist', async () => {
    const r = await rig();
    r.tap('ff'); r.tap('ff');
    expect(r.app.getState().view).toBe('map');
    r.knob('knob.1', 0); // arms "Track A"
    r.tap('pad.b8');
    expect(JSON.parse(r.storage.data[BINDINGS_KEY])['pad.b8']).toEqual({ type: 'selectTrack', track: 0 });
  });

  it('hands every action to injected sinks (seam for save / export)', async () => {
    const r = await rig();
    r.app.dispatch({ type: 'exportMidi' });
    expect(r.seen.at(-1)).toEqual({ type: 'exportMidi' });
  });
});

describe('view tabs with MPK as the source', () => {
  it('clicking LEARN switches view; a locked tab stays put', async () => {
    const r = await rig();
    expect(r.root.querySelector('.tb-source')?.textContent).toBe('MPK');
    expect(r.app.getState().view).toBe('track');
    (r.root.querySelector('.view-tab[data-view="learn"]') as HTMLButtonElement).click();
    expect(r.app.getState().view).toBe('learn');
    expect(r.root.querySelector('.view-tab.active')?.getAttribute('data-view')).toBe('learn');
    (r.root.querySelector('.view-tab[data-view="step"]') as HTMLButtonElement).click();
    expect(r.app.getState().view).toBe('learn');
  });
});

describe('default readout fields follow what is known', () => {
  const readoutOf = (root: HTMLElement) => root.querySelector('[data-widget="default-readout"]');
  const fieldsOf = (root: HTMLElement) =>
    [...(readoutOf(root)?.querySelectorAll('[data-field]') ?? [])].map((n) => n.getAttribute('data-field'));
  const unlocks = ['widget.readout', 'widget.oscilloscope', 'view.sound'];

  it('after u01 the default readout shows only Hz and Period', async () => {
    const done = complete(createProgress(), U01, unlocks);
    const r = await rig({ stored: { [PROGRESS_KEY]: serializeProgress(done) } });
    expect(fieldsOf(r.root)).toEqual(['hz', 'period']);
    expect(readoutOf(r.root)?.textContent).not.toMatch(/Cents|MIDI|Note/);
  });

  it('with the readout unlocked but nothing learned it shows Hz only', async () => {
    const r = await rig({ stored: { [PROGRESS_KEY]: serializeProgress(unlock(createProgress(), unlocks)) } });
    expect(fieldsOf(r.root)).toEqual(['hz']);
  });
});

