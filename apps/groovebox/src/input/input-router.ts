// Input router: picks the active input source. MPK when midi-input reports a connected device,
// otherwise screen. Forwards decoded events only from the active source and notifies on switch.
import type { DeviceStatus } from '../midi-input/device';
import type { DecodeResult } from '../midi-input/profile';

export type InputSource = 'mpk' | 'screen';

export type InputRouterOptions = {
  onEvent: (r: DecodeResult) => void; // events from the active source only
};

export type InputRouter = {
  readonly source: InputSource;
  onChange(fn: (source: InputSource) => void): () => void;
  setDeviceStatus(s: DeviceStatus): void; // feed midi-input onStatus (connect / disconnect)
  midi(r: DecodeResult): void; // feed midi-input onEvent
  screen(r: DecodeResult): void; // feed screen-input onEvent
};

export function createInputRouter(opts: InputRouterOptions): InputRouter {
  let source: InputSource = 'screen';
  const listeners = new Set<(s: InputSource) => void>();

  const switchTo = (next: InputSource) => {
    if (next === source) return;
    source = next;
    for (const fn of [...listeners]) fn(next);
  };

  return {
    get source() {
      return source;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    setDeviceStatus(s) {
      switchTo(s.state === 'connected' ? 'mpk' : 'screen');
    },
    midi(r) {
      if (source === 'mpk') opts.onEvent(r);
    },
    screen(r) {
      if (source === 'screen') opts.onEvent(r);
    },
  };
}
