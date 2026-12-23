// Regenerates the built-in samples: `node plugins/sampler/samples/generate.mjs`.
// Two short decaying plucks (16-bit mono, 22.05 kHz) at the root notes listed in manifest.json.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SR = 22050;
const SECONDS = 0.6;

function pluck(freq) {
  const n = Math.round(SR * SECONDS);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    // A few harmonics, higher ones decaying faster.
    for (let h = 1; h <= 5; h++) s += (Math.sin(2 * Math.PI * freq * h * t) / h) * Math.exp(-t * (3 + 2 * h));
    const attack = Math.min(1, t / 0.003);
    const tail = Math.min(1, (SECONDS - t) / 0.01);
    out[i] = Math.round(Math.max(-1, Math.min(1, s * 0.6 * attack * tail)) * 32767);
  }
  return out;
}

function wav(pcm) {
  const buf = Buffer.alloc(44 + pcm.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + pcm.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) buf.writeInt16LE(pcm[i], 44 + i * 2);
  return buf;
}

const midiHz = (note) => 440 * Math.pow(2, (note - 69) / 12);
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
writeFileSync(here('./pluck-c3.wav'), wav(pluck(midiHz(48))));
writeFileSync(here('./pluck-c5.wav'), wav(pluck(midiHz(72))));
