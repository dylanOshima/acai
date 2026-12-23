import { describe, it, expect } from 'vitest';
import { exportMidi } from '../src/export/midi';
import { createProject } from '../src/session/session';
import type { Project, StepEvent } from '../src/model';

function withLanes(bars: number, lanes: Record<number, StepEvent[]>): Project {
  const p = createProject();
  const pat = p.patterns[0];
  pat.bars = bars;
  for (const [i, ev] of Object.entries(lanes)) pat.lanes[Number(i)] = ev;
  return p;
}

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
  const project = withLanes(2, {
    0: [{ step: 0, note: 60, vel: 100, len: 2 }, { step: 17, note: 64, vel: 90, len: 1 }],
    1: [{ step: 4, note: 48, vel: 0, len: 4 }],
  });

  it('writes header, one track per lane and tempo', () => {
    const m = parse(exportMidi(project));
    expect(m.format).toBe(1);
    expect(m.ntrks).toBe(8);
    expect(m.ppq).toBe(480);
    expect(m.trks[0].tempo).toBe(500000); // 120 BPM
  });

  it('puts note-ons and note-offs at step * 120 ticks', () => {
    const m = parse(exportMidi(project));
    expect(m.trks[0].notes).toEqual([
      { tick: 0, on: true, note: 60, vel: 100 },
      { tick: 240, on: false, note: 60, vel: 0 },
      { tick: 17 * 120, on: true, note: 64, vel: 90 },
      { tick: 18 * 120, on: false, note: 64, vel: 0 },
    ]);
    // a 2-bar pattern is 2 * 16 * 120 ticks long
    expect(m.trks[0].end).toBe(3840);
  });

  it('exports notes as heard: shifted by the track transpose', () => {
    const shifted = { ...project, tracks: project.tracks.map((t, i) => (i === 0 ? { ...t, transpose: -12 } : t)) };
    const m = parse(exportMidi(shifted));
    expect(m.trks[0].notes.map((n: { note: number }) => n.note)).toEqual([48, 48, 52, 52]);
  });

  it('clamps velocity to 1..127', () => {
    const m = parse(exportMidi(project));
    expect(m.trks[1].notes[0]).toEqual({ tick: 480, on: true, note: 48, vel: 1 });
    expect(m.trks[1].notes[1].tick).toBe(960);
  });

  it('writes empty lanes, and the requested pattern', () => {
    const m = parse(exportMidi(project));
    expect(m.trks[2].notes).toEqual([]);
    expect(parse(exportMidi(project, 3)).trks[0].notes).toEqual([]);
    expect(parse(exportMidi(project, 3)).trks[0].end).toBe(1920); // empty 1-bar pattern
  });

  it('defaults to the current pattern and follows the tempo', () => {
    expect(parse(exportMidi({ ...project, current: 3 })).trks[0].notes).toEqual([]);
    expect(parse(exportMidi({ ...project, tempo: 60 })).trks[0].tempo).toBe(1_000_000);
  });
});
