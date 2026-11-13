// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createScreenInput } from '../src/input/screen-input';
import type { ScreenInput } from '../src/input/screen-input';
import type { DecodeResult } from '../src/midi-input/profile';

let si: ScreenInput | null = null;
afterEach(() => si?.stop());

function setup() {
  const out: DecodeResult[] = [];
  si = createScreenInput({ onEvent: (r) => out.push(r), target: window });
  return out;
}
const key = (type: 'keydown' | 'keyup', k: string, init: KeyboardEventInit = {}, el: EventTarget = window) =>
  el.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, ...init }));
const tap = (k: string) => { key('keydown', k); key('keyup', k); };
const presses = (out: DecodeResult[]) =>
  out.flatMap((r) => (r.kind === 'control' && r.event.type === 'press' ? [r.event.control] : []));

describe('screen-input', () => {
  it('z plays note 60 on/off at base octave 4', () => {
    const out = setup();
    tap('z');
    expect(out).toEqual([{ kind: 'noteOn', note: 60, velocity: 100 }, { kind: 'noteOff', note: 60 }]);
  });
  it('Shift+H is reserved for the lesson card toggle and plays no note; h still plays', () => {
    const out = setup();
    key('keydown', 'H', { shiftKey: true }); key('keyup', 'H', { shiftKey: true });
    expect(out).toEqual([]);
    tap('h');
    expect(out[0]).toMatchObject({ kind: 'noteOn', note: 68 });
  });
  it('. shifts up an octave, , shifts down', () => {
    const out = setup();
    tap('.'); tap('z');
    expect(out[0]).toMatchObject({ kind: 'noteOn', note: 72 });
    tap(','); tap(','); tap('z');
    expect(out[2]).toMatchObject({ kind: 'noteOn', note: 48 });
  });
  it('note off matches the note that started even if octave changed while held', () => {
    const out = setup();
    key('keydown', 'z'); tap('.'); key('keyup', 'z');
    expect(out[1]).toEqual({ kind: 'noteOff', note: 60 });
  });
  it('1 emits pad.a1 press/release and q emits pad.b1', () => {
    const out = setup();
    tap('1'); tap('q');
    expect(out.map((r) => r.kind === 'control' && `${r.event.control}:${r.event.type}`)).toEqual([
      'pad.a1:press', 'pad.a1:release', 'pad.b1:press', 'pad.b1:release',
    ]);
  });
  it('Space emits play then stop on second press', () => {
    const out = setup();
    tap(' '); tap(' ');
    expect(presses(out)).toEqual(['play', 'stop']);
  });
  it('o / [ / ] map to rec / rew / ff', () => {
    const out = setup();
    tap('o'); tap('['); tap(']');
    expect(presses(out)).toEqual(['rec', 'rew', 'ff']);
  });
  it('ignores key repeat', () => {
    const out = setup();
    key('keydown', 'z'); key('keydown', 'z', { repeat: true }); key('keydown', 'z', { repeat: true });
    expect(out).toHaveLength(1);
  });
  it('ignores keys typed into inputs', () => {
    const out = setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    key('keydown', 'z', {}, input);
    expect(out).toHaveLength(0);
  });
  it('emit helpers: knob value clamped 0..1, step click presses a pad', () => {
    const out = setup();
    si!.knob(3, 1.5);
    si!.step(9);
    expect(out[0]).toEqual({ kind: 'control', event: { control: 'knob.3', type: 'value', value: 1 } });
    expect(out[1]).toMatchObject({ kind: 'control', event: { control: 'pad.b2', type: 'press' } });
  });
});
