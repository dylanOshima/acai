# acai-audio

Write a sound as a short TypeScript file and render it to WAV. Made for people and programs that
want sound effects from code: the recipes are balanced by default, the same file always gives the
same audio, and `acai lint` explains problems in text.

```ts
import { sfx, keyboard, bell } from 'acai-audio'

export default sfx({ seed: 1 }, (s) => {
  const typing = s.at(0, keyboard.typing({ text: 'hello world', wpm: 80 }))
  s.at(typing.end + 0.1, bell.ding({ brightness: 0.6 }))
})
```

```sh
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
- `custom({ duration, pitch, hold }, ({ note, gate, adsr, saw, svf }) => ...)` builds a sound from
  oscillators, filters and envelopes when no recipe fits.

From a program: `loadScore`, `checkFile`, `render`, `lintAudio`, `inspect` and `drawPng` are
exported from the same package.
