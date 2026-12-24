# Music

```ts
import { track, drums, synths } from 'acai-audio'

// Calm, steady, made to sit under a talking video.
export default track({ bpm: 92, seed: 3, swing: 0.1 }, (t) => {
  t.section('intro', 4, (t) => {
    t.chords('pad', synths.pad(), '<Am7 Fmaj7 C G>', { fade: 'in' })
    t.chords('keys', synths.keys(), '<Am7 Fmaj7 C G>', { arp: 'up', rhythm: 'x-x- x-x- x-x- x-x-', echo: 0.25 })
  })
  t.section('main', 8, (t) => {
    t.steps('kick', drums.kick(), 'x... ..x. x... ....')
    t.steps('snare', drums.snare(), '.... x... .... x..o')
    t.steps('hat', drums.hat(), 'x.o. x.o. x.o. x.oo')
    t.notes('bass', synths.bass(), '<a1 f1 c2 g1>', { rhythm: 'x--. ..x- ..x- x-..' })
    t.chords('pad', synths.pad(), '<Am7 Fmaj7 C G>')
    t.chords('keys', synths.keys(), '<Am7 Fmaj7 C G>', { rhythm: 'x-.. ..x- .... ....' })
  })
  t.section('end', 2, (t) => {
    t.chords('pad', synths.pad({ release: 3 }), '<Fmaj7 Am7>')
    t.notes('bass', synths.bass(), '<f1 a1>', { rhythm: 'x--- ---- ---- ----' })
  })
  t.duck('bass', { by: 'kick' })
})
```

## Starting from the hype track

`acai init <name> --kind hype` writes a finished 60 second track: intro, build, drop, break, build, bigger drop, last
hit. Its settings are at the top. To make it the user's own, change the chords, the bass notes under them and
the tune together, then the tempo. A comment in the file gives the second each section starts on, at 128 bpm.

- **Shorter:** remove sections at the bottom. Keep a build before a drop; that contrast is where the energy comes from.
- **Drop on a cut** at `cut` seconds: `bpm = bars before the drop * 240 / cut`, staying between about 120 and 150.
  Add or remove bars of intro to get there.
- **Harder:** more `grit` on the bass, more `punch` on the kick. **Lighter:** lower `brightness` on `wall`, or drop the claps.

## Writing it down

- **Steps:** `x` hit, `X` accent, `o` soft, `.` rest. Sixteen make a bar of four beats. A pattern loops to
  fill its section. For a fill, write several bars split with `|` and change the last.
- **Notes:** `'<a1 f1>'` is one per bar. `'a3 c4 e4'` shares one bar. For a melody, write one `<...>` with a `[...]` for
  each bar: `'<[e5 ~ d5 c5] [~ a4@3]>'`. `[a4 b4]` splits a step, `a4@3` lasts three
  times as long, `~` is a rest. `c4` is middle C.
- **Rhythm** replays the current note or chord: `x` starts it, `-` holds it, `.` is silent.
- **Sections** play in order. Bars count from 1 again in each. Give a layer the same name each time, so
  that it stays one instrument.
- **`t.at(bar, sound)`** places one sound: a crash, a riser, a voice line. Bar 3.5 is half way through bar 3.

## Making it sound composed

Without a clear brief, these choices rarely go wrong:

- **Tempo:** 70 to 85 calm, 90 to 110 warm and steady, 115 to 140 energetic, above that urgent.
- **Chords:** four, one per bar, looping. `<Am7 Fmaj7 C G>` hopeful; `<Cmaj7 Am7 Dm7 G7>` easy and warm;
  `<Cm7 Abmaj7 Eb Bb>` moody; `<Dm Bb Gm A>` tense. Put them in another key to suit the melody.
- **Bass** plays the root of each chord, low: about `f1` to `e2`. Let some of its hits land with the kick.
- **Drums:** snare on beats 2 and 4. Move the kick for character; `o` hits on hats and snare make it human.
- **Two layers on one chord:** let one hold and play the other short. Two held copies of a chord with a 7th can rub.
- **Melody:** optional. Keep to notes of the chord on strong beats, leave gaps, and repeat a short idea
  with a small change. Under speech, leave it out.
- **Arrangement** is what separates a piece from a loop. Start thin, add one or two layers per section, take
  most away before the biggest part, and end on the first chord with the drums gone. Mark a big change with a
  riser that ends on it, and a crash or impact on its first beat.
- **Room in the mix:** one low instrument at a time, and `t.duck('bass', { by: 'kick' })`. Pan small things
  left and right; keep kick, snare, bass and voice in the middle.

## Fitting a length

`seconds = bars * beats * 60 / bpm`, with 4 beats in a bar. To fit 30 seconds, choose whole bars near the
tempo you want, then solve for the tempo: 12 bars at `bpm: 96` take 30 seconds. The last notes ring for
2 to 5 seconds more, so make the bars add up to less, render, and read the length. When it must be exact, let
the music run slightly long and fade it: `ffmpeg -i a.wav -af "afade=t=out:st=28:d=2" -t 30 b.wav`.

To land a change on a cut at `cut` seconds, make the bars before it add up:
`bpm = bars before it * 4 * 60 / cut`. When cuts are uneven, line up the most important one and let the
others fall where they do.

## Under a voice or effects

Place them in the same track and let the music step back:

```ts
import { track, drums, synths, voice } from 'acai-audio'

export default track({ bpm: 100, bars: 8, seed: 1 }, (t) => {
  t.steps('kick', drums.kick(), 'x... ..x. x... ....')
  t.steps('hat', drums.hat(), 'x.o. x.o. x.o. x.oo')
  t.notes('bass', synths.bass(), '<c2 a1 f1 g1>', { rhythm: 'x-.. ..x- x-.. ....' })
  t.chords('pad', synths.pad(), '<Cmaj7 Am7 Fmaj7 G>')
  t.at(2, voice.say({ text: 'Five ideas for a rainy day.' }), { name: 'voice' })
  t.duck('bass', { by: 'kick' })
  t.duck('pad', { by: 'voice', amount: 0.5, recover: 0.6 })
})
```

If the narration is a recording, use `wav('narration.wav')` in place of `voice.say`.

## Reading the measurements

`acai inspect` prints how loud each layer is in each section. The biggest section should be the loudest,
and the intro clearly quieter. A layer more than about 20 dB below the others is hardly heard: raise it or
remove it. Give `acai render --stems` to anyone who will mix it themselves.

## What it suits

Electronic, lo-fi, ambient, synth-pop and simple underscore are its strengths. The drums and instruments are
synthesized, so a request for a real band, an orchestra or a singer will come out electronic. Say so before
building it, and offer the closest thing it does well. Write original music; do not rebuild an existing song.
