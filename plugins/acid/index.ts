import type { InstrumentInstance, InstrumentPlugin, Param } from '../../src/types';

// Monophonic 303-style bass: one oscillator -> resonant lowpass -> VCA. Notes that overlap in
// time (a new noteOn before the previous note's noteOff) glide without retriggering the envelope.
// Velocity >= ACCENT_VEL is accented: louder, with a deeper filter sweep.
const PARAMS: Param[] = [
  { id: 'waveform', label: 'Wave (saw/sq)', min: 0, max: 1, default: 0 },
  { id: 'cutoff', label: 'Cutoff', min: 60, max: 6000, default: 400 },
  { id: 'resonance', label: 'Resonance', min: 0, max: 30, default: 14 },
  { id: 'envMod', label: 'Env Mod', min: 0, max: 1, default: 0.6 },
  { id: 'decay', label: 'Decay', min: 0.05, max: 2, default: 0.3 },
  { id: 'accent', label: 'Accent', min: 0, max: 1, default: 0.7 },
  { id: 'slide', label: 'Slide Time', min: 0.01, max: 0.4, default: 0.08 },
  { id: 'level', label: 'Level', min: 0, max: 1, default: 0.6 },
];

const ACCENT_VEL = 100;
const MAX_SWEEP_HZ = 6000;

const freqOf = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const acid: InstrumentPlugin = {
  kind: 'instrument',
  id: 'acid',
  name: 'Acid',
  params: PARAMS,
  create(ctx: BaseAudioContext): InstrumentInstance {
    const p: Record<string, number> = {};
    for (const d of PARAMS) p[d.id] = d.default;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoff;
    filter.Q.value = p.resonance;
    const vca = ctx.createGain();
    vca.gain.value = 0;
    const master = ctx.createGain();
    master.gain.value = p.level;
    osc.connect(filter);
    filter.connect(vca);
    vca.connect(master);
    osc.start(0);

    // Gate state, derived only from the note times handed to us.
    let current: number | null = null; // note currently (or most recently scheduled to be) sounding
    let gateEnd: number | null = null; // time its noteOff is scheduled for, if any
    let lastAmp = 0;
    let lastFreq = 440;
    let disposed = false;

    return {
      output: master,
      noteOn(note, vel, time) {
        const f = freqOf(note);
        const accent = vel >= ACCENT_VEL;
        const sliding = current !== null && (gateEnd === null || gateEnd > time);
        if (sliding) {
          // Glide from the previous pitch; the envelope is not retriggered.
          osc.frequency.setValueAtTime(lastFreq, time);
          osc.frequency.exponentialRampToValueAtTime(f, time + Math.max(0.005, p.slide));
        } else {
          osc.frequency.setValueAtTime(f, time);
          const amt = p.envMod * (accent ? 1 + p.accent : 1);
          const peakHz = clamp(p.cutoff + amt * MAX_SWEEP_HZ * 0.5, 20, 18000);
          filter.frequency.setValueAtTime(peakHz, time);
          filter.frequency.exponentialRampToValueAtTime(p.cutoff, time + Math.max(0.02, p.decay));
          const amp = 0.5 + 0.5 * (clamp(vel, 0, 127) / 127) + (accent ? 0.5 * p.accent : 0);
          vca.gain.setValueAtTime(0, time);
          vca.gain.linearRampToValueAtTime(amp, time + 0.003);
          lastAmp = amp;
        }
        lastFreq = f;
        current = note;
        gateEnd = null;
      },
      noteOff(note, time) {
        // Only the sounding note can close the gate; a slid-over note's noteOff is ignored.
        if (note !== current || gateEnd !== null) return;
        gateEnd = time;
        // Hold then ramp: setTargetAtTime after a linear ramp diverges in node-web-audio-api.
        vca.gain.setValueAtTime(lastAmp, time);
        vca.gain.linearRampToValueAtTime(0, time + 0.02);
      },
      setParam(id, value, time) {
        const d = PARAMS.find((x) => x.id === id);
        if (!d) return;
        p[id] = clamp(value, d.min, d.max);
        if (id === 'level') master.gain.setValueAtTime(p.level, time);
        else if (id === 'resonance') filter.Q.setValueAtTime(p.resonance, time);
        else if (id === 'cutoff') filter.frequency.setValueAtTime(p.cutoff, time);
        else if (id === 'waveform') osc.type = p.waveform >= 0.5 ? 'square' : 'sawtooth';
        // envMod, decay, accent and slide apply to notes started afterwards.
      },
      allNotesOff() {
        current = null;
        gateEnd = null;
        vca.gain.cancelScheduledValues(0);
        vca.gain.value = 0;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        try { osc.stop(); } catch { /* already stopped */ }
        for (const n of [osc, filter, vca, master]) {
          try { n.disconnect(); } catch { /* already disconnected */ }
        }
      },
    };
  },
};

export default acid;
