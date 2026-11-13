import type { EffectInstance, EffectPlugin, Param } from '../../src/types';

const PARAMS: Param[] = [
  { id: 'time', label: 'Time', min: 0.01, max: 1, default: 0.25 },
  { id: 'feedback', label: 'Feedback', min: 0, max: 0.95, default: 0.4 },
  { id: 'mix', label: 'Mix', min: 0, max: 1, default: 0.5 },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const delay: EffectPlugin = {
  kind: 'effect',
  id: 'delay',
  name: 'Delay',
  params: PARAMS,
  create(ctx: BaseAudioContext): EffectInstance {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const dly = ctx.createDelay(1);
    const fb = ctx.createGain();
    const d = (id: string) => PARAMS.find((p) => p.id === id)!.default;
    dly.delayTime.value = d('time');
    fb.gain.value = d('feedback');
    dry.gain.value = 1 - d('mix');
    wet.gain.value = d('mix');
    input.connect(dry);
    dry.connect(output);
    input.connect(dly);
    dly.connect(fb);
    fb.connect(dly);
    dly.connect(wet);
    wet.connect(output);
    return {
      input,
      output,
      setParam(id, value, time) {
        const p = PARAMS.find((x) => x.id === id);
        if (!p) return;
        const v = clamp(value, p.min, p.max);
        if (id === 'time') dly.delayTime.setValueAtTime(v, time);
        else if (id === 'feedback') fb.gain.setValueAtTime(v, time);
        else {
          dry.gain.setValueAtTime(1 - v, time);
          wet.gain.setValueAtTime(v, time);
        }
      },
      dispose() {
        for (const n of [input, output, dry, wet, dly, fb]) {
          try { n.disconnect(); } catch { /* already disconnected */ }
        }
      },
    };
  },
};

export default delay;
