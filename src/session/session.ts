// Groovebox Lab v2 session: a pure reducer over Project v2.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §2, §3.
//
// Conventions:
// - Actions whose payload is `value` from a knob carry a normalised 0..1 value
//   (setTrackVolume, setTempo, choose*, set*Param). Actions with named fields
//   (bars, vel, len, step) and `setTarget` carry absolute values.
// - `step` is absolute within the current pattern (the control map adds stepPage * 16).

import {
  EFFECT_SLOTS,
  NUM_PATTERNS,
  NUM_TRACKS,
  STEPS_PER_BAR,
  VIEWS,
  type Action,
  type Param,
  type Pattern,
  type PluginSlot,
  type Project,
  type StepEvent,
  type Track,
  type View,
} from '../model';

export const DEFAULT_TEMPO = 120;
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 240;
export const DEFAULT_NOTE = 60;
export const DEFAULT_VEL = 100;
export const UNDO_LIMIT = 32;
/** Default instrument per track A–H. */
export const DEFAULT_INSTRUMENTS = ['lab', 'drums808', 'drums808', 'drums808', 'acid', 'fm4', 'fm4', 'fm4'];
export const TRACK_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** Plugin metadata the reducer needs for choose/param actions (kept pure: no audio). */
export type CatalogEntry = { id: string; params: Param[] };
export type Catalog = { instruments: CatalogEntry[]; effects: CatalogEntry[] };

export type SessionState = {
  project: Project;
  selectedTrack: number;
  view: View;
  playing: boolean;
  recording: boolean;
  recHeld: boolean;
  /** step pad currently held in STEP view (absolute step), or null */
  heldStep: number | null;
  /** pattern to switch to at the next bar line, or null */
  queuedPattern: number | null;
  /** bar shown in STEP view (0-based) */
  stepPage: number;
  exploreAll: boolean;
  selectedEffectSlot: number;
  /** note used for newly toggled steps */
  lastNote: number;
  /** undo stack of projects (most recent last) */
  undo: Project[];
};

const noCatalog: Catalog = { instruments: [], effects: [] };

const defaultsOf = (entry: CatalogEntry | undefined): Record<string, number> =>
  Object.fromEntries((entry?.params ?? []).map((p) => [p.id, p.default]));

export function createPattern(bars = 1): Pattern {
  return { bars, lanes: Array.from({ length: NUM_TRACKS }, () => []) };
}

export function createProject(catalog: Catalog = noCatalog): Project {
  const tracks: Track[] = DEFAULT_INSTRUMENTS.slice(0, NUM_TRACKS).map((id) => ({
    instrument: { id, params: defaultsOf(catalog.instruments.find((e) => e.id === id)) },
    effects: Array.from({ length: EFFECT_SLOTS }, () => null),
    volume: 1,
    mute: false,
    solo: false,
    transpose: 0,
  }));
  return {
    version: 2,
    tempo: DEFAULT_TEMPO,
    tracks,
    patterns: Array.from({ length: NUM_PATTERNS }, () => createPattern()),
    current: 0,
  };
}

export function createSession(project: Project = createProject()): SessionState {
  return {
    project,
    selectedTrack: 0,
    view: 'track',
    playing: false,
    recording: false,
    recHeld: false,
    heldStep: null,
    queuedPattern: null,
    stepPage: 0,
    exploreAll: false,
    selectedEffectSlot: 0,
    lastNote: DEFAULT_NOTE,
    undo: [],
  };
}

// ---- helpers ----
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const MAX_TRANSPOSE = 24;
const clampTranspose = (v: number) => clamp(Math.round(v), -MAX_TRANSPOSE, MAX_TRANSPOSE);
const unit = (v: number) => clamp(v, 0, 1);
/** map normalised 0..1 onto an index 0..n-1 */
const pick = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));
const validIndex = (i: number, n: number) => Number.isInteger(i) && i >= 0 && i < n;
const validTrack = (t: number) => validIndex(t, NUM_TRACKS);
const scaleParam = (p: Param, v: number) => p.min + unit(v) * (p.max - p.min);

function currentPattern(s: SessionState): Pattern {
  return s.project.patterns[s.project.current];
}

function validStep(s: SessionState, step: number): boolean {
  return validIndex(step, currentPattern(s).bars * STEPS_PER_BAR);
}

function updateTrack(p: Project, i: number, fn: (t: Track) => Track): Project {
  return { ...p, tracks: p.tracks.map((t, k) => (k === i ? fn(t) : t)) };
}

function updatePattern(p: Project, fn: (pat: Pattern) => Pattern): Project {
  return { ...p, patterns: p.patterns.map((pat, k) => (k === p.current ? fn(pat) : pat)) };
}

function updateLane(p: Project, track: number, fn: (lane: StepEvent[]) => StepEvent[]): Project {
  return updatePattern(p, (pat) => ({ ...pat, lanes: pat.lanes.map((l, k) => (k === track ? fn(l) : l)) }));
}

function withProject(s: SessionState, project: Project): SessionState {
  return { ...s, project };
}

function pushUndo(s: SessionState): Project[] {
  return [...s.undo, s.project].slice(-UNDO_LIMIT);
}

function setBars(s: SessionState, bars: number): SessionState {
  const b = Math.max(1, Math.round(bars));
  if (!Number.isFinite(b)) return s;
  if (b === currentPattern(s).bars) return s;
  const project = updatePattern(s.project, (pat) => ({ ...pat, bars: b }));
  return { ...s, project, stepPage: Math.min(s.stepPage, b - 1) };
}

/** Apply `fn` to the events at `step` of a lane; no-op if the step has no events. */
function editStep(s: SessionState, track: number, step: number, fn: (e: StepEvent) => StepEvent): SessionState {
  if (!validTrack(track) || !validStep(s, step)) return s;
  const lane = currentPattern(s).lanes[track];
  if (!lane.some((e) => e.step === step)) return s;
  return withProject(s, updateLane(s.project, track, (l) => l.map((e) => (e.step === step ? fn(e) : e))));
}

function setParamValue(slot: PluginSlot, id: string, value: number): PluginSlot {
  return { ...slot, params: { ...slot.params, [id]: value } };
}

function findParam(entries: CatalogEntry[], slot: PluginSlot | null, id: string): Param | null {
  if (!slot) return null;
  return entries.find((e) => e.id === slot.id)?.params.find((p) => p.id === id) ?? null;
}

/** Switch to the queued pattern (call at the bar line). */
export function commitQueuedPattern(s: SessionState): SessionState {
  if (s.queuedPattern === null) return s;
  return {
    ...s,
    project: { ...s.project, current: s.queuedPattern },
    queuedPattern: null,
    stepPage: 0,
  };
}

/**
 * Merge a record pass into the selected lane of the current pattern (overdub) and set the
 * pattern length to `bars` (the bars reached while growing; >= 1). Undo for the pass is
 * pushed when recording is armed (recPress), so it is not pushed again here.
 */
export function recordInto(s: SessionState, events: StepEvent[], bars?: number): SessionState {
  let next = s;
  if (bars !== undefined) next = setBars(next, bars);
  if (events.length === 0) return next;
  const project = updateLane(next.project, s.selectedTrack, (l) =>
    [...l, ...events].sort((a, b) => a.step - b.step || a.note - b.note),
  );
  return { ...next, project, lastNote: events[events.length - 1].note };
}

function setTarget(s: SessionState, path: string, value: number | string, catalog: Catalog): SessionState {
  if (typeof value !== 'number' || !Number.isFinite(value)) return s;
  const parts = path.split('.');
  const writeParam = (track: number, id: string): SessionState => {
    const slot = s.project.tracks[track].instrument;
    const p = findParam(catalog.instruments, slot, id);
    const v = p ? clamp(value, p.min, p.max) : value;
    return withProject(s, updateTrack(s.project, track, (t) => ({ ...t, instrument: setParamValue(t.instrument, id, v) })));
  };
  const writeTrackField = (track: number, field: string): SessionState => {
    switch (field) {
      case 'volume':
        return withProject(s, updateTrack(s.project, track, (t) => ({ ...t, volume: unit(value) })));
      case 'mute':
        return withProject(s, updateTrack(s.project, track, (t) => ({ ...t, mute: value >= 0.5 })));
      case 'solo':
        return withProject(s, updateTrack(s.project, track, (t) => ({ ...t, solo: value >= 0.5 })));
      case 'transpose':
        return withProject(s, updateTrack(s.project, track, (t) => ({ ...t, transpose: clampTranspose(value) })));
      default:
        return s;
    }
  };
  switch (parts[0]) {
    case 'track': {
      const track = TRACK_LETTERS.indexOf(parts[1] ?? '');
      if (track < 0) return s;
      if (parts[2] === 'param' && parts.length === 4) return writeParam(track, parts[3]);
      return parts.length === 3 ? writeTrackField(track, parts[2]) : s;
    }
    case 'selected':
      if (parts[1] === 'param' && parts.length === 3) return writeParam(s.selectedTrack, parts[2]);
      if (parts[1] === 'track' && parts.length === 2) {
        const t = Math.round(value);
        return validTrack(t) ? { ...s, selectedTrack: t } : s;
      }
      return s;
    case 'transport':
      if (parts[1] === 'tempo' && parts.length === 2) {
        return withProject(s, { ...s.project, tempo: clamp(value, MIN_TEMPO, MAX_TEMPO) });
      }
      if (parts[1] === 'playing' && parts.length === 2) {
        return { ...s, playing: value >= 0.5 };
      }
      return s;
    case 'pattern':
      return parts[1] === 'bars' && parts.length === 2 ? setBars(s, value) : s;
    default:
      return s;
  }
}

export function reduce(state: SessionState, action: Action, catalog: Catalog = noCatalog): SessionState {
  const s = state;
  switch (action.type) {
    // ---- tracks ----
    case 'selectTrack':
      return validTrack(action.track) ? { ...s, selectedTrack: action.track } : s;
    case 'toggleMute':
      if (!validTrack(action.track)) return s;
      return withProject(s, updateTrack(s.project, action.track, (t) => ({ ...t, mute: !t.mute })));
    case 'toggleSolo':
      if (!validTrack(action.track)) return s;
      return withProject(s, updateTrack(s.project, action.track, (t) => ({ ...t, solo: !t.solo })));
    case 'setTrackTranspose':
      if (!validTrack(action.track)) return s;
      return withProject(s, updateTrack(s.project, action.track, (t) => ({ ...t, transpose: clampTranspose(action.semitones) })));
    case 'setTrackVolume':
      if (!validTrack(action.track)) return s;
      return withProject(s, updateTrack(s.project, action.track, (t) => ({ ...t, volume: unit(action.value) })));

    // ---- patterns and steps ----
    case 'queuePattern':
      if (!validIndex(action.pattern, NUM_PATTERNS)) return s;
      return { ...s, queuedPattern: action.pattern === s.project.current ? null : action.pattern };
    case 'setPatternBars':
      return setBars(s, action.bars);
    case 'toggleStep': {
      const { track, step } = action;
      if (!validTrack(track) || !validStep(s, step)) return s;
      const lane = currentPattern(s).lanes[track];
      const project = lane.some((e) => e.step === step)
        ? updateLane(s.project, track, (l) => l.filter((e) => e.step !== step))
        : updateLane(s.project, track, (l) =>
            [...l, { step, note: s.lastNote, vel: DEFAULT_VEL, len: 1 }].sort((a, b) => a.step - b.step),
          );
      return withProject(s, project);
    }
    case 'setStepNotes': {
      const { track, step, notes } = action;
      if (!validTrack(track) || !validStep(s, step)) return s;
      const existing = currentPattern(s).lanes[track].find((e) => e.step === step);
      const vel = existing?.vel ?? DEFAULT_VEL;
      const len = existing?.len ?? 1;
      const project = updateLane(s.project, track, (l) =>
        [...l.filter((e) => e.step !== step), ...notes.map((note) => ({ step, note, vel, len }))].sort(
          (a, b) => a.step - b.step,
        ),
      );
      const lastNote = notes.length ? notes[notes.length - 1] : s.lastNote;
      return { ...s, project, lastNote };
    }
    case 'setStepVel': {
      const vel = clamp(Math.round(action.vel), 1, 127);
      return editStep(s, action.track, action.step, (e) => ({ ...e, vel }));
    }
    case 'setStepLen': {
      const len = Math.max(1, Math.round(action.len));
      return editStep(s, action.track, action.step, (e) => ({ ...e, len }));
    }
    case 'holdStep':
      if (action.held) return { ...s, heldStep: action.step };
      return s.heldStep === action.step ? { ...s, heldStep: null } : s;
    case 'setStepPage': {
      const page = Math.round(action.page);
      if (!validIndex(page, currentPattern(s).bars) || page === s.stepPage) return s;
      return { ...s, stepPage: page };
    }

    // ---- recording ----
    case 'recPress':
      return s.recording ? { ...s, recording: false } : { ...s, recording: true, undo: pushUndo(s) };
    case 'recHold':
      return { ...s, recHeld: action.held };
    case 'clearLane': {
      if (!validTrack(action.track)) return s;
      if (currentPattern(s).lanes[action.track].length === 0) return s;
      return { ...s, project: updateLane(s.project, action.track, () => []), undo: pushUndo(s) };
    }
    case 'undo': {
      if (s.undo.length === 0) return s;
      const project = s.undo[s.undo.length - 1];
      const bars = project.patterns[project.current].bars;
      return { ...s, project, undo: s.undo.slice(0, -1), stepPage: Math.min(s.stepPage, bars - 1) };
    }

    // ---- transport ----
    case 'play':
      return { ...commitQueuedPattern(s), playing: true };
    case 'stop':
      return { ...s, playing: false, recording: false };

    // ---- views ----
    case 'setView':
      return VIEWS.includes(action.view) ? { ...s, view: action.view } : s;
    case 'prevView':
    case 'nextView': {
      const d = action.type === 'nextView' ? 1 : -1;
      const i = VIEWS.indexOf(s.view);
      return { ...s, view: VIEWS[(i + d + VIEWS.length) % VIEWS.length] };
    }

    // ---- tempo ----
    case 'setTempo':
      return withProject(s, {
        ...s.project,
        tempo: Math.round(MIN_TEMPO + unit(action.value) * (MAX_TEMPO - MIN_TEMPO)),
      });

    // ---- instrument / effects ----
    case 'chooseInstrument': {
      if (catalog.instruments.length === 0) return s;
      const entry = catalog.instruments[pick(action.value, catalog.instruments.length)];
      if (s.project.tracks[s.selectedTrack].instrument.id === entry.id) return s;
      const instrument = { id: entry.id, params: defaultsOf(entry) };
      return withProject(s, updateTrack(s.project, s.selectedTrack, (t) => ({ ...t, instrument })));
    }
    case 'setInstrumentParam': {
      const slot = s.project.tracks[s.selectedTrack].instrument;
      const p = findParam(catalog.instruments, slot, action.param);
      if (!p) return s;
      const v = scaleParam(p, action.value);
      return withProject(
        s,
        updateTrack(s.project, s.selectedTrack, (t) => ({ ...t, instrument: setParamValue(t.instrument, p.id, v) })),
      );
    }
    case 'chooseEffectSlot':
      return { ...s, selectedEffectSlot: pick(action.value, EFFECT_SLOTS) };
    case 'chooseEffect': {
      // options: index 0 = empty slot, then each catalog effect
      const i = pick(action.value, catalog.effects.length + 1);
      const slotIdx = s.selectedEffectSlot;
      const cur = s.project.tracks[s.selectedTrack].effects[slotIdx];
      let next: PluginSlot | null = null;
      if (i > 0) {
        const entry = catalog.effects[i - 1];
        if (cur?.id === entry.id) return s;
        next = { id: entry.id, params: defaultsOf(entry) };
      } else if (!cur) return s;
      return withProject(
        s,
        updateTrack(s.project, s.selectedTrack, (t) => ({
          ...t,
          effects: t.effects.map((e, k) => (k === slotIdx ? next : e)),
        })),
      );
    }
    case 'setEffectParam': {
      const slotIdx = s.selectedEffectSlot;
      const slot = s.project.tracks[s.selectedTrack].effects[slotIdx];
      const p = findParam(catalog.effects, slot, action.param);
      if (!slot || !p) return s;
      const v = scaleParam(p, action.value);
      return withProject(
        s,
        updateTrack(s.project, s.selectedTrack, (t) => ({
          ...t,
          effects: t.effects.map((e, k) => (k === slotIdx && e ? setParamValue(e, p.id, v) : e)),
        })),
      );
    }

    // ---- generic ----
    case 'setTarget':
      return setTarget(s, action.path, action.value, catalog);
    case 'toggleExploreAll':
      return { ...s, exploreAll: !s.exploreAll };
    case 'loadProject':
      return action.project ? createSession(action.project) : s;

    // lessons, map, setup, save/export are handled outside the session reducer
    default:
      return s;
  }
}
