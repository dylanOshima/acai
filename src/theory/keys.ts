/**
 * Key-aware spelling, key signatures, relative keys, degrees and the circle of fifths.
 * Keys are strings like 'F major', 'Eb major', 'A minor' (a bare 'C' means major).
 * Spelling (display) is kept separate from pitch-class relationships.
 */
import { parseNoteName } from './scales';

export type Mode = 'major' | 'minor';

export interface ParsedKey {
  tonic: string;
  mode: Mode;
  /** Position of the major key with this signature on the line of fifths (C = 0, G = 1, F = -1). */
  fifths: number;
  tonicPc: number;
}

const FIFTHS_LETTERS = 'FCGDAEB'; // line-of-fifths letters; index 0 is at position -1

/** Note name at position `i` on the line of fifths (0 = C, 1 = G, -1 = F, 6 = F#, -3 = Eb). */
function lineName(i: number): string {
  const k = i + 1;
  const letter = FIFTHS_LETTERS[((k % 7) + 7) % 7];
  const acc = Math.floor(k / 7);
  return letter + (acc > 0 ? '#'.repeat(acc) : 'b'.repeat(-acc));
}

function linePos(name: string): number {
  const { acc } = parseNoteName(name);
  return FIFTHS_LETTERS.indexOf(name[0].toUpperCase()) - 1 + 7 * acc;
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function parseKey(key: string): ParsedKey {
  const [tonic, modeWord] = key.trim().split(/\s+/);
  const mode = (modeWord ?? 'major').toLowerCase();
  if (mode !== 'major' && mode !== 'minor') throw new RangeError(`parseKey: bad mode in '${key}'`);
  const pos = linePos(tonic);
  const fifths = mode === 'major' ? pos : pos - 3;
  if (fifths < -7 || fifths > 7) throw new RangeError(`parseKey: key '${key}' has more than 7 sharps/flats`);
  return { tonic: tonic[0].toUpperCase() + tonic.slice(1), mode, fifths, tonicPc: parseNoteName(tonic).pc };
}

/** Build a key string from a line-of-fifths position, respelling enharmonically beyond 7 sharps/flats. */
function keyFromFifths(fifths: number, mode: Mode): string {
  let f = fifths;
  while (f > 7) f -= 12;
  while (f < -7) f += 12;
  return `${lineName(mode === 'major' ? f : f + 3)} ${mode}`;
}

/** Number and kind of accidentals in the key signature. */
export function keySignature(key: string): { kind: 'sharps' | 'flats' | 'none'; count: number } {
  const { fifths } = parseKey(key);
  if (fifths === 0) return { kind: 'none', count: 0 };
  return { kind: fifths > 0 ? 'sharps' : 'flats', count: Math.abs(fifths) };
}

/** Relative key: 'A minor' <-> 'C major'. */
export function relative(key: string): string {
  const { fifths, mode } = parseKey(key);
  return keyFromFifths(fifths, mode === 'major' ? 'minor' : 'major');
}

/**
 * Spell a MIDI note (no octave) for a key. Notes in the key's signature take
 * their diatonic names (70 in F major -> 'Bb'); other notes use flats in flat
 * keys and sharps in sharp or neutral keys.
 */
export function spell(midi: number, key: string): string {
  const { fifths } = parseKey(key);
  const target = mod12(Math.round(midi));
  // The major scale of this signature occupies line positions fifths-1 .. fifths+5.
  for (let i = fifths - 1; i <= fifths + 5; i++) {
    if (mod12(7 * i) === target) return lineName(i);
  }
  // Chromatic note: nearest line position on the key's preferred side (sharps, or flats in flat keys).
  const dir = fifths < 0 ? -1 : 1;
  for (let i = 0; Math.abs(i) <= 11; i += dir) {
    if (mod12(7 * i) === target) return lineName(i);
  }
  return lineName(0);
}

/**
 * Scale degree 1-7 of a MIDI note in a key (major scale, or natural minor for
 * minor keys), or null when the note is not diatonic to the key.
 */
export function degreeOf(midi: number, key: string): number | null {
  const { tonicPc, mode } = parseKey(key);
  const offsets = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  const idx = offsets.indexOf(mod12(Math.round(midi) - tonicPc));
  return idx < 0 ? null : idx + 1;
}

/** The 12 major keys in circle-of-fifths order from C: C G D A E B F# Db Ab Eb Bb F. */
export function fifthsOrder(): string[] {
  return Array.from({ length: 12 }, (_, k) => lineName(k < 7 ? k : k - 12));
}

/**
 * Neighbouring keys on the circle of fifths: [counter-clockwise (a fifth down), clockwise
 * (a fifth up, pitch class (pc + 7) mod 12)]. 'C major' -> ['F major', 'G major'].
 */
export function neighbors(key: string): [string, string] {
  const { fifths, mode } = parseKey(key);
  return [keyFromFifths(fifths - 1, mode), keyFromFifths(fifths + 1, mode)];
}
