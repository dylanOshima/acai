import { STEPS_PER_BAR, type Project } from '../model';

export const PPQ = 480;
export const TICKS_PER_STEP = PPQ / 4; // 16th-note steps

function vlq(n: number): number[] {
  let v = Math.max(0, Math.round(n));
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) out.unshift((v & 0x7f) | 0x80);
  return out;
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function chunk(type: string, body: number[]): number[] {
  return [...ascii(type), ...u32(body.length), ...body];
}

type Raw = { tick: number; order: number; bytes: number[] };

// Standard MIDI File, format 1: one track per lane (A-H) for one pattern (default: the current one).
// Tempo lives in the first track. Steps map to ticks at PPQ 480 (120 ticks per step); a note lasts
// `len` steps. One pass of the pattern is written; each track ends at the pattern's last bar line.
export function exportMidi(project: Project, pattern: number = project.current): Uint8Array {
  const pat = project.patterns[pattern];
  const endBar = (pat?.bars ?? 1) * STEPS_PER_BAR * TICKS_PER_STEP;
  const tracks: number[][] = project.tracks.map((track, i) => {
    const raws: Raw[] = [];
    // exported as heard: the track's transpose applied (stored step notes are raw)
    const shift = (n: number) => Math.min(127, Math.max(0, n + (track.transpose ?? 0)));
    let endTick = endBar;
    const ch = i & 15;
    for (const e of pat?.lanes[i] ?? []) {
      const on = e.step * TICKS_PER_STEP;
      const off = on + Math.max(1, e.len) * TICKS_PER_STEP;
      const vel = Math.min(127, Math.max(1, Math.round(e.vel)));
      raws.push({ tick: on, order: 1, bytes: [0x90 | ch, shift(e.note), vel] });
      raws.push({ tick: off, order: 0, bytes: [0x80 | ch, shift(e.note), 0] });
      endTick = Math.max(endTick, off);
    }
    raws.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    if (i === 0) {
      const mpqn = Math.round(60_000_000 / project.tempo);
      body.push(0, 0xff, 0x51, 3, (mpqn >> 16) & 255, (mpqn >> 8) & 255, mpqn & 255);
    }
    let last = 0;
    for (const r of raws) {
      body.push(...vlq(r.tick - last), ...r.bytes);
      last = r.tick;
    }
    body.push(...vlq(endTick - last), 0xff, 0x2f, 0);
    return chunk('MTrk', body);
  });
  return new Uint8Array([...chunk('MThd', [...u16(1), ...u16(tracks.length), ...u16(PPQ)]), ...tracks.flat()]);
}
