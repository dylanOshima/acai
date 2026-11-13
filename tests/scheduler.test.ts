import { describe, it, expect } from 'vitest';
import { createScheduler, type SchedulerSink } from '../src/engine/scheduler';
import { createSession, reduce, type SessionState } from '../src/session/session';
import type { Clip, NoteEvent } from '../src/types';

type Ev = { type: 'on' | 'off'; track: number; note: number; time: number; vel?: number };

const clip = (length: number, events: NoteEvent[], o: Partial<Clip> = {}): Clip => ({
  length, events, volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0, ...o,
});
const n = (t: number, dur: number, note: number, vel = 100): NoteEvent => ({ t, dur, note, vel });

function rig(lookahead = 0.1) {
  const log: Ev[] = [];
  const clock = { now: 0 };
  const sink: SchedulerSink = {
    noteOn: (track, note, vel, time) => log.push({ type: 'on', track, note, vel, time }),
    noteOff: (track, note, time) => log.push({ type: 'off', track, note, time }),
  };
  const sched = createScheduler({ clock: () => clock.now, sink, lookahead });
  /** advance the fake clock to `to` in timer steps, ticking each step */
  const run = (to: number, step = 0.025) => {
    sched.tick();
    while (clock.now < to) {
      clock.now = Math.min(to, clock.now + step);
      sched.tick();
    }
  };
  const ons = (track: number, until = Infinity) =>
    log.filter((e) => e.type === 'on' && e.track === track && e.time < until).map((e) => e.time);
  const offs = (track: number, until = Infinity) =>
    log.filter((e) => e.type === 'off' && e.track === track && e.time < until).map((e) => e.time);
  return { log, clock, sched, run, ons, offs };
}

function session(cells: [track: number, scene: number, c: Clip][], tempo = 120): SessionState {
  let s = createSession();
  s = { ...s, project: { ...s.project, tempo } };
  for (const [track, scene, c] of cells) s = reduce(s, { type: 'setClip', track, scene, clip: c });
  return s;
}

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o as object).forEach(deepFreeze);
  }
  return o;
};

/** every noteOn has exactly one noteOff at or after it, per track+note */
function expectBalanced(log: Ev[]) {
  const open = new Map<string, number[]>();
  const rank = (e: Ev) => (e.type === 'on' ? 0 : 1);
  for (const e of [...log].sort((a, b) => a.time - b.time || rank(a) - rank(b))) {
    const k = `${e.track}:${e.note}`;
    const q = open.get(k) ?? [];
    if (e.type === 'on') q.push(e.time);
    else {
      expect(q.length, `off without on ${k}@${e.time}`).toBeGreaterThan(0);
      q.shift();
    }
    open.set(k, q);
  }
  for (const [k, q] of open) expect(q, `hanging note ${k}`).toEqual([]);
}

describe('scheduler', () => {
  it('emits nothing before a state is set or while stopped', () => {
    const r = rig();
    r.run(1);
    r.sched.setState(session([[0, 0, clip(1, [n(0, 0.5, 60)])]]));
    r.run(2);
    expect(r.log).toEqual([]);
  });

  it('loops a free clip at its own length from its own start time, exactly', () => {
    const r = rig();
    r.clock.now = 10.25;
    const s = reduce(session([[0, 0, clip(1.5, [n(0.25, 0.5, 60, 90), n(1, 0.25, 64)])]]), { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.run(15);
    // start 10.25, loop 1.5: independent of the 2s bar at 120 BPM
    expect(r.ons(0, 15)).toEqual([10.5, 11.25, 12, 12.75, 13.5, 14.25]);
    const of = (note: number, type: 'on' | 'off') =>
      r.log.filter((e) => e.note === note && e.type === type && e.time < 15);
    expect(of(60, 'on').map((e) => e.time)).toEqual([10.5, 12, 13.5]);
    expect(of(60, 'on').map((e) => e.vel)).toEqual([90, 90, 90]);
    expect(of(60, 'off').map((e) => e.time)).toEqual([11, 12.5, 14]);
    expect(of(64, 'off').map((e) => e.time)).toEqual([11.5, 13, 14.5]);
  });

  it('free clips on different tracks loop independently', () => {
    const r = rig();
    const s = reduce(
      session([[0, 0, clip(1.5, [n(0, 0.125, 60)])], [1, 0, clip(1.25, [n(0.5, 0.125, 62)])]]),
      { type: 'launchScene', scene: 0 },
    );
    r.sched.setState(s);
    r.run(6);
    expect(r.ons(0, 6)).toEqual([0, 1.5, 3, 4.5]);
    expect(r.ons(1, 6)).toEqual([0.5, 1.75, 3, 4.25, 5.5]);
  });

  it('starts a synced clip on the next transport bar line and loops at its bar-rounded length', () => {
    const r = rig();
    // length 3.9 -> 2 bars (4s) at 120 BPM
    let s = session([[0, 0, clip(3.9, [n(0.5, 0.25, 60), n(3.5, 0.25, 64)], { sync: true })]]);
    r.clock.now = 1;
    s = reduce(s, { type: 'play' }); // transport starts at t=1: bar lines 1, 3, 5...
    r.sched.setState(s);
    r.run(1.75);
    s = reduce(s, { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.run(12);
    expect(r.log.filter((e) => e.time < 3)).toEqual([]);
    expect(r.ons(0, 12)).toEqual([3.5, 6.5, 7.5, 10.5, 11.5]);
    expect(r.offs(0, 12)).toEqual([3.75, 6.75, 7.75, 10.75, 11.75]);
  });

  it('starts a synced clip immediately when launched exactly on a bar line (transport start)', () => {
    const r = rig();
    r.clock.now = 0.5;
    r.sched.setState(reduce(session([[0, 0, clip(2, [n(0, 0.25, 60)], { sync: true })]]), { type: 'launchScene', scene: 0 }));
    r.run(5);
    expect(r.ons(0, 5)).toEqual([0.5, 2.5, 4.5]);
  });

  it('scene launch: free immediately, synced at next bar, replaced clips stop when the replacement starts, empty cells stop immediately', () => {
    const r = rig();
    let s = session([
      // scene 0
      [0, 0, clip(1, [n(0, 0.875, 60)])], // free, long note
      [1, 0, clip(2, [n(0, 0.25, 62), n(1.5, 1, 63)], { sync: true })], // synced, note hangs over the bar
      [2, 0, clip(1, [n(0.5, 0.75, 65)])], // free
      // scene 1
      [0, 1, clip(0.75, [n(0.125, 0.25, 70)])], // free
      [1, 1, clip(2, [n(0.25, 0.25, 72)], { sync: true })], // synced
      // track 2 scene 1 empty
    ]);
    s = reduce(s, { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.run(2.75);
    s = reduce(s, { type: 'launchScene', scene: 1 });
    r.sched.setState(s);
    r.run(8);

    const of = (track: number, note: number, type: 'on' | 'off') =>
      r.log.filter((e) => e.track === track && e.note === note && e.type === type && e.time < 8).map((e) => e.time);

    // track 0: old free clip plays 0,1,2 then is cut at 2.75; new one starts at 2.75
    expect(of(0, 60, 'on')).toEqual([0, 1, 2]);
    expect(of(0, 60, 'off')).toEqual([0.875, 1.875, 2.75]);
    expect(of(0, 70, 'on')).toEqual([2.875, 3.625, 4.375, 5.125, 5.875, 6.625, 7.375]);

    // track 1: old synced clip keeps playing until bar line 4, new starts at 4
    expect(of(1, 62, 'on')).toEqual([0, 2]);
    expect(of(1, 63, 'on')).toEqual([1.5, 3.5]);
    expect(of(1, 63, 'off')).toEqual([2.5, 4]); // second one cut at the replacement start
    expect(of(1, 72, 'on')).toEqual([4.25, 6.25]);

    // track 2: empty cell in the new scene -> stops immediately at 2.75, mid-note
    expect(of(2, 65, 'on')).toEqual([0.5, 1.5, 2.5]);
    expect(of(2, 65, 'off')).toEqual([1.25, 2.25, 2.75]);
    expect(r.log.filter((e) => e.track === 2 && e.time > 2.75)).toEqual([]);
    expectBalanced(r.log.filter((e) => e.track === 2));
  });

  it('stop clears everything and releases sounding notes', () => {
    const r = rig();
    let s = session([
      [0, 0, clip(1, [n(0, 0.875, 60)])],
      [1, 0, clip(2, [n(0.25, 1.5, 62)], { sync: true })],
    ]);
    s = reduce(s, { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.run(2.5);
    s = reduce(s, { type: 'stop' });
    r.sched.setState(s);
    const at = r.log.length;
    r.run(8);
    expect(r.log.length).toBe(at); // nothing after stop
    expect(Math.max(...r.log.map((e) => e.time))).toBeLessThanOrEqual(2.5);
    expectBalanced(r.log);
    // relaunch restarts the transport from the new time
    r.clock.now = 9.25;
    r.sched.setState(reduce(s, { type: 'launchScene', scene: 0 }));
    r.run(10);
    expect(r.log.slice(at).filter((e) => e.type === 'on').map((e) => [e.track, e.time])).toEqual([[0, 9.25], [1, 9.5]]);
  });

  it('never duplicates or drops events between windows, whatever the window sizes', () => {
    const cells: [number, number, Clip][] = [
      [0, 0, clip(0.7, [n(0, 0.1, 60), n(0.33, 0.2, 61), n(0.69, 0.3, 62)])],
      [1, 0, clip(1.9, [n(0, 0.5, 64), n(1.1, 0.05, 65), n(1.79, 0.1, 66)], { sync: true })],
      [2, 0, clip(0.31, [n(0.3, 0.01, 67)])],
    ];
    const state = reduce(session(cells, 133), { type: 'launchScene', scene: 0 });
    const norm = (log: Ev[]) =>
      log.filter((e) => e.time < 30).map((e) => `${e.time}|${e.track}|${e.type}|${e.note}`).sort();

    const one = rig();
    one.sched.setState(state);
    one.sched.process(31);

    const many = rig(0.1);
    many.sched.setState(state);
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    while (many.clock.now < 31) {
      many.clock.now += 0.001 + rand() * 0.09; // jittery timer, always under the lookahead
      many.sched.tick();
    }
    const a = norm(one.log);
    const b = norm(many.log);
    expect(a.length).toBeGreaterThan(200);
    expect(new Set(a).size).toBe(a.length);
    expect(b).toEqual(a);
    // per-track counts match the loop maths
    const count = (track: number) => one.log.filter((e) => e.type === 'on' && e.track === track && e.time < 30).length;
    expect(count(2)).toBe(Math.floor((30 - 0.3) / 0.31) + 1);
    expect(count(0)).toBe(3 * Math.floor(30 / 0.7) + 2); // 42 full loops + 2 notes of the 43rd
  });

  it('renders offline as one large window from time 0, in time order', () => {
    const r = rig();
    const s = reduce(session([[0, 0, clip(1.5, [n(0.25, 0.5, 60)])], [1, 0, clip(2, [n(1, 0.5, 62)], { sync: true })]]), { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.sched.process(6);
    expect(r.ons(0)).toEqual([0.25, 1.75, 3.25, 4.75]);
    expect(r.ons(1)).toEqual([1, 3, 5]);
    const times = r.log.map((e) => e.time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    r.sched.stop(6);
    expectBalanced(r.log);
    expect(Math.max(...r.log.map((e) => e.time))).toBeLessThanOrEqual(6);
  });

  it('plays the clip view (length scale, transpose, clip volume) without mutating raw events', () => {
    const r = rig();
    const c = clip(2, [n(0.25, 0.25, 60, 100), n(1.5, 0.25, 62, 100)], { lengthScale: 0.5, transpose: 2, volume: 0.5 });
    const s = deepFreeze(reduce(session([[0, 0, c]]), { type: 'launchScene', scene: 0 }));
    const snap = JSON.stringify(s.project);
    r.sched.setState(s);
    r.run(3);
    const on = r.log.filter((e) => e.type === 'on' && e.time < 3);
    expect(on.map((e) => e.time)).toEqual([0.25, 1.25, 2.25]);
    expect(on.map((e) => e.note)).toEqual([62, 62, 62]);
    expect(on.map((e) => e.vel)).toEqual([50, 50, 50]);
    expect(JSON.stringify(s.project)).toBe(snap);
  });

  it('toggling a track clip off stops only that track immediately', () => {
    const r = rig();
    let s = session([[0, 0, clip(1, [n(0, 0.875, 60)])], [1, 0, clip(1, [n(0, 0.125, 62)])]]);
    s = reduce(s, { type: 'launchScene', scene: 0 });
    r.sched.setState(s);
    r.run(1.5);
    s = reduce(s, { type: 'toggleTrackClip', track: 0 });
    r.sched.setState(s);
    r.run(4);
    expect(r.ons(0)).toEqual([0, 1]);
    expect(r.offs(0)).toEqual([0.875, 1.5]);
    expect(r.ons(1, 4)).toEqual([0, 1, 2, 3]);
  });
});
