import { describe, expect, it } from 'vitest';
import {
  NUM_TRACKS,
  NUM_PATTERNS,
  STEPS_PER_BAR,
  VIEWS,
  type Action,
  type ActionType,
  type Project,
  type View,
} from '../src/model';
import type { ControlName, MidiProfile, Plugin, PluginSlot } from '../src/model';

describe('model constants', () => {
  it('NUM_TRACKS is 8', () => {
    expect(NUM_TRACKS).toBe(8);
  });
  it('NUM_PATTERNS is 8', () => {
    expect(NUM_PATTERNS).toBe(8);
  });
  it('STEPS_PER_BAR is 16', () => {
    expect(STEPS_PER_BAR).toBe(16);
  });
  it('VIEWS lists the six v2 views in order', () => {
    expect(VIEWS).toEqual(['track', 'step', 'sound', 'fx', 'learn', 'map'] satisfies View[]);
  });
});

describe('v2 project shape', () => {
  it('is a version 2 project with NUM_TRACKS tracks and NUM_PATTERNS patterns', () => {
    const track = { instrument: { id: 'lab', params: {} }, effects: [null, null], volume: 1, mute: false, solo: false, transpose: 0 };
    const p: Project = {
      version: 2,
      tempo: 120,
      tracks: Array.from({ length: NUM_TRACKS }, () => ({ ...track })),
      patterns: Array.from({ length: NUM_PATTERNS }, () => ({
        bars: 1,
        lanes: Array.from({ length: NUM_TRACKS }, () => []),
      })),
      current: 0,
    };
    expect(p.tracks).toHaveLength(NUM_TRACKS);
    expect(p.patterns).toHaveLength(NUM_PATTERNS);
  });
});

describe('re-exported plugin / control / midi types', () => {
  it('compile when referenced from model.ts', () => {
    const slot: PluginSlot = { id: 'lab', params: {} };
    const control: ControlName = 'pad.a1';
    const profile: MidiProfile = { version: 1, bindings: {} };
    const plugin: Plugin | null = null;
    expect(slot.id).toBe('lab');
    expect(control).toBe('pad.a1');
    expect(profile.version).toBe(1);
    expect(plugin).toBeNull();
  });
});

describe('v2 Action union', () => {
  it('covers the spec action vocabulary', () => {
    const samples: Action[] = [
      { type: 'selectTrack', track: 0 },
      { type: 'toggleMute', track: 0 },
      { type: 'toggleSolo', track: 0 },
      { type: 'setTrackVolume', track: 0, value: 0.8 },
      { type: 'queuePattern', pattern: 1 },
      { type: 'setPatternBars', bars: 4 },
      { type: 'toggleStep', track: 0, step: 3 },
      { type: 'setStepNotes', track: 0, step: 3, notes: [60, 64] },
      { type: 'setStepVel', track: 0, step: 3, vel: 100 },
      { type: 'setStepLen', track: 0, step: 3, len: 2 },
      { type: 'holdStep', step: 3, held: true },
      { type: 'recPress' },
      { type: 'recHold', held: true },
      { type: 'clearLane', track: 0 },
      { type: 'undo' },
      { type: 'play' },
      { type: 'stop' },
      { type: 'setView', view: 'step' },
      { type: 'prevView' },
      { type: 'nextView' },
      { type: 'setTempo', value: 120 },
      { type: 'chooseInstrument', value: 0 },
      { type: 'setInstrumentParam', param: 'wave', value: 0.5 },
      { type: 'chooseEffectSlot', value: 0 },
      { type: 'chooseEffect', value: 0 },
      { type: 'setEffectParam', param: 'mix', value: 0.5 },
      { type: 'setTarget', path: 'track.A.param.freq', value: 220 },
      { type: 'toggleExploreAll' },
      { type: 'lessonStart', lessonId: 'u01-sound-as-a-wave' },
      { type: 'lessonNext' },
      { type: 'lessonBack' },
      { type: 'lessonAnswer', choice: 1 },
      { type: 'lessonExit' },
      { type: 'learnScroll', value: 0.5 },
      { type: 'mapScroll', value: 0.5 },
      { type: 'mapLearnStart', actionId: 'undo' },
      { type: 'mapResetDefaults' },
      { type: 'rerunSetup' },
      { type: 'setupStart' },
      { type: 'setupFinish' },
      { type: 'saveProject' },
      { type: 'loadProject' },
      { type: 'exportMidi' },
      { type: 'exportWav', seconds: 4 },
    ];
    const types = new Set<ActionType>(samples.map((a) => a.type));
    expect(types.size).toBe(samples.length);
  });
});
