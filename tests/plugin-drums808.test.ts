import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import drums808 from '../plugins/drums808';
import { runPluginContract } from './helpers/plugin-contract';

async function render(note: number): Promise<Float32Array> {
  const sr = 44100;
  const off = new OfflineAudioContext(1, sr / 2, sr);
  const inst = drums808.create(off as unknown as BaseAudioContext);
  inst.output.connect(off.destination);
  inst.noteOn(note, 100, 0);
  return (await off.startRendering()).getChannelData(0).slice();
}

describe('drums808 plugin', () => {
  it('passes the plugin contract', async () => {
    await runPluginContract(drums808, { note: 36 });
  });

  it('every mapped drum is audible', async () => {
    for (const n of [36, 38, 39, 41, 42, 46, 50]) {
      const d = await render(n);
      let peak = 0;
      for (const s of d) peak = Math.max(peak, Math.abs(s));
      expect(peak, `note ${n}`).toBeGreaterThan(1e-3);
    }
  });

  it('notes outside the kit repeat it every octave by pitch class (C kick, D snare, F♯ hat)', async () => {
    const same = async (a: number, b: number) => {
      const x = await render(a), y = await render(b);
      let diff = 0;
      for (let i = 0; i < x.length; i++) diff += Math.abs(x[i] - y[i]);
      return diff;
    };
    expect(await same(60, 36)).toBe(0);
    expect(await same(62, 38)).toBe(0);
    expect(await same(66, 42)).toBe(0);
    expect(await same(72, 36)).toBe(0);
    expect(await same(24, 36)).toBe(0);
    for (let n = 51; n < 63; n++) {
      const d = await render(n);
      let peak = 0;
      for (const s of d) peak = Math.max(peak, Math.abs(s));
      expect(peak, `note ${n}`).toBeGreaterThan(1e-3);
    }
  });

  it('kick and hat notes produce different output', async () => {
    const a = await render(36);
    const b = await render(42);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
    expect(diff).toBeGreaterThan(1);
  });
});
