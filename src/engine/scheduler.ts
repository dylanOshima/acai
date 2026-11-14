import { STEPS_PER_BAR, type Pattern } from '../model';
import { stepSeconds } from '../sequencer/sequencer';
import type { SessionState } from '../session/session';

// Lookahead step scheduler for v2 patterns. No Web Audio dependency: every time comes from the
// injected clock (seconds, same timeline the sink's `time` arguments are on).
//
// Real time:  setInterval(() => scheduler.tick(), 25) with clock = () => ctx.currentTime.
// Offline:    clock = () => 0; setState(playing state); process(seconds); stop(seconds).
//
// The playhead advances one 16th-note step at a time. At each step every audible track's events
// on that step sound (note on at the step time, note off `len` steps later at the tempo of the
// step). Track volume is applied by the engine's track gain, so velocities pass through unscaled.
//
// Bar lines: a queued pattern (state.queuedPattern) starts at the next bar line and
// `onPatternSwitch` fires so the session can apply `commitQueuedPattern`. Otherwise, when the
// playhead reaches the end of the pattern, `onWrap` fires; the callback may synchronously hand
// over a longer pattern via setState (recording growth through `recordInto(state, [], bars + 1)`),
// in which case the playhead carries on into the new bar instead of wrapping to step 0.
// Both callbacks run while scheduling, i.e. up to `lookahead` seconds before `time`.

export type SchedulerSink = {
  noteOn(track: number, note: number, vel: number, time: number): void;
  noteOff(track: number, note: number, time: number): void;
  /** A beat (every 4th step) starts at `time`; `beat` is its index in the bar (0 = downbeat). */
  beat?(time: number, beat: number): void;
};

export type WrapInfo = {
  /** audio time of the pattern end (where step 0 would start again) */
  time: number;
  pattern: number;
  /** pattern length in bars at the moment it ended */
  bars: number;
};

export type PatternSwitchInfo = { time: number; from: number; to: number };

export type SchedulerOptions = {
  clock: () => number;
  sink: SchedulerSink;
  /** seconds scheduled ahead of the clock on each tick (default 0.1) */
  lookahead?: number;
  /** the playhead reached the end of the pattern (once per pattern loop) */
  onWrap?: (info: WrapInfo) => void;
  /** a queued pattern started at a bar line */
  onPatternSwitch?: (info: PatternSwitchInfo) => void;
};

export type Position = {
  pattern: number;
  /** absolute step within the pattern */
  step: number;
  /** 0-based bar within the pattern */
  bar: number;
  /** step within the bar, 0..15 */
  stepInBar: number;
  bars: number;
  /** audio time the step started */
  time: number;
  /** step duration in seconds at the tempo it was scheduled with */
  stepDur: number;
};

export type Scheduler = {
  /**
   * Hand over the latest session state. Play starts the transport at the clock's current time
   * (step 0 of the current pattern); stop releases every note at that time.
   */
  setState(state: SessionState): void;
  /** Schedule one lookahead window: every step before clock() + lookahead. */
  tick(): void;
  /** Schedule every step before `until` that has not been scheduled yet. */
  process(until: number): void;
  /** Playhead at `time` (default: now), or null when the transport is not running there. */
  position(time?: number): Position | null;
  /** Stop the transport and release sounding notes at `time` (default: now). */
  stop(time?: number): void;
};

type Pending = { track: number; note: number; on: number; off: number };

const EPS = 1e-9;
const HISTORY_SECONDS = 2;

export function createScheduler(opts: SchedulerOptions): Scheduler {
  const { clock, sink } = opts;
  const lookahead = opts.lookahead ?? 0.1;

  let state: SessionState | null = null;
  let running = false;
  /** pattern index the playhead is in (may lead the session's `current` until it commits) */
  let pattern = 0;
  /** next step to schedule and its audio time */
  let pos = 0;
  let nextTime = 0;
  let pending: Pending[] = [];
  /** scheduled step markers for position(), oldest first */
  let history: Position[] = [];
  /** true until the transport's first step is scheduled (play already committed any queue) */
  let fresh = false;

  const patternOf = (s: SessionState, i: number): Pattern | undefined => s.project.patterns[i];

  function flushOffs(before: number): void {
    const due = pending.filter((p) => p.off < before + EPS);
    if (due.length === 0) return;
    pending = pending.filter((p) => p.off >= before + EPS);
    due.sort((a, b) => a.off - b.off || a.track - b.track);
    for (const p of due) sink.noteOff(p.track, p.note, p.off);
  }

  /** Apply bar-line logic before scheduling step `pos`: queued switch, then wrap/growth. */
  function atStep(s: SessionState): void {
    const pat = patternOf(s, pattern);
    const total = (pat?.bars ?? 1) * STEPS_PER_BAR;
    if (!fresh && (pos % STEPS_PER_BAR === 0 || pos >= total)) {
      const q = s.queuedPattern;
      if (q !== null && q !== pattern && patternOf(s, q)) {
        const from = pattern;
        pattern = q;
        pos = 0;
        opts.onPatternSwitch?.({ time: nextTime, from, to: q });
        return;
      }
    }
    if (pos >= total) {
      opts.onWrap?.({ time: nextTime, pattern, bars: pat?.bars ?? 1 });
      // the callback may have handed over a grown pattern
      const after = state ? patternOf(state, pattern) : undefined;
      if (pos >= (after?.bars ?? 1) * STEPS_PER_BAR) pos = 0;
    }
  }

  function scheduleStep(s: SessionState, time: number, dur: number): void {
    const pat = patternOf(s, pattern);
    if (!pat) return;
    const tracks = s.project.tracks;
    const anySolo = tracks.some((t) => t.solo);
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (t.mute || (anySolo && !t.solo)) continue;
      for (const e of pat.lanes[i] ?? []) {
        if (e.step !== pos) continue;
        // transpose is a playback offset; the stored step note is never changed
        const note = Math.min(127, Math.max(0, e.note + (t.transpose ?? 0)));
        sink.noteOn(i, note, e.vel, time);
        pending.push({ track: i, note, on: time, off: time + Math.max(1, e.len) * dur });
      }
    }
  }

  function process(until: number): void {
    if (!running || !state) return;
    while (nextTime < until - EPS) {
      const time = nextTime;
      flushOffs(time); // offs at or before this step go out before its ons
      atStep(state);
      fresh = false;
      const s = state;
      const dur = stepSeconds(s.project.tempo);
      const bars = patternOf(s, pattern)?.bars ?? 1;
      scheduleStep(s, time, dur);
      if (pos % 4 === 0) sink.beat?.(time, (pos % STEPS_PER_BAR) / 4);
      history.push({
        pattern,
        step: pos,
        bar: Math.floor(pos / STEPS_PER_BAR),
        stepInBar: pos % STEPS_PER_BAR,
        bars,
        time,
        stepDur: dur,
      });
      pos += 1;
      nextTime = time + dur;
    }
    flushOffs(until - EPS * 2);
    const keepFrom = clock() - HISTORY_SECONDS;
    let drop = 0;
    while (drop < history.length - 1 && history[drop + 1].time <= keepFrom) drop++;
    if (drop) history = history.slice(drop);
  }

  function stop(time: number = clock()): void {
    const live = pending;
    pending = [];
    running = false;
    history = [];
    live.sort((a, b) => Math.min(a.off, time) - Math.min(b.off, time) || a.track - b.track);
    for (const p of live) sink.noteOff(p.track, p.note, Math.max(p.on, Math.min(p.off, time)));
  }

  function setState(next: SessionState): void {
    state = next;
    if (!next.playing) {
      if (running) stop(clock());
      return;
    }
    if (!running) {
      running = true;
      pattern = next.project.current;
      pos = 0;
      nextTime = clock();
      history = [];
      fresh = true;
    }
  }

  function position(time: number = clock()): Position | null {
    if (!running) return null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].time <= time + EPS) return history[i];
    }
    return null;
  }

  return { setState, tick: () => process(clock() + lookahead), process, position, stop };
}
