import { describe, it, expect } from 'vitest';
import { loadLibrary } from '../src/lesson/library';
import { lessonGrants, lessonScope } from '../src/lesson/runtime';
import { buildRegistry, capabilities } from '../src/features/features';

describe('lesson step grants', () => {
  const lesson = loadLibrary().lessons['u01-sound-as-a-wave'].lesson;
  const idx = lesson.steps.findIndex((s) => s.id === 'freq');
  const all = buildRegistry({ instruments: [{ id: 'lab', params: [{ id: 'freq' }] }] }).all;
  const baseline = ['view.track', 'view.sound'];

  it('grants make param.lab.freq usable during the freq step without learning it', () => {
    expect(idx).toBeGreaterThanOrEqual(0);
    const scope = lessonScope(lesson, idx, baseline);
    const c = capabilities({ baseline, unlocked: [], lessonScope: scope, grants: lessonGrants(lesson, idx), all });
    expect(c.has('param.lab.freq')).toBe(true);
    expect(c.learned('param.lab.freq')).toBe(false);
  });

  it('stays hidden without grants, and grants outside an explicit scope stay hidden', () => {
    const scope = lessonScope(lesson, idx, baseline);
    expect(capabilities({ baseline, unlocked: [], lessonScope: scope, all }).has('param.lab.freq')).toBe(false);
    expect(capabilities({ baseline, unlocked: [], lessonScope: ['view.track'], grants: ['param.lab.freq'], all }).has('param.lab.freq')).toBe(false);
  });
});
