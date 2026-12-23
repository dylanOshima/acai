import type { SessionState } from '../session/session';
import type { EffectInstance, EffectPlugin, InstrumentInstance, InstrumentPlugin, PluginSlot } from '../types';
import { EFFECT_SLOTS } from '../model';
import { TRACK_LETTERS } from '../session/session';
import type { PluginRegistry } from './plugins';
import type { SchedulerSink } from './scheduler';

// Audio graph host. Per track: instrument -> effect slot 1 -> effect slot 2 -> track gain -> master
// -> ctx.destination. Uses only the context handed in, so it runs unchanged on an AudioContext
// and an OfflineAudioContext.
//
// Real time:  engine.setState(state) on every session change; the scheduler gets engine.sink.
// Offline:    registry.load(ctx); createEngine(ctx, registry); engine.setState(state);
//             createScheduler({ clock: () => 0, sink: engine.sink }) ...; ctx.startRendering().

export const FALLBACK_INSTRUMENT_ID = 'fm4';

export type Engine = {
  /** Master bus, already connected to ctx.destination. */
  output: AudioNode;
  /** Scheduler sink: scheduled events go to the track's instrument at the given time. */
  sink: SchedulerSink;
  /**
   * Bring chains, plugin params, track volumes and the selected track in line with the state.
   * Cheap when nothing changed. `time` (default: ctx.currentTime) is when param changes apply.
   */
  setState(state: SessionState, time?: number): void;
  /** Play the selected track's instrument directly, bypassing the scheduler. */
  liveNoteOn(note: number, vel: number, time?: number): void;
  /** Releases the note on the track it was started on, even if the selection has moved. */
  liveNoteOff(note: number, time?: number): void;
  /** Forward the pitch wheel (-1..1) to the selected track's instrument, if it supports it. */
  livePitchBend(value: number, time?: number): void;
  /** Forward the mod wheel (0..1) to the selected track's instrument, if it supports it. */
  liveMod(value: number, time?: number): void;
  /** Live analysis taps (post track gain / mute / solo; no letter = master). Buffers are reused between calls. */
  analysis: {
    timeDomain(track?: string): Float32Array;
    /** magnitude in dB, fftSize / 2 bins */
    spectrum(track?: string): Float32Array;
    sampleRate: number;
  };
  /** Set an instrument param by id on a track, bypassing the session (e.g. a lesson widget). */
  setParam(track: number, id: string, value: number, time?: number): void;
  /** Forward hold(on) to the track's instrument if it implements it (lab drone). */
  hold(track: number, on: boolean, time?: number): void;
  /**
   * Metronome: while on, every beat the scheduler reports (sink.beat) clicks on the master bus,
   * sample-accurately at the beat time; with `accent` (default true) the downbeat is louder and higher.
   */
  setMetronome(on: boolean, accent?: boolean): void;
  /** allNotesOff on every instrument. */
  stopAll(): void;
  /** Current fallback / missing-plugin warnings, one per affected slot. */
  warnings(): string[];
  dispose(): void;
};

type Hosted<P, I> = {
  /** the project slot this was last synced to (identity check makes unchanged states cheap) */
  slot: PluginSlot | null;
  /** id the project asked for */
  id: string | null;
  plugin: P | null;
  instance: I | null;
  /** params last applied */
  params: Record<string, number>;
  warning: string | null;
};

type Chain = {
  instrument: Hosted<InstrumentPlugin, InstrumentInstance>;
  effects: Hosted<EffectPlugin, EffectInstance>[];
  gain: GainNode;
  tap: AnalyserNode;
  volume: number;
  /** gain currently applied: volume, or 0 when muted / not soloed */
  level: number;
};

export const FFT_SIZE = 2048;

const empty = <P, I>(): Hosted<P, I> => ({ slot: null, id: null, plugin: null, instance: null, params: {}, warning: null });

export function createEngine(ctx: BaseAudioContext, registry: PluginRegistry): Engine {
  const master = ctx.createGain();
  const masterTap = makeTap();
  master.connect(masterTap);
  master.connect(ctx.destination);
  const chains: Chain[] = [];
  let selected = 0;
  /** live note -> track it was started on */
  const live = new Map<number, number>();

  function makeTap(): AnalyserNode {
    const a = ctx.createAnalyser();
    a.fftSize = FFT_SIZE;
    return a;
  }

  const timeBufs = new Map<AnalyserNode, Float32Array>();
  const specBufs = new Map<AnalyserNode, Float32Array>();
  function tapOf(letter?: string): AnalyserNode | null {
    if (letter === undefined) return masterTap;
    const i = TRACK_LETTERS.indexOf(letter.toUpperCase());
    return i < 0 ? null : (chains[i]?.tap ?? null);
  }

  function chainOf(i: number): Chain {
    let c = chains[i];
    if (!c) {
      const gain = ctx.createGain();
      const tap = makeTap();
      gain.connect(tap);
      tap.connect(master);
      c = chains[i] = {
        instrument: empty(),
        effects: Array.from({ length: EFFECT_SLOTS }, () => empty<EffectPlugin, EffectInstance>()),
        gain,
        tap,
        volume: 1,
        level: 1,
      };
    }
    return c;
  }

  /** Forward params that differ from what was last applied. */
  function applyParams(h: Hosted<unknown, { setParam(id: string, value: number, time: number): void }>, params: Record<string, number>, time: number) {
    if (!h.instance) return;
    for (const [id, value] of Object.entries(params)) {
      if (h.params[id] === value || typeof value !== 'number') continue;
      h.instance.setParam(id, value, time);
    }
    h.params = { ...params };
  }

  /** Returns true when the instance was replaced (the chain needs rewiring). */
  function syncInstrument(track: number, h: Chain['instrument'], slot: PluginSlot, time: number): boolean {
    if (h.slot === slot) return false;
    h.slot = slot;
    let rebuilt = false;
    if (h.id !== slot.id) {
      if (h.instance) {
        h.instance.allNotesOff();
        h.instance.dispose();
      }
      h.id = slot.id;
      h.params = {};
      h.warning = null;
      h.plugin = registry.getInstrument(slot.id) ?? null;
      if (!h.plugin) {
        h.plugin = registry.getInstrument(FALLBACK_INSTRUMENT_ID) ?? null;
        h.warning = h.plugin
          ? `Track ${track + 1}: instrument "${slot.id}" is not available, using ${FALLBACK_INSTRUMENT_ID}`
          : `Track ${track + 1}: instrument "${slot.id}" is not available and neither is ${FALLBACK_INSTRUMENT_ID}; the track is silent`;
      }
      h.instance = h.plugin ? h.plugin.create(ctx) : null;
      rebuilt = true;
    }
    // A fallback instrument keeps its defaults: the saved params belong to another plugin.
    if (h.plugin?.id === slot.id) applyParams(h, slot.params, time);
    return rebuilt;
  }

  function syncEffect(track: number, index: number, h: Chain['effects'][number], slot: PluginSlot | null, time: number): boolean {
    if (h.slot === slot) return false;
    h.slot = slot;
    let rebuilt = false;
    const id = slot?.id ?? null;
    if (h.id !== id) {
      h.instance?.dispose();
      h.id = id;
      h.params = {};
      h.warning = null;
      h.plugin = id === null ? null : (registry.getEffect(id) ?? null);
      if (id !== null && !h.plugin) {
        h.warning = `Track ${track + 1}: effect "${id}" in slot ${index + 1} is not available, bypassed`;
      }
      h.instance = h.plugin ? h.plugin.create(ctx) : null;
      rebuilt = true;
    }
    if (slot) applyParams(h, slot.params, time);
    return rebuilt;
  }

  function rewire(c: Chain) {
    const inst = c.instrument.instance;
    const fx = c.effects.map((e) => e.instance).filter((e): e is EffectInstance => e !== null);
    inst?.output.disconnect();
    for (const e of fx) e.output.disconnect();
    if (!inst) return;
    let tail: AudioNode = inst.output;
    for (const e of fx) {
      tail.connect(e.input);
      tail = e.output;
    }
    tail.connect(c.gain);
  }

  function setState(state: SessionState, time: number = ctx.currentTime): void {
    selected = state.selectedTrack;
    const anySolo = state.project.tracks.some((t) => t.solo);
    state.project.tracks.forEach((track, i) => {
      const known = chains[i] !== undefined;
      const c = chainOf(i);
      let dirty = syncInstrument(i, c.instrument, track.instrument, time);
      for (let s = 0; s < EFFECT_SLOTS; s++) {
        if (syncEffect(i, s, c.effects[s], track.effects[s] ?? null, time)) dirty = true;
      }
      if (dirty) rewire(c);
      const audible = anySolo ? track.solo : !track.mute;
      const level = audible ? track.volume : 0;
      if (!known) {
        c.gain.gain.value = level;
      } else if (c.level !== level) {
        c.gain.gain.setValueAtTime(level, time);
      }
      c.volume = track.volume;
      c.level = level;
    });
  }

  const instrumentOf = (track: number) => chains[track]?.instrument.instance ?? null;

  // ---- metronome (not a track: straight into the master bus) ----
  let metronomeOn = false;
  let metronomeAccent = true;
  const CLICK_S = 0.03;

  function click(time: number, beat: number): void {
    if (!metronomeOn) return;
    const down = metronomeAccent && beat === 0;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = down ? 1760 : 1320;
    const env = ctx.createGain();
    const t = Math.max(time, 0);
    env.gain.setValueAtTime(down ? 0.6 : 0.3, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + CLICK_S);
    env.gain.setValueAtTime(0, t + CLICK_S);
    osc.connect(env);
    env.connect(master);
    osc.onended = () => env.disconnect();
    osc.start(t);
    osc.stop(t + CLICK_S);
  }

  return {
    output: master,
    sink: {
      noteOn: (track, note, vel, time) => instrumentOf(track)?.noteOn(note, vel, time),
      noteOff: (track, note, time) => instrumentOf(track)?.noteOff(note, time),
      beat: click,
    },
    setMetronome(on, accent = true) {
      metronomeOn = on;
      metronomeAccent = accent;
    },
    setState,
    liveNoteOn(note, vel, time = ctx.currentTime) {
      live.set(note, selected);
      instrumentOf(selected)?.noteOn(note, vel, time);
    },
    liveNoteOff(note, time = ctx.currentTime) {
      const track = live.get(note) ?? selected;
      live.delete(note);
      instrumentOf(track)?.noteOff(note, time);
    },
    livePitchBend(value, time = ctx.currentTime) {
      instrumentOf(selected)?.pitchBend?.(value, time);
    },
    liveMod(value, time = ctx.currentTime) {
      instrumentOf(selected)?.mod?.(value, time);
    },
    analysis: {
      sampleRate: ctx.sampleRate,
      timeDomain(track) {
        const tap = tapOf(track);
        let buf = tap ? timeBufs.get(tap) : undefined;
        if (!tap) return new Float32Array(FFT_SIZE);
        if (!buf) timeBufs.set(tap, (buf = new Float32Array(FFT_SIZE)));
        tap.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>);
        return buf;
      },
      spectrum(track) {
        const tap = tapOf(track);
        if (!tap) return new Float32Array(FFT_SIZE / 2).fill(-Infinity);
        let buf = specBufs.get(tap);
        if (!buf) specBufs.set(tap, (buf = new Float32Array(tap.frequencyBinCount)));
        tap.getFloatFrequencyData(buf as Float32Array<ArrayBuffer>);
        return buf;
      },
    },
    setParam(track, id, value, time = ctx.currentTime) {
      instrumentOf(track)?.setParam(id, value, time);
    },
    hold(track, on, time = ctx.currentTime) {
      instrumentOf(track)?.hold?.(on, time);
    },
    stopAll() {
      live.clear();
      for (const c of chains) c?.instrument.instance?.allNotesOff();
    },
    warnings() {
      return chains.flatMap((c) => [c.instrument.warning, ...c.effects.map((e) => e.warning)].filter((w): w is string => w !== null));
    },
    dispose() {
      for (const c of chains) {
        if (!c) continue;
        c.instrument.instance?.allNotesOff();
        c.instrument.instance?.dispose();
        for (const e of c.effects) e.instance?.dispose();
        c.gain.disconnect();
        c.tap.disconnect();
      }
      chains.length = 0;
      live.clear();
      master.disconnect();
      masterTap.disconnect();
      timeBufs.clear();
      specBufs.clear();
    },
  };
}
