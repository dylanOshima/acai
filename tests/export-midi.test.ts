import { describe, it, expect } from 'vitest';
import { exportMidi } from '../src/export/midi';
import type { Clip, Project, Track } from '../src/types';

function clip(p: Partial<Clip>): Clip {
  return { length: 2, events: [], volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0, ...p };
}
function track(clips: (Clip | null)[]): Track {
  return { instrument: { id: 'fm4', params: {} }, effects: [null, null], volume: 1, clips };
}
const empty = () => Array<Clip | null>(8).fill(null);

// independent minimal reader
function parse(b: Uint8Array) {
  let p = 0;
  const u32 = () => ((b[p++] << 24) | (b[p++] << 16) | (b[p++] << 8) | b[p++]) >>> 0;
  const u16 = () => (b[p++] << 8) | b[p++];
  const str = () => String.fromCharCode(b[p++], b[p++], b[p++], b[p++]);
  const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 127); } while (c & 128); return v; };
  expect(str()).toBe('MThd');
  expect(u32()).toBe(6);
  const format = u16(), ntrks = u16(), ppq = u16();
  const trks: { tempo?: number; notes: { tick: number; on: boolean; note: number; vel: number }[]; end: number }[] = [];
  for (let t = 0; t < ntrks; t++) {
    expect(str()).toBe('MTrk');
    const stop = u32() + p;
    const tr: (typeof trks)[number] = { notes: [], end: 0 };
    let tick = 0;
    while (p < stop) {
      tick += vlq();
      const s = b[p++];
      if (s === 0xff) {
        const type = b[p++], len = vlq();
        if (type === 0x51) tr.tempo = (b[p] << 16) | (b[p + 1] << 8) | b[p + 2];
        if (type === 0x2f) tr.end = tick;
        p += len;
      } else {
        const hi = s & 0xf0;
        const n = b[p++], v = b[p++];
        tr.notes.push({ tick, on: hi === 0x90 && v > 0, note: n, vel: v });
      }
    }
    trks.push(tr);
  }
  return { format, ntrks, ppq, trks };
}

describe('exportMidi', () => {
  const project: Project = {
    version: 1,
    tempo: 120, // 960 ticks/sec at ppq 480
    tracks: [
      track([clip({ length: 2, events: [{ t: 0.5, dur: 0.25, note: 60, vel: 100 }] }), ...empty().slice(1)]),
      track([clip({ length: 2, transpose: 12, events: [{ t: 1, dur: 0.5, note: 48, vel: 90 }] }), ...empty().slice(1)]),
      track(empty()),
    ],
  };

  it('writes header, track count and tempo', () => {
    const m = parse(exportMidi(project, 0));
    expect(m.format).toBe(1);
    expect(m.ntrks).toBe(3);
    expect(m.ppq).toBe(480);
    expect(m.trks[0].tempo).toBe(500000);
  });

  it('writes notes with leading silence as delta time, free clip against tempo', () => {
    const m = parse(exportMidi(project, 0));
    expect(m.trks[0].notes).toEqual([
      { tick: 480, on: true, note: 60, vel: 100 },
      { tick: 720, on: false, note: 60, vel: 0 },
    ]);
    expect(m.trks[0].end).toBe(1920);
  });

  it('applies the clip view (transpose) and leaves raw events untouched', () => {
    const m = parse(exportMidi(project, 0));
    expect(m.trks[1].notes[0]).toEqual({ tick: 960, on: true, note: 60, vel: 90 });
    expect(project.tracks[1].clips[0]!.events[0].note).toBe(48);
  });

  it('writes empty tracks and empty scenes', () => {
    const m = parse(exportMidi(project, 0));
    expect(m.trks[2].notes).toEqual([]);
    expect(parse(exportMidi(project, 3)).trks[0].notes).toEqual([]);
  });
});
