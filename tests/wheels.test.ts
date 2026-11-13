// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import { createApp } from '../src/app';
import { createPluginRegistry } from '../src/engine/plugins';
import { PROFILE_KEY } from '../src/midi-input/device';
import type { MidiAccessLike, MidiInputLike } from '../src/midi-input/device';
import type { DeviceProfile } from '../src/midi-input/profile';
import { AUTOSAVE_KEY, parseProject } from '../src/session/storage';
import { ALL_CONTROLS, type ControlName, type InstrumentPlugin, type RawMidiBinding } from '../src/types';

// ---- fakes ----
type FakeInput = MidiInputLike & { emit(b: number[]): void; state: 'connected' | 'disconnected' };
function fakeInput(): FakeInput {
  return {
    id: 'in', name: 'MPK Mini Plus', state: 'connected', onmidimessage: null,
    emit(b) { this.onmidimessage?.({ data: new Uint8Array(b) }); },
  };
}
function fakeAccess(input: FakeInput) {
  return {
    inputs: new Map([[input.id, input]]),
    onstatechange: null as null | (() => void),
    change() { this.onstatechange?.(); },
  } satisfies MidiAccessLike & { change(): void };
}
const memStorage = (init: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...init };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

// A made-up controller: pads are notes on channel 10, knobs and transport are CCs on channel 1.
const bindings: Partial<Record<ControlName, RawMidiBinding>> = {};
ALL_CONTROLS.forEach((c, i) => {
  bindings[c] = c.startsWith('pad.')
    ? { type: 'note', channel: 9, number: 36 + i }
    : { type: 'cc', channel: 0, number: 20 + i };
});
const profile: DeviceProfile = { version: 1, bindings };


function wheelInstrument(log: string[]): InstrumentPlugin {
  return {
    kind: 'instrument', id: 'fm4', name: 'Spy', params: [{ id: 'level', label: 'Level', min: 0, max: 1, default: 0.5 }],
    create(c) {
      const g = c.createGain();
      return {
        output: g, noteOn: () => {}, noteOff: () => {}, setParam: () => {}, allNotesOff: () => {}, dispose: () => g.disconnect(),
        pitchBend: (v, time) => log.push(`bend ${v.toFixed(3)} ${time}`),
        mod: (v, time) => log.push(`mod ${v.toFixed(3)} ${time}`),
      };
    },
  };
}

describe('wheels', () => {
  it('routes a decoded pitch-bend and mod-wheel message to the selected track instrument', async () => {
    const input = fakeInput();
    const access = fakeAccess(input);
    const log: string[] = [];
    const app = createApp({
      root: document.createElement('div'),
      ctx: new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext,
      requestAccess: async () => access,
      storage: memStorage({ [PROFILE_KEY]: JSON.stringify(profile) }),
      clock: () => 7,
      registry: createPluginRegistry([wheelInstrument(log)]),
      tickMs: 0,
    });
    await app.start();
    input.emit([0xe0, 0x7f, 0x7f]); // full bend up
    input.emit([0xb0, 1, 127]); // CC1 = mod wheel
    expect(log).toEqual(['bend 1.000 7', 'mod 1.000 7']);
  });
});
