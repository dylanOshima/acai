// Shared types for Açaí. See docs/mvp/specs/2026-11-13-acai-design.md.

// ---- Data model ----
export type NoteEvent = { t: number; dur: number; note: number; vel: number }; // seconds from clip start

export type QuantizeValue = 0 | 8 | 16 | 32;
export type LengthScale = 0.5 | 1 | 2;

export type Clip = {
  length: number; // seconds, as recorded
  events: NoteEvent[]; // raw, never mutated by sync/quantize
  volume: number;
  sync: boolean;
  quantize: QuantizeValue;
  lengthScale: LengthScale;
  transpose: number;
};

export type PluginSlot = { id: string; params: Record<string, number> };

export type Track = {
  instrument: PluginSlot;
  effects: (PluginSlot | null)[]; // 2 slots
  volume: number;
  clips: (Clip | null)[]; // index = scene, length 8
};

export type Project = { version: 1; tempo: number; tracks: Track[] }; // 8 tracks

export const NUM_TRACKS = 8;
export const NUM_SCENES = 8;
export const EFFECT_SLOTS = 2;

// ---- Plugin API ----
export type Param = { id: string; label: string; min: number; max: number; default: number };

export type InstrumentInstance = {
  output: AudioNode;
  noteOn(note: number, vel: number, time: number): void;
  noteOff(note: number, time: number): void;
  setParam(id: string, value: number, time: number): void;
  allNotesOff(): void;
  dispose(): void;
  /** Optional wheel inputs. pitchBend is -1..1, mod is 0..1. */
  pitchBend?(value: number, time: number): void;
  mod?(value: number, time: number): void;
  /** Optional drone: hold a tone without any key (lab). */
  hold?(on: boolean, time?: number): void;
};

export type EffectInstance = {
  input: AudioNode;
  output: AudioNode;
  setParam(id: string, value: number, time: number): void;
  dispose(): void;
};

export type InstrumentPlugin = {
  kind: 'instrument';
  id: string;
  name: string;
  params: Param[];
  load?(ctx: BaseAudioContext): Promise<void>;
  create(ctx: BaseAudioContext): InstrumentInstance;
};

export type EffectPlugin = {
  kind: 'effect';
  id: string;
  name: string;
  params: Param[];
  load?(ctx: BaseAudioContext): Promise<void>;
  create(ctx: BaseAudioContext): EffectInstance;
};

export type Plugin = InstrumentPlugin | EffectPlugin;

// ---- Controls ----
export type PadControl =
  | 'pad.a1' | 'pad.a2' | 'pad.a3' | 'pad.a4' | 'pad.a5' | 'pad.a6' | 'pad.a7' | 'pad.a8'
  | 'pad.b1' | 'pad.b2' | 'pad.b3' | 'pad.b4' | 'pad.b5' | 'pad.b6' | 'pad.b7' | 'pad.b8';
export type KnobControl =
  | 'knob.1' | 'knob.2' | 'knob.3' | 'knob.4' | 'knob.5' | 'knob.6' | 'knob.7' | 'knob.8';
export type TransportControl = 'rew' | 'ff' | 'stop' | 'play' | 'rec';
export type ControlName = PadControl | KnobControl | TransportControl;

export const PAD_CONTROLS: PadControl[] = [
  'pad.a1', 'pad.a2', 'pad.a3', 'pad.a4', 'pad.a5', 'pad.a6', 'pad.a7', 'pad.a8',
  'pad.b1', 'pad.b2', 'pad.b3', 'pad.b4', 'pad.b5', 'pad.b6', 'pad.b7', 'pad.b8',
];
export const KNOB_CONTROLS: KnobControl[] = [
  'knob.1', 'knob.2', 'knob.3', 'knob.4', 'knob.5', 'knob.6', 'knob.7', 'knob.8',
];
export const TRANSPORT_CONTROLS: TransportControl[] = ['rew', 'ff', 'stop', 'play', 'rec'];
export const ALL_CONTROLS: ControlName[] = [...PAD_CONTROLS, ...KNOB_CONTROLS, ...TRANSPORT_CONTROLS];

// press carries velocity (pads); value is a knob position normalised 0..1
// (relative knobs are accumulated into 0..1 by midi-input).
export type ControlEvent =
  | { control: ControlName; type: 'press'; velocity?: number }
  | { control: ControlName; type: 'release' }
  | { control: ControlName; type: 'value'; value: number };

// ---- Modes ----
export type Mode = 'clip' | 'mixer' | 'instrument' | 'fx' | 'map';
export const MODES: Mode[] = ['clip', 'mixer', 'instrument', 'fx', 'map'];

// ---- Setup / MIDI profile ----
export type RawMidiBinding = {
  type: 'note' | 'cc' | 'pitchbend' | 'program';
  channel: number; // 0-15
  number: number; // note or controller number
  relative?: boolean; // knobs only: relative encoding detected
};

export type MidiProfile = {
  version: 1;
  bindings: Partial<Record<ControlName, RawMidiBinding>>;
};

// ---- Actions ----
// Knob-driven "set" actions carry a normalised value 0..1; the reducer maps it to the
// real range for the target.
export type Action =
  // selection and launching
  | { type: 'selectTrack'; track: number }
  | { type: 'toggleTrackClip'; track: number } // tap selected track again: stop/restart its clip in current scene
  | { type: 'launchScene'; scene: number }
  | { type: 'selectScene'; scene: number }
  // recording
  | { type: 'recPress' } // empty cell: start/stop recording; clip: toggle overdub
  | { type: 'recHold'; held: boolean } // rec held modifier (hold rec + track pad clears)
  | { type: 'clearClip'; track: number; scene: number }
  | { type: 'undo' }
  // transport
  | { type: 'play' }
  | { type: 'stop' }
  // modes
  | { type: 'setMode'; mode: Mode }
  | { type: 'prevMode' }
  | { type: 'nextMode' }
  // clip-mode knobs
  | { type: 'setClipVolume'; value: number }
  | { type: 'setClipSync'; value: number }
  | { type: 'setClipQuantize'; value: number }
  | { type: 'setClipLength'; value: number }
  | { type: 'setClipTranspose'; value: number }
  // tempo
  | { type: 'setTempo'; value: number }
  | { type: 'tempoFromClip' }
  // mixer / instrument / fx
  | { type: 'setTrackVolume'; track: number; value: number }
  | { type: 'chooseInstrument'; value: number }
  | { type: 'setInstrumentParam'; index: number; value: number }
  | { type: 'chooseEffectSlot'; value: number }
  | { type: 'chooseEffect'; value: number }
  | { type: 'setEffectParam'; index: number; value: number }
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
  // save / export
  | { type: 'saveProject' }
  // no `project`: ask the file sink to open its picker; the sink dispatches again with the parsed project
  | { type: 'loadProject'; project?: Project }
  | { type: 'exportMidi' }
  | { type: 'exportWav'; seconds?: number }
  // recorder hands a finished clip to the session (appended by T002)
  | { type: 'setClip'; track: number; scene: number; clip: Clip };

export type ActionType = Action['type'];
