// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { mountSetup } from '../src/ui/setup';

// Arbitrary synthetic numbers; nothing here reflects real hardware.
const noteOn = (ch: number, n: number, v: number) => [0x90 | ch, n, v];
const cc = (ch: number, n: number, v: number) => [0xb0 | ch, n, v];

let root: HTMLElement;
const prompt = () => root.querySelector('[data-role="prompt"]')?.textContent ?? '';
const captured = () => [...root.querySelectorAll('[data-role="captured"] li')].map((li) => li.textContent);

describe('setup screen', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    root = document.createElement('div');
    document.body.append(root);
  });

  it('prompts each control in turn, advances on capture and on skip', async () => {
    const screen = mountSetup(root, { controls: ['pad.a1', 'pad.a2', 'knob.1', 'play'] });
    expect(prompt()).toContain('pad.a1');

    screen.feed(noteOn(9, 40, 100));
    expect(prompt()).toContain('pad.a2');
    expect(captured()).toEqual(['pad.a1: note ch 10 #40']);

    screen.skip();
    expect(prompt()).toContain('knob.1');

    for (const v of [10, 11, 12, 13]) screen.feed(cc(0, 21, v));
    expect(prompt()).toContain('play');

    screen.feed(cc(0, 118, 127));
    expect(prompt()).toContain('Setup complete');
    expect(captured()).toContain('knob.1: cc ch 1 #21');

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
    expect(prompt()).toContain('pad.a2');
    expect(captured()).toEqual(['pad.a1: note ch 1 #36']);
  });
});
