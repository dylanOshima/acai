import { describe, expect, it } from 'vitest';
import { buildRegistry, capabilities, paramFeatures } from '../src/features/features';

const instruments = [{ id: 'lab', params: [{ id: 'freq' }, { id: 'gain' }] }];

describe('features', () => {
  it('generates param ids', () => {
    expect(paramFeatures(instruments)).toContain('param.lab.freq');
  });
  it('builds registry and reports unknown ids', () => {
    const r = buildRegistry({ instruments, widgets: ['scope'] });
    for (const id of ['view.track', 'instrument.lab', 'param.lab.gain', 'widget.scope', 'ui.explore-all'])
      expect(r.isKnown(id)).toBe(true);
    expect(r.isKnown('nope.x')).toBe(false);
  });
  const all = buildRegistry({ instruments }).all;
  it('lesson scope intersects baseline ∪ unlocked', () => {
    const c = capabilities({ baseline: ['view.track'], unlocked: ['step.edit'], lessonScope: ['step.edit', 'rec.live'], all });
    expect(c.has('step.edit')).toBe(true);
    expect(c.has('view.track')).toBe(false);
    expect(c.has('rec.live')).toBe(false);
    const free = capabilities({ baseline: ['view.track'], unlocked: ['step.edit'], all });
    expect(free.has('view.track') && free.has('step.edit') && !free.has('rec.live')).toBe(true);
  });
  it('exploreAll grants everything but learned stays false', () => {
    const c = capabilities({ baseline: ['view.track'], unlocked: [], exploreAll: true, all });
    expect(c.has('rec.live')).toBe(true);
    expect(c.learned('rec.live')).toBe(false);
    expect(c.learned('view.track')).toBe(true);
  });
});
