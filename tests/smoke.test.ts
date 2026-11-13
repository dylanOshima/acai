import { describe, it, expect } from 'vitest';

describe('smoke', () => {
  it('constructs an OfflineAudioContext and renders', async () => {
    const ctx = new OfflineAudioContext(2, 4410, 44100);
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start(0);
    const buf = await ctx.startRendering();
    expect(buf.length).toBe(4410);
    expect(buf.sampleRate).toBe(44100);
  });
});
