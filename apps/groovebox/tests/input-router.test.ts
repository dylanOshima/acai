import { describe, expect, it } from 'vitest';
import { createInputRouter } from '../src/input/input-router';
import type { DecodeResult } from '../src/midi-input/profile';

const connected = { state: 'connected' as const, name: 'MPK mini' };
const disconnected = { state: 'disconnected' as const };
const note = (n: number): DecodeResult => ({ kind: 'noteOn', note: n, velocity: 100 });

function setup() {
  const out: DecodeResult[] = [];
  const changes: string[] = [];
  const router = createInputRouter({ onEvent: (r) => out.push(r) });
  router.onChange((s) => changes.push(s));
  return { router, out, changes };
}

describe('input-router', () => {
  it('starts as screen with no device', () => {
    const { router, changes } = setup();
    expect(router.source).toBe('screen');
    expect(changes).toEqual([]);
  });

  it('switches to mpk on connect and drops screen events', () => {
    const { router, out, changes } = setup();
    router.setDeviceStatus(connected);
    expect(router.source).toBe('mpk');
    expect(changes).toEqual(['mpk']);
    router.screen(note(60));
    expect(out).toEqual([]);
    router.midi(note(64));
    expect(out).toEqual([note(64)]);
  });

  it('switches back to screen on disconnect and notifies onChange', () => {
    const { router, out, changes } = setup();
    router.setDeviceStatus(connected);
    router.setDeviceStatus(disconnected);
    expect(router.source).toBe('screen');
    expect(changes).toEqual(['mpk', 'screen']);
    router.midi(note(64));
    expect(out).toEqual([]);
    router.screen(note(60));
    expect(out).toEqual([note(60)]);
  });

  it('treats denied and unsupported as screen', () => {
    const { router } = setup();
    router.setDeviceStatus(connected);
    router.setDeviceStatus({ state: 'denied' });
    expect(router.source).toBe('screen');
    router.setDeviceStatus(connected);
    router.setDeviceStatus({ state: 'unsupported' });
    expect(router.source).toBe('screen');
  });

  it('does not notify when the source does not change', () => {
    const { router, changes } = setup();
    router.setDeviceStatus(disconnected);
    router.setDeviceStatus(connected);
    router.setDeviceStatus({ state: 'connected', name: 'other' });
    expect(changes).toEqual(['mpk']);
  });

  it('unsubscribes onChange listeners', () => {
    const { router } = setup();
    const seen: string[] = [];
    const off = router.onChange((s) => seen.push(s));
    off();
    router.setDeviceStatus(connected);
    expect(seen).toEqual([]);
  });
});
