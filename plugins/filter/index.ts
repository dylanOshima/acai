import type { EffectInstance, EffectPlugin, Param } from '../../src/types';

const PARAMS: Param[] = [
  { id: 'cutoff', label: 'Cutoff', min: 40, max: 18000, default: 2000 },
  { id: 'resonance', label: 'Resonance', min: 0.1, max: 20, default: 1 },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const filter: EffectPlugin = {
  kind: 'effect',
  id: 'filter',
  name: 'Lowpass Filter',
  params: PARAMS,
  create(ctx: BaseAudioContext): EffectInstance {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = PARAMS[0].default;
    f.Q.value = PARAMS[1].default;
    return {
      input: f,
      output: f,
      setParam(id, value, time) {
        const p = PARAMS.find((x) => x.id === id);
        if (!p) return;
        const v = clamp(value, p.min, p.max);
        if (id === 'cutoff') f.frequency.setValueAtTime(v, time);
        else f.Q.setValueAtTime(v, time);
      },
      dispose() {
        try { f.disconnect(); } catch { /* already disconnected */ }
      },
    };
  },
};

export default filter;
