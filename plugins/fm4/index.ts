import type { InstrumentInstance, InstrumentPlugin, Param } from '../../src/types';

// 4-operator FM synth. Operators are numbered 1..4 (0-based in code). Each algorithm lists which
// operators modulate which, and which operators are carriers (heard).
type Algo = { mods: [number, number][]; carriers: number[] };
const ALGOS: Algo[] = [
  { mods: [[3, 2], [2, 1], [1, 0]], carriers: [0] }, // serial 4>3>2>1
  { mods: [[3, 2], [1, 0]], carriers: [0, 2] }, // two stacks
  { mods: [[3, 0], [3, 1], [3, 2]], carriers: [0, 1, 2] }, // 4 modulates 1,2,3
  { mods: [], carriers: [0, 1, 2, 3] }, // additive
];

const PARAMS: Param[] = [
  { id: 'algorithm', label: 'Algorithm', min: 0, max: 3, default: 0 },
  { id: 'ratio1', label: 'Ratio 1', min: 0.25, max: 8, default: 1 },
  { id: 'ratio2', label: 'Ratio 2', min: 0.25, max: 8, default: 2 },
  { id: 'ratio3', label: 'Ratio 3', min: 0.25, max: 8, default: 1 },
  { id: 'ratio4', label: 'Ratio 4', min: 0.25, max: 8, default: 3 },
  { id: 'index', label: 'Mod Index', min: 0, max: 10, default: 2 },
  { id: 'attack', label: 'Attack', min: 0.001, max: 2, default: 0.01 },
  { id: 'release', label: 'Release', min: 0.01, max: 3, default: 0.3 },
  { id: 'feedback', label: 'Feedback', min: 0, max: 1, default: 0 },
  { id: 'level', label: 'Level', min: 0, max: 1, default: 0.6 },
];

const MAX_VOICES = 8;

type Voice = {
  note: number;
  oscs: OscillatorNode[];
  modGains: GainNode[]; // per operator: output scaled into the frequency of its targets
  env: GainNode;
  fb: GainNode;
  nodes: AudioNode[];
  released: boolean;
};

const freqOf = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const fm4: InstrumentPlugin = {
  kind: 'instrument',
  id: 'fm4',
  name: 'FM4',
  params: PARAMS,
  create(ctx: BaseAudioContext): InstrumentInstance {
    const p: Record<string, number> = {};
    for (const d of PARAMS) p[d.id] = d.default;
    const master = ctx.createGain();
    master.gain.value = p.level;
    let voices: Voice[] = [];
    let bendCents = 0; // pitch wheel, +-200 cents
    let modAmt = 0; // mod wheel scales the FM index by up to 3x

    const algo = () => ALGOS[clamp(Math.round(p.algorithm), 0, ALGOS.length - 1)];
    // Peak frequency deviation (Hz) of operator i's output for a voice at frequency f.
    const depth = (i: number, f: number) => p.index * (1 + 2 * modAmt) * f * p[`ratio${i + 1}`];

    function applyOpParams(v: Voice, time: number) {
      const f = freqOf(v.note);
      for (let i = 0; i < 4; i++) {
        v.oscs[i].frequency.setValueAtTime(f * p[`ratio${i + 1}`], time);
        v.modGains[i].gain.setValueAtTime(depth(i, f), time);
      }
      v.fb.gain.setValueAtTime(depth(3, f) * p.feedback, time);
    }

    function makeVoice(note: number, vel: number, time: number): Voice {
      const a = algo();
      const nodes: AudioNode[] = [];
      const oscs: OscillatorNode[] = [];
      const modGains: GainNode[] = [];
      for (let i = 0; i < 4; i++) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        const g = ctx.createGain();
        o.connect(g);
        oscs.push(o);
        modGains.push(g);
        nodes.push(o, g);
      }
      const env = ctx.createGain();
      const peak = clamp(vel, 0, 127) / 127 / Math.max(1, a.carriers.length);
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(peak, time + Math.max(0.001, p.attack));
      env.connect(master);
      nodes.push(env);
      for (const [from, to] of a.mods) modGains[from].connect(oscs[to].frequency);
      // Carriers are heard at unit scale through a separate tap; modGains stay internal.
      for (const c of a.carriers) {
        const tap = ctx.createGain();
        oscs[c].connect(tap);
        tap.connect(env);
        nodes.push(tap);
      }
      // Feedback: operator 4 into its own frequency through a delay (cycles need one).
      const fb = ctx.createGain();
      const dly = ctx.createDelay(1);
      dly.delayTime.value = 128 / ctx.sampleRate;
      oscs[3].connect(fb);
      fb.connect(dly);
      dly.connect(oscs[3].frequency);
      nodes.push(fb, dly);
      const v: Voice = { note, oscs, modGains, env, fb, nodes, released: false };
      applyOpParams(v, time);
      for (const o of oscs) {
        o.detune.setValueAtTime(bendCents, time);
        o.start(time);
      }
      return v;
    }

    function destroy(v: Voice) {
      voices = voices.filter((x) => x !== v);
      for (const n of v.nodes) {
        try { n.disconnect(); } catch { /* already disconnected */ }
      }
    }

    function release(v: Voice, time: number) {
      if (v.released) return;
      v.released = true;
      const r = Math.max(0.005, p.release);
      v.env.gain.cancelScheduledValues(time);
      v.env.gain.setTargetAtTime(0, time, r / 4);
      const stopAt = time + r * 2;
      for (const o of v.oscs) o.stop(stopAt);
      v.oscs[0].onended = () => destroy(v);
    }

    function kill(v: Voice) {
      for (const o of v.oscs) {
        try { o.stop(); } catch { /* not started or already stopped */ }
      }
      destroy(v);
    }

    return {
      output: master,
      noteOn(note, vel, time) {
        const same = voices.find((x) => x.note === note && !x.released);
        if (same) release(same, time);
        const active = voices.filter((x) => !x.released);
        if (active.length >= MAX_VOICES) release(active[0], time);
        voices.push(makeVoice(note, vel, time));
      },
      noteOff(note, time) {
        const v = voices.find((x) => x.note === note && !x.released);
        if (v) release(v, time);
      },
      setParam(id, value, time) {
        const d = PARAMS.find((x) => x.id === id);
        if (!d) return;
        p[id] = clamp(value, d.min, d.max);
        if (id === 'level') master.gain.setValueAtTime(p.level, time);
        else if (id === 'index' || id === 'feedback' || id.startsWith('ratio')) {
          for (const v of voices) applyOpParams(v, time);
        }
        // algorithm, attack and release apply to notes started afterwards.
      },
      allNotesOff() {
        for (const v of [...voices]) kill(v);
      },
      pitchBend(value, time) {
        bendCents = clamp(value, -1, 1) * 200;
        for (const v of voices) for (const o of v.oscs) o.detune.setValueAtTime(bendCents, time);
      },
      mod(value, time) {
        modAmt = clamp(value, 0, 1);
        for (const v of voices) applyOpParams(v, time);
      },
      dispose() {
        for (const v of [...voices]) kill(v);
        master.disconnect();
      },
    };
  },
};

export default fm4;
