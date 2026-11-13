import { clipView } from '../recorder/view';
import { createEngine } from '../engine/engine';
import type { PluginRegistry } from '../engine/plugins';
import { createScheduler } from '../engine/scheduler';
import { reduce, type SessionState } from '../session/session';

export const SAMPLE_RATE = 44100;
export const LOOPS = 4;

export type OfflineCtor = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

export type WavOptions = {
  /** render length in seconds; default four loops of the longest clip in the scene */
  seconds?: number;
  /** injectable for tests; default: the global OfflineAudioContext */
  OfflineAudioContext?: OfflineCtor;
};

/** Default duration: four loops of the longest clip in the scene (fallback 4 s for an empty scene). */
export function defaultSeconds(state: SessionState, scene = state.currentScene): number {
  let longest = 0;
  for (const track of state.project.tracks) {
    const clip = track.clips[scene];
    if (clip) longest = Math.max(longest, clipView(clip, state.project.tempo).loopLength);
  }
  return longest > 0 ? longest * LOOPS : LOOPS;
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

// Offline render of the current scene through the same engine and plugins as live playback.
export async function exportWav(state: SessionState, registry: PluginRegistry, opts: WavOptions = {}): Promise<Uint8Array> {
  const scene = state.currentScene;
  const seconds = opts.seconds && opts.seconds > 0 ? opts.seconds : defaultSeconds(state, scene);
  const length = Math.round(seconds * SAMPLE_RATE);
  const Ctor = opts.OfflineAudioContext ?? OfflineAudioContext;
  const ctx = new Ctor(2, length, SAMPLE_RATE);

  await registry.load(ctx);
  const engine = createEngine(ctx, registry);
  const launched = reduce({ ...state, playing: false, clipPlay: state.clipPlay.map(() => null) }, { type: 'launchScene', scene });
  engine.setState(launched);
  const sched = createScheduler({ clock: () => 0, sink: engine.sink });
  sched.setState(launched);
  sched.process(seconds);
  sched.stop(seconds);

  const buffer = await ctx.startRendering();
  const wav = encodeWav([buffer.getChannelData(0), buffer.getChannelData(1)], SAMPLE_RATE);
  engine.dispose();
  return wav;
}
