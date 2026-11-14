import { describe, it, expect } from 'vitest';
import { createScheduler, type SchedulerOptions, type WrapInfo, type PatternSwitchInfo } from '../src/engine/scheduler';
import { commitQueuedPattern, createSession, recordInto, reduce, type SessionState } from '../src/session/session';
import type { StepEvent } from '../src/model';

// 120 BPM: one step (16th) = 0.125 s, one bar = 2 s.
const STEP = 0.125;
const BAR = 2;

type Ev = { type: 'on' | 'off'; track: number; note: number; time: number; vel?: number };

const ev = (step: number, note = 60, len = 1, vel = 100): StepEvent => ({ step, note, vel, len });

function rig(extra: Partial<SchedulerOptions> = {}, lookahead = 0.1) {
  const log: Ev[] = [];
  const clock = { now: 0 };
  const sched = createScheduler({
    clock: () => clock.now,
    lookahead,
    sink: {
      noteOn: (track, note, vel, time) => log.push({ type: 'on', track, note, vel, time }),
      noteOff: (track, note, time) => log.push({ type: 'off', track, note, time }),
    },
    ...extra,
  });
  /** advance the fake clock to `to` in 25 ms timer ticks */
  const run = (to: number, step = 0.025) => {
    sched.tick();
    while (clock.now < to - 1e-9) {
      clock.now = Math.min(to, clock.now + step);
      sched.tick();
    }
  };
  const ons = (track: number, until = Infinity) =>
    log.filter((e) => e.type === 'on' && e.track === track && e.time < until - 1e-9).map((e) => e.time);
  const offs = (track: number, until = Infinity) =>
    log.filter((e) => e.type === 'off' && e.track === track && e.time < until - 1e-9).map((e) => e.time);
  return { log, clock, sched, run, ons, offs };
}

/** Session with lanes set on patterns: lanes[pattern][track] = events. */
function session(lanes: Record<number, Record<number, StepEvent[]>>, bars: Record<number, number> = {}, tempo = 120): SessionState {
  let s = createSession();
  const patterns = s.project.patterns.map((p, i) => ({
    bars: bars[i] ?? p.bars,
    lanes: p.lanes.map((l, t) => lanes[i]?.[t] ?? l),
  }));
  s = { ...s, project: { ...s.project, tempo, patterns }, playing: true };
  return s;
}

const close = (a: number[], b: number[]) => {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 9));
};

describe('scheduler (v2 patterns)', () => {
  it('lands steps at the expected audio times at 120 BPM across bar boundaries', () => {
    const r = rig();
    // 2-bar pattern: steps 0, 4, 15 in bar 1 and 16, 20 in bar 2
    r.sched.setState(session({ 0: { 0: [ev(0), ev(4), ev(15), ev(16), ev(20)] } }, { 0: 2 }));
    r.run(8.5);
    close(r.ons(0, 8), [
      0, 4 * STEP, 15 * STEP, BAR, BAR + 4 * STEP,
      2 * BAR, 2 * BAR + 4 * STEP, 2 * BAR + 15 * STEP, 3 * BAR, 3 * BAR + 4 * STEP,
    ]);
  });

  it('plays each track notes shifted by its transpose (clamped to 0..127), on and off', () => {
    const r = rig();
    let s = session({ 0: { 0: [ev(0, 60)], 1: [ev(0, 120)] } });
    s = { ...s, project: { ...s.project, tracks: s.project.tracks.map((t, i) => (i === 0 ? { ...t, transpose: 7 } : i === 1 ? { ...t, transpose: 12 } : t)) } };
    r.sched.setState(s);
    r.run(0.2);
    const on = r.log.filter((e) => e.type === 'on' && e.time < 0.1);
    expect(on.find((e) => e.track === 0)?.note).toBe(67);
    expect(on.find((e) => e.track === 1)?.note).toBe(127);
    expect(r.log.find((e) => e.type === 'off' && e.track === 0)?.note).toBe(67);
  });

  it('turns notes off after len steps and passes velocity through', () => {
    const r = rig();
    r.sched.setState(session({ 0: { 2: [ev(0, 48, 3, 90), ev(8, 50, 1, 70)] } }));
    r.run(1.9);
    expect(r.log.filter((e) => e.type === 'on')).toEqual([
      { type: 'on', track: 2, note: 48, vel: 90, time: 0 },
      { type: 'on', track: 2, note: 50, vel: 70, time: 8 * STEP },
    ]);
    close(r.offs(2), [3 * STEP, 9 * STEP]);
  });

  it('plays chords (several events on one step) on every audible track', () => {
    const r = rig();
    r.sched.setState(session({ 0: { 0: [ev(0, 60), ev(0, 64), ev(0, 67)], 5: [ev(0, 36)] } }));
    r.run(0.5);
    const notes = r.log.filter((e) => e.type === 'on').map((e) => [e.track, e.note]);
    expect(notes).toEqual([[0, 60], [0, 64], [0, 67], [5, 36]]);
  });

  it('is independent of the tick granularity (no drops or duplicates)', () => {
    const a = rig();
    const b = rig({}, 0.3);
    const s = session({ 0: { 0: Array.from({ length: 16 }, (_, i) => ev(i)) } });
    a.sched.setState(s);
    b.sched.setState(s);
    a.run(6, 0.025);
    b.run(6, 0.17);
    close(a.ons(0, 6), b.ons(0, 6));
    expect(a.ons(0, 6)).toHaveLength(48);
  });

  it('starts a queued pattern exactly on the next bar line', () => {
    const switches: PatternSwitchInfo[] = [];
    const r = rig({ onPatternSwitch: (i) => switches.push(i) });
    let s = session({ 0: { 0: [ev(0, 60), ev(8, 60)] }, 3: { 0: [ev(0, 72), ev(12, 72)] } });
    r.sched.setState(s);
    r.run(0.6); // inside bar 1
    s = reduce(s, { type: 'queuePattern', pattern: 3 });
    r.sched.setState(s);
    r.run(4.5);
    const on = r.log.filter((e) => e.type === 'on');
    const before = on.filter((e) => e.time < BAR - 1e-9).map((e) => e.note);
    const after = on.filter((e) => e.time >= BAR - 1e-9);
    expect(before).toEqual([60, 60]);
    expect(after.every((e) => e.note === 72)).toBe(true);
    close(after.map((e) => e.time).filter((t) => t < 4), [BAR, BAR + 12 * STEP]);
    expect(switches).toEqual([{ time: BAR, from: 0, to: 3 }]);
    expect(r.sched.position()?.pattern).toBe(3);
  });

  it('switches at the next bar line, not the end of a longer pattern', () => {
    const r = rig();
    let s = session({ 0: { 0: [ev(0, 60), ev(16, 61), ev(32, 62)] }, 1: { 0: [ev(0, 80)] } }, { 0: 4 });
    r.sched.setState(s);
    r.run(2.5); // in bar 2 of pattern 0
    s = reduce(s, { type: 'queuePattern', pattern: 1 });
    r.sched.setState(s);
    r.run(4.5);
    const on = r.log.filter((e) => e.type === 'on');
    expect(on.map((e) => [e.note, e.time])).toEqual([[60, 0], [61, BAR], [80, 2 * BAR]]);
  });

  it('does not switch again once the session commits the queued pattern', () => {
    const switches: PatternSwitchInfo[] = [];
    let s = session({ 0: { 0: [ev(0, 60)] }, 2: { 0: [ev(0, 70)] } });
    const r = rig({
      onPatternSwitch: (i) => {
        switches.push(i);
        s = commitQueuedPattern(s);
        r.sched.setState(s);
      },
    });
    r.sched.setState(s);
    s = reduce(s, { type: 'queuePattern', pattern: 2 });
    r.sched.setState(s);
    r.run(6.5);
    expect(switches).toHaveLength(1);
    expect(r.log.filter((e) => e.type === 'on').map((e) => e.note)).toEqual([60, 70, 70, 70]);
  });

  it('muted tracks emit nothing', () => {
    const r = rig();
    let s = session({ 0: { 0: [ev(0), ev(4)], 1: [ev(0, 36), ev(8, 38)] } });
    s = reduce(s, { type: 'toggleMute', track: 1 });
    r.sched.setState(s);
    r.run(4.5);
    expect(r.ons(1)).toEqual([]);
    expect(r.offs(1)).toEqual([]);
    expect(r.ons(0, 4)).toHaveLength(4);
  });

  it('solo silences every other track (and is honoured with several solos)', () => {
    const r = rig();
    let s = session({ 0: { 0: [ev(0)], 1: [ev(0, 36)], 2: [ev(0, 40)], 3: [ev(0, 42)] } });
    s = reduce(s, { type: 'toggleSolo', track: 1 });
    s = reduce(s, { type: 'toggleSolo', track: 3 });
    r.sched.setState(s);
    r.run(1);
    expect(r.ons(0)).toEqual([]);
    expect(r.ons(2)).toEqual([]);
    expect(r.ons(1)).toEqual([0]);
    expect(r.ons(3)).toEqual([0]);
  });

  it('applies mute changes from the next scheduled step', () => {
    const r = rig();
    let s = session({ 0: { 0: Array.from({ length: 16 }, (_, i) => ev(i)) } });
    r.sched.setState(s);
    r.run(1);
    s = reduce(s, { type: 'toggleMute', track: 0 });
    r.sched.setState(s);
    r.run(3);
    const last = Math.max(...r.ons(0));
    expect(last).toBeLessThan(1 + 0.1 + STEP);
    expect(r.ons(0).filter((t) => t > 1.5)).toEqual([]);
  });

  it('fires the wrap callback once per pattern loop', () => {
    const wraps: WrapInfo[] = [];
    const r = rig({ onWrap: (w) => wraps.push(w) });
    r.sched.setState(session({ 0: { 0: [ev(0)] } }, { 0: 2 }));
    r.run(4 * 2 * BAR + 0.5); // four full 2-bar loops
    expect(wraps.map((w) => w.time)).toEqual([4, 8, 12, 16]);
    expect(wraps.every((w) => w.pattern === 0 && w.bars === 2)).toBe(true);
  });

  it('lets a recording session grow an initially empty pattern from the wrap hook', () => {
    const wraps: WrapInfo[] = [];
    let s = session({});
    s = reduce(s, { type: 'recPress' });
    const r = rig({
      onWrap: (w) => {
        wraps.push(w);
        if (s.recording) {
          s = recordInto(s, [], w.bars + 1);
          r.sched.setState(s);
        }
      },
    });
    r.sched.setState(s);
    r.run(3 * BAR + 0.5);
    expect(wraps.map((w) => [w.time, w.bars])).toEqual([[BAR, 1], [2 * BAR, 2], [3 * BAR, 3]]);
    expect(r.sched.position(3 * BAR + 0.2)).toMatchObject({ bar: 3, bars: 4, step: 49 });
    // Rec off: the pattern keeps the bars reached and wraps from then on
    s = reduce(s, { type: 'recPress' });
    s = recordInto(s, [ev(0, 64), ev(48, 65)]);
    r.sched.setState(s);
    r.run(7 * BAR + 0.5);
    expect(wraps.map((w) => w.time)).toEqual([BAR, 2 * BAR, 3 * BAR, 4 * BAR]);
    expect(wraps.at(-1)?.bars).toBe(4);
    close(r.ons(0), [4 * BAR, 4 * BAR + 48 * STEP]);
  });

  it('reports bar/step position on the audio timeline', () => {
    const r = rig();
    r.sched.setState(session({}, { 0: 2 }));
    expect(r.sched.position()).toBeNull(); // nothing scheduled yet
    r.run(0.05);
    expect(r.sched.position(0)).toMatchObject({ pattern: 0, step: 0, bar: 0, stepInBar: 0, bars: 2 });
    r.run(2.45);
    expect(r.sched.position(2.4)).toMatchObject({ step: 19, bar: 1, stepInBar: 3, time: 19 * STEP });
    r.run(4.15);
    expect(r.sched.position(4.1)).toMatchObject({ step: 0, bar: 0, time: 4 }); // wrapped
    r.run(5);
    expect(r.sched.position()).toMatchObject({ step: 8, bar: 0, stepDur: STEP }); // now = 5
  });

  it('stop releases sounding notes and stops the transport; play restarts at step 0', () => {
    const r = rig();
    let s = session({ 0: { 0: [ev(0, 60, 16)] } });
    r.sched.setState(s);
    r.run(0.5);
    s = reduce(s, { type: 'stop' });
    r.sched.setState(s);
    expect(r.log.at(-1)).toEqual({ type: 'off', track: 0, note: 60, time: 0.5 });
    expect(r.sched.position()).toBeNull();
    const n = r.log.length;
    r.run(3);
    expect(r.log.length).toBe(n);
    s = reduce(s, { type: 'play' });
    r.sched.setState(s);
    r.run(3.2);
    close(r.ons(0), [0, 3]);
  });

  it('follows a tempo change from the next step', () => {
    const r = rig();
    let s = session({ 0: { 0: Array.from({ length: 16 }, (_, i) => ev(i)) } });
    r.sched.setState(s);
    r.sched.process(1); // steps 0..7 at 120 BPM
    s = { ...s, project: { ...s.project, tempo: 60 } };
    r.sched.setState(s);
    r.sched.process(1.5);
    close(r.ons(0), [0, 1, 2, 3, 4, 5, 6, 7, 8, 10].map((k) => k * STEP));
  });

  it('reports every beat (every 4 steps) to sink.beat with its index in the bar', () => {
    const beats: [number, number][] = [];
    const sched = createScheduler({
      clock: () => 0,
      sink: { noteOn: () => {}, noteOff: () => {}, beat: (time, beat) => beats.push([time, beat]) },
    });
    sched.setState(session({}));
    sched.process(4.01);
    expect(beats.map((b) => b[1])).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0]);
    close(beats.map((b) => b[0]), [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
  });

  it('works offline with a frozen clock via process/stop', () => {
    const r = rig();
    r.sched.setState(session({ 0: { 0: [ev(0, 60, 2)] } }));
    r.sched.process(4);
    r.sched.stop(4);
    close(r.ons(0), [0, 2]);
    close(r.offs(0), [0.25, 2.25]);
  });
});
