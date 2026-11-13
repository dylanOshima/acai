import type { Clip, NoteEvent } from '../types';

export type ClipView = { loopLength: number; events: NoteEvent[] };

// Playback view over a raw clip. Pure: never mutates the clip.
export function clipView(clip: Clip, tempo: number): ClipView {
  const bar = (4 * 60) / tempo;
  let length = clip.length;
  let events = clip.events;

  if (clip.sync) {
    length = Math.max(1, Math.round(clip.length / bar)) * bar;
    events = events.filter((e) => e.t < length);
    if (clip.quantize) {
      const step = bar / clip.quantize;
      events = events.map((e) => {
        const t = Math.round(e.t / step) * step;
        return { ...e, t: t >= length ? 0 : t };
      });
    }
  }

  const loopLength = length * clip.lengthScale;
  events = events.filter((e) => e.t < loopLength);
  const { transpose } = clip;
  if (transpose) {
    events = events.map((e) => ({ ...e, note: Math.min(127, Math.max(0, e.note + transpose)) }));
  }
  return { loopLength, events: events.map((e) => ({ ...e })) };
}
