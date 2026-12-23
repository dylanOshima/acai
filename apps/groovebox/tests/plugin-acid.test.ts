import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import acid from '../plugins/acid';
import { runPluginContract } from './helpers/plugin-contract';

const SR = 44100;

function setup(seconds = 1) {
  const off = new OfflineAudioContext(1, Math.round(SR * seconds), SR);
  const ctx = off as unknown as BaseAudioContext;
  let oscCount = 0;
  const orig = ctx.createOscillator.bind(ctx);
  ctx.createOscillator = () => {
    oscCount++;
    return orig();
  };
  const inst = acid.create(ctx);
  inst.output.connect(off.destination);
  return { off, inst, oscs: () => oscCount };
}

const peakOf = (d: Float32Array, from = 0, to = d.length) => {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(d[i]));
  return m;
};

describe('acid plugin', () => {
  it('passes the plugin contract', async () => {
    await runPluginContract(acid);
  });

  it('overlapping notes leave only one voice sounding', async () => {
    const { off, inst, oscs } = setup();
    inst.noteOn(48, 90, 0);
    inst.noteOn(55, 90, 0.2); // overlaps: first noteOff comes later
    inst.noteOff(48, 0.3);
    inst.noteOff(55, 0.5);
    const d = (await off.startRendering()).getChannelData(0);
    expect(oscs()).toBe(1);
    // Single-note reference: overlap must not add a second voice's energy.
    const ref = setup();
    ref.inst.noteOn(48, 90, 0);
    ref.inst.noteOff(48, 0.5);
    const r = (await ref.off.startRendering()).getChannelData(0);
    expect(peakOf(d)).toBeLessThan(peakOf(r) * 1.1);
    // Slid note keeps sounding through the old note's noteOff, then ends at the new one's.
    expect(peakOf(d, Math.round(0.32 * SR), Math.round(0.45 * SR))).toBeGreaterThan(1e-3);
    expect(peakOf(d, Math.round(0.7 * SR))).toBeLessThan(1e-3);
  });

  it('non-overlapping notes retrigger the envelope', async () => {
    const { off, inst } = setup();
    inst.noteOn(48, 90, 0);
    inst.noteOff(48, 0.2);
    inst.noteOn(55, 90, 0.4);
    inst.noteOff(55, 0.6);
    const d = (await off.startRendering()).getChannelData(0);
    expect(peakOf(d, Math.round(0.3 * SR), Math.round(0.38 * SR))).toBeLessThan(1e-3);
    expect(peakOf(d, Math.round(0.42 * SR), Math.round(0.55 * SR))).toBeGreaterThan(1e-3);
  });
});
