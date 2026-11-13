import { describe as suite, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import lab, { describe, type LabInstance } from '../plugins/lab';
import { runPluginContract } from './helpers/plugin-contract';

const SR = 44100;

const SPEC_IDS = [
  'wave', 'follow', 'freq', 'amp', 'phase', 'harmonics', 'rolloff',
  'attack', 'decay', 'sustain', 'release', 'cutoff', 'reso', 'ftype',
  'lfoRate', 'lfoDepth', 'lfoTarget',
];

async function render(
  params: Record<string, number>,
  play: (inst: LabInstance) => void,
  seconds = 1,
): Promise<Float32Array> {
  const off = new OfflineAudioContext(1, Math.round(SR * seconds), SR);
  const inst = lab.create(off as unknown as BaseAudioContext);
  inst.output.connect(off.destination);
  for (const [id, v] of Object.entries(params)) inst.setParam(id, v, 0);
  play(inst);
  return (await off.startRendering()).getChannelData(0).slice();
}

/** Amplitude of the sinusoid at `freq` in samples [from, to) via a single DFT bin. */
function amplitudeAt(x: Float32Array, freq: number, from: number, to: number): number {
  let re = 0;
  let im = 0;
  for (let i = from; i < to; i++) {
    const w = (2 * Math.PI * freq * i) / SR;
    re += x[i] * Math.cos(w);
    im -= x[i] * Math.sin(w);
  }
  return (2 * Math.hypot(re, im)) / (to - from);
}

const peakOf = (x: Float32Array) => x.reduce((m, s) => Math.max(m, Math.abs(s)), 0);

suite('lab plugin', () => {
  it('passes the plugin contract', async () => {
    await runPluginContract(lab);
  });

  it('declares exactly the spec params', () => {
    expect(lab.params.map((p) => p.id).sort()).toEqual([...SPEC_IDS].sort());
    expect(lab.id).toBe('lab');
  });

  it('caps output at -6 dBFS at amp 1, even with many voices', async () => {
    for (const wave of [0, 2, 3, 4]) {
      const x = await render({ amp: 1, wave, reso: 20, cutoff: 800 }, (inst) => {
        for (const n of [48, 52, 55, 60, 64, 67, 72, 76]) inst.noteOn(n, 127, 0);
      }, 0.5);
      expect(peakOf(x), `wave ${wave}`).toBeLessThanOrEqual(0.5 + 1e-6);
      expect(peakOf(x)).toBeGreaterThan(0.05);
    }
  });

  it('describe() partials match an FFT of the rendered drone at harmonics=4', async () => {
    const params = { wave: 0, follow: 0, freq: 250, amp: 1, harmonics: 4, rolloff: 1, attack: 0.001, decay: 0.001, sustain: 1 };
    const x = await render(params, (inst) => inst.hold(true, 0), 1);
    const d = describe(params, { sampleRate: SR });
    expect(d.partials.length).toBe(4);
    expect(d.envelope.sustain).toBe(1);
    for (const p of d.partials) {
      const measured = amplitudeAt(x, p.freq, Math.round(SR * 0.1), SR);
      expect(Math.abs(measured - p.amp) / p.amp, `partial ${p.freq} Hz: ${measured} vs ${p.amp}`).toBeLessThan(0.1);
    }
    // 1/n rolloff: second partial is half the first.
    expect(d.partials[1].amp / d.partials[0].amp).toBeCloseTo(0.5, 4);
  });

  it('phase pi/2 vs 0 changes the first rendered samples', async () => {
    const base = { wave: 0, follow: 0, freq: 220, amp: 1, attack: 0.001, sustain: 1 };
    const a = await render({ ...base, phase: 0 }, (inst) => inst.hold(true, 0), 0.05);
    const b = await render({ ...base, phase: Math.PI / 2 }, (inst) => inst.hold(true, 0), 0.05);
    let diff = 0;
    for (let i = 0; i < 200; i++) diff += Math.abs(a[i] - b[i]);
    expect(diff).toBeGreaterThan(1);
  });

  it('fixed mode plays one tone at freq for any key; hold(false) releases', async () => {
    const x = await render({ follow: 0, freq: 300, sustain: 1, release: 0.05 }, (inst) => {
      inst.noteOn(60, 127, 0);
      inst.noteOn(72, 127, 0);
      inst.noteOff(60, 0.4);
      inst.noteOff(72, 0.4);
    }, 0.8);
    expect(amplitudeAt(x, 300, 4410, 13230)).toBeGreaterThan(0.05);
    expect(amplitudeAt(x, 261.6256, 4410, 13230)).toBeLessThan(0.01);
    expect(peakOf(x.subarray(Math.round(SR * 0.6)))).toBeLessThan(1e-3);
  });

  it('switching a sounding drone between a tone and noise switches the sound', async () => {
    const base = { follow: 0, freq: 220, amp: 1, attack: 0.001, sustain: 1, release: 0.01 };
    const toNoise = await render({ ...base, wave: 1 }, (inst) => {
      inst.hold(true, 0);
      inst.setParam('wave', 4, 0.2);
    }, 0.6);
    const from = Math.round(SR * 0.3), to = Math.round(SR * 0.6);
    expect(amplitudeAt(toNoise, 220, 0, Math.round(SR * 0.2))).toBeGreaterThan(0.1);
    expect(amplitudeAt(toNoise, 220, from, to)).toBeLessThan(0.02);
    expect(peakOf(toNoise.subarray(from, to))).toBeGreaterThan(0.05);

    const toTone = await render({ ...base, wave: 4 }, (inst) => {
      inst.hold(true, 0);
      inst.setParam('wave', 3, 0.2);
    }, 0.6);
    expect(amplitudeAt(toTone, 220, from, to)).toBeGreaterThan(0.1);
  });

  it('release starts from the current level (no jump)', async () => {
    const x = await render({ wave: 0, follow: 0, freq: 200, attack: 0.5, sustain: 1, release: 0.2 }, (inst) => {
      inst.hold(true, 0);
      inst.hold(false, 0.1);
    }, 0.4);
    const before = peakOf(x.subarray(Math.round(SR * 0.08), Math.round(SR * 0.1)));
    const after = peakOf(x.subarray(Math.round(SR * 0.1), Math.round(SR * 0.12)));
    expect(after).toBeLessThanOrEqual(before * 1.1);
    expect(after).toBeGreaterThan(before * 0.5);
  });

  it('describe() returns no partials for noise and filters partials with a lowpass', () => {
    expect(describe({ wave: 4 }).partials).toEqual([]);
    const open = describe({ wave: 3, follow: 0, freq: 100 }, { sampleRate: SR });
    const closed = describe({ wave: 3, follow: 0, freq: 100, cutoff: 300 }, { sampleRate: SR });
    expect(closed.partials[9].amp).toBeLessThan(open.partials[9].amp * 0.2);
    expect(describe({ attack: 0.2, decay: 0.3, sustain: 0.4, release: 0.5 }).envelope)
      .toEqual({ attack: 0.2, decay: 0.3, sustain: 0.4, release: 0.5 });
  });

  it('keys mode is polyphonic and survives allNotesOff', () => {
    const off = new OfflineAudioContext(1, 22050, SR);
    const inst = lab.create(off as unknown as BaseAudioContext);
    inst.output.connect(off.destination);
    for (let n = 50; n < 62; n++) inst.noteOn(n, 100, 0);
    expect(() => inst.allNotesOff()).not.toThrow();
    inst.dispose();
  });
});
