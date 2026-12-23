import { describe, expect, it } from 'vitest';
import {
  centsOff, degreeOf, equalRatio, fifthsOrder, ftom, intervalName, justRatio, justVsEqualCents,
  keySignature, mtof, neighbors, noteName, pc, periodMs, ratio, relative, scaleNotes, scaleSteps,
  spell, transpose,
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
  it('names intervals with quality up to 24 semitones', () => {
    expect(intervalName(0)).toBe('unison');
    expect(intervalName(3)).toBe('minor 3rd');
    expect(intervalName(4)).toBe('major 3rd');
    expect(intervalName(6)).toBe('tritone');
    expect(intervalName(7)).toBe('perfect 5th');
    expect(intervalName(12)).toBe('octave');
    expect(intervalName(14)).toBe('major 9th');
    expect(intervalName(19)).toBe('perfect 12th');
    expect(intervalName(24)).toBe('two octaves');
  });

  it('rejects semitone counts outside 0-24', () => {
    expect(() => intervalName(25)).toThrow(RangeError);
    expect(() => intervalName(-1)).toThrow(RangeError);
    expect(() => intervalName(1.5)).toThrow(RangeError);
  });
});

describe('just vs equal ratios', () => {
  it('gives simple just ratios', () => {
    expect(justRatio(12)).toEqual([2, 1]);
    expect(justRatio(7)).toEqual([3, 2]);
    expect(justRatio(4)).toEqual([5, 4]);
    expect(justRatio(19)).toEqual([3, 1]);
  });
  it('equal-tempered fifth is about 2 cents flat of 3:2, third about 14 cents sharp of 5:4', () => {
    expect(equalRatio(12)).toBeCloseTo(2, 12);
    expect(equalRatio(7)).toBeCloseTo(1.4983, 4);
    expect(justVsEqualCents(7)).toBeCloseTo(1.955, 2);
    expect(justVsEqualCents(4)).toBeCloseTo(-13.686, 2);
    expect(justVsEqualCents(12)).toBeCloseTo(0, 10);
  });
});

describe('pc / transpose', () => {
  it('pitch class and transposition', () => {
    expect(pc(60)).toBe(0);
    expect(pc(71)).toBe(11);
    expect(pc(-1)).toBe(11);
    expect(transpose([60, 64, 67], 5)).toEqual([65, 69, 72]);
  });
});

describe('scales', () => {
  it('step patterns', () => {
    expect(scaleSteps('major')).toEqual(['W', 'W', 'H', 'W', 'W', 'W', 'H']);
    expect(scaleSteps('natural-minor')).toEqual(['W', 'H', 'W', 'W', 'H', 'W', 'W']);
    expect(scaleSteps('harmonic-minor')).toEqual(['W', 'H', 'W', 'W', 'H', 'W+H', 'H']);
    expect(scaleSteps('chromatic')).toHaveLength(12);
  });
  it('every scale spans an octave', () => {
    const total: Record<string, number> = { W: 2, H: 1, 'W+H': 3 };
    for (const id of ['chromatic', 'major', 'natural-minor', 'harmonic-minor', 'melodic-minor',
      'major-pentatonic', 'minor-pentatonic', 'ionian', 'dorian', 'phrygian', 'lydian',
      'mixolydian', 'aeolian', 'locrian'] as const) {
      expect(scaleSteps(id).reduce((a, s) => a + total[s], 0)).toBe(12);
    }
  });
  it('spells scales with one letter per degree', () => {
    expect(scaleNotes('D', 'major')).toEqual(['D', 'E', 'F#', 'G', 'A', 'B', 'C#']);
    expect(scaleNotes('Eb', 'major')).toEqual(['Eb', 'F', 'G', 'Ab', 'Bb', 'C', 'D']);
    expect(scaleNotes('A', 'natural-minor')).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    expect(scaleNotes('A', 'harmonic-minor')).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G#']);
    expect(scaleNotes('A', 'melodic-minor')).toEqual(['A', 'B', 'C', 'D', 'E', 'F#', 'G#']);
    expect(scaleNotes('C', 'major-pentatonic')).toEqual(['C', 'D', 'E', 'G', 'A']);
    expect(scaleNotes('A', 'minor-pentatonic')).toEqual(['A', 'C', 'D', 'E', 'G']);
    expect(scaleNotes('C', 'chromatic')).toHaveLength(12);
  });
  it('dorian on D has no accidentals; other modes', () => {
    expect(scaleNotes('D', 'dorian')).toEqual(['D', 'E', 'F', 'G', 'A', 'B', 'C']);
    expect(scaleNotes('E', 'phrygian')).toEqual(['E', 'F', 'G', 'A', 'B', 'C', 'D']);
    expect(scaleNotes('F', 'lydian')).toEqual(['F', 'G', 'A', 'B', 'C', 'D', 'E']);
    expect(scaleNotes('G', 'mixolydian')).toEqual(['G', 'A', 'B', 'C', 'D', 'E', 'F']);
    expect(scaleNotes('B', 'locrian')).toEqual(['B', 'C', 'D', 'E', 'F', 'G', 'A']);
    expect(scaleNotes('C', 'lydian')).toEqual(['C', 'D', 'E', 'F#', 'G', 'A', 'B']);
  });
  it('accepts a pitch class number root', () => {
    expect(scaleNotes(2, 'major')).toEqual(['D', 'E', 'F#', 'G', 'A', 'B', 'C#']);
  });
});

describe('keys', () => {
  it('spells notes from the key signature', () => {
    expect(spell(70, 'F major')).toBe('Bb');
    expect(spell(70, 'G major')).toBe('A#');
    expect(spell(66, 'D major')).toBe('F#');
    expect(spell(61, 'Db major')).toBe('Db');
    expect(spell(61, 'A major')).toBe('C#');
    expect(spell(60, 'C major')).toBe('C');
    expect(spell(78, 'Gb major')).toBe('Gb');
  });
  it('key signatures', () => {
    expect(keySignature('Eb major')).toEqual({ kind: 'flats', count: 3 });
    expect(keySignature('C major')).toEqual({ kind: 'none', count: 0 });
    expect(keySignature('D major')).toEqual({ kind: 'sharps', count: 2 });
    expect(keySignature('A minor')).toEqual({ kind: 'none', count: 0 });
    expect(keySignature('C minor')).toEqual({ kind: 'flats', count: 3 });
    expect(keySignature('F# minor')).toEqual({ kind: 'sharps', count: 3 });
  });
  it('relative keys', () => {
    expect(relative('A minor')).toBe('C major');
    expect(relative('C major')).toBe('A minor');
    expect(relative('Eb major')).toBe('C minor');
    expect(relative('D major')).toBe('B minor');
  });
  it('degrees', () => {
    expect(degreeOf(67, 'C major')).toBe(5);
    expect(degreeOf(64, 'A minor')).toBe(5);
    expect(degreeOf(61, 'C major')).toBeNull();
    expect(degreeOf(60, 'A minor')).toBe(3);
  });
  it('circle of fifths', () => {
    expect(fifthsOrder()).toEqual(['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F']);
    expect(neighbors('C major')).toEqual(['F major', 'G major']);
    expect(neighbors('A minor')).toEqual(['D minor', 'E minor']);
    expect(neighbors('B major')).toEqual(['E major', 'F# major']);
  });
});

