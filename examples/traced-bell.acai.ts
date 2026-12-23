import { sfx, struck } from 'acai-audio'

// "Bienenkorbglocke 1133 Hz", Wikimedia Commons, CC0. Made with: acai trace church-bell.wav
// Traced from "church-bell.wav", the hit at 1.008 s.
const churchBell = (pitch: number, length: number) => struck({
  pitch, // 2 is an octave up, 0.5 an octave down
  length, // 2 rings twice as long
  brightness: 0, // -1 dull to 1 bright
  noiseLevel: 0, // dB: lower is purer, higher is rougher
  // Each tone: pitch, loudness in dB, seconds to fade away. Strongest first.
  tones: [
    { hz: 5816.6, db: 0, fade: 0.567, phase: 0.04 },
    { hz: 5813.1, db: -3.9, fade: 0.879, phase: 0.63 },
    { hz: 9361.1, db: -6.4, fade: 0.376, phase: 0.17 },
    { hz: 9345, db: -6.6, fade: 0.104, phase: 0.65 },
    { hz: 13258.6, db: -9.7, fade: 0.353, phase: 0.11 },
    { hz: 5801.5, db: -11.3, fade: 0.152, phase: 0.37 },
    { hz: 13265.3, db: -11.5, fade: 0.214, phase: 0.59 },
    { hz: 5822.3, db: -14.8, fade: 0.877, phase: 0.66 },
    { hz: 9355.7, db: -17.1, fade: 0.715, phase: 0.86 },
    { hz: 9184.7, db: -17.4, fade: 0.844, phase: 0.86 },
    { hz: 3106.3, db: -17.8, fade: 4.822, phase: 0.05 },
    { hz: 3108, db: -18.3, fade: 5.677, phase: 0.76 },
    { hz: 1920.4, db: -18.4, fade: 0.306, phase: 0.67 },
    { hz: 3109.8, db: -18.4, fade: 4.116, phase: 0.48 },
    { hz: 12900.3, db: -20, fade: 0.098, phase: 1 },
    { hz: 9196.9, db: -21.5, fade: 0.347, phase: 0.45 },
    { hz: 5289.1, db: -21.8, fade: 0.147, phase: 0.54 },
    { hz: 15031.1, db: -22.3, fade: 0.123, phase: 0.35 },
    { hz: 5819.7, db: -22.3, fade: 1.663, phase: 0.55 },
    { hz: 12874.7, db: -22.4, fade: 0.214, phase: 0.51 },
    { hz: 9175.1, db: -23, fade: 0.873, phase: 0.32 },
    { hz: 9718.4, db: -23.5, fade: 0.269, phase: 0.18 },
    { hz: 3101.6, db: -23.8, fade: 0.811, phase: 0.1 },
    { hz: 15173.1, db: -24.6, fade: 0.099, phase: 0.9 },
    { hz: 434.2, db: -25.4, fade: 0.687, phase: 0.31 },
    { hz: 5809.5, db: -25.6, fade: 1.675, phase: 0.48 },
    { hz: 2277.4, db: -26.2, fade: 0.439, phase: 0.13 },
    { hz: 16802.4, db: -26.5, fade: 0.357, phase: 0.78 },
    { hz: 6651.7, db: -27.8, fade: 0.434, phase: 0.46 },
    { hz: 13252.4, db: -28.2, fade: 0.882, phase: 0.82 },
    { hz: 791.1, db: -29.5, fade: 0.577, phase: 0.79 },
    { hz: 3113.3, db: -29.8, fade: 2.481, phase: 0.39 },
    { hz: 12073.1, db: -30.4, fade: 0.412, phase: 0.84 },
    { hz: 13243.7, db: -30.6, fade: 1.019, phase: 0.44 },
    { hz: 2706.9, db: -30.9, fade: 1.545, phase: 0.28 },
    { hz: 1134.7, db: -31.8, fade: 18.593, phase: 0.1 },
    { hz: 4333.2, db: -32.3, fade: 0.585, phase: 0.04 },
    { hz: 3111.5, db: -32.6, fade: 6.391, phase: 0.61 },
    { hz: 8922.8, db: -32.7, fade: 1.571, phase: 0.37 },
    { hz: 10549.6, db: -34, fade: 0.635, phase: 0.3 },
    { hz: 11632.1, db: -34.5, fade: 1.182, phase: 0.6 },
    { hz: 14357.3, db: -35.7, fade: 0.705, phase: 0.81 },
    { hz: 1133, db: -40, fade: 11.068, phase: 0.32 },
    { hz: 1136.4, db: -42.3, fade: 14.954, phase: 0.84 },
  ],
  // Noise in frequency bands: loudness in dB at each time.
  noise: {
    times: [0, 0.0037, 0.0063, 0.0088, 0.0112, 0.0138, 0.0163, 0.0238, 0.0413, 0.0537, 0.0938, 0.1237, 0.2737, 0.4512, 0.6138, 4.9988],
    bands: [
      { hz: 90, db: [-18, -17, -17, -17, -19, -19, -22, -27, -37, -49, -40, -64, -68, -70, -70, -70] },
      { hz: 180, db: [-36, -33, -33, -34, -51, -49, -67, -31, -28, -30, -38, -36, -68, -70, -70, -70] },
      { hz: 360, db: [-39, -48, -48, -49, -57, -39, -37, -37, -38, -32, -30, -34, -61, -70, -70, -70] },
      { hz: 720, db: [-25, -34, -22, -41, -45, -32, -25, -30, -37, -45, -42, -53, -65, -70, -65, -61] },
      { hz: 1450, db: [-25, -18, -19, -26, -25, -27, -30, -24, -29, -32, -28, -44, -57, -70, -49, -57] },
      { hz: 2900, db: [-26, -16, -27, -16, -19, -30, -26, -27, -28, -32, -30, -35, -37, -39, -36, -62] },
      { hz: 5800, db: [-12, -21, -18, -18, -21, -23, -22, -26, -30, -32, -39, -37, -37, -35, -54, -70] },
      { hz: 11000, db: [-20, -16, -18, -21, -22, -25, -23, -23, -25, -28, -28, -29, -37, -52, -70, -70] },
    ],
  },
})

export default sfx({ seed: 1, room: 0 }, (s) => {
  s.at(0, churchBell(1, 0.5)) // as recorded, but shorter
  s.at(3, churchBell(0.5, 0.8)) // a much bigger bell
  s.at(7, churchBell(2, 0.15)) // a small hand bell
  s.at(7.4, churchBell(2.52, 0.15))
})
