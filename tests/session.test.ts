import { describe, expect, it } from 'vitest';
import { createProject, createSession, reduce, tempoFromClipLength, type Catalog } from '../src/session/session';
import type { Clip } from '../src/types';

const clip = (over: Partial<Clip> = {}): Clip => ({
  length: 2, events: [{ t: 0.1, dur: 0.2, note: 60, vel: 100 }],
  volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0, ...over,
});
const catalog: Catalog = {
  instruments: [
    { id: 'fm4', params: [{ id: 'a', label: 'A', min: 0, max: 10, default: 1 }] },
    { id: 'pad', params: [] },
  ],
  effects: [{ id: 'delay', params: [{ id: 'mix', label: 'Mix', min: 0, max: 2, default: 0.5 }] }],
};
const withClip = (c = clip()) => reduce(createSession(), { type: 'setClip', track: 0, scene: 0, clip: c });

describe('createProject', () => {
  it('has 8x8 grid, tempo 120, fm4', () => {
    const p = createProject();
    expect(p.tempo).toBe(120);
    expect(p.tracks).toHaveLength(8);
    for (const t of p.tracks) {
      expect(t.clips).toHaveLength(8);
      expect(t.instrument.id).toBe('fm4');
      expect(t.effects).toEqual([null, null]);
    }
  });
});

describe('selection, launch, transport, modes', () => {
  it('selects track and scene', () => {
    let s = reduce(createSession(), { type: 'selectTrack', track: 3 });
    s = reduce(s, { type: 'selectScene', scene: 5 });
    expect([s.selectedTrack, s.currentScene]).toEqual([3, 5]);
    expect(reduce(s, { type: 'selectTrack', track: 9 })).toBe(s);
  });
  it('launches a scene: plays filled cells, stops empty ones', () => {
    let s = withClip();
    s = reduce(s, { type: 'launchScene', scene: 0 });
    expect(s.clipPlay[0]).toBe(0);
    expect(s.playing).toBe(true);
    s = reduce(s, { type: 'launchScene', scene: 1 });
    expect(s.clipPlay.every((p) => p === null)).toBe(true);
    expect(s.currentScene).toBe(1);
  });
  it('toggles a track clip and stops all on stop', () => {
    let s = reduce(withClip(), { type: 'toggleTrackClip', track: 0 });
    expect(s.clipPlay[0]).toBe(0);
    s = reduce(s, { type: 'toggleTrackClip', track: 0 });
    expect(s.clipPlay[0]).toBeNull();
    s = reduce(reduce(s, { type: 'launchScene', scene: 0 }), { type: 'stop' });
    expect(s.playing).toBe(false);
    expect(s.clipPlay[0]).toBeNull();
    expect(reduce(s, { type: 'play' }).playing).toBe(true);
  });
  it('changes modes', () => {
    let s = reduce(createSession(), { type: 'setMode', mode: 'fx' });
    expect(s.mode).toBe('fx');
    expect(reduce(s, { type: 'nextMode' }).mode).toBe('map');
    expect(reduce(s, { type: 'prevMode' }).mode).toBe('instrument');
  });
});

describe('clip set / clear / undo', () => {
  it('sets a clip', () => {
    expect(withClip().project.tracks[0].clips[0]).toEqual(clip());
  });
  it('clears a clip and undoes the clear (one level)', () => {
    const s0 = withClip();
    const s1 = reduce(s0, { type: 'clearClip', track: 0, scene: 0 });
    expect(s1.project.tracks[0].clips[0]).toBeNull();
    const s2 = reduce(s1, { type: 'undo' });
    expect(s2.project.tracks[0].clips[0]).toEqual(clip());
    expect(reduce(s2, { type: 'undo' })).toBe(s2);
  });
  it('clearing a playing clip stops it', () => {
    let s = reduce(withClip(), { type: 'launchScene', scene: 0 });
    s = reduce(s, { type: 'clearClip', track: 0, scene: 0 });
    expect(s.clipPlay[0]).toBeNull();
  });
  it('does not mutate previous state', () => {
    const s0 = withClip();
    reduce(s0, { type: 'clearClip', track: 0, scene: 0 });
    expect(s0.project.tracks[0].clips[0]).not.toBeNull();
  });
});

describe('clip params', () => {
  it('sets volume, sync, quantize, length scale, transpose without touching events', () => {
    let s = withClip();
    s = reduce(s, { type: 'setClipVolume', value: 0.5 });
    s = reduce(s, { type: 'setClipSync', value: 1 });
    s = reduce(s, { type: 'setClipQuantize', value: 0.5 });
    s = reduce(s, { type: 'setClipLength', value: 1 });
    s = reduce(s, { type: 'setClipTranspose', value: 1 });
    const c = s.project.tracks[0].clips[0]!;
    expect(c).toMatchObject({ volume: 0.5, sync: true, quantize: 16, lengthScale: 2, transpose: 24 });
    expect(c.events).toEqual(clip().events);
    expect(c.length).toBe(2);
  });
  it('ignores quantize on free clips and params on empty cells', () => {
    const s = withClip();
    expect(reduce(s, { type: 'setClipQuantize', value: 1 })).toBe(s);
    const e = createSession();
    expect(reduce(e, { type: 'setClipVolume', value: 0.2 })).toBe(e);
  });
});

describe('track volume, tempo', () => {
  it('sets track volume', () => {
    const s = reduce(createSession(), { type: 'setTrackVolume', track: 2, value: 0.25 });
    expect(s.project.tracks[2].volume).toBe(0.25);
  });
  it('sets tempo from knob', () => {
    expect(reduce(createSession(), { type: 'setTempo', value: 0 }).project.tempo).toBe(40);
    expect(reduce(createSession(), { type: 'setTempo', value: 1 }).project.tempo).toBe(240);
  });
});

describe('tempo from clip', () => {
  it('picks the bar count nearest 120 BPM', () => {
    expect(tempoFromClipLength(2)).toBeCloseTo(120); // 1 bar
    expect(tempoFromClipLength(3.5)).toBeCloseTo(137.14, 1); // 2 bars=137 vs 1 bar=68.6
    expect(tempoFromClipLength(8)).toBeCloseTo(120); // 4 bars
  });
  it('applies to the selected free clip only', () => {
    const s = withClip(clip({ length: 4.2 }));
    const t = reduce(s, { type: 'tempoFromClip' }).project.tempo;
    expect(t).toBeCloseTo((2 * 4 * 60) / 4.2);
    const synced = withClip(clip({ length: 4.2, sync: true }));
    expect(reduce(synced, { type: 'tempoFromClip' })).toBe(synced);
    const e = createSession();
    expect(reduce(e, { type: 'tempoFromClip' })).toBe(e);
  });
});

describe('instrument and effects', () => {
  it('chooses instrument with default params and sets params', () => {
    let s = reduce(createSession(), { type: 'chooseInstrument', value: 0.99 }, catalog);
    expect(s.project.tracks[0].instrument).toEqual({ id: 'pad', params: {} });
    s = reduce(s, { type: 'chooseInstrument', value: 0 }, catalog);
    expect(s.project.tracks[0].instrument.params).toEqual({ a: 1 });
    s = reduce(s, { type: 'setInstrumentParam', index: 0, value: 0.5 }, catalog);
    expect(s.project.tracks[0].instrument.params.a).toBe(5);
  });
  it('chooses effect slot, effect, and params', () => {
    let s = reduce(createSession(), { type: 'chooseEffectSlot', value: 0.9 }, catalog);
    expect(s.selectedEffectSlot).toBe(1);
    s = reduce(s, { type: 'chooseEffect', value: 0.99 }, catalog);
    expect(s.project.tracks[0].effects[1]).toEqual({ id: 'delay', params: { mix: 0.5 } });
    expect(s.project.tracks[0].effects[0]).toBeNull();
    s = reduce(s, { type: 'setEffectParam', index: 0, value: 1 }, catalog);
    expect(s.project.tracks[0].effects[1]!.params.mix).toBe(2);
    s = reduce(s, { type: 'chooseEffect', value: 0 }, catalog);
    expect(s.project.tracks[0].effects[1]).toBeNull();
  });
});
