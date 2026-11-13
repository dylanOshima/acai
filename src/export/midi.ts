import type { Project } from '../types';
import { clipView } from '../recorder/view';

export const PPQ = 480;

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

// Standard MIDI File, format 1: one track per app track for the given scene.
// Tempo lives in the first track. Clip views (sync/quantize/length/transpose) are applied;
// free clips are written as played against the project tempo. One pass of the loop is written.
export function exportMidi(project: Project, scene: number): Uint8Array {
  const tickPerSec = (project.tempo / 60) * PPQ;
  const toTick = (s: number) => Math.round(s * tickPerSec);
  const tracks: number[][] = project.tracks.map((track, i) => {
    const raws: Raw[] = [];
    let endTick = 0;
    const clip = track.clips[scene];
    if (clip) {
      const view = clipView(clip, project.tempo);
      endTick = toTick(view.loopLength);
      const ch = i & 15;
      for (const e of view.events) {
        const on = toTick(e.t);
        const off = Math.max(on + 1, toTick(e.t + e.dur));
        const vel = Math.min(127, Math.max(1, Math.round(e.vel)));
        raws.push({ tick: on, order: 1, bytes: [0x90 | ch, e.note, vel] });
        raws.push({ tick: off, order: 0, bytes: [0x80 | ch, e.note, 0] });
        endTick = Math.max(endTick, off);
      }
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
