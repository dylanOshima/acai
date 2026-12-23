import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONDITION_OPS, MODIFIER_TYPES } from '../src/lesson/types';

// The lesson author guide must name every condition op and modifier type the protocol defines,
// so a new op or modifier cannot ship without documentation.
const README = readFileSync(new URL('../lessons/README.md', import.meta.url), 'utf8');

describe('lessons/README.md', () => {
  it('has the sections authors are pointed to', () => {
    for (const heading of ['Rules', 'Step anatomy', 'Conditions', 'Modifiers', 'Paths', 'Concepts', 'Testing a lesson']) {
      expect(README).toMatch(new RegExp(`^## ${heading}$`, 'm'));
    }
  });

  it('mentions every condition op in code formatting', () => {
    const missing = CONDITION_OPS.filter((op) => !README.includes(`\`${op}\``));
    expect(missing).toEqual([]);
  });

  it('mentions every modifier type in code formatting', () => {
    const missing = MODIFIER_TYPES.filter((type) => !README.includes(`\`${type}\``));
    expect(missing).toEqual([]);
  });
});
