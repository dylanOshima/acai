// Groovebox Lab v2 data model and action vocabulary.
// See docs/mvp/specs/2026-11-13-groovebox-lab-design.md §2, §3 and §4 "Data model (v2)".
// Plugin API, controls and MIDI profile types live in ./types and are re-exported here.

import type { ControlName, PluginSlot, RawMidiBinding } from './types';

export type {
  Param,
  InstrumentInstance,
  EffectInstance,
  InstrumentPlugin,
  EffectPlugin,
  Plugin,
  PadControl,
  KnobControl,
  TransportControl,
  ControlName,
  ControlEvent,
  RawMidiBinding,
  MidiProfile,
  PluginSlot,
} from './types';
export { PAD_CONTROLS, KNOB_CONTROLS, TRANSPORT_CONTROLS, ALL_CONTROLS } from './types';

// ---- Constants ----
export const NUM_TRACKS = 8; // lanes A–H
export const NUM_PATTERNS = 8;
export const STEPS_PER_BAR = 16; // 4/4, 16th notes
export const EFFECT_SLOTS = 2;

// ---- Views (Rew / FF cycle through them) ----
export type View = 'track' | 'step' | 'sound' | 'fx' | 'learn' | 'map';
export const VIEWS: View[] = ['track', 'step', 'sound', 'fx', 'learn', 'map'];

// ---- Data model (v2) ----
export type StepEvent = { step: number; note: number; vel: number; len: number };
// `step` is absolute within the pattern; `len` is in steps (>= 1). Several events may share a step.
export type Pattern = { bars: number; lanes: StepEvent[][] }; // lanes[trackIndex]
export type Track = {
  instrument: PluginSlot;
  effects: (PluginSlot | null)[]; // EFFECT_SLOTS entries
  volume: number;
  mute: boolean;
  solo: boolean;
  /** Playback offset in semitones (-24..24) for this track's pattern and live keys. Raw step notes stay as recorded. */
  transpose: number;
};
export type Project = {
  version: 2;
  tempo: number;
  tracks: Track[]; // NUM_TRACKS
  patterns: Pattern[]; // NUM_PATTERNS
  current: number; // index of the playing pattern
};

// ---- Actions ----
// Knob-driven "set" actions carry a normalised value 0..1; the reducer maps it to the
// real range for the target.
export type Action =
  // track selection and mixing
  | { type: 'selectTrack'; track: number }
  | { type: 'toggleMute'; track: number }
  | { type: 'toggleSolo'; track: number }
  | { type: 'setTrackVolume'; track: number; value: number }
  | { type: 'setTrackTranspose'; track: number; semitones: number }
  // patterns and steps
  | { type: 'queuePattern'; pattern: number } // switch at the end of the current bar
  | { type: 'setPatternBars'; bars: number }
  | { type: 'toggleStep'; track: number; step: number }
  | { type: 'setStepNotes'; track: number; step: number; notes: number[] }
  | { type: 'setStepVel'; track: number; step: number; vel: number }
  | { type: 'setStepLen'; track: number; step: number; len: number }
  | { type: 'holdStep'; step: number; held: boolean }
  | { type: 'setStepPage'; page: number } // bar shown in STEP view (0-based)
  // recording
  | { type: 'recPress' } // arm / disarm live record
  | { type: 'recHold'; held: boolean } // rec held modifier (hold rec + track pad clears)
  | { type: 'clearLane'; track: number }
  | { type: 'undo' }
  // transport
  | { type: 'play' }
  | { type: 'note'; note: number; on: boolean; velocity?: number } // on-screen keyboard note on/off (live, not reduced)
  | { type: 'stop' }
  // views
  | { type: 'setView'; view: View }
  | { type: 'prevView' }
  | { type: 'nextView' }
  // tempo
  | { type: 'setTempo'; value: number }
  // instrument / effects (params addressed by plugin param id)
  | { type: 'chooseInstrument'; value: number }
  | { type: 'setInstrumentParam'; param: string; value: number }
  | { type: 'chooseEffectSlot'; value: number }
  | { type: 'chooseEffect'; value: number }
  | { type: 'setEffectParam'; param: string; value: number }
  // generic target write, e.g. a lesson modifier or widget bind
  | { type: 'setTarget'; path: string; value: number | string }
  | { type: 'toggleExploreAll' }
  // lessons
  | { type: 'lessonStart'; lessonId: string }
  | { type: 'lessonNext' }
  | { type: 'lessonBack' }
  | { type: 'lessonAnswer'; choice: number }
  | { type: 'lessonExit' }
  | { type: 'learnScroll'; value: number }
  // map mode / learn
  | { type: 'mapScroll'; value: number }
  | { type: 'mapLearnStart'; actionId: string } // arm learn for a bindable action id
  | { type: 'mapBind'; control: ControlName; action: Action }
  | { type: 'mapResetDefaults' }
  | { type: 'rerunSetup' }
  // setup
  | { type: 'setupStart' }
  | { type: 'setupCapture'; control: ControlName; raw: RawMidiBinding }
  | { type: 'setupFinish' }
  // save / load / export
  | { type: 'saveProject' }
  // no `project`: ask the file sink to open its picker; the sink dispatches again with the parsed project
  | { type: 'loadProject'; project?: Project }
  | { type: 'exportMidi' }
  | { type: 'exportWav'; seconds?: number };

export type ActionType = Action['type'];
