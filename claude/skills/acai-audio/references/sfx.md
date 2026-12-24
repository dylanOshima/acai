# Sound effects

```ts
import { sfx, keyboard, bell } from 'acai-audio'

// Someone types a message, and it is delivered.
export default sfx({ seed: 1, room: 0.15 }, (s) => {
  const typing = s.at(0, keyboard.typing({ text: 'on my way', wpm: 80 }))
  s.at(typing.end + 0.15, bell.ding({ brightness: 0.6 }))
})
```

`s.at(seconds, sound, { level, pan, name })` returns `{ start, end }`. Place things relative to each
other with those, so that changing one moves the rest.

## Choosing a sound

Think about what the viewer sees, then what it is made of and how big it is.

| On screen | Try |
|---|---|
| Cursor click, toggle, tab | `ui.click` |
| Something small appears, a bubble, a list item | `ui.pop`; raise `pitch` a little for each item in a row |
| Text being typed | `keyboard.typing` with the real text, or `typewriter.typing` for a period look |
| Done, sent, saved | `bell.ding`, or `bell.chime` with `mood: 'success'` |
| Message, reminder | `bell.chime` with `mood: 'notice'` |
| Warning, error | `bell.chime` with `mood: 'alert'` |
| Slide, swipe, camera move | `motion.whoosh`, as long as the move itself |
| Hard cut, logo, big title | `motion.impact`; a larger `size` for a bigger thing |
| Waiting for a reveal | `motion.riser`, ending on the reveal |
| Photo, screenshot | `camera.shutter` |
| An object is put down, knocked or dropped | `material.strike` |

- **Heavier** is a larger `weight` or `size` with a lower `brightness`. Turning it up is not the same.
- **Richer** is two recipes at one moment, one low and one high: an impact with a quiet sparkle after it.
- **Repeated** sounds need small differences. Vary an option or `level` a little each time. The typing recipes already do.
- **Restraint** matters most. Three well-placed sounds beat ten. Leave small movements silent.

## Hitting a cut

A sound has to land on the picture, and not every sound is loudest at its start. For a cut at `cut` seconds:

| Sound | Loudest at | Place it at |
|---|---|---|
| impact, click, pop, ding, strike | its start | `cut` |
| riser | its end | `cut - duration` |
| whoosh, `pass` | half way | `cut - duration / 2` |
| whoosh, `in` | about three quarters | `cut - duration * 0.75` |
| whoosh, `out` | near its start | `cut` |

```ts
import { sfx, motion, bell } from 'acai-audio'

// A 6 second clip: swipe at 1.5 s, title at 4 s.
const swipe = 1.5
const title = 4
const build = 1.8

export default sfx({ seed: 2, room: 0.3, duration: 6 }, (s) => {
  s.at(swipe - 0.25, motion.whoosh({ duration: 0.5 }), { level: -6 })
  s.at(title - build, motion.riser({ duration: build }), { level: -4 })
  s.at(title, motion.impact({ size: 0.7, punch: 0.7 }))
  s.at(title + 0.3, bell.chime({ mood: 'sparkle' }), { level: -9 })
})
```

Set `duration` to the length of the video, so the file lines up from its first frame.
`time = frame / frames per second`. Ask for the cut times, read them from the project if the video is
made with code, or find them:

```sh
ffmpeg -i in.mp4 -vf "select='gt(scene,0.3)',showinfo" -f null - 2>&1 | grep -o 'pts_time:[0-9.]*'
```

Add the sound to a copy of the video, never over the original. The first line is for a silent video and
the second keeps the sound it has:

```sh
ffmpeg -i in.mp4 -i cues.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k out.mp4
ffmpeg -i in.mp4 -i cues.wav -filter_complex "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]" -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 256k out.mp4
```

For someone who will mix it in a video editor, use `acai render --stems` to write one WAV per sound.

## Starting from a recording

`acai trace knock.wav` writes one recorded hit as code, using `struck`, with `pitch`, `length`, `brightness` and
`noiseLevel` at the top to change. It suits things that are struck and ring: knocks, bells, keys, drums. It says
so when the copy is poor; believe it, and place the recording itself with `wav('knock.wav')` instead.
`acai compare my.acai.ts real.wav` lists how a sound differs from a real one, which helps when the user
says it does not sound real. The recording must be one they may use.
