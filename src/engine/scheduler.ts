import { clipView, type ClipView } from '../recorder/view';
import type { SessionState } from '../session/session';
import type { Clip } from '../types';

// Lookahead scheduler. No Web Audio dependency: every time comes from the injected clock
// (seconds, same timeline the sink's `time` arguments are on).
//
// Real time:  setInterval(() => scheduler.tick(), 25) with clock = () => ctx.currentTime.
// Offline:    clock = () => 0; setState(launched state); process(seconds); stop(seconds).

export type SchedulerSink = {
  /** vel is the note velocity scaled by the clip volume */
  noteOn(track: number, note: number, vel: number, time: number): void;
  noteOff(track: number, note: number, time: number): void;
};

export type SchedulerOptions = {
  clock: () => number;
  sink: SchedulerSink;
  /** seconds scheduled ahead of the clock on each tick (default 0.1) */
  lookahead?: number;
};

export type Scheduler = {
  /**
   * Hand over the latest session state. Launches and stops are detected by diffing
   * `playing` / `clipPlay` against what is running and take effect at the clock's
   * current time (free clips, stops) or the next transport bar line (synced clips).
   */
  setState(state: SessionState): void;
  /** Schedule one lookahead window: everything before clock() + lookahead. */
  tick(): void;
  /** Schedule everything before `until` that has not been emitted yet. */
  process(until: number): void;
  /**
   * Position (seconds) inside the loop the track is playing at `time` (default: now), or null
   * when nothing is playing there yet (nothing launched, or a synced clip still waiting for its bar).
   */
  loopPosition(track: number, time?: number): number | null;
  /** Stop all clips and release sounding notes at `time` (default: now). */
  stop(time?: number): void;
};

type Voice = {
  scene: number;
  sync: boolean; // sync flag the voice was launched with
  start: number; // clock time of loop position 0
  cursor: number; // events before this time have been emitted
};

type Pending = { note: number; on: number; off: number };

type TrackState = {
  cur: Voice | null;
  /** replacement waiting for its start time; `cur` stops when it starts */
  next: Voice | null;
  /** notes whose noteOn was emitted and noteOff was not */
  pending: Pending[];
};

type Out = { time: number; off: boolean; track: number; note: number; vel: number };

const EPS = 1e-9;

export function createScheduler(opts: SchedulerOptions): Scheduler {
  const { clock, sink } = opts;
  const lookahead = opts.lookahead ?? 0.1;

  let state: SessionState | null = null;
  let transportStart: number | null = null;
  const tracks: TrackState[] = [];
  const views = new WeakMap<Clip, { tempo: number; view: ClipView }>();

  const trackState = (i: number): TrackState => (tracks[i] ??= { cur: null, next: null, pending: [] });

  function viewOf(clip: Clip, tempo: number): ClipView {
    const hit = views.get(clip);
    if (hit && hit.tempo === tempo) return hit.view;
    const view = clipView(clip, tempo);
    views.set(clip, { tempo, view });
    return view;
  }

  function flush(out: Out[]): void {
    out.sort((a, b) => a.time - b.time || Number(b.off) - Number(a.off) || a.track - b.track);
    for (const e of out) {
      if (e.off) sink.noteOff(e.track, e.note, e.time);
      else sink.noteOn(e.track, e.note, e.vel, e.time);
    }
  }

  /** First transport bar line at or after `now`. */
  function nextBar(now: number, tempo: number): number {
    if (transportStart === null) return now;
    const bar = 240 / tempo;
    const k = Math.max(0, Math.ceil((now - transportStart) / bar - EPS));
    return transportStart + k * bar;
  }

  /** Release every note still sounding (or not yet begun) at `time`. */
  function cut(track: number, ts: TrackState, time: number, out: Out[]): void {
    const keep: Pending[] = [];
    for (const p of ts.pending) {
      if (p.off > time) out.push({ time: Math.max(time, p.on), off: true, track, note: p.note, vel: 0 });
      else keep.push(p);
    }
    ts.pending = keep;
  }

  function emitVoice(track: number, ts: TrackState, v: Voice, to: number, out: Out[]): void {
    const from = Math.max(v.cursor, v.start);
    if (!state || to <= from) return;
    const clip = state.project.tracks[track]?.clips[v.scene];
    if (!clip) return;
    const view = viewOf(clip, state.project.tempo);
    const len = view.loopLength;
    v.cursor = to;
    if (!(len > 0)) return;
    // one loop early guards against float rounding in the division; the half-open
    // [from, to) test on the exact event time is what prevents duplicates and drops
    for (let k = Math.max(0, Math.floor((from - v.start) / len) - 1); ; k++) {
      const base = v.start + k * len;
      if (base >= to) break;
      for (const e of view.events) {
        const time = base + e.t;
        if (time < from || time >= to) continue;
        out.push({ time, off: false, track, note: e.note, vel: e.vel * clip.volume });
        ts.pending.push({ note: e.note, on: time, off: time + e.dur });
      }
    }
  }

  function process(until: number): void {
    if (!state) return;
    const out: Out[] = [];
    for (let i = 0; i < tracks.length; i++) {
      const ts = tracks[i];
      if (!ts) continue;
      for (;;) {
        const end = ts.next ? ts.next.start : Infinity;
        if (ts.cur) emitVoice(i, ts, ts.cur, Math.min(until, end), out);
        if (!ts.next || ts.next.start >= until) break;
        cut(i, ts, ts.next.start, out); // replaced clip stops when its replacement starts
        ts.cur = ts.next;
        ts.next = null;
      }
      const keep: Pending[] = [];
      for (const p of ts.pending) {
        if (p.off < until) out.push({ time: p.off, off: true, track: i, note: p.note, vel: 0 });
        else keep.push(p);
      }
      ts.pending = keep;
    }
    flush(out);
  }

  function stopTrack(i: number, time: number, out: Out[]): void {
    const ts = tracks[i];
    if (!ts) return;
    ts.cur = null;
    ts.next = null;
    cut(i, ts, time, out);
  }

  function stop(time: number = clock()): void {
    const out: Out[] = [];
    for (let i = 0; i < tracks.length; i++) stopTrack(i, time, out);
    transportStart = null;
    flush(out);
  }

  function setState(next: SessionState): void {
    state = next;
    const now = clock();
    if (!next.playing) {
      stop(now);
      return;
    }
    if (transportStart === null) transportStart = now;
    const out: Out[] = [];
    const count = Math.max(next.project.tracks.length, tracks.length);
    for (let i = 0; i < count; i++) {
      const scene = next.clipPlay[i] ?? null;
      const clip = scene === null ? null : (next.project.tracks[i]?.clips[scene] ?? null);
      if (scene === null || !clip) {
        stopTrack(i, now, out); // empty cell: stop immediately
        continue;
      }
      const ts = trackState(i);
      const same = (v: Voice | null) => v !== null && v.scene === scene && v.sync === clip.sync;
      if (same(ts.next)) continue; // already queued
      if (same(ts.cur)) {
        ts.next = null; // back to the running clip: drop the queued replacement
        continue;
      }
      const start = clip.sync ? nextBar(now, next.project.tempo) : now;
      const voice: Voice = { scene, sync: clip.sync, start, cursor: start };
      if (ts.cur) ts.next = voice;
      else ts.cur = voice;
    }
    flush(out);
  }

  function loopPosition(track: number, time: number = clock()): number | null {
    const ts = tracks[track];
    if (!ts || !state) return null;
    const v = ts.next && ts.next.start <= time ? ts.next : ts.cur;
    if (!v || time < v.start) return null;
    const clip = state.project.tracks[track]?.clips[v.scene];
    if (!clip) return null;
    const len = viewOf(clip, state.project.tempo).loopLength;
    if (!(len > 0)) return null;
    return (((time - v.start) % len) + len) % len;
  }

  return { setState, loopPosition, tick: () => process(clock() + lookahead), process, stop };
}
