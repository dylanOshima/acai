// Web MIDI shell: picks the controller input, tracks hot-plug, feeds bytes through decode().
// MIDI access and storage are injected so tests can fake them. Contains no device-specific numbers.
import type { ControlName } from '../types';
import { decode } from './profile';
import type { DecodeResult, DeviceProfile, RawMessage } from './profile';

export const PROFILE_KEY = 'acai.midiProfile';

export type MidiInputLike = {
  id: string;
  name?: string | null;
  type?: string;
  state?: string;
  onmidimessage: ((e: { data?: Uint8Array | null }) => void) | null;
};
export type MidiAccessLike = {
  inputs: { values(): Iterable<MidiInputLike> };
  onstatechange: ((e?: unknown) => void) | null;
};
export type StorageLike = { getItem(k: string): string | null; setItem(k: string, v: string): void };

export type DeviceStatus =
  | { state: 'unsupported' } // no Web MIDI in this browser
  | { state: 'denied' } // permission refused
  | { state: 'disconnected' } // no input available (waiting for plug-in)
  | { state: 'connected'; name: string };

export type MidiDeviceOptions = {
  requestAccess?: () => Promise<MidiAccessLike>;
  storage?: StorageLike;
  namePattern?: RegExp; // preferred input name; falls back to the first input
  onStatus?: (s: DeviceStatus) => void;
  onEvent?: (r: DecodeResult) => void; // decoded messages (ignored ones are not forwarded)
  onRaw?: (bytes: Uint8Array) => void; // raw messages while no profile exists or capture is on
  onUnmapped?: (m: RawMessage) => void; // valid messages the profile does not recognise
};

export type MidiDevice = {
  start(): Promise<DeviceStatus>;
  stop(): void;
  status(): DeviceStatus;
  loadProfile(): DeviceProfile | null;
  saveProfile(p: DeviceProfile): void;
  setProfile(p: DeviceProfile | null): void;
  setCapture(on: boolean): void; // route raw messages to onRaw even when a profile exists (setup/learn)
};

export function browserRequestAccess(): (() => Promise<MidiAccessLike>) | undefined {
  const nav = (globalThis as { navigator?: { requestMIDIAccess?: () => Promise<unknown> } }).navigator;
  return nav?.requestMIDIAccess ? () => nav.requestMIDIAccess!() as Promise<MidiAccessLike> : undefined;
}

export function createMidiDevice(opts: MidiDeviceOptions = {}): MidiDevice {
  const requestAccess = 'requestAccess' in opts ? opts.requestAccess : browserRequestAccess();
  const storage = opts.storage ?? (globalThis as { localStorage?: StorageLike }).localStorage;
  const pattern = opts.namePattern ?? /mpk/i;
  let access: MidiAccessLike | null = null;
  let current: MidiInputLike | null = null;
  let profile: DeviceProfile | null = null;
  let profileLoaded = false;
  let capture = false;
  let lastStatus: DeviceStatus = { state: 'disconnected' };
  const positions: Partial<Record<ControlName, number>> = {};

  const setStatus = (s: DeviceStatus) => {
    lastStatus = s;
    opts.onStatus?.(s);
  };

  const loadProfile = (): DeviceProfile | null => {
    try {
      const raw = storage?.getItem(PROFILE_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw) as DeviceProfile;
      return p && p.version === 1 && p.bindings && typeof p.bindings === 'object' ? p : null;
    } catch {
      return null;
    }
  };
  const currentProfile = () => {
    if (!profileLoaded) {
      profile = loadProfile();
      profileLoaded = true;
    }
    return profile;
  };

  const onMessage = (e: { data?: Uint8Array | null }) => {
    const bytes = e.data;
    if (!bytes) return;
    const p = currentProfile();
    if (!p || capture) {
      opts.onRaw?.(bytes);
      return;
    }
    const r = decode(p, bytes, positions);
    if (r.kind === 'ignored') {
      if (r.raw) opts.onUnmapped?.(r.raw);
      return;
    }
    if (r.kind === 'control' && r.event.type === 'value') positions[r.event.control] = r.event.value;
    opts.onEvent?.(r);
  };

  const detach = () => {
    if (current) current.onmidimessage = null;
    current = null;
  };

  const refresh = () => {
    if (!access) return;
    const live = [...access.inputs.values()].filter((i) => i.state !== 'disconnected');
    const pick = live.find((i) => pattern.test(i.name ?? '')) ?? live[0] ?? null;
    if (pick && pick === current) return;
    detach();
    if (!pick) {
      setStatus({ state: 'disconnected' });
      return;
    }
    current = pick;
    pick.onmidimessage = onMessage;
    setStatus({ state: 'connected', name: pick.name ?? 'MIDI input' });
  };

  return {
    async start() {
      if (!requestAccess) {
        setStatus({ state: 'unsupported' });
        return lastStatus;
      }
      try {
        access = await requestAccess();
      } catch {
        setStatus({ state: 'denied' });
        return lastStatus;
      }
      access.onstatechange = refresh;
      refresh();
      return lastStatus;
    },
    stop() {
      detach();
      if (access) access.onstatechange = null;
      access = null;
    },
    status: () => lastStatus,
    loadProfile,
    saveProfile(p) {
      storage?.setItem(PROFILE_KEY, JSON.stringify(p));
      profile = p;
      profileLoaded = true;
      for (const k of Object.keys(positions)) delete positions[k as ControlName];
    },
    setProfile(p) {
      profile = p;
      profileLoaded = true;
    },
    setCapture(on) {
      capture = on;
    },
  };
}
