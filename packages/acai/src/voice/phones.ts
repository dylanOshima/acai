type Three = readonly [number, number, number]
export interface Vowel { /** First three resonances of the mouth in Hz, at the start and end. */ from: Three; to: Three; /** How narrow each is. */ width: Three; /** Usual and shortest length in ms. */ ms: readonly [number, number] }
const v = (from: Three, to: Three, width: Three, usual: number, least: number): Vowel => ({ from, to, width, ms: [usual, least] })

/** Resonances and lengths for an adult male voice, after Klatt (1979, 1980). */
export const VOWELS: Record<string, Vowel> = {
  AA: v([700, 1220, 2600], [700, 1220, 2600], [130, 70, 160], 240, 100),
  AE: v([660, 1720, 2430], [690, 1600, 2450], [70, 110, 220], 230, 80),
  AH: v([620, 1220, 2550], [620, 1220, 2550], [80, 60, 140], 140, 60),
  AO: v([590, 920, 2570], [610, 980, 2600], [90, 90, 90], 240, 100),
  AW: v([760, 1430, 2500], [430, 900, 2350], [80, 75, 120], 260, 100),
  AY: v([680, 1180, 2550], [380, 2000, 2600], [80, 90, 200], 250, 130),
  EH: v([540, 1760, 2500], [570, 1660, 2510], [60, 90, 200], 150, 70),
  ER: v([470, 1300, 1600], [440, 1320, 1600], [90, 60, 100], 180, 80),
  EY: v([480, 1800, 2520], [320, 2150, 2650], [65, 100, 200], 190, 100),
  IH: v([400, 1880, 2570], [430, 1780, 2580], [50, 100, 150], 135, 45),
  IY: v([300, 2150, 2950], [280, 2220, 3000], [50, 180, 300], 155, 55),
  OW: v([540, 1080, 2350], [400, 830, 2300], [80, 70, 80], 220, 80),
  OY: v([550, 900, 2400], [360, 1900, 2500], [80, 80, 140], 280, 150),
  UH: v([450, 1080, 2350], [460, 1150, 2370], [80, 90, 90], 160, 60),
  UW: v([340, 1200, 2200], [310, 920, 2200], [65, 100, 130], 210, 70),
}
/** The unstressed vowel of "about". */
export const SCHWA: Vowel = v([500, 1420, 2480], [500, 1420, 2480], [80, 80, 160], 80, 45)

export interface Consonant {
  kind: 'stop' | 'fricative' | 'affricate' | 'nasal' | 'glide' | 'breath'
  voiced: boolean
  /** Resonances while it is held. */
  at: Three
  width: Three
  ms: readonly [number, number]
  /** Loudness of the voice through it, in dB below a vowel. */
  voice?: number
  /** Hiss: loudness in dB below a vowel, and bands of [Hz, sharpness, share]. */
  noise?: readonly [number, readonly (readonly [number, number, number])[]]
  /** Where neighbouring vowels bend to: [second resonance, third], and how much of the vowel shows through. */
  pull?: readonly [number, number, number]
}
const S = [[5000, 1.6, 0.4], [7600, 1.6, 1]] as const, SH = [[2500, 2.5, 0.7], [3500, 1.8, 1], [5600, 1.2, 0.4]] as const
const F = [[1300, 0.6, 0.3], [7500, 0.5, 1]] as const, TH = [[1500, 0.6, 0.5], [5500, 0.4, 1]] as const
const LIPS = [950, 2250, 0.6] as const, RIDGE = [1780, 2680, 0.42] as const, TEETH = [1400, 2600, 0.5] as const, PALATE = [1950, 2650, 0.4] as const, SOFT = [0, 0, 0] as const

export const CONSONANTS: Record<string, Consonant> = {
  P: { kind: 'stop', voiced: false, at: [250, 1000, 2200], width: [200, 150, 220], ms: [85, 55], noise: [-17, [[700, 0.7, 1], [1800, 0.7, 0.5]]], pull: LIPS },
  B: { kind: 'stop', voiced: true, at: [200, 1000, 2200], width: [80, 110, 130], ms: [80, 55], noise: [-22, [[600, 0.7, 1], [1500, 0.7, 0.4]]], pull: LIPS },
  T: { kind: 'stop', voiced: false, at: [250, 1700, 2650], width: [200, 120, 250], ms: [75, 45], noise: [-8, [[4000, 1.5, 1], [6500, 1.2, 0.8]]], pull: RIDGE },
  D: { kind: 'stop', voiced: true, at: [200, 1700, 2650], width: [80, 100, 170], ms: [70, 45], noise: [-14, [[3600, 1.5, 1], [6000, 1.2, 0.6]]], pull: RIDGE },
  K: { kind: 'stop', voiced: false, at: [250, 1800, 2400], width: [200, 160, 300], ms: [80, 55], noise: [-9, []], pull: SOFT },
  G: { kind: 'stop', voiced: true, at: [200, 1800, 2400], width: [80, 150, 250], ms: [75, 55], noise: [-15, []], pull: SOFT },
  CH: { kind: 'affricate', voiced: false, at: [300, 1850, 2700], width: [200, 120, 250], ms: [115, 85], noise: [-3, SH], pull: PALATE },
  JH: { kind: 'affricate', voiced: true, at: [240, 1850, 2700], width: [80, 100, 250], ms: [95, 70], noise: [-7, SH], pull: PALATE },
  F: { kind: 'fricative', voiced: false, at: [330, 1050, 2150], width: [200, 120, 150], ms: [100, 75], noise: [-19, F], pull: LIPS },
  V: { kind: 'fricative', voiced: true, at: [230, 1050, 2150], width: [70, 100, 130], ms: [75, 50], voice: -8, noise: [-24, F], pull: LIPS },
  TH: { kind: 'fricative', voiced: false, at: [330, 1350, 2550], width: [200, 100, 200], ms: [90, 65], noise: [-25, TH], pull: TEETH },
  DH: { kind: 'fricative', voiced: true, at: [250, 1350, 2550], width: [70, 100, 180], ms: [50, 35], voice: -8, noise: [-29, TH], pull: TEETH },
  S: { kind: 'fricative', voiced: false, at: [320, 1600, 2600], width: [200, 100, 200], ms: [105, 70], noise: [-9, S], pull: RIDGE },
  Z: { kind: 'fricative', voiced: true, at: [240, 1600, 2600], width: [70, 90, 180], ms: [80, 50], voice: -11, noise: [-15, S], pull: RIDGE },
  SH: { kind: 'fricative', voiced: false, at: [320, 1850, 2700], width: [200, 100, 300], ms: [110, 80], noise: [-6, SH], pull: PALATE },
  ZH: { kind: 'fricative', voiced: true, at: [250, 1850, 2700], width: [70, 100, 250], ms: [75, 50], voice: -11, noise: [-12, SH], pull: PALATE },
  HH: { kind: 'breath', voiced: false, at: [500, 1500, 2500], width: [250, 140, 220], ms: [75, 45] },
  M: { kind: 'nasal', voiced: true, at: [270, 1150, 2130], width: [60, 180, 200], ms: [90, 60], voice: -1, pull: LIPS },
  N: { kind: 'nasal', voiced: true, at: [270, 1500, 2550], width: [60, 200, 250], ms: [80, 50], voice: -1, pull: RIDGE },
  NG: { kind: 'nasal', voiced: true, at: [280, 1500, 2400], width: [70, 450, 400], ms: [105, 60], voice: -2, pull: SOFT },
  L: { kind: 'glide', voiced: true, at: [330, 1080, 2850], width: [60, 90, 250], ms: [75, 45], voice: -4 },
  R: { kind: 'glide', voiced: true, at: [320, 1080, 1480], width: [70, 90, 110], ms: [75, 40], voice: -3 },
  W: { kind: 'glide', voiced: true, at: [290, 640, 2200], width: [50, 80, 100], ms: [75, 50], voice: -4 },
  Y: { kind: 'glide', voiced: true, at: [270, 2200, 3000], width: [50, 180, 350], ms: [70, 40], voice: -4 },
}
export const isPhone = (p: string): boolean => (/\d$/.test(p) ? /^[A-Z]{2}[012]$/.test(p) && Object.hasOwn(VOWELS, p.slice(0, 2)) : Object.hasOwn(CONSONANTS, p))
