// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import { BINDINGS_KEY, createApp, type App } from '../src/app';
import { factoryProfileFor } from '../src/midi-input/factory';
import { createPluginRegistry } from '../src/engine/plugins';
import { PROFILE_KEY } from '../src/midi-input/device';
import type { MidiAccessLike, MidiInputLike } from '../src/midi-input/device';
import type { DeviceProfile } from '../src/midi-input/profile';
import { AUTOSAVE_KEY, parseProject } from '../src/session/storage';
import { ALL_CONTROLS, type Action, type ControlName, type InstrumentPlugin, type RawMidiBinding } from '../src/types';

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

type NoteLog = { on: boolean; note: number; time: number };
function spyInstrument(log: NoteLog[], counters: { allNotesOff: number }): InstrumentPlugin {
  return {
    kind: 'instrument', id: 'fm4', name: 'Spy', params: [{ id: 'level', label: 'Level', min: 0, max: 1, default: 0.5 }],
    create(c) {
      const g = c.createGain();
      return {
        output: g,
        noteOn: (note, _v, time) => log.push({ on: true, note, time }),
        noteOff: (note, time) => log.push({ on: false, note, time }),
        setParam: () => {},
        allNotesOff: () => { counters.allNotesOff++; },
        dispose: () => g.disconnect(),
      };
    },
  };
}

type Rig = {
  app: App; root: HTMLElement; input: FakeInput; access: ReturnType<typeof fakeAccess>;
  storage: ReturnType<typeof memStorage>; log: NoteLog[]; counters: { allNotesOff: number };
  seen: Action[];
  at(t: number): void;
  press(c: ControlName): void; release(c: ControlName): void; tap(c: ControlName): void;
  knob(c: ControlName, v: number): void;
  noteOn(n: number): void; noteOff(n: number): void;
  cell(t: number, s: number): Element;
};

async function rig(opts: { stored?: Record<string, string>; noProfile?: boolean; requestAccess?: (() => Promise<MidiAccessLike>) | null } = {}): Promise<Rig> {
  const root = document.createElement('div');
  const input = fakeInput();
  const access = fakeAccess(input);
  const storage = memStorage({ ...(opts.noProfile ? {} : { [PROFILE_KEY]: JSON.stringify(profile) }), ...opts.stored });
  const log: NoteLog[] = [];
  const counters = { allNotesOff: 0 };
  const seen: Action[] = [];
  let now = 0;
  const app = createApp({
    root,
    ctx: new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext,
    requestAccess: opts.requestAccess === null ? undefined : (opts.requestAccess ?? (async () => access)),
    storage,
    clock: () => now,
    registry: createPluginRegistry([spyInstrument(log, counters)]),
    tickMs: 0,
    sinks: [(a) => { seen.push(a); }],
  });
  await app.start();
  const b = (c: ControlName) => bindings[c]!;
  const send = (c: ControlName, v: number) => {
    const { type, channel, number } = b(c);
    input.emit([(type === 'note' ? (v ? 0x90 : 0x80) : 0xb0) | channel, number, v]);
  };
  return {
    app, root, input, access, storage, log, counters, seen,
    at: (t) => { now = t; },
    press: (c) => send(c, 127),
    release: (c) => send(c, 0),
    tap(c) { send(c, 127); send(c, 0); },
    knob: (c, v) => send(c, Math.round(v * 127)),
    noteOn: (n) => input.emit([0x90, n, 100]),
    noteOff: (n) => input.emit([0x80, n, 0]),
    cell: (t, s) => root.querySelector(`.cell[data-track="${t}"][data-scene="${s}"]`)!,
  };
}

/** select track 2, rec at 1s, notes at 2s and 3s, rec again at 5s */
function recordLoop(r: Rig) {
  r.tap('pad.a2');
  r.at(1); r.tap('rec');
  r.at(2); r.noteOn(60);
  r.at(2.5); r.noteOff(60);
  r.at(3); r.noteOn(64);
  r.at(3.25); r.noteOff(64);
  r.at(5); r.tap('rec');
}

describe('app wiring', () => {
  it('records from the rec press to the second press, keeps the pause, and plays the loop', async () => {
    const r = await rig();
    r.tap('pad.a2');
    expect(r.app.getState().selectedTrack).toBe(1);

    r.at(1); r.tap('rec');
    expect(r.app.status().recording).toEqual({ track: 1, scene: 0 });
    expect(r.cell(1, 0).classList.contains('recording')).toBe(true);

    r.at(2); r.noteOn(60);
    r.at(2.5); r.noteOff(60);
    r.at(3); r.noteOn(64);
    r.at(3.25); r.noteOff(64);
    r.at(5); r.tap('rec');

    const s = r.app.getState();
    const clip = s.project.tracks[1].clips[0]!;
    expect(clip.length).toBeCloseTo(4); // 1s lead-in and 1.75s tail are part of the loop
    expect(clip.events.map((e) => [e.note, e.t, e.dur])).toEqual([[60, 1, 0.5], [64, 2, 0.25]]);
    expect(s.playing).toBe(true);
    expect(s.clipPlay[1]).toBe(0);
    expect(r.app.status().recording).toBeNull();
    expect(r.cell(1, 0).classList.contains('playing')).toBe(true);

    // live notes went straight to the engine at the time they were played
    expect(r.log.filter((e) => e.on).map((e) => [e.note, e.time])).toEqual([[60, 2], [64, 3]]);

    // the loop restarts at the second press: first note sounds 1s later
    r.log.length = 0;
    r.at(6.05); r.app.tick();
    expect(r.log.filter((e) => e.on)).toEqual([{ on: true, note: 60, time: 6 }]);
    r.at(10.05); r.app.tick();
    expect(r.log.filter((e) => e.on).map((e) => e.time)).toEqual([6, 7, 10]);
  });

  it('hold rec + track pad clears the clip and cancels the overdub that press started; undo restores', async () => {
    const r = await rig();
    recordLoop(r);
    r.at(7); r.press('rec');
    expect(r.app.status().overdubbing).toEqual({ track: 1, scene: 0 });
    r.press('pad.a2'); r.release('pad.a2');
    r.release('rec');

    const s = r.app.getState();
    expect(s.project.tracks[1].clips[0]).toBeNull();
    expect(s.clipPlay[1]).toBeNull();
    expect(r.app.status().overdubbing).toBeNull();
    expect(r.app.status().recording).toBeNull();
    expect(r.cell(1, 0).classList.contains('empty')).toBe(true);

    r.app.dispatch({ type: 'undo' });
    expect(r.app.getState().project.tracks[1].clips[0]?.length).toBeCloseTo(4);
  });

  it('hold rec + pad on an empty cell discards the recording that press started', async () => {
    const r = await rig();
    r.at(1); r.press('rec');
    expect(r.app.status().recording).toEqual({ track: 0, scene: 0 });
    r.tap('pad.a3');
    r.release('rec');
    expect(r.app.status().recording).toBeNull();
    r.at(2); r.noteOn(60); r.noteOff(60);
    expect(r.app.getState().project.tracks.every((t) => t.clips.every((c) => c === null))).toBe(true);
    expect(r.app.getState().selectedTrack).toBe(0);
  });

  it('overdub adds notes at the loop position without changing length; undo removes the pass', async () => {
    const r = await rig();
    recordLoop(r); // loop of 4s playing since t=5
    r.at(9.5); r.tap('rec'); // position 0.5
    expect(r.app.status().overdubbing).toEqual({ track: 1, scene: 0 });
    r.at(12.5); r.noteOn(67); // position 3.5
    r.at(13.25); r.noteOff(67);
    r.at(14); r.tap('rec');
    expect(r.app.status().overdubbing).toBeNull();

    let clip = r.app.getState().project.tracks[1].clips[0]!;
    expect(clip.length).toBeCloseTo(4);
    expect(clip.events.map((e) => e.note)).toEqual([60, 64, 67]);
    expect(clip.events[2].t).toBeCloseTo(3.5);
    expect(clip.events[2].dur).toBeCloseTo(0.75);
    expect(r.app.getState().clipPlay[1]).toBe(0);

    r.app.dispatch({ type: 'undo' });
    clip = r.app.getState().project.tracks[1].clips[0]!;
    expect(clip.events.map((e) => e.note)).toEqual([60, 64]);
    // a second undo has nothing left to remove from this clip and must not bring the pass back
    r.app.dispatch({ type: 'undo' });
    expect(r.app.getState().project.tracks[1].clips[0]?.events.map((e) => e.note) ?? []).not.toContain(67);
  });

  it('overdubs onto a synced clip at the scheduler loop position, past the raw length', async () => {
    const r = await rig();
    recordLoop(r); // raw length 4s, free loop playing since t=5
    r.at(5);
    r.app.dispatch({ type: 'setTempo', value: 0.25 }); // 90 BPM: bar 8/3 s
    r.app.dispatch({ type: 'setClipSync', value: 1 }); // 4s rounds to 2 bars = 16/3 s, starts at the bar line t=5
    r.at(5.5); r.tap('rec');
    r.at(9.5); r.noteOn(67); // position 4.5: inside the 16/3 s loop, beyond the raw 4 s
    r.at(9.75); r.noteOff(67);
    r.at(10); r.tap('rec');
    const clip = r.app.getState().project.tracks[1].clips[0]!;
    expect(clip.length).toBeCloseTo(4);
    const added = clip.events.find((e) => e.note === 67)!;
    expect(added.t).toBeCloseTo(4.5);
  });

  it('stop silences every instrument and stops clips', async () => {
    const r = await rig();
    recordLoop(r);
    r.counters.allNotesOff = 0;
    r.tap('stop');
    expect(r.app.getState().playing).toBe(false);
    expect(r.counters.allNotesOff).toBeGreaterThan(0);
    r.log.length = 0;
    r.at(20); r.app.tick();
    expect(r.log.filter((e) => e.on)).toEqual([]);
  });

  it('shows the unplug banner while playback continues, and reconnects', async () => {
    const r = await rig();
    recordLoop(r);
    r.input.state = 'disconnected';
    r.access.change();
    expect(r.root.querySelector('.banner.disconnected')).not.toBeNull();
    expect(r.app.getState().playing).toBe(true);
    r.log.length = 0;
    r.at(6.05); r.app.tick();
    expect(r.log.filter((e) => e.on).length).toBe(1);

    r.input.state = 'connected';
    r.access.change();
    expect(r.root.querySelector('.banner.disconnected')).toBeNull();
    r.tap('pad.a4');
    expect(r.app.getState().selectedTrack).toBe(3);
  });

  it('runs first-run setup when no profile is stored, then uses the captured profile', async () => {
    const r = await rig({ noProfile: true });
    // The fake input is named like an MPK Mini Plus, so setup opens with the factory check.
    expect(r.root.querySelector('[data-role="control"]')?.textContent).toBe('Quick check: pads');
    expect(r.root.querySelector('.grid')).toBeNull();
    for (const c of ALL_CONTROLS) {
      const b = bindings[c]!;
      const n = c.startsWith('knob.') ? 4 : 1;
      for (let i = 0; i < n; i++) {
        r.input.emit([(b.type === 'note' ? 0x90 : 0xb0) | b.channel, b.number, 20 + i * 20]);
      }
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(JSON.parse(r.storage.data[PROFILE_KEY]).bindings['pad.a1']).toEqual(bindings['pad.a1']);
    expect(r.root.querySelector('.grid')).not.toBeNull();
    r.tap('pad.a5');
    expect(r.app.getState().selectedTrack).toBe(4);
  });

  it('first-run setup on an MPK Mini Plus with the factory layout needs one pad, one knob and the transport', async () => {
    const r = await rig({ noProfile: true });
    const factory = factoryProfileFor('MPK Mini Plus')!.profile.bindings;
    const pad = factory['pad.a1']!;
    const knob = factory['knob.1']!;
    r.input.emit([0x90 | pad.channel, pad.number, 100]);
    r.input.emit([0xb0 | knob.channel, knob.number, 64]);
    for (const c of ['rew', 'ff', 'stop', 'play', 'rec'] as const) r.input.emit([0xb0, bindings[c]!.number, 127]);
    await Promise.resolve();
    await Promise.resolve();
    const saved = JSON.parse(r.storage.data[PROFILE_KEY]).bindings;
    expect(saved['pad.b8']).toEqual(factory['pad.b8']);
    expect(saved['knob.8']).toEqual(factory['knob.8']);
    expect(saved.rec).toEqual(bindings.rec);
    expect(r.root.querySelector('.grid')).not.toBeNull();
  });

  it('autosaves the project and restores it on the next start', async () => {
    const r = await rig();
    recordLoop(r);
    r.app.flush();
    const saved = parseProject(r.storage.data[AUTOSAVE_KEY]);
    expect(saved.tracks[1].clips[0]?.length).toBeCloseTo(4);

    const again = await rig({ stored: { [AUTOSAVE_KEY]: r.storage.data[AUTOSAVE_KEY] } });
    expect(again.app.getState().project.tracks[1].clips[0]?.events.length).toBe(2);
    expect(again.app.getState().playing).toBe(false);
  });

  it('keeps a fresh project and warns when the autosave is corrupt', async () => {
    const r = await rig({ stored: { [AUTOSAVE_KEY]: '{nope' } });
    expect(r.app.getState().project.tracks.length).toBe(8);
    expect(r.root.querySelector('.banner.warning')).not.toBeNull();
  });

  it('follows modes, knob labels and learned bindings from the control map', async () => {
    const r = await rig();
    r.tap('ff');
    expect(r.app.getState().mode).toBe('mixer');
    expect(r.root.querySelector('.mode')?.textContent).toContain('mixer');
    r.knob('knob.3', 0.5);
    expect(r.app.getState().project.tracks[2].volume).toBeCloseTo(0.5, 1);
    r.tap('ff');
    expect(r.root.querySelector('[data-knob="2"]')?.textContent).toBe('Level');
    r.tap('ff'); r.tap('ff');
    expect(r.app.getState().mode).toBe('map');
    expect(r.root.querySelectorAll('.map-action').length).toBeGreaterThan(0);
    r.knob('knob.1', 0); // arms "Track 1"
    r.tap('pad.b8');
    expect(JSON.parse(r.storage.data[BINDINGS_KEY])['pad.b8']).toEqual({ type: 'selectTrack', track: 0 });
  });

  it('hands every action to injected sinks (seam for save / export)', async () => {
    const r = await rig();
    r.app.dispatch({ type: 'exportMidi' });
    expect(r.seen.at(-1)).toEqual({ type: 'exportMidi' });
  });

  it('explains when Web MIDI is missing or refused', async () => {
    const none = await rig({ requestAccess: null });
    expect(none.root.textContent).toMatch(/Web MIDI/);
    expect(none.root.querySelector('.grid')).toBeNull();
    const denied = await rig({ requestAccess: () => Promise.reject(new Error('no')) });
    expect(denied.root.textContent).toMatch(/permission/i);
  });

  it('starts with the discovered plugin set', async () => {
    const root = document.createElement('div');
    const app = createApp({
      root,
      ctx: new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext,
      requestAccess: async () => fakeAccess(fakeInput()),
      storage: memStorage({ [PROFILE_KEY]: JSON.stringify(profile) }),
      tickMs: 0,
    });
    await app.start();
    expect(root.querySelectorAll('.cell').length).toBe(64);
    app.dispose();
  });
});
