import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import { createEngine, type Engine } from '../src/engine/engine';
import { createScheduler } from '../src/engine/scheduler';
import { createPluginRegistry } from '../src/engine/plugins';
import { createSession, reduce, type SessionState } from '../src/session/session';
import type { Track } from '../src/model';
import type { EffectPlugin, InstrumentPlugin, Plugin, PluginSlot } from '../src/types';

const SR = 44100;

// Fixture effect: a plain gain with one param (no effect plugins are built in yet).
const calls: string[] = [];
const fxGain: EffectPlugin = {
  kind: 'effect', id: 'fxgain', name: 'Gain',
  params: [{ id: 'gain', label: 'Gain', min: 0, max: 1, default: 1 }],
  create(ctx) {
    const g = ctx.createGain();
    return {
      input: g, output: g,
      setParam(id, value, time) { if (id === 'gain') g.gain.setValueAtTime(value, time); },
      dispose() { calls.push('fx.dispose'); g.disconnect(); },
    };
  },
};

// Fixture instrument that only records what it is told (after the registry's trial create).
function spyPlugin(id: string, log: string[]): InstrumentPlugin {
  return {
    kind: 'instrument', id, name: id, params: [{ id: 'p', label: 'P', min: 0, max: 1, default: 0 }],
    create(ctx) {
      const out = ctx.createGain();
      return {
        output: out,
        noteOn: (note, vel, time) => log.push(`on ${note} ${vel} ${time}`),
        noteOff: (note, time) => log.push(`off ${note} ${time}`),
        setParam: (pid, value) => log.push(`param ${pid} ${value}`),
        allNotesOff: () => log.push('allNotesOff'),
        dispose: () => { log.push('dispose'); out.disconnect(); },
      };
    },
  };
}

async function rig(seconds: number, plugins: Plugin[] = [fm4, fxGain]) {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * SR), SR) as unknown as OfflineAudioContext & BaseAudioContext;
  const registry = createPluginRegistry(plugins);
  await registry.load(ctx);
  const engine = createEngine(ctx, registry);
  const render = async () => (await (ctx as unknown as OfflineAudioContext).startRendering()).getChannelData(0);
  return { ctx, engine, render };
}

/** Offline render: apply the state, then play a note on a track through the scheduler sink. */
function schedule(engine: Engine, state: SessionState, _seconds: number, track = 0) {
  engine.setState(state, 0);
  engine.sink.noteOn(track, 60, 100, 0.5);
  engine.sink.noteOff(track, 60, 0.8);
}

function withTrack(state: SessionState, track: number, patch: Partial<Track>): SessionState {
  const tracks = state.project.tracks.map((t, i) => (i === track ? { ...t, ...patch } : t));
  return { ...state, project: { ...state.project, tracks } };
}

const launched = (track = 0): SessionState => {
  let s: SessionState = { ...createSession(), selectedTrack: track };
  for (let t = 0; t < s.project.tracks.length; t++) s = withTrack(s, t, { instrument: { id: 'fm4', params: {} } });
  return s;
};

const peak = (buf: Float32Array, from: number, to: number) => {
  let m = 0;
  for (let i = Math.round(from * SR); i < Math.min(buf.length, Math.round(to * SR)); i++) m = Math.max(m, Math.abs(buf[i]));
  return m;
};

describe('engine', () => {
  it('analysis taps: per-track and master time domain are 2048 samples and non-zero after a note renders', async () => {
    const { engine, render } = await rig(1);
    schedule(engine, launched(), 1);
    await render();
    const td = engine.analysis.timeDomain('A');
    expect(td).toBeInstanceOf(Float32Array);
    expect(td).toHaveLength(2048);
    expect(td.some((v) => v !== 0)).toBe(true);
    expect(engine.analysis.timeDomain().some((v) => v !== 0)).toBe(true);
    expect(engine.analysis.timeDomain('B').every((v) => v === 0)).toBe(true);
    expect(engine.analysis.spectrum('A')).toHaveLength(1024);
    expect(engine.analysis.sampleRate).toBe(SR);
    expect(engine.analysis.timeDomain('Z')).toHaveLength(2048);
  });

  it('mute zeroes a track; solo silences the others', async () => {
    const muted = await rig(2);
    schedule(muted.engine, withTrack(launched(), 0, { mute: true }), 2);
    expect(peak(await muted.render(), 0, 2)).toBe(0);
    expect(muted.engine.analysis.timeDomain('A').every((v) => v === 0)).toBe(true);

    const solo = await rig(2);
    schedule(solo.engine, withTrack(launched(), 1, { solo: true }), 2);
    expect(peak(await solo.render(), 0, 2)).toBe(0);

    const soloSelf = await rig(2);
    schedule(soloSelf.engine, withTrack(launched(), 0, { solo: true }), 2);
    expect(peak(await soloSelf.render(), 0.5, 0.8)).toBeGreaterThan(0.05);
  });

  it('setParam by id reaches the instrument; hold forwards only where implemented', async () => {
    const log: string[] = [];
    const holder: InstrumentPlugin = {
      ...spyPlugin('holder', log),
      create(ctx) {
        const inst = spyPlugin('holder', log).create(ctx);
        inst.hold = (on, t) => log.push(`hold ${on} ${t}`);
        return inst;
      },
    };
    const { engine } = await rig(0.1, [fm4, holder, spyPlugin('plain', [])]);
    let s = withTrack(createSession(), 0, { instrument: { id: 'holder', params: {} } });
    s = withTrack(s, 1, { instrument: { id: 'plain', params: {} } });
    engine.setState(s);
    log.length = 0;
    engine.setParam(0, 'p', 0.4, 1);
    engine.hold(0, true, 2);
    expect(log).toEqual(['param p 0.4', 'hold true 2']);
    expect(() => { engine.hold(1, true); engine.setParam(7, 'x', 1); engine.hold(99, false); }).not.toThrow();
  });

  it('renders a fixture project offline: silent before the note, audible while it plays', async () => {
    const { engine, render } = await rig(2);
    schedule(engine, launched(), 2);
    const buf = await render();
    expect(peak(buf, 0, 0.45)).toBe(0);
    expect(peak(buf, 0.5, 0.8)).toBeGreaterThan(0.05);
    expect(engine.warnings()).toEqual([]);
  });

  it('falls back to fm4 with a warning when the instrument id is missing', async () => {
    const { engine, render } = await rig(2);
    const state = withTrack(launched(), 0, { instrument: { id: 'nope', params: { level: 0 } } });
    schedule(engine, state, 2);
    expect(engine.warnings()).toHaveLength(1);
    expect(engine.warnings()[0]).toMatch(/nope/);
    expect(engine.warnings()[0]).toMatch(/fm4/);
    // the saved project is not rewritten
    expect(state.project.tracks[0].instrument.id).toBe('nope');
    // the other plugin's params are not applied to the fallback (level 0 would mute it)
    expect(peak(await render(), 0.5, 0.8)).toBeGreaterThan(0.05);
  });

  it('warns and bypasses a missing effect', async () => {
    const { engine, render } = await rig(2);
    schedule(engine, withTrack(launched(), 0, { effects: [{ id: 'ghost', params: {} }, null] }), 2);
    expect(engine.warnings().join()).toMatch(/ghost/);
    expect(peak(await render(), 0.5, 0.8)).toBeGreaterThan(0.05);
  });

  it('routes the instrument through its effect slots', async () => {
    const { engine, render } = await rig(2);
    schedule(engine, withTrack(launched(), 0, { effects: [null, { id: 'fxgain', params: { gain: 0 } }] }), 2);
    expect(peak(await render(), 0, 2)).toBe(0);
  });

  it('applies track volume', async () => {
    const loud = await rig(2);
    schedule(loud.engine, launched(), 2);
    const quiet = await rig(2);
    schedule(quiet.engine, withTrack(launched(), 0, { volume: 0.25 }), 2);
    const a = peak(await loud.render(), 0.5, 0.8);
    const b = peak(await quiet.render(), 0.5, 0.8);
    expect(b / a).toBeCloseTo(0.25, 2);
  });

  it('applies instrument params from the project', async () => {
    const { engine, render } = await rig(2);
    schedule(engine, withTrack(launched(), 0, { instrument: { id: 'fm4', params: { level: 0 } } }), 2);
    expect(peak(await render(), 0, 2)).toBe(0);
  });

  it('keeps tracks separate', async () => {
    const { engine, render } = await rig(2);
    // the note is on track 3; silencing track 0 must not affect it
    schedule(engine, withTrack(launched(3), 0, { volume: 0 }), 2, 3);
    expect(peak(await render(), 0.5, 0.8)).toBeGreaterThan(0.05);
  });

  it('liveNote plays the selected track directly, without a scheduler', async () => {
    const { engine, render } = await rig(1);
    let s = createSession();
    s = reduce(s, { type: 'selectTrack', track: 2 });
    engine.setState(withTrack(withTrack(s, 0, { volume: 0 }), 1, { volume: 0 }));
    engine.liveNoteOn(64, 100, 0.2);
    engine.liveNoteOff(64, 0.5);
    const buf = await render();
    expect(peak(buf, 0, 0.19)).toBe(0);
    expect(peak(buf, 0.2, 0.5)).toBeGreaterThan(0.05);
  });

  it('liveNoteOff reaches the track the note started on after the selection moves', async () => {
    const logs = [[], []] as string[][];
    const { engine } = await rig(1, [fm4, spyPlugin('a', logs[0]), spyPlugin('b', logs[1])]);
    let s = withTrack(withTrack(createSession(), 0, { instrument: { id: 'a', params: {} } }), 1, { instrument: { id: 'b', params: {} } });
    engine.setState(s);
    logs.forEach((l) => (l.length = 0));
    engine.liveNoteOn(60, 90, 0);
    s = reduce(s, { type: 'selectTrack', track: 1 });
    engine.setState(s);
    engine.liveNoteOff(60, 0.5);
    expect(logs[0]).toEqual(['on 60 90 0', 'off 60 0.5']);
    expect(logs[1]).toEqual([]);
  });

  it('syncs param and plugin changes, and stopAll silences every instrument', async () => {
    const logs = [[], []] as string[][];
    const { engine } = await rig(1, [fm4, fxGain, spyPlugin('a', logs[0]), spyPlugin('b', logs[1])]);
    let s = createSession();
    for (let t = 0; t < s.project.tracks.length; t++) s = withTrack(s, t, { instrument: { id: 'a', params: { p: 0.5 } } });
    engine.setState(s);
    logs[0].length = 0;

    // unchanged state: nothing happens
    engine.setState(s);
    expect(logs[0]).toEqual([]);

    // scheduler events reach the right instrument
    engine.sink.noteOn(1, 60, 80, 0.25);
    engine.sink.noteOff(1, 60, 0.5);
    expect(logs[0]).toEqual(['on 60 80 0.25', 'off 60 0.5']);
    logs[0].length = 0;

    // a param change is forwarded, once
    s = withTrack(s, 0, { instrument: { id: 'a', params: { p: 0.75 } } });
    engine.setState(s);
    expect(logs[0]).toEqual(['param p 0.75']);
    logs[0].length = 0;

    // swapping the plugin disposes the old instance and builds the new one
    s = withTrack(s, 0, { instrument: { id: 'b', params: { p: 0.1 } } });
    engine.setState(s);
    expect(logs[0]).toContain('dispose');
    expect(logs[1].filter((l) => l.startsWith('param'))).toEqual(['param p 0.1']);

    // effects come and go without touching the instrument
    logs.forEach((l) => (l.length = 0));
    calls.length = 0;
    s = withTrack(s, 0, { effects: [{ id: 'fxgain', params: {} }, null] });
    engine.setState(s);
    s = withTrack(s, 0, { effects: [null, null] });
    engine.setState(s);
    expect(calls).toEqual(['fx.dispose']);
    expect(logs[1]).toEqual([]);

    engine.stopAll();
    expect(logs[0].filter((l) => l === 'allNotesOff')).toHaveLength(7);
    expect(logs[1].filter((l) => l === 'allNotesOff')).toHaveLength(1);
  });

  it('connects the master output to the destination and exposes it', async () => {
    const { ctx, engine } = await rig(0.1);
    expect(engine.output.context).toBe(ctx);
    expect(() => engine.dispose()).not.toThrow();
  });

  it('forwards pitch bend and mod to the selected track instrument only, when it supports them', async () => {
    const logs: string[][] = [[], []];
    const wheel = (id: string, log: string[]): InstrumentPlugin => {
      const base = spyPlugin(id, log);
      return {
        ...base,
        create(ctx) {
          const inst = base.create(ctx);
          inst.pitchBend = (v, t) => log.push(`bend ${v} ${t}`);
          inst.mod = (v, t) => log.push(`mod ${v} ${t}`);
          return inst;
        },
      };
    };
    const { engine } = await rig(0.1, [wheel('w0', logs[0]), wheel('w1', logs[1]), spyPlugin('plain', [])]);
    let s = createSession();
    s = withTrack(s, 0, { instrument: { id: 'w0', params: {} } });
    s = withTrack(s, 1, { instrument: { id: 'w1', params: {} } });
    s = withTrack(s, 2, { instrument: { id: 'plain', params: {} } });
    engine.setState({ ...s, selectedTrack: 1 });
    engine.livePitchBend(0.5, 1);
    engine.liveMod(0.25, 2);
    expect(logs[1].filter((l) => /^(bend|mod)/.test(l))).toEqual(['bend 0.5 1', 'mod 0.25 2']);
    expect(logs[0].filter((l) => /^(bend|mod)/.test(l))).toEqual([]);
    engine.setState({ ...s, selectedTrack: 2 });
    expect(() => { engine.livePitchBend(1); engine.liveMod(1); }).not.toThrow();
  });
  describe('metronome', () => {
    /** Onsets: first sample over `thr` after at least `gap` seconds below it. */
    const onsets = (buf: Float32Array, thr = 0.02, gap = 0.1) => {
      const out: number[] = [];
      let last = -Infinity;
      for (let i = 0; i < buf.length; i++) {
        if (Math.abs(buf[i]) >= thr) {
          if (i - last > gap * SR) out.push(i / SR);
          last = i;
        }
      }
      return out;
    };

    async function renderClick(on: boolean, accent?: boolean, bpm = 120, seconds = 3) {
      const { engine, render } = await rig(seconds);
      const s = { ...launched(), playing: true, project: { ...launched().project, tempo: bpm } };
      engine.setState(s, 0);
      engine.setMetronome(on, accent);
      const sched = createScheduler({ clock: () => 0, sink: engine.sink });
      sched.setState(s);
      sched.process(seconds);
      return render();
    }

    it('clicks on every beat at 120 BPM (every 0.5 s, within 2 ms) with a louder downbeat', async () => {
      const buf = await renderClick(true);
      const got = onsets(buf);
      const want = [0, 0.5, 1, 1.5, 2, 2.5];
      expect(got.length).toBe(want.length);
      got.forEach((t, i) => expect(Math.abs(t - want[i])).toBeLessThan(0.002));
      const beatPeak = (t: number) => peak(buf, t, t + 0.05);
      expect(beatPeak(0)).toBeGreaterThan(beatPeak(0.5) * 1.3);
      expect(beatPeak(2)).toBeGreaterThan(beatPeak(1.5) * 1.3); // every bar's downbeat
      expect(beatPeak(0.5)).toBeGreaterThan(0.05); // the plain beats are audible too
    });

    it('accent: false makes every beat equal', async () => {
      const buf = await renderClick(true, false);
      expect(peak(buf, 0, 0.05)).toBeCloseTo(peak(buf, 0.5, 0.55), 2);
    });

    it('is silent when off, and when the transport is not scheduling beats', async () => {
      expect(peak(await renderClick(false), 0, 3)).toBe(0);
      const { engine, render } = await rig(1);
      engine.setState(launched(), 0);
      engine.setMetronome(true);
      expect(peak(await render(), 0, 1)).toBe(0);
    });
  });
});
