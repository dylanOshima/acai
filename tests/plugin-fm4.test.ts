import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import { runPluginContract } from './helpers/plugin-contract';

async function render(index: number): Promise<Float32Array> {
  const sr = 44100;
  const off = new OfflineAudioContext(1, sr / 2, sr);
  const inst = fm4.create(off as unknown as BaseAudioContext);
  inst.output.connect(off.destination);
  inst.setParam('index', index, 0);
  inst.noteOn(60, 100, 0);
  inst.noteOff(60, 0.3);
  return (await off.startRendering()).getChannelData(0).slice();
}

describe('fm4 plugin', () => {
  it('passes the plugin contract', async () => {
    await runPluginContract(fm4);
  });

  it('changing modulation index changes the rendered output', async () => {
    const a = await render(0);
    const b = await render(6);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
    expect(diff).toBeGreaterThan(1);
  });

  it('is polyphonic and survives allNotesOff', () => {
    const off = new OfflineAudioContext(1, 22050, 44100);
    const inst = fm4.create(off as unknown as BaseAudioContext);
    inst.output.connect(off.destination);
    for (const n of [60, 64, 67]) inst.noteOn(n, 100, 0);
    expect(() => inst.allNotesOff()).not.toThrow();
    inst.dispose();
  });
});
