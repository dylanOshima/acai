import {
  EFFECT_SLOTS,
  MODES,
  NUM_SCENES,
  NUM_TRACKS,
  type Action,
  type Clip,
  type LengthScale,
  type Mode,
  type Param,
  type PluginSlot,
  type Project,
  type QuantizeValue,
  type Track,
} from '../types';

export const DEFAULT_TEMPO = 120;
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 240;
export const DEFAULT_INSTRUMENT_ID = 'fm4';

/** Plugin metadata the reducer needs for choose/param actions (kept pure: no audio). */
export type CatalogEntry = { id: string; params: Param[] };
export type Catalog = { instruments: CatalogEntry[]; effects: CatalogEntry[] };

export type SessionState = {
  project: Project;
  selectedTrack: number;
  currentScene: number;
  mode: Mode;
  playing: boolean;
  /** per track: scene index of the clip currently playing, or null */
  clipPlay: (number | null)[];
  selectedEffectSlot: number;
  recHeld: boolean;
  /** one level of undo: project before the last clip set/clear */
  undo: Project | null;
};

export function createProject(): Project {
  const tracks: Track[] = [];
  for (let i = 0; i < NUM_TRACKS; i++) {
    tracks.push({
      instrument: { id: DEFAULT_INSTRUMENT_ID, params: {} },
      effects: Array.from({ length: EFFECT_SLOTS }, () => null),
      volume: 1,
      clips: Array.from({ length: NUM_SCENES }, () => null),
    });
  }
  return { version: 1, tempo: DEFAULT_TEMPO, tracks };
}

export function createSession(project: Project = createProject()): SessionState {
  return {
    project,
    selectedTrack: 0,
    currentScene: 0,
    mode: 'clip',
    playing: false,
    clipPlay: Array.from({ length: NUM_TRACKS }, () => null),
    selectedEffectSlot: 0,
    recHeld: false,
    undo: null,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unit = (v: number) => clamp(v, 0, 1);
/** map normalised 0..1 onto an index 0..n-1 */
const pick = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));
const validTrack = (t: number) => Number.isInteger(t) && t >= 0 && t < NUM_TRACKS;
const validScene = (s: number) => Number.isInteger(s) && s >= 0 && s < NUM_SCENES;

const QUANTIZE_VALUES: QuantizeValue[] = [0, 8, 16, 32];
const LENGTH_SCALES: LengthScale[] = [0.5, 1, 2];

/** Bar count (>= 1, 4/4) whose tempo for a clip of `seconds` lands nearest 120 BPM. */
export function tempoFromClipLength(seconds: number): number | null {
  if (!(seconds > 0)) return null;
  let best: { bpm: number; diff: number } | null = null;
  for (let bars = 1; bars <= 256; bars++) {
    const bpm = (bars * 4 * 60) / seconds;
    const diff = Math.abs(bpm - DEFAULT_TEMPO);
    if (!best || diff < best.diff) best = { bpm, diff };
    if (bpm > DEFAULT_TEMPO * 4) break;
  }
  return best ? clamp(best.bpm, MIN_TEMPO, MAX_TEMPO) : null;
}

function updateTrack(p: Project, i: number, fn: (t: Track) => Track): Project {
  return { ...p, tracks: p.tracks.map((t, k) => (k === i ? fn(t) : t)) };
}

function setCell(p: Project, track: number, scene: number, clip: Clip | null): Project {
  return updateTrack(p, track, (t) => ({
    ...t,
    clips: t.clips.map((c, s) => (s === scene ? clip : c)),
  }));
}

function selectedClip(s: SessionState): Clip | null {
  return s.project.tracks[s.selectedTrack].clips[s.currentScene];
}

function withClip(s: SessionState, patch: Partial<Clip>): SessionState {
  const clip = selectedClip(s);
  if (!clip) return s;
  const project = setCell(s.project, s.selectedTrack, s.currentScene, { ...clip, ...patch });
  return { ...s, project };
}

function withCellChange(s: SessionState, track: number, scene: number, clip: Clip | null): SessionState {
  const project = setCell(s.project, track, scene, clip);
  const clipPlay = s.clipPlay.map((p, i) => (i === track && p === scene && !clip ? null : p));
  return { ...s, project, clipPlay, undo: s.project };
}

function scaleParam(p: Param, v: number): number {
  return p.min + unit(v) * (p.max - p.min);
}

function paramFor(entries: CatalogEntry[], slot: PluginSlot | null, index: number): Param | null {
  if (!slot) return null;
  return entries.find((e) => e.id === slot.id)?.params[index] ?? null;
}

const noCatalog: Catalog = { instruments: [], effects: [] };

export function reduce(state: SessionState, action: Action, catalog: Catalog = noCatalog): SessionState {
  switch (action.type) {
    case 'selectTrack':
      return validTrack(action.track) ? { ...state, selectedTrack: action.track } : state;
    case 'selectScene':
      return validScene(action.scene) ? { ...state, currentScene: action.scene } : state;
    case 'launchScene': {
      if (!validScene(action.scene)) return state;
      const clipPlay = state.project.tracks.map((t) => (t.clips[action.scene] ? action.scene : null));
      return { ...state, currentScene: action.scene, clipPlay, playing: true };
    }
    case 'toggleTrackClip': {
      if (!validTrack(action.track)) return state;
      const scene = state.currentScene;
      if (!state.project.tracks[action.track].clips[scene]) return state;
      const clipPlay = state.clipPlay.map((p, i) =>
        i === action.track ? (p === scene ? null : scene) : p,
      );
      return { ...state, clipPlay };
    }
    case 'setClip': {
      if (!validTrack(action.track) || !validScene(action.scene)) return state;
      return withCellChange(state, action.track, action.scene, action.clip);
    }
    case 'clearClip': {
      if (!validTrack(action.track) || !validScene(action.scene)) return state;
      if (!state.project.tracks[action.track].clips[action.scene]) return state;
      return withCellChange(state, action.track, action.scene, null);
    }
    case 'undo':
      return state.undo ? { ...state, project: state.undo, undo: null } : state;
    case 'recHold':
      return { ...state, recHeld: action.held };
    case 'play':
      return { ...state, playing: true };
    case 'stop':
      return { ...state, playing: false, clipPlay: state.clipPlay.map(() => null) };
    case 'setMode':
      return MODES.includes(action.mode) ? { ...state, mode: action.mode } : state;
    case 'prevMode':
    case 'nextMode': {
      const d = action.type === 'nextMode' ? 1 : -1;
      const i = MODES.indexOf(state.mode);
      return { ...state, mode: MODES[(i + d + MODES.length) % MODES.length] };
    }
    case 'setClipVolume':
      return withClip(state, { volume: unit(action.value) });
    case 'setClipSync':
      return withClip(state, { sync: action.value >= 0.5 });
    case 'setClipQuantize': {
      const clip = selectedClip(state);
      if (!clip || !clip.sync) return state; // quantize only on synced clips
      return withClip(state, { quantize: QUANTIZE_VALUES[pick(action.value, QUANTIZE_VALUES.length)] });
    }
    case 'setClipLength':
      return withClip(state, { lengthScale: LENGTH_SCALES[pick(action.value, LENGTH_SCALES.length)] });
    case 'setClipTranspose':
      return withClip(state, { transpose: Math.round(unit(action.value) * 48) - 24 });
    case 'setTempo':
      return {
        ...state,
        project: { ...state.project, tempo: Math.round(MIN_TEMPO + unit(action.value) * (MAX_TEMPO - MIN_TEMPO)) },
      };
    case 'tempoFromClip': {
      const clip = selectedClip(state);
      if (!clip || clip.sync) return state; // selected free clip only
      const tempo = tempoFromClipLength(clip.length);
      return tempo === null ? state : { ...state, project: { ...state.project, tempo } };
    }
    case 'setTrackVolume':
      if (!validTrack(action.track)) return state;
      return {
        ...state,
        project: updateTrack(state.project, action.track, (t) => ({ ...t, volume: unit(action.value) })),
      };
    case 'chooseInstrument': {
      if (catalog.instruments.length === 0) return state;
      const entry = catalog.instruments[pick(action.value, catalog.instruments.length)];
      const t = state.project.tracks[state.selectedTrack];
      if (t.instrument.id === entry.id) return state;
      const params = Object.fromEntries(entry.params.map((p) => [p.id, p.default]));
      return {
        ...state,
        project: updateTrack(state.project, state.selectedTrack, (tr) => ({
          ...tr,
          instrument: { id: entry.id, params },
        })),
      };
    }
    case 'setInstrumentParam': {
      const t = state.project.tracks[state.selectedTrack];
      const p = paramFor(catalog.instruments, t.instrument, action.index);
      if (!p) return state;
      return {
        ...state,
        project: updateTrack(state.project, state.selectedTrack, (tr) => ({
          ...tr,
          instrument: { ...tr.instrument, params: { ...tr.instrument.params, [p.id]: scaleParam(p, action.value) } },
        })),
      };
    }
    case 'chooseEffectSlot':
      return { ...state, selectedEffectSlot: pick(action.value, EFFECT_SLOTS) };
    case 'chooseEffect': {
      // options: index 0 = empty slot, then each catalog effect
      const n = catalog.effects.length + 1;
      const i = pick(action.value, n);
      const slotIdx = state.selectedEffectSlot;
      const cur = state.project.tracks[state.selectedTrack].effects[slotIdx];
      let next: PluginSlot | null = null;
      if (i > 0) {
        const entry = catalog.effects[i - 1];
        if (cur?.id === entry.id) return state;
        next = { id: entry.id, params: Object.fromEntries(entry.params.map((p) => [p.id, p.default])) };
      } else if (!cur) return state;
      return {
        ...state,
        project: updateTrack(state.project, state.selectedTrack, (tr) => ({
          ...tr,
          effects: tr.effects.map((e, k) => (k === slotIdx ? next : e)),
        })),
      };
    }
    case 'setEffectParam': {
      const slotIdx = state.selectedEffectSlot;
      const slot = state.project.tracks[state.selectedTrack].effects[slotIdx];
      const p = paramFor(catalog.effects, slot, action.index);
      if (!slot || !p) return state;
      return {
        ...state,
        project: updateTrack(state.project, state.selectedTrack, (tr) => ({
          ...tr,
          effects: tr.effects.map((e, k) =>
            k === slotIdx && e ? { ...e, params: { ...e.params, [p.id]: scaleParam(p, action.value) } } : e,
          ),
        })),
      };
    }
    case 'loadProject':
      return action.project ? createSession(action.project) : state;
    default:
      return state;
  }
}
