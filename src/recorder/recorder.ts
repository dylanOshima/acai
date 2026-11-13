import type { Clip, NoteEvent } from '../types';

export type Recorder = {
  noteOn(note: number, vel: number, time: number): void;
  noteOff(note: number, time: number): void;
  stop(time: number): Clip;
};

/** Pure: all times are passed in (seconds, any shared clock). Nothing is trimmed. */
export function createRecorder(startTime: number): Recorder {
  const events: NoteEvent[] = [];
  const held = new Map<number, NoteEvent>();
  return {
    noteOn(note, vel, time) {
      const prev = held.get(note);
      if (prev) prev.dur = Math.max(0, time - startTime - prev.t);
      const ev: NoteEvent = { t: Math.max(0, time - startTime), dur: 0, note, vel };
      events.push(ev);
      held.set(note, ev);
    },
    noteOff(note, time) {
      const ev = held.get(note);
      if (!ev) return;
      ev.dur = Math.max(0, time - startTime - ev.t);
      held.delete(note);
    },
    stop(time) {
      const length = Math.max(0, time - startTime);
      for (const ev of held.values()) ev.dur = Math.max(0, length - ev.t);
      held.clear();
      return {
        length,
        events: events.map((e) => ({ ...e })).sort((a, b) => a.t - b.t),
        volume: 1,
        sync: false,
        quantize: 0,
        lengthScale: 1,
        transpose: 0,
      };
    },
  };
}

/** Each entry is the events added by one overdub pass (same object refs as in the clip). */
export type OverdubStack = NoteEvent[][];

/** Adds a pass of events (t = loop position; wrapped into [0, length * lengthScale)). Length is unchanged. */
export function overdub(
  clip: Clip,
  stack: OverdubStack,
  pass: NoteEvent[],
  /** Length of the loop as it plays (a synced clip plays at its bar-rounded view length). Defaults to the raw loop. */
  loopLength?: number,
): { clip: Clip; stack: OverdubStack } {
  const loop = loopLength ?? clip.length * clip.lengthScale; // x2 clips have a silent second half to write into
  const added = pass.map((e) => ({
    ...e,
    t: loop > 0 ? ((e.t % loop) + loop) % loop : 0,
  }));
  const events = [...clip.events, ...added].sort((a, b) => a.t - b.t);
  return { clip: { ...clip, events }, stack: [...stack, added] };
}

/** Removes the most recent overdub pass. No-op if there is none. */
export function undoLastOverdub(
  clip: Clip,
  stack: OverdubStack,
): { clip: Clip; stack: OverdubStack } {
  if (stack.length === 0) return { clip, stack };
  const last = new Set(stack[stack.length - 1]);
  return {
    clip: { ...clip, events: clip.events.filter((e) => !last.has(e)) },
    stack: stack.slice(0, -1),
  };
}
