/** Scale definitions by step pattern, and scale spelling. Pure, no dependencies. */

export type ScaleId =
  | 'chromatic'
  | 'major'
  | 'natural-minor'
  | 'harmonic-minor'
  | 'melodic-minor'
  | 'major-pentatonic'
  | 'minor-pentatonic'
  | 'ionian'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'aeolian'
  | 'locrian';

/** W = whole step (2 semitones), H = half step (1), 'W+H' = 3 semitones (augmented 2nd / minor 3rd leap). */
export type Step = 'W' | 'H' | 'W+H';

const STEP_SEMIS: Record<Step, number> = { W: 2, H: 1, 'W+H': 3 };

const W: Step = 'W';
const H: Step = 'H';
const WH: Step = 'W+H';

const SCALE_STEPS: Record<ScaleId, readonly Step[]> = {
  chromatic: [H, H, H, H, H, H, H, H, H, H, H, H],
  major: [W, W, H, W, W, W, H],
  'natural-minor': [W, H, W, W, H, W, W],
  'harmonic-minor': [W, H, W, W, H, WH, H],
  'melodic-minor': [W, H, W, W, W, W, H], // ascending form
  'major-pentatonic': [W, W, WH, W, WH],
  'minor-pentatonic': [WH, W, W, WH, W],
  ionian: [W, W, H, W, W, W, H],
  dorian: [W, H, W, W, W, H, W],
  phrygian: [H, W, W, W, H, W, W],
  lydian: [W, W, W, H, W, W, H],
  mixolydian: [W, W, H, W, W, H, W],
  aeolian: [W, H, W, W, H, W, W],
  locrian: [H, W, W, H, W, W, W],
};

export const SCALE_IDS = Object.keys(SCALE_STEPS) as ScaleId[];

/** Step pattern of a scale as W/H (and 'W+H' for 3-semitone steps). */
export function scaleSteps(scaleId: ScaleId): Step[] {
  const steps = SCALE_STEPS[scaleId];
  if (!steps) throw new RangeError(`scaleSteps: unknown scale '${scaleId}'`);
  return [...steps];
}

/** Semitone offsets from the root (excluding the octave), e.g. major -> [0,2,4,5,7,9,11]. */
export function scaleIntervals(scaleId: ScaleId): number[] {
  const out = [0];
  const steps = scaleSteps(scaleId);
  for (let i = 0; i < steps.length - 1; i++) out.push(out[i] + STEP_SEMIS[steps[i]]);
  return out;
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Friendly default spelling for each pitch class when no key is known. */
const DEFAULT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export function accidentalString(n: number): string {
  if (n === 0) return '';
  return n > 0 ? '#'.repeat(n) : 'b'.repeat(-n);
}

/** Parse a note name like 'F#' or 'Bb' into its letter index (C=0..B=6), accidental count and pitch class. */
export function parseNoteName(name: string): { letter: number; acc: number; pc: number } {
  const m = /^([A-Ga-g])(#{1,2}|b{1,2})?$/.exec(name.trim());
  if (!m) throw new RangeError(`parseNoteName: bad note name '${name}'`);
  const letterName = m[1].toUpperCase();
  const a = m[2] ?? '';
  const acc = a.startsWith('#') ? a.length : -a.length;
  const letter = LETTERS.indexOf(letterName as (typeof LETTERS)[number]);
  return { letter, acc, pc: (((LETTER_PC[letterName] + acc) % 12) + 12) % 12 };
}

/** Spell a pitch class on a given letter (0 = C ... 6 = B), e.g. (6, 3) -> 'F#'. */
export function spellOnLetter(pcValue: number, letter: number): string {
  let acc = (((pcValue - LETTER_PC[LETTERS[letter]]) % 12) + 12) % 12;
  if (acc > 6) acc -= 12;
  return LETTERS[letter] + accidentalString(acc);
}

/** Letter offsets (from the root's letter) for the pentatonic scales; others use one letter per degree. */
const LETTER_OFFSETS: Partial<Record<ScaleId, readonly number[]>> = {
  'major-pentatonic': [0, 1, 2, 4, 5],
  'minor-pentatonic': [0, 2, 3, 4, 6],
};

/**
 * Notes of a scale, spelled with one letter per degree (D major -> D E F# G A B C#).
 * `root` is a note name ('Eb') or a pitch class number (0-11, spelled with
 * flat-friendly defaults). Chromatic uses sharps from a natural/sharp root, flats from a flat root or F.
 */
export function scaleNotes(root: string | number, scaleId: ScaleId): string[] {
  const rootName = typeof root === 'number' ? DEFAULT_NAMES[((root % 12) + 12) % 12] : root;
  const r = parseNoteName(rootName);
  const intervals = scaleIntervals(scaleId);
  if (scaleId === 'chromatic') {
    const useFlats = rootName.includes('b') || rootName === 'F';
    const names = useFlats
      ? ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
      : ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return intervals.map((i) => names[(r.pc + i) % 12]);
  }
  const offsets = LETTER_OFFSETS[scaleId] ?? intervals.map((_, k) => k);
  return intervals.map((i, k) => spellOnLetter((r.pc + i) % 12, (r.letter + offsets[k]) % 7));
}
