# Açaí

**Sound effects, music and synthetic voices, written as code.** You, or your coding agent, write a short
TypeScript file. The `acai` command checks it and renders it to WAV. No samples, no AI audio model, no API key.

```ts
import { sfx, motion, bell } from 'acai-audio'

// Tension builds, lands on the title, and leaves a sparkle.
export default sfx({ seed: 4, room: 0.45 }, (s) => {
  const build = s.at(0, motion.riser({ duration: 1.8 }), { level: -4 })
  s.at(build.end, motion.impact({ size: 0.7, punch: 0.7 }))
  s.at(build.end + 0.35, bell.chime({ mood: 'sparkle' }), { level: -9 })
})
```

- **Made for agents that cannot hear.** Recipes are balanced by default, and `acai lint` explains problems in
  words: a buried layer, a clashing note, a clipped peak, a mispronounced name.
- **Same file, same audio.** Change one number and only that changes. Change `seed` for another take.
- **Fits video.** Put a sound on an exact second, or choose a tempo that lands on your cuts.

## Listen

Click a picture to open it, then press play. Every sound here is made from the linked code.

| | |
|---|---|
| [![Hype](samples/hype.png)](samples/hype.mp4)<br>**Hype backing track**, 65 s. Drops at 15 s and 45 s. [Code](examples/hype.acai.ts) | [![First Light](samples/first-light.png)](samples/first-light.mp4)<br>**First Light**, a warm full-length piece. [Code](examples/first-light.acai.ts) |
| [![Title reveal](samples/title-reveal.png)](samples/title-reveal.mp4)<br>**Title reveal** for a video. [Code](examples/title-reveal.acai.ts) | [![Typing](samples/typing-then-ding.png)](samples/typing-then-ding.mp4)<br>**Typing, then a ding.** [Code](examples/typing-then-ding.acai.ts) |
| [![Talking sounds](samples/talking-sounds.png)](samples/talking-sounds.mp4)<br>**Wind, a cymbal and bells that talk.** [Code](examples/talking-sounds.acai.ts) | [![Talking track](samples/talking-track.png)](samples/talking-track.mp4)<br>**A robot over a beat.** [Code](examples/talking-track.acai.ts) |

## Set it up with your agent

Paste this into Claude Code, Codex or another coding agent:

```text
Set up Acai for me, so you can make sound effects, music and voices from code.
It is open source: https://github.com/dylanOshima/acai

1. Check that Node is 22.18 or later. If it is not, tell me and stop.
2. Install the command:
   npm install -g https://github.com/dylanOshima/acai/releases/download/v0.5.0/acai-audio-0.5.0.tgz
   Then check that "acai --version" prints 0.5.0.
3. Install the skill for the agent you are:
   - Claude Code:
     claude plugin marketplace add dylanOshima/acai@skillz-build
     claude plugin install acai@acai-skillz
   - Codex:
     codex plugin marketplace add dylanOshima/acai --ref skillz-build
     codex plugin add acai@acai-skillz
   - Any other agent: copy the folder skill/skills/acai-audio from the repository to
     wherever you load skills from.
4. Make a short test sound with acai in this folder, and give me the WAV to listen to.
5. Tell me to start a new session, so that the skill loads.
```

Then ask for what you want:

- "Add sound effects to `launch.mp4`. The logo at the end should feel big."
- "Make a 30 second hype track for this montage, with the drop on the cut at 12 seconds."
- "Give my game's robot a friendly voice that says 'Your laundry is done.'"
- "That typing is too light. Make it heavier."

In Codex, start with `$acai-audio`, or it may pick OpenAI's own Sound generator. In our tests Codex made effects
and voices and edited existing tracks, but declined to write new music. Claude did all of them.

## Use it yourself

```sh
npm install -g https://github.com/dylanOshima/acai/releases/download/v0.5.0/acai-audio-0.5.0.tgz

acai init my-video --kind hype     # start from the hype track; also sfx, track or voice
acai render my-video.acai.ts       # check it, then write my-video.wav
acai inspect my-video.acai.ts      # a picture, and how loud each layer is
acai list                          # every sound; "acai list motion.riser" for its options
```

Needs Node 22.18 or later. MP3 output, `compare` and `trace` also need [ffmpeg](https://ffmpeg.org). A sound file is
code and runs with your permissions, so only render files you trust.

### The hype track as a template

The settings are at the top of the file: tempo, chords, bass notes and the tune. At 128 bpm each section starts on a
whole or half second:

| 0 s | 7.5 s | 15 s | 30 s | 37.5 s | 45 s | 60 s |
|---|---|---|---|---|---|---|
| intro | build | **drop** | break | build | **bigger drop** | last hit |

Remove sections at the bottom for a shorter cut. Intro, build, drop and end make 30 seconds plus the last hit.

The [engine guide](packages/acai/README.md) covers the whole language: placing sounds, step patterns, chords,
sections, voices, and turning a recorded hit into code.

## What it is good at, and what it is not

It suits interface sounds, video effects, electronic, lo-fi and ambient music, robots and characters. Instruments are
synthesized, so a real band or orchestra comes out electronic. The voices are clear but obviously synthetic: they will
not pass for a person, and they do not copy real people.

## In this repository

- [`packages/acai`](packages/acai): the engine and the `acai` command
- [`skill`](skill): the agent skill, built for Claude and Codex with [skillz](https://github.com/dylanOshima/skillz)
- [`examples`](examples): sound files to start from
- [`apps/groovebox`](apps/groovebox): where this began, a browser groovebox and music lessons for the MPK Mini Plus

```sh
corepack pnpm install
corepack pnpm --filter acai-audio build
corepack pnpm test
node scripts/make-samples.mjs   # render the samples above again
```

## Licence

[MIT](LICENSE). It includes the DSP code of [rondocode](https://github.com/vijaypemmaraju/rondocode) by Vijay
Pemmaraju (MIT) and the CMU Pronouncing Dictionary; see [VENDORED.md](VENDORED.md) and
[THIRD-PARTY.md](packages/acai/THIRD-PARTY.md).
