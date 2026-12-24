type Three = readonly [number, number, number]
export interface Vowel { /** First three resonances of the mouth in Hz, at the start and end. */ from: Three; to: Three; /** How narrow each is. */ width: Three; /** Usual and shortest length in ms. */ ms: readonly [number, number] }
const v = (from: Three, to: Three, width: Three, usual: number, least: number): Vowel => ({ from, to, width, ms: [usual, least] })

/** Resonances and lengths for an adult male voice, after Klatt (1979, 1980), then nudged by at most 15%
 * until a speech-sound recognizer heard the right sounds in practice sentences. Consonants below were tuned the same way. */
export const VOWELS: Record<string, Vowel> = {
  AA: v([820, 1110, 2310], [820, 1110, 2310], [90, 50, 110], 240, 100),
  AE: v([740, 1720, 2710], [770, 1600, 2740], [80, 130, 250], 230, 80),
  AH: v([650, 1270, 2650], [650, 1270, 2650], [50, 40, 90], 160, 70),
  AO: v([630, 920, 2470], [650, 980, 2500], [70, 70, 70], 240, 100),
  AW: v([850, 1490, 2400], [460, 900, 2260], [50, 50, 90], 225, 85),
  AY: v([720, 1120, 2350], [410, 2000, 2390], [70, 80, 170], 215, 110),
  EH: v([540, 1940, 2480], [570, 1830, 2490], [40, 60, 140], 150, 70),
  ER: v([390, 1490, 1540], [370, 1510, 1540], [70, 50, 80], 155, 70),
  EY: v([510, 1970, 2520], [340, 2170, 2650], [60, 90, 180], 215, 115),
  IH: v([380, 1970, 2570], [400, 1870, 2580], [30, 70, 100], 135, 45),
  IY: v([300, 2260, 2710], [280, 2330, 2760], [50, 180, 300], 155, 55),
  OW: v([540, 1080, 2430], [340, 830, 2380], [50, 50, 50], 220, 80),
  OY: v([580, 860, 2220], [360, 2080, 2320], [50, 50, 90], 280, 150),
  UH: v([380, 1180, 2350], [380, 1260, 2370], [70, 80, 80], 140, 50),
  UW: v([320, 1320, 2120], [290, 920, 2120], [40, 70, 90], 210, 70),
}
/** The unstressed vowel of "about". */
export const SCHWA: Vowel = v([440, 1490, 2670], [440, 1490, 2670], [70, 70, 140], 80, 45)

export interface Consonant {
  kind: 'stop' | 'fricative' | 'affricate' | 'nasal' | 'glide' | 'breath'
  voiced: boolean
  /** Resonances while it is held. */
  at: Three
  width: Three
  ms: readonly [number, number]
  /** How long ch and j hiss, in ms. */
  release?: number
  /** Loudness of the voice through it, in dB below a vowel. */
  voice?: number
  /** Hiss: loudness in dB below a vowel, and bands of [Hz, sharpness, share]. */
  noise?: readonly [number, readonly (readonly [number, number, number])[]]
  /** Where neighbouring vowels bend to: [second resonance, third], and how much of the vowel shows through. */
  pull?: readonly [number, number, number]
}
const SOFT = [0, 0, 0] as const

export const CONSONANTS: Record<string, Consonant> = {
  P: { kind: 'stop', voiced: false, at: [250, 1000, 2200], width: [240, 180, 260], ms: [85, 55], noise: [-20, [[700, 0.7, 1], [1800, 0.7, 0.5]]], pull: [1020, 2080, 0.49] },
  B: { kind: 'stop', voiced: true, at: [200, 1000, 2200], width: [60, 90, 100], ms: [105, 75], noise: [-19, [[600, 0.7, 1], [1500, 0.7, 0.4]]], pull: [880, 2080, 0.49] },
  T: { kind: 'stop', voiced: false, at: [250, 1700, 2650], width: [230, 140, 290], ms: [75, 45], noise: [-5, [[4350, 1.5, 1], [7050, 1.2, 0.8]]], pull: [1780, 2790, 0.35] },
  D: { kind: 'stop', voiced: true, at: [200, 1700, 2650], width: [80, 100, 170], ms: [80, 50], noise: [-14, [[3600, 1.5, 1], [6000, 1.2, 0.6]]], pull: [1780, 2570, 0.49] },
  K: { kind: 'stop', voiced: false, at: [250, 1800, 2400], width: [170, 140, 260], ms: [80, 55], noise: [-7, []], pull: SOFT },
  G: { kind: 'stop', voiced: true, at: [200, 1800, 2400], width: [80, 150, 250], ms: [75, 55], noise: [-20, []], pull: SOFT },
  CH: { kind: 'affricate', voiced: false, at: [300, 1850, 2700], width: [270, 160, 340], ms: [130, 100], release: 90, noise: [-3, [[2250, 2.5, 0.7], [3150, 1.8, 1], [5050, 1.2, 0.4]]], pull: [1950, 2860, 0.47] },
  JH: { kind: 'affricate', voiced: true, at: [240, 1850, 2700], width: [110, 140, 340], ms: [95, 70], release: 70, noise: [-4, [[2500, 2.5, 0.7], [3500, 1.8, 1], [5600, 1.2, 0.4]]], pull: [1700, 2450, 0.39] },
  F: { kind: 'fricative', voiced: false, at: [330, 1050, 2150], width: [200, 120, 150], ms: [100, 75], noise: [-19, [[1300, 0.6, 0.3], [7500, 0.5, 1]]], pull: [950, 2250, 0.71] },
  V: { kind: 'fricative', voiced: true, at: [230, 1050, 2150], width: [90, 140, 180], ms: [85, 55], voice: -13, noise: [-24, [[1300, 0.6, 0.3], [7500, 0.5, 1]]], pull: [950, 2160, 0.4] },
  TH: { kind: 'fricative', voiced: false, at: [330, 1350, 2550], width: [200, 100, 200], ms: [90, 65], noise: [-26, [[1350, 0.6, 0.5], [4950, 0.4, 1]]], pull: [1510, 2690, 0.32] },
  DH: { kind: 'fricative', voiced: true, at: [250, 1350, 2550], width: [100, 140, 250], ms: [65, 45], voice: -16, noise: [-29, [[1500, 0.6, 0.5], [5500, 0.4, 1]]], pull: [1300, 2590, 0.5] },
  S: { kind: 'fricative', voiced: false, at: [320, 1600, 2600], width: [200, 100, 200], ms: [105, 70], noise: [-4, [[4000, 1.6, 0.4], [6500, 1.6, 1]]], pull: [1650, 2590, 0.42] },
  Z: { kind: 'fricative', voiced: true, at: [240, 1600, 2600], width: [60, 70, 140], ms: [90, 55], voice: -14, noise: [-12, [[5050, 1.6, 0.4], [7650, 1.6, 1]]], pull: [1650, 2590, 0.35] },
  SH: { kind: 'fricative', voiced: false, at: [320, 1850, 2700], width: [200, 100, 300], ms: [145, 105], noise: [-1, [[2000, 2.5, 0.7], [2800, 1.8, 1], [4500, 1.2, 0.4]]], pull: [1840, 2540, 0.55] },
  ZH: { kind: 'fricative', voiced: true, at: [250, 1850, 2700], width: [70, 100, 250], ms: [65, 45], voice: -11, noise: [-13, [[2250, 2.5, 0.7], [3150, 1.8, 1], [5050, 1.2, 0.4]]], pull: [1700, 2740, 0.52] },
  HH: { kind: 'breath', voiced: false, at: [500, 1500, 2500], width: [200, 110, 180], ms: [75, 45] },
  M: { kind: 'nasal', voiced: true, at: [270, 1150, 2130], width: [60, 180, 200], ms: [75, 50], voice: -3, pull: [1000, 2080, 0.6] },
  N: { kind: 'nasal', voiced: true, at: [250, 1500, 2550], width: [70, 240, 300], ms: [80, 50], voice: -6, pull: [1560, 2770, 0.42] },
  NG: { kind: 'nasal', voiced: true, at: [280, 1650, 2400], width: [60, 390, 340], ms: [120, 70], voice: -4, pull: SOFT },
  L: { kind: 'glide', voiced: true, at: [350, 990, 2860], width: [80, 130, 340], ms: [75, 45], voice: -4 },
  R: { kind: 'glide', voiced: true, at: [360, 1190, 1370], width: [60, 80, 90], ms: [75, 40], voice: -3 },
  W: { kind: 'glide', voiced: true, at: [290, 610, 2200], width: [40, 60, 80], ms: [85, 55], voice: -7 },
  Y: { kind: 'glide', voiced: true, at: [250, 2310, 2780], width: [50, 160, 320], ms: [55, 35], voice: -4 },
}
export const isPhone = (p: string): boolean => (/\d$/.test(p) ? /^[A-Z]{2}[012]$/.test(p) && Object.hasOwn(VOWELS, p.slice(0, 2)) : Object.hasOwn(CONSONANTS, p))
