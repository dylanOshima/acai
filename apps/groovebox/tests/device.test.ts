import { describe, expect, it } from 'vitest';
import { createMidiDevice, PROFILE_KEY } from '../src/midi-input/device';
import type { DeviceStatus, MidiAccessLike, MidiInputLike, StorageLike } from '../src/midi-input/device';
import type { DeviceProfile } from '../src/midi-input/profile';

type FakeInput = MidiInputLike & { emit(b: number[]): void; state: 'connected' | 'disconnected' };
function fakeInput(id: string, name: string): FakeInput {
  return {
    id, name, state: 'connected', onmidimessage: null,
    emit(b) { this.onmidimessage?.({ data: new Uint8Array(b) }); },
  };
}
function fakeAccess(list: FakeInput[]) {
  const map = new Map(list.map((i) => [i.id, i]));
  return {
    inputs: map,
    onstatechange: null as null | (() => void),
    change() { this.onstatechange?.(); },
  } satisfies MidiAccessLike & { change(): void };
}
const memStorage = (init: Record<string, string> = {}): StorageLike & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};
const profile: DeviceProfile = {
  version: 1,
  bindings: {
    'pad.a1': { type: 'note', channel: 9, number: 36 },
    'knob.1': { type: 'cc', channel: 0, number: 70, relative: true },
  },
};
const stored = () => memStorage({ [PROFILE_KEY]: JSON.stringify(profile) });

describe('midi device shell', () => {
  it('reports unsupported when no MIDI access exists', async () => {
    const statuses: DeviceStatus[] = [];
    const dev = createMidiDevice({ requestAccess: undefined, storage: memStorage(), onStatus: (s) => statuses.push(s) });
    await dev.start();
    expect(statuses.at(-1)).toEqual({ state: 'unsupported' });
  });

  it('reports denied when permission is refused', async () => {
    const statuses: DeviceStatus[] = [];
    const dev = createMidiDevice({ requestAccess: () => Promise.reject(new Error('no')), storage: memStorage(), onStatus: (s) => statuses.push(s) });
    await dev.start();
    expect(statuses.at(-1)).toEqual({ state: 'denied' });
  });

  it('prefers the MPK by name, else the first input', async () => {
    const a = fakeInput('a', 'Other Synth'), b = fakeInput('b', 'MPK Mini Plus'), c = fakeInput('c', 'Foo');
    const statuses: DeviceStatus[] = [];
    await createMidiDevice({ requestAccess: async () => fakeAccess([a, b]), storage: memStorage(), onStatus: (s) => statuses.push(s) }).start();
    expect(statuses.at(-1)).toEqual({ state: 'connected', name: 'MPK Mini Plus' });
    await createMidiDevice({ requestAccess: async () => fakeAccess([c, a]), storage: memStorage(), onStatus: (s) => statuses.push(s) }).start();
    expect(statuses.at(-1)).toEqual({ state: 'connected', name: 'Foo' });
  });

  it('decodes messages, accumulating relative knobs', async () => {
    const mpk = fakeInput('b', 'MPK Mini Plus');
    const events: any[] = [];
    await createMidiDevice({ requestAccess: async () => fakeAccess([mpk]), storage: stored(), onEvent: (r) => events.push(r) }).start();
    mpk.emit([0x99, 36, 127]);
    mpk.emit([0xb0, 70, 1]);
    mpk.emit([0xb0, 70, 1]);
    mpk.emit([0x90, 60, 100]);
    expect(events[0]).toEqual({ kind: 'control', event: { control: 'pad.a1', type: 'press', velocity: 127 } });
    expect(events[1].event.value).toBeCloseTo(0.5 + 1 / 127);
    expect(events[2].event.value).toBeCloseTo(0.5 + 2 / 127);
    expect(events[3]).toMatchObject({ kind: 'noteOn', note: 60, velocity: 100 });
  });

  it('reports messages the profile does not recognise to onUnmapped, not onEvent', async () => {
    const mpk = fakeInput('b', 'MPK Mini Plus');
    const events: any[] = [];
    const unmapped: any[] = [];
    await createMidiDevice({
      requestAccess: async () => fakeAccess([mpk]),
      storage: stored(),
      onEvent: (r) => events.push(r),
      onUnmapped: (m) => unmapped.push(m),
    }).start();
    mpk.emit([0xb0, 21, 64]); // a CC no control is bound to
    expect(events).toEqual([]);
    expect(unmapped).toEqual([{ type: 'cc', channel: 0, number: 21, value: 64 }]);
  });

  it('hands raw bytes to onRaw when there is no profile, or in capture mode', async () => {
    const mpk = fakeInput('b', 'MPK');
    const raw: number[][] = [];
    const events: unknown[] = [];
    const dev = createMidiDevice({ requestAccess: async () => fakeAccess([mpk]), storage: memStorage(), onRaw: (b) => raw.push([...b]), onEvent: (r) => events.push(r) });
    await dev.start();
    mpk.emit([0x90, 60, 100]);
    expect(raw).toEqual([[0x90, 60, 100]]);
    expect(events).toEqual([]);
    dev.saveProfile(profile);
    mpk.emit([0x90, 60, 100]);
    expect(events).toHaveLength(1);
    dev.setCapture(true);
    mpk.emit([0x90, 61, 100]);
    expect(raw).toHaveLength(2);
    expect(events).toHaveLength(1);
  });

  it('handles disconnect and automatic reconnect', async () => {
    const mpk = fakeInput('b', 'MPK Mini Plus');
    const access = fakeAccess([mpk]);
    const statuses: DeviceStatus[] = [];
    const events: unknown[] = [];
    await createMidiDevice({ requestAccess: async () => access, storage: stored(), onStatus: (s) => statuses.push(s), onEvent: (r) => events.push(r) }).start();
    mpk.state = 'disconnected';
    access.change();
    expect(statuses.at(-1)).toEqual({ state: 'disconnected' });
    mpk.emit([0x90, 60, 100]);
    expect(events).toHaveLength(0);
    mpk.state = 'connected';
    access.change();
    expect(statuses.at(-1)).toEqual({ state: 'connected', name: 'MPK Mini Plus' });
    mpk.emit([0x90, 60, 100]);
    expect(events).toHaveLength(1);
    // replugged as a new port object
    const fresh = fakeInput('n', 'MPK Mini Plus');
    access.inputs.set('n', fresh);
    mpk.state = 'disconnected';
    access.change();
    fresh.emit([0x90, 62, 90]);
    expect(events).toHaveLength(2);
  });

  it('loads and saves the profile, rejecting corrupt data', () => {
    const st = memStorage();
    const dev = createMidiDevice({ requestAccess: undefined, storage: st });
    expect(dev.loadProfile()).toBeNull();
    dev.saveProfile(profile);
    expect(JSON.parse(st.data[PROFILE_KEY])).toEqual(profile);
    expect(dev.loadProfile()).toEqual(profile);
    st.data[PROFILE_KEY] = '{bad';
    expect(dev.loadProfile()).toBeNull();
    st.data[PROFILE_KEY] = JSON.stringify({ version: 2, bindings: {} });
    expect(dev.loadProfile()).toBeNull();
  });
});
