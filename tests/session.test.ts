import { describe, expect, it } from 'vitest';
import {
  commitQueuedPattern,
  createProject,
  createSession,
  recordInto,
  reduce,
  type Catalog,
  type SessionState,
} from '../src/session/session';
import type { Action } from '../src/model';

const catalog: Catalog = {
  instruments: [
    {
      id: 'lab',
      params: [
        { id: 'freq', label: 'Freq', min: 20, max: 2000, default: 220 },
        { id: 'amp', label: 'Amp', min: 0, max: 1, default: 0.5 },
      ],
    },
    { id: 'fm4', params: [{ id: 'ratio', label: 'Ratio', min: 0, max: 10, default: 1 }] },
  ],
  effects: [{ id: 'delay', params: [{ id: 'mix', label: 'Mix', min: 0, max: 2, default: 0.5 }] }],
};

const run = (s: SessionState, ...actions: Action[]) => actions.reduce((acc, a) => reduce(acc, a, catalog), s);
const lane = (s: SessionState, track = 0) => s.project.patterns[s.project.current].lanes[track];

describe('createProject', () => {
  it('has 8 tracks with default instruments and 8 empty 1-bar patterns', () => {
    const p = createProject();
    expect(p.version).toBe(2);
    expect(p.tempo).toBe(120);
    expect(p.current).toBe(0);
    expect(p.tracks.map((t) => t.instrument.id)).toEqual([
      'lab', 'drums808', 'drums808', 'drums808', 'acid', 'fm4', 'fm4', 'fm4',
    ]);
    for (const t of p.tracks) {
      expect(t.effects).toEqual([null, null]);
      expect(t).toMatchObject({ volume: 1, mute: false, solo: false });
    }
    expect(p.patterns).toHaveLength(8);
    for (const pat of p.patterns) {
      expect(pat.bars).toBe(1);
      expect(pat.lanes).toHaveLength(8);
      expect(pat.lanes.every((l) => l.length === 0)).toBe(true);
    }
  });
  it('fills instrument params from catalog defaults when given', () => {
    expect(createProject(catalog).tracks[0].instrument.params).toEqual({ freq: 220, amp: 0.5 });
  });
  it('creates a session with defaults', () => {
    const s = createSession();
    expect(s).toMatchObject({
      selectedTrack: 0, view: 'track', playing: false, recording: false, recHeld: false,
      heldStep: null, queuedPattern: null, stepPage: 0, exploreAll: false, undo: [],
    });
  });
});

describe('patterns', () => {
  it('queuePattern sets queuedPattern; commit switches at bar end', () => {
    let s = run(createSession(), { type: 'queuePattern', pattern: 3 });
    expect(s.queuedPattern).toBe(3);
    expect(s.project.current).toBe(0);
    s = commitQueuedPattern(s);
    expect(s.project.current).toBe(3);
    expect(s.queuedPattern).toBeNull();
    expect(run(s, { type: 'queuePattern', pattern: 9 })).toBe(s);
  });
  it('play starts from a queued pattern', () => {
    const s = run(createSession(), { type: 'queuePattern', pattern: 2 }, { type: 'play' });
    expect(s.playing).toBe(true);
    expect(s.project.current).toBe(2);
    expect(s.queuedPattern).toBeNull();
  });
  it('setPatternBars clamps to >= 1 integer', () => {
    expect(run(createSession(), { type: 'setPatternBars', bars: 4 }).project.patterns[0].bars).toBe(4);
    expect(run(createSession(), { type: 'setPatternBars', bars: 0 }).project.patterns[0].bars).toBe(1);
    expect(run(createSession(), { type: 'setPatternBars', bars: -3 }).project.patterns[0].bars).toBe(1);
    expect(run(createSession(), { type: 'setPatternBars', bars: 2.6 }).project.patterns[0].bars).toBe(3);
  });
});

describe('step edit', () => {
  it('toggleStep adds a default event then removes it', () => {
    let s = run(createSession(), { type: 'toggleStep', track: 0, step: 4 });
    expect(lane(s)).toEqual([{ step: 4, note: 60, vel: 100, len: 1 }]);
    s = run(s, { type: 'toggleStep', track: 0, step: 4 });
    expect(lane(s)).toEqual([]);
  });
  it('edits the current pattern only', () => {
    let s = commitQueuedPattern(run(createSession(), { type: 'queuePattern', pattern: 1 }));
    s = run(s, { type: 'toggleStep', track: 2, step: 0 });
    expect(s.project.patterns[1].lanes[2]).toHaveLength(1);
    expect(s.project.patterns[0].lanes[2]).toHaveLength(0);
  });
  it('ignores steps outside the pattern', () => {
    const s = createSession();
    expect(run(s, { type: 'toggleStep', track: 0, step: 16 })).toBe(s);
    expect(run(s, { type: 'toggleStep', track: 8, step: 0 })).toBe(s);
  });
  it('setStepNotes writes a chord and new steps use the last note', () => {
    let s = run(createSession(), { type: 'setStepNotes', track: 0, step: 2, notes: [60, 64, 67] });
    expect(lane(s).map((e) => e.note)).toEqual([60, 64, 67]);
    expect(lane(s).every((e) => e.step === 2 && e.vel === 100 && e.len === 1)).toBe(true);
    s = run(s, { type: 'toggleStep', track: 0, step: 5 });
    expect(lane(s).find((e) => e.step === 5)?.note).toBe(67);
    s = run(s, { type: 'setStepNotes', track: 0, step: 2, notes: [] });
    expect(lane(s).some((e) => e.step === 2)).toBe(false);
  });
  it('setStepVel and setStepLen edit events on a step, clamped', () => {
    let s = run(createSession(), { type: 'setStepNotes', track: 0, step: 1, notes: [60, 62] });
    s = run(s, { type: 'setStepVel', track: 0, step: 1, vel: 200 }, { type: 'setStepLen', track: 0, step: 1, len: 0 });
    expect(lane(s).map((e) => [e.vel, e.len])).toEqual([[127, 1], [127, 1]]);
    s = run(s, { type: 'setStepLen', track: 0, step: 1, len: 3 });
    expect(lane(s)[0].len).toBe(3);
  });
  it('holdStep tracks the held step', () => {
    let s = run(createSession(), { type: 'holdStep', step: 3, held: true });
    expect(s.heldStep).toBe(3);
    s = run(s, { type: 'holdStep', step: 3, held: false });
    expect(s.heldStep).toBeNull();
  });
  it('setStepPage selects a bar within the pattern', () => {
    const s = run(createSession(), { type: 'setPatternBars', bars: 3 }, { type: 'setStepPage', page: 2 });
    expect(s.stepPage).toBe(2);
    expect(run(s, { type: 'setStepPage', page: 3 }).stepPage).toBe(2);
    expect(run(s, { type: 'setStepPage', page: -1 }).stepPage).toBe(2);
  });
});

describe('recording and undo', () => {
  it('clearLane + undo restores the lane', () => {
    let s = run(createSession(), { type: 'toggleStep', track: 1, step: 0 }, { type: 'toggleStep', track: 1, step: 8 });
    const before = s.project;
    s = run(s, { type: 'clearLane', track: 1 });
    expect(lane(s, 1)).toEqual([]);
    s = run(s, { type: 'undo' });
    expect(s.project).toBe(before);
    expect(s.undo).toEqual([]);
    expect(run(s, { type: 'undo' })).toBe(s);
  });
  it('recPress toggles recording and a record pass is undoable', () => {
    let s = run(createSession(), { type: 'recPress' });
    expect(s.recording).toBe(true);
    s = recordInto(s, [{ step: 0, note: 48, vel: 90, len: 2 }], 2);
    expect(lane(s)).toEqual([{ step: 0, note: 48, vel: 90, len: 2 }]);
    expect(s.project.patterns[0].bars).toBe(2);
    s = run(s, { type: 'recPress' });
    expect(s.recording).toBe(false);
    s = run(s, { type: 'undo' });
    expect(lane(s)).toEqual([]);
    expect(s.project.patterns[0].bars).toBe(1);
  });
  it('recHold sets the modifier; stop ends recording', () => {
    let s = run(createSession(), { type: 'recHold', held: true }, { type: 'play' }, { type: 'recPress' });
    expect(s.recHeld).toBe(true);
    s = run(s, { type: 'stop' });
    expect(s.playing).toBe(false);
    expect(s.recording).toBe(false);
  });
});

describe('tracks', () => {
  it('selects valid tracks only', () => {
    const s = run(createSession(), { type: 'selectTrack', track: 3 });
    expect(s.selectedTrack).toBe(3);
    expect(run(s, { type: 'selectTrack', track: 8 })).toBe(s);
  });
  it('toggles mute and solo', () => {
    let s = run(createSession(), { type: 'toggleMute', track: 2 }, { type: 'toggleSolo', track: 5 });
    expect(s.project.tracks[2].mute).toBe(true);
    expect(s.project.tracks[5].solo).toBe(true);
    s = run(s, { type: 'toggleMute', track: 2 }, { type: 'toggleSolo', track: 5 });
    expect(s.project.tracks[2].mute).toBe(false);
    expect(s.project.tracks[5].solo).toBe(false);
  });
  it('sets track volume from a normalised value', () => {
    expect(run(createSession(), { type: 'setTrackVolume', track: 1, value: 1.5 }).project.tracks[1].volume).toBe(1);
    expect(run(createSession(), { type: 'setTrackVolume', track: 1, value: 0.25 }).project.tracks[1].volume).toBe(0.25);
  });
  it('maps tempo knob to 40..240', () => {
    expect(run(createSession(), { type: 'setTempo', value: 0 }).project.tempo).toBe(40);
    expect(run(createSession(), { type: 'setTempo', value: 1 }).project.tempo).toBe(240);
  });
});

describe('instruments and effects', () => {
  it('chooseInstrument resets params to catalog defaults', () => {
    let s = run(createSession(), { type: 'selectTrack', track: 5 }, { type: 'chooseInstrument', value: 0 });
    expect(s.project.tracks[5].instrument).toEqual({ id: 'lab', params: { freq: 220, amp: 0.5 } });
    s = run(s, { type: 'setInstrumentParam', param: 'freq', value: 1 });
    expect(s.project.tracks[5].instrument.params.freq).toBe(2000);
    expect(run(s, { type: 'chooseInstrument', value: 0 })).toBe(s); // same plugin keeps params
    s = run(s, { type: 'chooseInstrument', value: 1 });
    expect(s.project.tracks[5].instrument).toEqual({ id: 'fm4', params: { ratio: 1 } });
  });
  it('setInstrumentParam addresses params by id and ignores unknown ids', () => {
    const s = run(createSession(), { type: 'setInstrumentParam', param: 'amp', value: 0.5 });
    expect(s.project.tracks[0].instrument.params.amp).toBe(0.5);
    expect(run(s, { type: 'setInstrumentParam', param: 'nope', value: 0.5 })).toBe(s);
  });
  it('chooses effects per slot and sets their params by id', () => {
    let s = run(createSession(), { type: 'chooseEffectSlot', value: 1 }, { type: 'chooseEffect', value: 1 });
    expect(s.project.tracks[0].effects).toEqual([null, { id: 'delay', params: { mix: 0.5 } }]);
    s = run(s, { type: 'setEffectParam', param: 'mix', value: 1 });
    expect(s.project.tracks[0].effects[1]?.params.mix).toBe(2);
    s = run(s, { type: 'chooseEffect', value: 0 });
    expect(s.project.tracks[0].effects).toEqual([null, null]);
  });
});

describe('setTarget', () => {
  it("setTarget('track.A.param.freq', 440) sets the value", () => {
    const s = run(createSession(), { type: 'setTarget', path: 'track.A.param.freq', value: 440 });
    expect(s.project.tracks[0].instrument.params.freq).toBe(440);
  });
  it('clamps known params to their range', () => {
    const s = run(createSession(), { type: 'setTarget', path: 'track.A.param.freq', value: 5000 });
    expect(s.project.tracks[0].instrument.params.freq).toBe(2000);
  });
  it('writes selected params, volume, mute, tempo and pattern bars', () => {
    const s = run(
      createSession(),
      { type: 'selectTrack', track: 2 },
      { type: 'setTarget', path: 'selected.param.ratio', value: 3 },
      { type: 'setTarget', path: 'track.H.volume', value: 0.3 },
      { type: 'setTarget', path: 'track.B.mute', value: 1 },
      { type: 'setTarget', path: 'transport.tempo', value: 90 },
      { type: 'setTarget', path: 'pattern.bars', value: 0 },
      { type: 'setTarget', path: 'selected.track', value: 4 },
    );
    expect(s.project.tracks[2].instrument.params.ratio).toBe(3);
    expect(s.project.tracks[7].volume).toBe(0.3);
    expect(s.project.tracks[1].mute).toBe(true);
    expect(s.project.tempo).toBe(90);
    expect(s.project.patterns[0].bars).toBe(1);
    expect(s.selectedTrack).toBe(4);
  });
  it('ignores unknown and read-only paths', () => {
    const s = createSession();
    expect(run(s, { type: 'setTarget', path: 'track.Z.volume', value: 1 })).toBe(s);
    expect(run(s, { type: 'setTarget', path: 'notes.active', value: 1 })).toBe(s);
    expect(run(s, { type: 'setTarget', path: 'pattern.lane.A', value: 1 })).toBe(s);
  });
});

describe('views and misc', () => {
  it('nextView / prevView cycle views', () => {
    let s = run(createSession(), { type: 'nextView' });
    expect(s.view).toBe('step');
    s = run(createSession(), { type: 'prevView' });
    expect(s.view).toBe('map');
    s = run(s, { type: 'nextView' });
    expect(s.view).toBe('track');
    expect(run(s, { type: 'setView', view: 'fx' }).view).toBe('fx');
  });
  it('toggles explore-all', () => {
    expect(run(createSession(), { type: 'toggleExploreAll' }).exploreAll).toBe(true);
  });
  it('loadProject replaces the session; lesson actions are no-ops', () => {
    const p = createProject();
    p.tempo = 99;
    expect(run(createSession(), { type: 'loadProject', project: p }).project.tempo).toBe(99);
    const s = createSession();
    expect(run(s, { type: 'lessonNext' })).toBe(s);
  });
});
