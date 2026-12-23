export type Severity = 'error' | 'warning' | 'info'

/** Every lint rule. Docs and `allow` both read this list. */
export const RULES = {
  'code/load-failed': ['error', 'The file does not load, or its default export is not a score.'],
  'code/nondeterministic': ['error', 'Math.random, Date, performance.now or fetch was used, so renders would differ.'],
  'code/unknown-option': ['error', 'An option, recipe or rule name does not exist.'],
  'code/out-of-range': ['error', 'A value is outside its allowed range or has the wrong type.'],
  'code/not-a-sound': ['error', 'Something other than a sound was placed on the timeline.'],
  'score/empty': ['error', 'The score has no sounds.'],
  'score/step-length': ['error', 'A step string is not a whole number of bars.'],
  'score/bad-note': ['error', 'A step, note or chord cannot be read.'],
  'score/mixed-sections': ['error', 'A track has layers both inside and outside its sections.'],
  'score/note-clash': ['warning', 'Two layers hold notes a semitone apart.'],
  'score/past-end': ['warning', 'A sound or a pattern runs past the end of the score.'],
  'voice/guessed-word': ['info', 'A word is not in the dictionary, so its sound was worked out from its spelling.'],
  'voice/unread-text': ['warning', 'Part of the text cannot be said.'],
  'voice/dull-source': ['warning', 'The sound used as a voice has too few high frequencies to form words.'],
  'audio/invalid': ['error', 'A sound produced NaN or infinite samples.'],
  'audio/silent': ['error', 'A sound, or the whole mix, is silent.'],
  'audio/clipped': ['error', 'The finished mix peaks above its target.'],
  'audio/dc-offset': ['warning', 'The waveform is not centred on zero.'],
  'audio/edge-click': ['warning', 'A sound starts or ends away from zero, which clicks.'],
  'audio/tail-cut': ['warning', 'The mix is still audible at its last moment.'],
  'mix/masked-layer': ['warning', 'A sound is buried under the others.'],
  'mix/spiky-layer': ['warning', 'One layer has such sharp peaks that the mix cannot be made loud.'],
  'mix/low-end-clash': ['warning', 'Two held layers are both strong below 120 Hz.'],
  'mix/mono-loss': ['warning', 'The mix loses more than 6 dB when played in mono.'],
} as const satisfies Record<string, readonly [Severity, string]>

export type RuleCode = keyof typeof RULES
