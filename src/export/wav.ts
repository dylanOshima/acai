import { STEPS_PER_BAR } from '../model';
import { stepSeconds } from '../sequencer/sequencer';
import { createEngine } from '../engine/engine';
import type { PluginRegistry } from '../engine/plugins';
import { createScheduler } from '../engine/scheduler';
import type { SessionState } from '../session/session';

export const SAMPLE_RATE = 44100;
export const LOOPS = 4;

export type OfflineCtor = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

export type WavOptions = {
  /** render length in seconds; default `loops` loops of the current pattern */
  seconds?: number;
  /** number of pattern loops when `seconds` is not given (default 4) */
  loops?: number;
  /** injectable for tests; default: the global OfflineAudioContext */
  OfflineAudioContext?: OfflineCtor;
};

/** Default duration: `loops` (4) loops of the current pattern. */
export function defaultSeconds(state: SessionState, loops = LOOPS): number {
  const bars = state.project.patterns[state.project.current]?.bars ?? 1;
  return bars * STEPS_PER_BAR * stepSeconds(state.project.tempo) * loops;
}

/** Encode planar float channels as a 16-bit PCM RIFF/WAVE file. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const n = channels[0]?.length ?? 0;
  const nch = channels.length;
  const dataBytes = n * nch * 2;
  const out = new Uint8Array(44 + dataBytes);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nch * 2, true);
  v.setUint16(32, nch * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, dataBytes, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
      o += 2;
    }
  }
  return out;
}

// Offline render of the current pattern through the same engine, scheduler and plugins as live playback.
export async function exportWav(state: SessionState, registry: PluginRegistry, opts: WavOptions = {}): Promise<Uint8Array> {
  const seconds = opts.seconds && opts.seconds > 0 ? opts.seconds : defaultSeconds(state, opts.loops ?? LOOPS);
  const length = Math.round(seconds * SAMPLE_RATE);
  const Ctor = opts.OfflineAudioContext ?? OfflineAudioContext;
  const ctx = new Ctor(2, length, SAMPLE_RATE);

  await registry.load(ctx);
  const engine = createEngine(ctx, registry);
  const playing: SessionState = { ...state, playing: true, recording: false, queuedPattern: null };
  engine.setState(playing, 0);
  const sched = createScheduler({ clock: () => 0, sink: engine.sink });
  sched.setState(playing);
  sched.process(seconds);
  sched.stop(seconds);

  const buffer = await ctx.startRendering();
  const wav = encodeWav([buffer.getChannelData(0), buffer.getChannelData(1)], SAMPLE_RATE);
  engine.dispose();
  return wav;
}
