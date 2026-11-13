import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import { createPluginRegistry } from '../src/engine/plugins';
import { defaultSeconds, exportWav, type OfflineCtor } from '../src/export/wav';
import { createSession, reduce } from '../src/session/session';
import type { Clip } from '../src/types';

const Ctor = OfflineAudioContext as unknown as OfflineCtor;
const clip = (o: Partial<Clip> = {}): Clip => ({
  length: 1, events: [{ t: 0.1, dur: 0.3, note: 60, vel: 100 }],
  volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0, ...o,
});
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));

function fixture() {
  let s = createSession();
  s = reduce(s, { type: 'setClip', track: 0, scene: 0, clip: clip() });
  s = reduce(s, { type: 'setClip', track: 1, scene: 0, clip: clip({ length: 2 }) });
  return s;
}

describe('exportWav', () => {
  it('defaults to four loops of the longest clip', () => {
    expect(defaultSeconds(fixture())).toBe(8);
  });

  it('writes a valid 16-bit stereo 44.1 kHz WAV of the expected length with audio in every loop', async () => {
    const registry = createPluginRegistry([fm4]);
    const wav = await exportWav(fixture(), registry, { OfflineAudioContext: Ctor });
    const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const frames = 8 * 44100;
    expect(ascii(wav, 0, 4)).toBe('RIFF');
    expect(ascii(wav, 8, 4)).toBe('WAVE');
    expect(ascii(wav, 12, 4)).toBe('fmt ');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint16(34, true)).toBe(16);
    expect(ascii(wav, 36, 4)).toBe('data');
    expect(v.getUint32(40, true)).toBe(frames * 4);
    expect(v.getUint32(4, true)).toBe(wav.length - 8);
    expect(wav.length).toBe(44 + frames * 4);
    const peak = (from: number, to: number) => {
      let m = 0;
      for (let i = Math.round(from * 44100); i < Math.round(to * 44100); i++) m = Math.max(m, Math.abs(v.getInt16(44 + i * 4, true)));
      return m;
    };
    expect(peak(0, 8)).toBeGreaterThan(1000);
    // the one-second clip loops: audible in its fourth iteration too
    expect(peak(3.1, 3.4)).toBeGreaterThan(1000);
  });

  it('honours an explicit duration', async () => {
    const wav = await exportWav(fixture(), createPluginRegistry([fm4]), { seconds: 1.5, OfflineAudioContext: Ctor });
    expect(wav.length).toBe(44 + Math.round(1.5 * 44100) * 4);
  });
});
