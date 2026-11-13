import { describe, expect, it } from 'vitest';
import { autoHighlight, mergedHighlight } from '../src/lesson/highlight';
import type { Step } from '../src/lesson/types';

const base: Step = { id: 's', kind: 'hear', title: 't', body: 'b' };
const st = (p: Partial<Step> | Record<string, unknown>) => ({ ...base, ...p }) as Step;
const un = { quizAnswer: null };

describe('autoHighlight', () => {
  it('knobAssign lights the knob', () => {
    expect(autoHighlight(st({ modifiers: [{ type: 'knobAssign', knob: 3, target: 'x' }] }), un, false)).toEqual(['knob.3']);
  });
  it('unanswered quiz lights b1..bN, answered does not', () => {
    const s = st({ quiz: { question: 'q', choices: ['a', 'b', 'c'] } });
    expect(autoHighlight(s, un, false)).toEqual(['pad.b1', 'pad.b2', 'pad.b3']);
    expect(autoHighlight(s, { quizAnswer: 1 }, false)).toEqual([]);
  });
  it('canAdvance lights pad.b8', () => {
    expect(autoHighlight(base, un, true)).toEqual(['pad.b8']);
    expect(autoHighlight(base, un, false)).toEqual([]);
  });
  it('key-expecting steps light keys', () => {
    expect(autoHighlight(st({ check: { op: 'noteOn' } }), un, false)).toEqual(['keys']);
    expect(autoHighlight(st({ kind: 'play' }), un, false)).toEqual(['keys']);
    for (const op of ['notesPlayed', 'interval', 'pitchClasses']) {
      expect(autoHighlight(st({ check: { op } }), un, false)).toEqual(['keys']);
    }
    expect(autoHighlight(st({ check: { op: 'all', conds: [{ op: 'elapsed', s: 1 }, { op: 'noteOn' }] } }), un, false)).toEqual(['keys']);
    expect(autoHighlight(st({ check: { op: 'elapsed', s: 1 } }), un, false)).toEqual([]);
  });
  it('merges with step.highlight without duplicates', () => {
    const lesson = { steps: [st({ kind: 'play', highlight: ['keys', 'transport.rec'] })] } as never;
    expect(mergedHighlight(lesson, 0, un as never, false)).toEqual(['keys', 'transport.rec']);
  });
});
