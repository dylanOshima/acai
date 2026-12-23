// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { mountSetup } from '../src/ui/setup';

// Arbitrary synthetic numbers; nothing here reflects real hardware.
const noteOn = (ch: number, n: number, v: number) => [0x90 | ch, n, v];
const cc = (ch: number, n: number, v: number) => [0xb0 | ch, n, v];

let root: HTMLElement;
const prompt = () => root.querySelector('[data-role="prompt"]')?.textContent ?? '';
const heading = () => root.querySelector('[data-role="control"]')?.textContent ?? '';
const notice = () => root.querySelector('[data-role="notice"]')?.textContent ?? '';
const captured = () => [...root.querySelectorAll('[data-role="captured"] li')].map((li) => li.textContent);

describe('setup screen', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.append(root);
  });

  it('prompts each control in turn, advances on capture and on skip', async () => {
    const screen = mountSetup(root, { controls: ['pad.a1', 'pad.a2', 'knob.1', 'play'] });
    expect(heading()).toBe('Pad 1 (Bank A)');
    expect(prompt()).toContain('Pad Bank A');

    screen.feed(noteOn(9, 40, 100));
    expect(heading()).toBe('Pad 2 (Bank A)');
    expect(prompt()).toBe('Hit pad 2.');
    expect(captured()).toEqual(['Pad 1 (Bank A): note ch 10 #40']);

    screen.skip();
    expect(heading()).toBe('Knob 1');
    expect(prompt()).toContain('Turn knob 1');

    for (const v of [10, 11, 12, 13]) screen.feed(cc(0, 21, v));
    expect(heading()).toBe('Play (▶) button');

    screen.feed(cc(0, 118, 127));
    expect(prompt()).toContain('Setup complete');
    expect(captured()).toContain('Knob 1: cc ch 1 #21');

    const profile = await screen.done;
    expect(profile).toEqual({
      version: 1,
      bindings: {
        'pad.a1': { type: 'note', channel: 9, number: 40 },
        'knob.1': { type: 'cc', channel: 0, number: 21 },
        play: { type: 'cc', channel: 0, number: 118 },
      },
    });
  });

  it('resolves with a relative flag for knobs that send two-complement deltas', async () => {
    const screen = mountSetup(root, { controls: ['knob.1'] });
    for (const v of [1, 127, 1, 2]) screen.feed(cc(3, 7, v));
    const profile = await screen.done;
    expect(profile.bindings['knob.1']).toEqual({ type: 'cc', channel: 3, number: 7, relative: true });
  });

  it('ignores messages once setup is complete and reports the current control', async () => {
    const screen = mountSetup(root, { controls: ['rec'] });
    expect(screen.current()).toBe('rec');
    screen.feed(cc(0, 119, 127));
    expect(screen.current()).toBeNull();
    const first = await screen.done;
    screen.feed(cc(0, 60, 127));
    expect(await screen.done).toBe(first);
    expect(first.bindings).toEqual({ rec: { type: 'cc', channel: 0, number: 119 } });
  });

  it('does not let one physical control claim two names', () => {
    const screen = mountSetup(root, { controls: ['pad.a1', 'pad.a2'] });
    screen.feed(noteOn(0, 36, 90));
    screen.feed(noteOn(0, 36, 90));
    expect(heading()).toBe('Pad 2 (Bank A)');
    expect(captured()).toEqual(['Pad 1 (Bank A): note ch 1 #36']);
    expect(notice()).toBe('');
  });

  it('says which control a repeated press already belongs to, and hints at the bank', () => {
    const screen = mountSetup(root, { controls: ['pad.a1', 'knob.1', 'pad.b1'] });
    screen.feed(noteOn(9, 36, 90));
    for (const v of [10, 20, 30, 40]) screen.feed(cc(0, 21, v));
    expect(heading()).toBe('Pad 1 (Bank B)');
    expect(prompt()).toContain('switch to Bank B');
    screen.feed(noteOn(9, 36, 90)); // still on Bank A
    expect(notice()).toContain('already set as Pad 1 (Bank A)');
    expect(notice()).toContain('pad bank');
    screen.feed(noteOn(9, 44, 90));
    expect(screen.current()).toBeNull();
  });

  it('does not nag about a knob that is still being turned after its step', () => {
    const screen = mountSetup(root, { controls: ['knob.1', 'rec'] });
    for (const v of [10, 20, 30, 40, 50, 60]) screen.feed(cc(0, 21, v));
    expect(heading()).toBe('Record (●) button');
    expect(notice()).toBe('');
  });

  describe('with a factory candidate', () => {
    const candidate = {
      version: 1 as const,
      bindings: {
        'pad.a1': { type: 'note' as const, channel: 9, number: 36 },
        'pad.a2': { type: 'note' as const, channel: 9, number: 37 },
        'knob.1': { type: 'cc' as const, channel: 0, number: 70 },
        'knob.2': { type: 'cc' as const, channel: 0, number: 71 },
      },
    };
    const controls = ['pad.a1', 'pad.a2', 'knob.1', 'knob.2', 'rec'] as const;

    it('sets a whole group from one matching touch', async () => {
      const screen = mountSetup(root, { controls: [...controls], candidate, deviceLabel: 'Test Pad' });
      expect(heading()).toBe('Quick check: pads');
      expect(prompt()).toContain('Test Pad detected');
      expect(root.querySelector('[data-role="skip"]')?.textContent).toBe('Set up pads by hand');
      expect(root.querySelector('[data-role="progress"]')?.textContent).toBe('Step 1 of 3');

      screen.feed(noteOn(9, 36, 100));
      expect(notice()).toContain('all 2 pads are set');
      expect(heading()).toBe('Quick check: knobs');
      screen.feed(cc(0, 70, 64));
      expect(notice()).toContain('all 2 knobs are set');
      screen.feed(cc(0, 70, 65)); // still turning
      expect(notice()).toBe('');
      expect(heading()).toBe('Record (●) button');
      screen.feed(cc(0, 119, 127));
      const profile = await screen.done;
      expect(profile.bindings).toEqual({ ...candidate.bindings, rec: { type: 'cc', channel: 0, number: 119 } });
    });

    it('falls back to one-at-a-time capture when the device does not match', async () => {
      const screen = mountSetup(root, { controls: [...controls], candidate });
      screen.feed(noteOn(0, 48, 100)); // pads on another program
      expect(notice()).toContain("isn't on the factory layout");
      expect(heading()).toBe('Pad 2 (Bank A)');
      screen.feed(noteOn(0, 49, 100));
      expect(heading()).toBe('Quick check: knobs');
      screen.skip(); // set knobs up by hand
      expect(heading()).toBe('Knob 1');
      for (const v of [1, 2, 3, 4]) screen.feed(cc(0, 21, v * 10));
      for (const v of [1, 2, 3, 4]) screen.feed(cc(0, 22, v * 10));
      screen.skip(); // rec
      const profile = await screen.done;
      expect(profile.bindings).toEqual({
        'pad.a1': { type: 'note', channel: 0, number: 48 },
        'pad.a2': { type: 'note', channel: 0, number: 49 },
        'knob.1': { type: 'cc', channel: 0, number: 21 },
        'knob.2': { type: 'cc', channel: 0, number: 22 },
      });
    });
  });
});
