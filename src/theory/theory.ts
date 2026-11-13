/**
 * Pure pitch and interval helpers. No audio or DOM dependencies.
 *
 * Tuning note: pitches here use 12-tone equal temperament, where adjacent
 * semitones differ by the ratio 2^(1/12). This is a tuning convention chosen
 * for practicality, not an acoustic requirement of pitch.
 */

const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const INTERVAL_NAMES = [
  'unison',
  'minor 2nd',
  'major 2nd',
  'minor 3rd',
  'major 3rd',
  'perfect 4th',
  'tritone',
  'perfect 5th',
  'minor 6th',
  'major 6th',
  'minor 7th',
  'major 7th',
  'octave',
  'minor 9th',
  'major 9th',
  'minor 10th',
  'major 10th',
  'perfect 11th',
  'augmented 11th',
  'perfect 12th',
  'minor 13th',
  'major 13th',
  'minor 14th',
  'major 14th',
  'two octaves',
] as const;

/** MIDI note number to frequency in Hz (equal temperament, A4 = `a4` Hz at MIDI 69). */
export function mtof(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

/** Frequency in Hz to fractional MIDI note number (inverse of `mtof`). */
export function ftom(hz: number, a4 = 440): number {
  return 69 + 12 * Math.log2(hz / a4);
}

/** Scientific pitch name with sharps, e.g. 60 -> 'C4', 49 -> 'C#3'. */
export function noteName(midi: number): string {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  const octave = Math.floor(Math.round(midi) / 12) - 1;
  return `${PITCH_CLASSES[pc]}${octave}`;
}

/**
 * Deviation in cents of `hz` from the nearest equal-tempered note.
 * Positive means sharp of that note, negative means flat.
 */
export function centsOff(hz: number): number {
  const nearest = Math.round(ftom(hz));
  return 1200 * Math.log2(hz / mtof(nearest));
}

/** Period of one cycle in milliseconds. */
export function periodMs(hz: number): number {
  return 1000 / hz;
}

/** Frequency ratio a / b (e.g. ratio(880, 440) === 2). */
export function ratio(a: number, b: number): number {
  return a / b;
}

/** Name (with quality) of an interval given in semitones, 0 through 24 (two octaves). */
export function intervalName(semitones: number): string {
  if (!Number.isInteger(semitones) || semitones < 0 || semitones > 24) {
    throw new RangeError(`intervalName: expected integer semitones in 0–24, got ${semitones}`);
  }
  return INTERVAL_NAMES[semitones];
}

/** Equal-tempered frequency ratio for an interval of `semitones`: 2^(n/12). */
export function equalRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

const JUST_WITHIN_OCTAVE: ReadonlyArray<readonly [number, number]> = [
  [1, 1], [16, 15], [9, 8], [6, 5], [5, 4], [4, 3], [45, 32], [3, 2], [8, 5], [5, 3], [9, 5], [15, 8], [2, 1],
];

/**
 * A common 5-limit just-intonation ratio [numerator, denominator] for an
 * interval of 0-24 semitones (e.g. 7 -> [3, 2], 4 -> [5, 4], 12 -> [2, 1]).
 * Just ratios are one tuning choice among several; the tritone has no single
 * canonical just ratio (45:32 is used here).
 */
export function justRatio(semitones: number): [number, number] {
  if (!Number.isInteger(semitones) || semitones < 0 || semitones > 24) {
    throw new RangeError(`justRatio: expected integer semitones in 0–24, got ${semitones}`);
  }
  if (semitones <= 12) return [...JUST_WITHIN_OCTAVE[semitones]] as [number, number];
  const [n, d] = JUST_WITHIN_OCTAVE[semitones - 12];
  // Up an octave: double the numerator, reduce if the denominator is even.
  return d % 2 === 0 ? [n, d / 2] : [n * 2, d];
}

/** Cents by which the just ratio for `semitones` differs from equal temperament (just minus equal). */
export function justVsEqualCents(semitones: number): number {
  const [n, d] = justRatio(semitones);
  return 1200 * Math.log2(n / d) - semitones * 100;
}

/** Pitch class 0-11 of a MIDI note (C = 0). */
export function pc(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

/** Shift every note by `n` semitones. */
export function transpose(notes: readonly number[], n: number): number[] {
  return notes.map((m) => m + n);
}

export * from './scales';
export * from './keys';
