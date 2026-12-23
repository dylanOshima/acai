import type { InstrumentInstance, InstrumentPlugin, Param } from '../../src/types';

// Sampler: plays the WAV files listed in samples/manifest.json. Each entry names a file and the MIDI
// note it was recorded at; a played note uses the nearest entry, repitched by playback rate.
// To add a sample, drop the WAV into samples/ and list it in the manifest.
export type SampleEntry = { file: string; note: number };
/** Returns the bytes of a sample, given its file name from the manifest. */
export type SampleFetcher = (file: string) => Promise<ArrayBuffer>;

// Both globs are resolved by Vite at build time, so the WAVs are emitted as assets with real URLs.
const manifests = import.meta.glob<{ samples: SampleEntry[] }>('./samples/manifest.json', {
  eager: true,
  import: 'default',
});
const urls = import.meta.glob<string>('./samples/*.wav', { eager: true, query: '?url', import: 'default' });

const MANIFEST: SampleEntry[] = Object.values(manifests)[0]?.samples ?? [];

const fetchSample: SampleFetcher = async (file) => {
  const url = urls[`./samples/${file}`];
  if (!url) throw new Error(`sampler: ${file} is listed in the manifest but missing from samples/`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`sampler: fetching ${file} failed (${res.status})`);
  return res.arrayBuffer();
};

const PARAMS: Param[] = [
  { id: 'attack', label: 'Attack', min: 0.001, max: 2, default: 0.001 },
  { id: 'release', label: 'Release', min: 0.01, max: 3, default: 0.2 },
  { id: 'level', label: 'Level', min: 0, max: 1, default: 0.8 },
];

const MAX_VOICES = 16;

type Loaded = { note: number; buffer: AudioBuffer };
type Voice = { note: number; src: AudioBufferSourceNode; env: GainNode; released: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The entry whose root note is closest to `note` (the lower one on a tie). */
export function nearestSample<T extends { note: number }>(samples: T[], note: number): T {
  let best = samples[0];
  for (const s of samples) {
    if (Math.abs(s.note - note) < Math.abs(best.note - note)) best = s;
  }
  return best;
}

/** Builds a sampler plugin. Tests inject `fetcher` (and optionally a manifest) to supply bytes. */
export function createSampler(fetcher: SampleFetcher = fetchSample, manifest: SampleEntry[] = MANIFEST): InstrumentPlugin {
  // Decoded buffers belong to the context that decoded them.
  const loaded = new WeakMap<BaseAudioContext, Loaded[]>();

  return {
    kind: 'instrument',
    id: 'sampler',
    name: 'Sampler',
    params: PARAMS,

    async load(ctx: BaseAudioContext): Promise<void> {
      if (loaded.has(ctx)) return;
      if (manifest.length === 0) throw new Error('sampler: manifest lists no samples');
      const samples = await Promise.all(
        manifest.map(async (entry) => ({
          note: entry.note,
          buffer: await ctx.decodeAudioData(await fetcher(entry.file)),
        })),
      );
      loaded.set(ctx, samples);
    },

    create(ctx: BaseAudioContext): InstrumentInstance {
      const samples = loaded.get(ctx);
      if (!samples) throw new Error('sampler: samples are not loaded for this context');
      const p: Record<string, number> = {};
      for (const d of PARAMS) p[d.id] = d.default;
      const master = ctx.createGain();
      master.gain.value = p.level;
      let voices: Voice[] = [];

      function destroy(v: Voice) {
        voices = voices.filter((x) => x !== v);
        try { v.src.disconnect(); } catch { /* already disconnected */ }
        try { v.env.disconnect(); } catch { /* already disconnected */ }
      }

      function makeVoice(note: number, vel: number, time: number): Voice {
        const s = nearestSample(samples!, note);
        const src = ctx.createBufferSource();
        src.buffer = s.buffer;
        src.playbackRate.value = Math.pow(2, (note - s.note) / 12);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, time);
        env.gain.linearRampToValueAtTime(clamp(vel, 0, 127) / 127, time + Math.max(0.001, p.attack));
        src.connect(env);
        env.connect(master);
        const v: Voice = { note, src, env, released: false };
        src.onended = () => destroy(v); // sample ran out, or stopped after release
        src.start(time);
        return v;
      }

      function release(v: Voice, time: number) {
        if (v.released) return;
        v.released = true;
        const r = Math.max(0.005, p.release);
        v.env.gain.cancelScheduledValues(time);
        v.env.gain.setTargetAtTime(0, time, r / 4);
        v.src.stop(time + r * 2);
      }

      function kill(v: Voice) {
        try { v.src.stop(); } catch { /* not started or already stopped */ }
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
          // attack and release apply to notes started (or released) afterwards.
        },
        allNotesOff() {
          for (const v of [...voices]) kill(v);
        },
        dispose() {
          for (const v of [...voices]) kill(v);
          master.disconnect();
        },
      };
    },
  };
}

export default createSampler();
