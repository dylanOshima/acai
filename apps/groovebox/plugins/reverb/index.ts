import type { EffectInstance, EffectPlugin, Param } from '../../src/types';

const PARAMS: Param[] = [
  { id: 'size', label: 'Size', min: 0.1, max: 4, default: 1.5 }, // decay length in seconds
  { id: 'mix', label: 'Mix', min: 0, max: 1, default: 0.3 },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Exponentially decaying noise, generated into a buffer of the given context.
function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.round(seconds * ctx.sampleRate));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}

const reverb: EffectPlugin = {
  kind: 'effect',
  id: 'reverb',
  name: 'Reverb',
  params: PARAMS,
  create(ctx: BaseAudioContext): EffectInstance {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.normalize = true;
    conv.buffer = makeImpulse(ctx, PARAMS[0].default);
    dry.gain.value = 1 - PARAMS[1].default;
    wet.gain.value = PARAMS[1].default;
    input.connect(dry);
    dry.connect(output);
    input.connect(conv);
    conv.connect(wet);
    wet.connect(output);
    return {
      input,
      output,
      setParam(id, value, time) {
        const p = PARAMS.find((x) => x.id === id);
        if (!p) return;
        const v = clamp(value, p.min, p.max);
        if (id === 'size') conv.buffer = makeImpulse(ctx, v);
        else {
          dry.gain.setValueAtTime(1 - v, time);
          wet.gain.setValueAtTime(v, time);
        }
      },
      dispose() {
        for (const n of [input, output, dry, wet, conv]) {
          try { n.disconnect(); } catch { /* already disconnected */ }
        }
      },
    };
  },
};

export default reverb;
