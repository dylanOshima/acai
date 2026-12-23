import { expect } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import type { EffectInstance, InstrumentInstance, Plugin } from '../../src/types';

export type ContractOptions = {
  /** Instrument note to play (default 60). */
  note?: number;
  /** Seconds rendered (default 0.5). */
  seconds?: number;
  /** Sample rate (default 44100). */
  sampleRate?: number;
  /** Minimum peak amplitude counted as non-silent (default 1e-4). */
  threshold?: number;
  /** Override context creation (called once per context the check needs). */
  makeContext?: (length: number, sampleRate: number) => OfflineAudioContext;
};

/**
 * Reusable plugin contract check. Pass the plugin object exactly as the registry would see it
 * (for plugins built by a factory with injected options, call the factory yourself and pass the result).
 * Awaits plugin.load(ctx) on each context it uses, so async loaders are covered.
 *
 * Checks: (1) setParam for every declared param at default, min and max does not throw;
 * (2) an instrument given noteOn/noteOff, or an effect fed a sawtooth oscillator, renders finite,
 * non-silent output on an OfflineAudioContext; (3) allNotesOff (instruments) and dispose do not throw.
 * Uses vitest `expect`; call inside a test: `await runPluginContract(myPlugin)`.
 */
export async function runPluginContract(plugin: Plugin, opts: ContractOptions = {}): Promise<void> {
  const seconds = opts.seconds ?? 0.5;
  const sampleRate = opts.sampleRate ?? 44100;
  const threshold = opts.threshold ?? 1e-4;
  const mk = opts.makeContext ?? ((len: number, sr: number) => new OfflineAudioContext(2, len, sr));
  const length = Math.round(seconds * sampleRate);

  // 1. Parameters, on a throwaway context.
  {
    const ctx = mk(length, sampleRate) as unknown as BaseAudioContext;
    await plugin.load?.(ctx);
    const inst = plugin.create(ctx);
    for (const p of plugin.params) {
      for (const v of [p.default, p.min, p.max]) {
        expect(() => inst.setParam(p.id, v, 0), `setParam(${p.id}, ${v})`).not.toThrow();
      }
    }
    expect(() => inst.dispose()).not.toThrow();
  }

  // 2. Audio, on a fresh context with default params.
  const off = mk(length, sampleRate);
  const ctx = off as unknown as BaseAudioContext;
  await plugin.load?.(ctx);
  const inst = plugin.create(ctx);
  inst.output.connect(ctx.destination);
  if (plugin.kind === 'instrument') {
    const i = inst as InstrumentInstance;
    i.noteOn(opts.note ?? 60, 100, 0);
    i.noteOff(opts.note ?? 60, seconds * 0.6);
  } else {
    const e = inst as EffectInstance;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.connect(e.input);
    osc.start(0);
  }
  const buf = await off.startRendering();
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    for (const s of buf.getChannelData(c)) {
      if (!Number.isFinite(s)) expect.fail('output contains NaN/Infinity');
      peak = Math.max(peak, Math.abs(s));
    }
  }
  expect(peak, 'rendered output is silent').toBeGreaterThan(threshold);

  // 3. Teardown.
  if (plugin.kind === 'instrument') {
    expect(() => (inst as InstrumentInstance).allNotesOff()).not.toThrow();
  }
  expect(() => inst.dispose()).not.toThrow();
}
