import { describe, it, expect, vi } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import { createPluginRegistry } from '../src/engine/plugins';
import { runPluginContract } from './helpers/plugin-contract';
import type { EffectPlugin, InstrumentPlugin } from '../src/types';

const ctx = () => new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext;

const loadSpy = vi.fn(async () => {});
const goodSynth: InstrumentPlugin = {
  kind: 'instrument', id: 'good', name: 'Good', params: [{ id: 'gain', label: 'Gain', min: 0, max: 1, default: 0.5 }],
  load: loadSpy,
  create(c) {
    const osc = c.createOscillator();
    const g = c.createGain();
    g.gain.value = 0;
    osc.connect(g);
    osc.start(0);
    let amp = 0.5;
    return {
      output: g,
      noteOn: (_n, _v, t) => g.gain.setValueAtTime(amp, t),
      noteOff: (_n, t) => g.gain.setValueAtTime(0, t),
      setParam: (id, v) => { if (id === 'gain') amp = v; },
      allNotesOff: () => g.gain.cancelScheduledValues(0),
      dispose: () => { osc.stop(); g.disconnect(); },
    };
  },
};
const goodEffect: EffectPlugin = {
  kind: 'effect', id: 'fx', name: 'Fx', params: [{ id: 'amt', label: 'Amt', min: 0, max: 1, default: 1 }],
  create(c) {
    const g = c.createGain();
    return { input: g, output: g, setParam: (_i, v, t) => g.gain.setValueAtTime(v, t), dispose: () => g.disconnect() };
  },
};
const badLoad: InstrumentPlugin = { ...goodSynth, id: 'badload', name: 'BadLoad', load: async () => { throw new Error('no assets'); } };
const badCreate: EffectPlugin = { ...goodEffect, id: 'badcreate', name: 'BadCreate', create() { throw new Error('boom'); } };

describe('plugin registry', () => {
  it('lists good plugins and records throwing ones as failed', async () => {
    const reg = createPluginRegistry([goodSynth, badLoad, goodEffect, badCreate]);
    await reg.load(ctx());
    expect(reg.list().map((p) => p.id)).toEqual(['good', 'fx']);
    expect(reg.getInstrument('good')).toBe(goodSynth);
    expect(reg.getEffect('fx')).toBe(goodEffect);
    expect(reg.getInstrument('badload')).toBeUndefined();
    expect(reg.getEffect('badcreate')).toBeUndefined();
    expect(reg.getInstrument('fx')).toBeUndefined();
    expect(reg.failures()).toEqual([
      { id: 'badload', name: 'BadLoad', phase: 'load', error: 'no assets' },
      { id: 'badcreate', name: 'BadCreate', phase: 'create', error: 'boom' },
    ]);
    expect(loadSpy).toHaveBeenCalled();
  });

  it('discovers from plugins/*/index.ts by default (empty dir is fine)', async () => {
    const reg = createPluginRegistry();
    await reg.load(ctx());
    expect(Array.isArray(reg.list())).toBe(true);
  });

  it('passes the contract helper for good plugins', async () => {
    await runPluginContract(goodSynth);
    await runPluginContract(goodEffect);
  });

  it('contract helper rejects a silent instrument', async () => {
    const silent: InstrumentPlugin = { ...goodSynth, create: (c) => ({ ...goodSynth.create(c), output: c.createGain() }) };
    await expect(runPluginContract(silent)).rejects.toThrow(/silent/);
  });
});
