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
  'minor second',
  'major second',
  'minor third',
  'major third',
  'perfect fourth',
  'tritone',
  'perfect fifth',
  'minor sixth',
  'major sixth',
  'minor seventh',
  'major seventh',
  'octave',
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

/** Name of an interval given in semitones, 0 (unison) through 12 (octave). */
export function intervalName(semitones: number): string {
  if (!Number.isInteger(semitones) || semitones < 0 || semitones > 12) {
    throw new RangeError(`intervalName: expected integer semitones in 0–12, got ${semitones}`);
  }
  return INTERVAL_NAMES[semitones];
}
