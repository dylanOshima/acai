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

  it('kick and hat notes produce different output', async () => {
    const a = await render(36);
    const b = await render(42);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
    expect(diff).toBeGreaterThan(1);
  });
});
