import { describe, it, expect } from 'vitest';
import { formatTargetValue } from '../src/ui/value-format';

describe('formatTargetValue', () => {
  it('formats by what the target is', () => {
    expect(formatTargetValue('track.A.param.decay', 0.05)).toBe('0.05 s');
    expect(formatTargetValue('track.A.param.freq', 440)).toBe('440.0 Hz');
    expect(formatTargetValue('track.A.param.cutoff', 12000)).toBe('12000 Hz');
    expect(formatTargetValue('track.A.param.phase', Math.PI / 2)).toBe('0.50π');
    expect(formatTargetValue('track.A.transpose', 7)).toBe('+7 st');
    expect(formatTargetValue('track.A.transpose', -3)).toBe('-3 st');
    expect(formatTargetValue('track.A.param.harmonics', 12.4)).toBe('12');
    expect(formatTargetValue('track.A.param.sustain', 0.8)).toBe('0.80');
    expect(formatTargetValue('transport.tempo', 120)).toBe('120 BPM');
    expect(formatTargetValue('track.A.param.amp', undefined)).toBe('—');
  });
});
