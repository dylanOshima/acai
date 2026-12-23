import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import { createPluginRegistry } from '../src/engine/plugins';
import { defaultSeconds, exportWav, type OfflineCtor } from '../src/export/wav';
import { createProject, createSession } from '../src/session/session';

const Ctor = OfflineAudioContext as unknown as OfflineCtor;
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));

// 1 bar at 120 BPM = 2 s; one note on step 0 of lane A
function fixture() {
  const p = createProject();
  p.tracks[0].instrument = { id: 'fm4', params: {} };
  p.patterns[0].lanes[0] = [{ step: 0, note: 60, vel: 100, len: 4 }];
  return createSession(p);
}

describe('exportWav', () => {
  it('defaults to four loops of the current pattern', () => {
    expect(defaultSeconds(fixture())).toBe(8);
    const s = fixture();
    s.project.patterns[0].bars = 2;
    expect(defaultSeconds(s)).toBe(16);
  });

  it('writes a valid 16-bit stereo 44.1 kHz WAV of 4 x 2 s with audio in every loop', async () => {
    const wav = await exportWav(fixture(), createPluginRegistry([fm4]), { OfflineAudioContext: Ctor });
    const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const frames = 8 * 44100;
    expect(ascii(wav, 0, 4)).toBe('RIFF');
    expect(ascii(wav, 8, 4)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(frames * 4);
    expect(wav.length).toBe(44 + frames * 4);
    const peak = (from: number, to: number) => {
      let m = 0;
      for (let i = Math.round(from * 44100); i < Math.round(to * 44100); i++) m = Math.max(m, Math.abs(v.getInt16(44 + i * 4, true)));
      return m;
    };
    expect(peak(0, 8)).toBeGreaterThan(1000);
    // the pattern loops: audible again in its fourth iteration
    expect(peak(6, 6.5)).toBeGreaterThan(1000);
  });

  it('honours explicit seconds and loops', async () => {
    const reg = createPluginRegistry([fm4]);
    const a = await exportWav(fixture(), reg, { seconds: 1.5, OfflineAudioContext: Ctor });
    expect(a.length).toBe(44 + Math.round(1.5 * 44100) * 4);
    const b = await exportWav(fixture(), reg, { loops: 1, OfflineAudioContext: Ctor });
    expect(b.length).toBe(44 + 2 * 44100 * 4);
  });
});
