import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import delay from '../plugins/delay';
import reverb from '../plugins/reverb';
import filter from '../plugins/filter';
import { runPluginContract } from './helpers/plugin-contract';

describe('effect plugins', () => {
  it('delay passes the contract', async () => runPluginContract(delay));
  it('reverb passes the contract', async () => runPluginContract(reverb));
  it('filter passes the contract', async () => runPluginContract(filter));

  it('delay still produces output after the dry signal ends', async () => {
    const sr = 44100;
    const off = new OfflineAudioContext(1, sr, sr);
    const ctx = off as unknown as BaseAudioContext;
    const inst = delay.create(ctx);
    inst.setParam('time', 0.2, 0);
    inst.setParam('mix', 0.5, 0);
    inst.output.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.connect(inst.input);
    osc.start(0);
    osc.stop(0.05);
    const data = (await off.startRendering()).getChannelData(0);
    let early = 0;
    let late = 0;
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (i < 0.05 * sr) early = Math.max(early, a);
      else if (i > 0.3 * sr) late = Math.max(late, a);
    }
    expect(early).toBeGreaterThan(1e-3);
    expect(late).toBeGreaterThan(1e-3);
    // silence between the dry signal ending and the first echo
    for (let i = Math.round(0.06 * sr); i < 0.19 * sr; i++) expect(Math.abs(data[i])).toBeLessThan(1e-6);
  });
});
