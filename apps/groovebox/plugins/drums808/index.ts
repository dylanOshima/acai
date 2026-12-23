import type { InstrumentInstance, InstrumentPlugin, Param } from '../../src/types';

// Synthesised 808-style drum kit. Notes (GM-ish): 36 kick, 38 snare, 39 clap, 42 closed hat,
// 46 open hat, 41/43/45/47/48/50 toms (low to high). Drums are one-shots, so noteOff is a no-op.
const PARAMS: Param[] = [
  { id: 'kickDecay', label: 'Kick Decay', min: 0.1, max: 1.2, default: 0.45 },
  { id: 'kickTune', label: 'Kick Tune', min: 35, max: 90, default: 50 },
  { id: 'snareTone', label: 'Snare Tone', min: 0, max: 1, default: 0.5 },
  { id: 'hatDecay', label: 'Hat Decay', min: 0.02, max: 0.5, default: 0.06 },
  { id: 'tomTune', label: 'Tom Tune', min: 0.5, max: 2, default: 1 },
  { id: 'level', label: 'Level', min: 0, max: 1, default: 0.8 },
];

const TOMS: Record<number, number> = { 41: 90, 43: 110, 45: 135, 47: 160, 48: 190, 50: 220 };
const KICK = 36, SNARE = 38, CLAP = 39, HAT_CLOSED = 42, HAT_OPEN = 46;
const HAT_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Outside 36–50 the kit repeats every octave by pitch class (GM layout of the 36–47 octave), so
// any key plays a drum: C kick, C♯/D♯ clap, D/E snare, F♯/G♯ closed hat, A♯ open hat, F/G/A/B toms.
const FOLD = [KICK, CLAP, SNARE, CLAP, SNARE, 41, HAT_CLOSED, 43, HAT_CLOSED, 45, HAT_OPEN, 47];
const kitNote = (n: number): number =>
  n >= KICK && n <= 50 ? n : FOLD[((Math.round(n) % 12) + 12) % 12];

const drums808: InstrumentPlugin = {
  kind: 'instrument',
  id: 'drums808',
  name: 'Drums 808',
  params: PARAMS,
  create(ctx: BaseAudioContext): InstrumentInstance {
    const p: Record<string, number> = {};
    for (const d of PARAMS) p[d.id] = d.default;
    const master = ctx.createGain();
    master.gain.value = p.level;

    // Deterministic noise buffer (1s) shared by all noise-based voices.
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    {
      const data = noiseBuf.getChannelData(0);
      let s = 12345;
      for (let i = 0; i < data.length; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        data[i] = (s / 0xffffffff) * 2 - 1;
      }
    }

    type Active = { src: AudioScheduledSourceNode[]; nodes: AudioNode[] };
    let active: Active[] = [];

    function dispose(a: Active) {
      active = active.filter((x) => x !== a);
      for (const n of a.nodes) {
        try { n.disconnect(); } catch { /* already disconnected */ }
      }
    }
    function track(src: AudioScheduledSourceNode[], nodes: AudioNode[], endTime: number) {
      const a: Active = { src, nodes };
      active.push(a);
      src[0].onended = () => dispose(a);
      for (const s of src) s.stop(endTime);
    }

    function env(peak: number, time: number, decay: number): GainNode {
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.001, peak), time);
      g.gain.exponentialRampToValueAtTime(0.001, time + decay);
      g.connect(master);
      return g;
    }

    function noise(time: number): AudioBufferSourceNode {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf;
      n.loop = true;
      n.start(time);
      return n;
    }

    function sine(freq: number, endFreq: number, sweep: number, peak: number, time: number, decay: number) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(freq, time);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), time + sweep);
      const g = env(peak, time, decay);
      o.connect(g);
      o.start(time);
      return { o, g };
    }

    const kick = (v: number, t: number) => {
      const d = p.kickDecay;
      const { o, g } = sine(p.kickTune * 3.5, p.kickTune, 0.06, v, t, d);
      track([o], [o, g], t + d + 0.05);
    };

    const tom = (note: number, v: number, t: number) => {
      const f = TOMS[note] * p.tomTune;
      const { o, g } = sine(f * 1.5, f, 0.08, v * 0.9, t, 0.35);
      track([o], [o, g], t + 0.4);
    };

    const snare = (v: number, t: number) => {
      const tone = p.snareTone;
      const body = sine(220, 160, 0.05, v * tone, t, 0.15);
      const n = noise(t);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1500;
      const g = env(v * (1 - tone * 0.5), t, 0.2);
      n.connect(hp);
      hp.connect(g);
      track([body.o, n], [body.o, body.g, n, hp, g], t + 0.25);
    };

    const clap = (v: number, t: number) => {
      const n = noise(t);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1200;
      bp.Q.value = 1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      for (let i = 0; i < 3; i++) {
        g.gain.setValueAtTime(v, t + i * 0.012);
        g.gain.exponentialRampToValueAtTime(0.05, t + i * 0.012 + 0.01);
      }
      g.gain.setValueAtTime(v, t + 0.036);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      n.connect(bp);
      bp.connect(g);
      g.connect(master);
      track([n], [n, bp, g], t + 0.25);
    };

    const hat = (v: number, t: number, decay: number) => {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      const g = env(v * 0.5, t, decay);
      hp.connect(g);
      const oscs = HAT_RATIOS.map((r) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = 80 * r;
        o.connect(hp);
        o.start(t);
        return o;
      });
      track(oscs, [...oscs, hp, g], t + decay + 0.05);
    };

    return {
      output: master,
      noteOn(raw, vel, time) {
        const note = kitNote(raw);
        const v = clamp(vel, 0, 127) / 127;
        if (note === KICK) kick(v, time);
        else if (note === SNARE) snare(v, time);
        else if (note === CLAP) clap(v, time);
        else if (note === HAT_CLOSED) hat(v, time, p.hatDecay);
        else if (note === HAT_OPEN) hat(v, time, Math.max(0.3, p.hatDecay * 6));
        else if (note in TOMS) tom(note, v, time);
      },
      noteOff() { /* one-shot voices */ },
      setParam(id, value, time) {
        const d = PARAMS.find((x) => x.id === id);
        if (!d) return;
        p[id] = clamp(value, d.min, d.max);
        if (id === 'level') master.gain.setValueAtTime(p.level, time);
      },
      allNotesOff() {
        for (const a of [...active]) {
          for (const s of a.src) {
            try { s.stop(); } catch { /* not started or already stopped */ }
          }
          dispose(a);
        }
      },
      dispose() {
        this.allNotesOff();
        master.disconnect();
      },
    };
  },
};

export default drums808;
