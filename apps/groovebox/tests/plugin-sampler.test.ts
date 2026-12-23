import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import sampler, { createSampler, nearestSample, type SampleFetcher } from '../plugins/sampler';
import type { InstrumentInstance } from '../src/types';
import { runPluginContract } from './helpers/plugin-contract';

const SAMPLES = new URL('../plugins/sampler/samples/', import.meta.url);

// Supplies the shipped WAV bytes straight from disk, bypassing the network.
const diskFetcher: SampleFetcher = async (file) => {
  const b = await readFile(new URL(file, SAMPLES));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const SR = 44100;

async function render(note: number, set?: (i: InstrumentInstance) => void): Promise<Float32Array> {
  const plugin = createSampler(diskFetcher, [{ file: 'pluck-c3.wav', note: 48 }]);
  const off = new OfflineAudioContext(1, SR / 2, SR);
  const ctx = off as unknown as BaseAudioContext;
  await plugin.load!(ctx);
  const inst = plugin.create(ctx);
  inst.output.connect(ctx.destination);
  set?.(inst);
  inst.noteOn(note, 100, 0);
  inst.noteOff(note, 0.3);
  return (await off.startRendering()).getChannelData(0).slice();
}

function crossings(a: Float32Array, from: number, to: number): number {
  let n = 0;
  for (let i = from + 1; i < to; i++) if (a[i - 1] < 0 && a[i] >= 0) n++;
  return n;
}

const peak = (a: Float32Array) => a.reduce((m, s) => Math.max(m, Math.abs(s)), 0);

describe('sampler plugin', () => {
  it('passes the plugin contract with injected sample bytes', async () => {
    await runPluginContract(createSampler(diskFetcher));
  });

  it('default export is an instrument plugin with attack, release and level params', () => {
    expect(sampler.kind).toBe('instrument');
    expect(sampler.id).toBe('sampler');
    expect(sampler.params.map((p) => p.id)).toEqual(['attack', 'release', 'level']);
    expect(typeof sampler.load).toBe('function');
  });

  it('fetches every file listed in the manifest', async () => {
    const raw = await readFile(new URL('manifest.json', SAMPLES), 'utf8');
    const listed = (JSON.parse(raw) as { samples: { file: string }[] }).samples.map((s) => s.file);
    expect(listed.length).toBe(2);
    const seen: string[] = [];
    const plugin = createSampler((file) => {
      seen.push(file);
      return diskFetcher(file);
    });
    await plugin.load!(new OfflineAudioContext(1, 128, SR) as unknown as BaseAudioContext);
    expect(seen.sort()).toEqual(listed.sort());
  });

  it('picks the nearest sample for a note', () => {
    const s = [{ note: 48 }, { note: 72 }];
    expect(nearestSample(s, 36)).toBe(s[0]);
    expect(nearestSample(s, 59)).toBe(s[0]);
    expect(nearestSample(s, 61)).toBe(s[1]);
    expect(nearestSample(s, 100)).toBe(s[1]);
  });

  it('pitches the sample: an octave up doubles the frequency', async () => {
    const lo = crossings(await render(48), 0, 8000);
    const hi = crossings(await render(60), 0, 8000);
    expect(lo).toBeGreaterThan(10);
    expect(hi / lo).toBeGreaterThan(1.9);
    expect(hi / lo).toBeLessThan(2.1);
  });

  it('level scales the output and a long attack softens the start', async () => {
    const full = await render(48, (i) => i.setParam('level', 1, 0));
    const half = await render(48, (i) => i.setParam('level', 0.5, 0));
    expect(peak(half) / peak(full)).toBeCloseTo(0.5, 1);
    const slow = await render(48, (i) => {
      i.setParam('level', 1, 0);
      i.setParam('attack', 1, 0);
    });
    expect(peak(slow.subarray(0, 2000))).toBeLessThan(peak(full.subarray(0, 2000)) * 0.2);
  });

  it('release fades the note out after noteOff', async () => {
    const short = await render(48, (i) => i.setParam('release', 0.01, 0));
    const long = await render(48, (i) => i.setParam('release', 3, 0));
    const tail = (a: Float32Array) => peak(a.subarray(Math.round(0.4 * SR)));
    expect(tail(short)).toBeLessThan(tail(long) * 0.1);
  });

  it('load rejects when a sample cannot be fetched, and create throws without samples', async () => {
    const plugin = createSampler(async () => {
      throw new Error('offline');
    });
    const ctx = new OfflineAudioContext(1, 128, SR) as unknown as BaseAudioContext;
    await expect(plugin.load!(ctx)).rejects.toThrow();
    expect(() => plugin.create(ctx)).toThrow();
  });

  it('is polyphonic and survives allNotesOff', async () => {
    const plugin = createSampler(diskFetcher);
    const ctx = new OfflineAudioContext(1, 22050, SR) as unknown as BaseAudioContext;
    await plugin.load!(ctx);
    const inst = plugin.create(ctx);
    inst.output.connect(ctx.destination);
    for (const n of [60, 64, 67]) inst.noteOn(n, 100, 0);
    expect(() => inst.allNotesOff()).not.toThrow();
    inst.dispose();
  });
});
