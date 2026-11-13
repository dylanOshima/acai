// Plugin API, controls and MIDI profile types shared by every unit. The v2 data model and the
// action vocabulary live in ./model (docs/mvp/specs/2026-11-13-groovebox-lab-design.md).

// ---- Plugin slot (shared by the v2 data model in ./model) ----
export type PluginSlot = { id: string; params: Record<string, number> };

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
