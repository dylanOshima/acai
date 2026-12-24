# acai-audio

Write a sound, a piece of music or speech as a short TypeScript file and render it to WAV. Made for people
and programs that want audio from code: the recipes are balanced by default, the same file always gives the
same audio, and `acai lint` explains problems in text.

```sh
npm install -g acai-audio
```

[Listen to samples, or set it up with your coding agent](https://github.com/dylanOshima/acai#readme).

```ts
import { sfx, keyboard, bell } from 'acai-audio'

export default sfx({ seed: 1 }, (s) => {
  const typing = s.at(0, keyboard.typing({ text: 'hello world', wpm: 80 }))
  s.at(typing.end + 0.1, bell.ding({ brightness: 0.6 }))
})
```

```sh
acai init hello                # start a file; --kind track, voice or hype for the others
acai render hello.acai.ts      # check, then write hello.wav
acai inspect hello.acai.ts     # picture and measurements
acai compare hello.acai.ts recording.wav   # how it differs from a real recording (needs ffmpeg)
acai trace knock.wav           # turn one recorded hit into code you can edit (needs ffmpeg)
acai list                      # every recipe
acai list bell.ding            # its options
```

Needs Node 22.18 or later. `--mp3` also needs ffmpeg. A sound file is code and runs with your
permissions, so only render files you trust.

## Writing a sound file

- `s.at(time, sound, { level, pan, name })` places a sound at a time in seconds and returns its
  `start` and `end`. `level` is in dB; 0 is already balanced.
- `sfx` options: `seed` changes every random detail, `room` adds space, `duration` fixes the
  length, `allow` switches off lint rules by name.
- `custom({ duration, pitch, hold }, ({ note, gate, adsr, saw, lowpass }) => ...)` builds a sound from
  oscillators, filters and envelopes when no recipe fits. It offers `sine`, `saw`, `square`, `noise`, `lowpass`,
  `bandpass`, `highpass`, `adsr` and `delay`; signals combine with `.mul`, `.add`, `.sub` and `.drive`. Return one
  signal, or a `[left, right]` pair:
  `lowpass(saw(note.freq), 1200).mul(adsr(gate, { a: 0.01, d: 0.1, s: 0.6, r: 0.2 }))`

## Writing music

```ts
import { track, drums, synths } from 'acai-audio'

export default track({ bpm: 100, seed: 1 }, (t) => {
  t.section('intro', 4, (t) => {
    t.chords('pad', synths.pad(), '<Am7 Fmaj7 C G/B>', { fade: 'in' })
  })
  t.section('main', 8, (t) => {
    t.steps('kick',  drums.kick(),  'x... x... x... x...')
    t.steps('snare', drums.snare(), '.... x... .... x..o')
    t.steps('hat',   drums.hat(),   'x.x. x.x. x.x. x.x.')
    t.notes('bass',  synths.bass(), '<a1 f1 c2 b1>', { rhythm: 'x-.. ..x- x-.. ..x-' })
    t.chords('pad',  synths.pad(),  '<Am7 Fmaj7 C G/B>')
  })
  t.duck('bass', { by: 'kick' })
})
```

- `t.steps(name, sound, steps)`: `x` hit, `X` accent, `o` soft, `.` rest. Sixteen steps make a bar
  of four beats; spaces and `|` are ignored. Steps loop to fill the section. `grid: 12` gives triplets.
- `t.notes(name, synth, notes)`: `'a3 c4 e4'` shares one bar, `'<a3 c4>'` plays one per bar,
  `[a3 b3]` splits a step, `a3@3` is three times as long, `~` is a rest. `c4` is middle C.
- `t.chords(name, synth, chords)`: the same with chord names. Chords are arranged to move smoothly;
  `arp: 'up'` plays them one note at a time.
- `rhythm` replays the current note or chord: `x` starts it, `-` holds it, `.` is silent.
- `t.at(bar, sound)` places any sound once. Bars count from 1, again in each section.
- `t.section(name, bars, build)`: sections play in order, and layers with one name share a channel.
  Without sections, set `bars` in the options.
- `t.duck(names, { by, amount, recover })` turns layers down at each hit of another.
- Layer options: `level` (dB, 0 is balanced), `pan`, `room`, `echo`, and `fade: 'in'` or `'out'`.
- `track` options: `bpm`, `bars`, `beats` in a bar, `swing`, `seed`, `room`, `allow`.

Music is brought to -14 LUFS with peaks under -1 dBTP. `acai inspect` prints how loud each layer is
in each section, and `acai render --stems` writes one WAV per layer.

## Speech

```ts
import { voice } from 'acai-audio'

export default voice({ text: 'Welcome back.', preset: 'narrator' })
```

- `voice(options)` is a whole file. `voice.say(options)` is the same speech as a sound, to place with
  `s.at` or `t.at`.
- `preset`: `narrator`, `bright`, `deep`, `robot`, `whisper`. Adjust with `pitch`, `speed`, `tract`
  (size of the speaker), `breath` and `expression`.
- `source` is the raw sound that gets shaped into words: `'glottal'`, `'saw'`, `'strings'`, `'noise'`,
  or any other sound, such as `drums.crash()` or `wav('crowd.wav')`. Bright, steady sounds work best.
- Words come from the CMU Pronouncing Dictionary. `acai lint` lists words it had to guess; correct
  them in the text with exact sounds: `'Welcome to {AH0 S AA0 IY1}.'`
- The voice is understandable and synthetic. It does not imitate real people.
- `wav(path)` also places a recording in any sound file. The path starts from that file's folder.

## Licence

MIT. The code and data it includes are listed in [THIRD-PARTY.md](THIRD-PARTY.md).

## From a program

`loadScore`, `checkFile`, `render`, `lintAudio`, `inspect` and `drawPng` are
exported from the same package.
