// Pure step-sequencer helpers. See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §2.
import { STEPS_PER_BAR, type StepEvent } from '../model';

export type StepDefaults = { note: number; vel: number; len: number };
export type TimedNote = { note: number; vel: number; on: number; off?: number }; // seconds since record start

export function stepSeconds(tempo: number): number {
  return 60 / tempo / 4;
}

/** Nearest step index (>= 0) for a time in seconds. */
export function quantizeToStep(seconds: number, tempo: number): number {
  return Math.max(0, Math.round(seconds / stepSeconds(tempo)));
}

/** Nearest whole number of steps for a duration, minimum 1. */
export function quantizeLength(seconds: number, tempo: number): number {
  return Math.max(1, Math.round(seconds / stepSeconds(tempo)));
}

/** Toggle a step: removes every event at `step` if any, otherwise adds one from the defaults. */
export function toggleStep(lane: StepEvent[], step: number, defaults: StepDefaults): StepEvent[] {
  if (lane.some((e) => e.step === step)) return lane.filter((e) => e.step !== step);
  return [...lane, { step, note: defaults.note, vel: defaults.vel, len: defaults.len }];
}

/** Replace the events at `step` with one event per note (a chord). Empty notes clears the step. */
export function setStepNotes(
  lane: StepEvent[],
  step: number,
  notes: number[],
  vel: number,
  len: number,
): StepEvent[] {
  const rest = lane.filter((e) => e.step !== step);
  const unique = [...new Set(notes)];
  return [...rest, ...unique.map((note) => ({ step, note, vel, len: Math.max(1, Math.round(len)) }))];
}

export type CaptureInput = {
  notes: TimedNote[];
  tempo: number;
  bars: number;
  wasEmpty: boolean;
  /** Seconds from record start to Rec-off. Defaults to the latest note time. */
  duration?: number;
};

/** Turns timed notes into step events and the resulting bar count. */
export function captureRecording(input: CaptureInput): { events: StepEvent[]; bars: number } {
  const { notes, tempo, wasEmpty } = input;
  const end = input.duration ?? Math.max(0, ...notes.map((n) => n.off ?? n.on));
  const raw = notes.map((n) => ({
    step: quantizeToStep(n.on, tempo),
    note: n.note,
    vel: n.vel,
    len: quantizeLength((n.off ?? end) - n.on, tempo),
  }));
  let bars = Math.max(1, input.bars);
  if (wasEmpty) {
    const barSeconds = stepSeconds(tempo) * STEPS_PER_BAR;
    bars = Math.max(bars, Math.ceil(end / barSeconds));
    for (const e of raw) bars = Math.max(bars, Math.floor(e.step / STEPS_PER_BAR) + 1);
    return { events: raw, bars };
  }
  const total = bars * STEPS_PER_BAR;
  return { events: raw.map((e) => ({ ...e, step: e.step % total })), bars };
}

/** Events whose step lies in [fromStep, toStep) of a looping pattern; handles wraparound (fromStep > toStep). */
export function eventsInWindow(
  pattern: { bars: number; lanes: StepEvent[][] },
  lane: number,
  fromStep: number,
  toStep: number,
): StepEvent[] {
  const total = pattern.bars * STEPS_PER_BAR;
  const events = pattern.lanes[lane] ?? [];
  const from = ((fromStep % total) + total) % total;
  const to = ((toStep % total) + total) % total;
  if (from === to) return fromStep === toStep ? [] : events.slice();
  if (from < to) return events.filter((e) => e.step >= from && e.step < to);
  return events.filter((e) => e.step >= from || e.step < to);
}
