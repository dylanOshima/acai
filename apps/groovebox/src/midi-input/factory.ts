// Built-in starting profiles for known controllers, chosen by the MIDI input's name.
//
// These are a *guess* at the factory default program, not verified on hardware. The setup
// screen never trusts them blindly: it asks for one pad press and one knob turn and only
// keeps a group (pads or knobs) if the device sends exactly what the guess expects. Anything
// that does not match falls back to capturing that group by hand. Transport buttons are left
// out on purpose (their factory messages are unknown) and are always captured.
import { KNOB_CONTROLS, PAD_CONTROLS } from '../types';
import type { ControlName, MidiProfile, RawMidiBinding } from '../types';

export type FactoryProfile = {
  id: string;
  label: string; // shown on the setup screen
  namePattern: RegExp; // matched against the Web MIDI input name
  profile: MidiProfile;
};

const note = (channel: number, number: number): RawMidiBinding => ({ type: 'note', channel, number });
const cc = (channel: number, number: number): RawMidiBinding => ({ type: 'cc', channel, number });

// Akai MPK Mini family default program (mk3 convention): pads on MIDI channel 10, Bank A
// notes 36-43 and Bank B notes 44-51; knobs absolute CC 70-77 on channel 1.
function mpkMiniBindings(): MidiProfile['bindings'] {
  const bindings: Partial<Record<ControlName, RawMidiBinding>> = {};
  PAD_CONTROLS.forEach((c, i) => { bindings[c] = note(9, 36 + i); });
  KNOB_CONTROLS.forEach((c, i) => { bindings[c] = cc(0, 70 + i); });
  return bindings;
}

export const FACTORY_PROFILES: FactoryProfile[] = [
  {
    id: 'mpk-mini-plus',
    label: 'AKAI MPK Mini Plus',
    namePattern: /mpk\s*mini\s*plus/i,
    profile: { version: 1, bindings: mpkMiniBindings() },
  },
];

export function factoryProfileFor(inputName: string | null | undefined): FactoryProfile | null {
  if (!inputName) return null;
  return FACTORY_PROFILES.find((f) => f.namePattern.test(inputName)) ?? null;
}
