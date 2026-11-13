import { describe, expect, it } from 'vitest';
import {
  centsOff, ftom, intervalName, mtof, noteName, periodMs, ratio,
} from '../src/theory/theory';

describe('mtof', () => {
  it('maps MIDI note numbers to equal-tempered frequencies', () => {
    expect(mtof(69)).toBeCloseTo(440, 10);
    expect(mtof(57)).toBeCloseTo(220, 10);
    expect(mtof(81)).toBeCloseTo(880, 10);
  });

  it('honours a custom A4 reference', () => {
    expect(mtof(69, 432)).toBeCloseTo(432, 10);
  });
});

describe('ftom', () => {
  it('returns fractional MIDI numbers', () => {
    expect(ftom(440)).toBeCloseTo(69, 10);
    expect(ftom(220)).toBeCloseTo(57, 10);
    expect(ftom(445)).toBeCloseTo(69 + 12 * Math.log2(445 / 440), 10);
  });

  it('inverts mtof', () => {
    expect(ftom(mtof(60.25))).toBeCloseTo(60.25, 10);
  });
});

describe('noteName', () => {
  it('names notes with sharps and scientific octave numbers', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(69)).toBe('A4');
    expect(noteName(49)).toBe('C#3');
    expect(noteName(21)).toBe('A0');
    expect(noteName(0)).toBe('C-1');
  });
});

describe('centsOff', () => {
  it('is zero for exact equal-tempered pitches', () => {
    expect(centsOff(440)).toBeCloseTo(0, 10);
    expect(centsOff(mtof(60))).toBeCloseTo(0, 10);
  });

  it('measures deviation from the nearest equal-tempered note', () => {
    expect(centsOff(445)).toBeCloseTo(19.6, 1);
    expect(centsOff(435)).toBeCloseTo(-19.8, 1);
  });

  it('stays within ±50 cents', () => {
    expect(Math.abs(centsOff(452))).toBeLessThanOrEqual(50);
  });
});

describe('periodMs', () => {
  it('returns the period of a frequency in milliseconds', () => {
    expect(periodMs(220)).toBeCloseTo(4.545, 3);
    expect(periodMs(1000)).toBeCloseTo(1, 10);
  });
});

describe('ratio', () => {
  it('returns the frequency ratio a / b', () => {
    expect(ratio(880, 440)).toBe(2);
    expect(ratio(440, 220)).toBe(2);
  });
});

describe('intervalName', () => {
  it('names semitone intervals 0 through 12', () => {
    expect(intervalName(0)).toBe('unison');
    expect(intervalName(1)).toBe('minor second');
    expect(intervalName(2)).toBe('major second');
    expect(intervalName(3)).toBe('minor third');
    expect(intervalName(4)).toBe('major third');
    expect(intervalName(5)).toBe('perfect fourth');
    expect(intervalName(6)).toBe('tritone');
    expect(intervalName(7)).toBe('perfect fifth');
    expect(intervalName(8)).toBe('minor sixth');
    expect(intervalName(9)).toBe('major sixth');
    expect(intervalName(10)).toBe('minor seventh');
    expect(intervalName(11)).toBe('major seventh');
    expect(intervalName(12)).toBe('octave');
  });

  it('rejects semitone counts outside 0–12', () => {
    expect(() => intervalName(13)).toThrow(RangeError);
    expect(() => intervalName(-1)).toThrow(RangeError);
  });
});
