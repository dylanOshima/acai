# Acai: sound as code

Date: 2026-12-23. Design approved by the owner on 2026-12-23. This spec makes it precise.

## 1. Purpose

Acai turns a short TypeScript file into audio. The author is usually a coding agent that cannot
hear, so the framework carries the audio knowledge: recipes sound balanced by default, and
problems come back as text with a fix.

It must be able to:

1. make sound effects for video editing, such as keyboard typing and a ding;
2. synthesize a drum hit once, repeat it, and stack layers into a beat or a simple score;
3. shape a general sound wave so it is heard as a human speaking words;
4. be usable by Claude and Codex through a skill that sits on top of it.

There are two products. The **engine** is the language, renderer, lint and CLI. It is complete on
its own: a person, a script or CI can use it with no agent. The **skill** is instructions that
teach an agent to use the engine. The skill depends on the engine; the engine never refers to the
skill.

Out of scope: neural voices, cloning a real person's voice, realtime playback, a visual editor,
sample libraries, mastering-grade mixing.

## 2. Repository

```
apps/groovebox/     the existing app, moved unchanged
packages/           the engine
  acai/             language, recipes, voice, lint, inspect, CLI: the installable package
  dsp/              vendored from rondocode packages/engine @ 17afe8c (MIT)
  pattern/          vendored from rondocode packages/pattern @ 17afe8c (MIT)
skill/              the skill: .claude-plugin/plugin.json and skills/acai-audio/, Markdown only
skillz.yaml         builds skill/ only: source claude, targets claude and codex
```

The vendored packages keep the MIT licence and their tests. `VENDORED.md` records the commit and
every local change. The browser realtime engine and `mic()` are not vendored.
`packages/acai` builds to one installable package with the vendored code and pronunciation data
inside. `skill/` holds no engine code, and nothing under `packages/` may import, read or mention
`skill/`; a test enforces this. Each has its own version, so either can move to its own repository
later without code changes.

The groovebox does not depend on the new packages, and they do not depend on it.

## 3. Language

A sound file is `<name>.acai.ts` with one default export. Everything is imported from
`acai-audio`, the package name, so editors find the types. The CLI also accepts `acai`.

```ts
import { sfx, keyboard, bell } from 'acai-audio';

export default sfx({ seed: 1 }, s => {
  const typing = s.at(0, keyboard.typing({ text: 'hello world', wpm: 80 }));
  s.at(typing.end + 0.2, bell.ding({ brightness: 0.6 }));
});
```

```ts
import { track, drums, synths } from 'acai-audio';

export default track({ bpm: 100, bars: 4, seed: 1 }, t => {
  t.steps('kick',  drums.kick({ punch: 0.7 }), 'x... x... x... x...');
  t.steps('snare', drums.snare(),              '.... x... .... x...');
  t.steps('hat',   drums.hat(),                'x.x. x.x. x.x. x.x.', { level: -8 });
  t.notes('bass',  synths.bass(),              '<c2 c2 ab1 bb1>');
  t.duck('bass', { by: 'kick' });
});
```

```ts
import { voice } from 'acai-audio';

export default voice({ text: 'Welcome to Acai.', preset: 'narrator', source: 'glottal' });
```

### 3.1 Rules

- `sfx(options, build)` places sounds on a timeline in seconds. `s.at(time, sound, { level, pan })`
  returns `{ start, end }`. Duration is the end of the last sound including its tail.
- `track(options, build)` works in bars and beats. `t.steps` takes a step string: `x` hit,
  `X` accent, `o` soft, `.` rest, spaces and `|` ignored. The grid is 16 steps per bar; `grid` changes it. The
  string covers a whole number of bars and loops to fill the track.
- `t.notes` and `t.chords` take rondocode mini-notation, one cycle per bar. `rhythm` is a step string
  that replays the current note, with `-` to hold. Chords are voiced to move as little as possible;
  `arp` plays them one note at a time.
- Layer options: `level`, `pan`, `room`, `echo`, `fade`. Track options also include `beats` and `swing`.
- `t.section(name, bars, build)` calls run in order, for a score with an intro, verse and so on.
  A track uses either sections or top-level layers; `t.at` and `t.duck` may stay outside sections.
- `t.at(bar, sound)` places any one-shot sound, including a voice, in a track. Bars count from 1.
- `voice(options)` is a whole file. `voice.say(options)` is the same thing as a sound that can be
  placed inside `sfx` or `track`.
- `custom(options, synth => ...)` exposes the raw DSP nodes when no recipe fits.

### 3.2 Conventions

- Descriptive parameters run from 0 to 1 (`punch`, `brightness`, `hardness`, `room`), default 0.5
  unless the recipe says otherwise.
- Physical quantities use named units: seconds, Hz, dB, bpm, wpm.
- `level` is dB relative to a balanced default, so 0 is normally right.
- All variation comes from `seed`. The same file and Acai version give byte-identical WAV on the
  same machine and Node version.
- Every option is validated at run time. An unknown name fails with the closest valid name. This
  means mistakes are caught without installing the TypeScript compiler. Type declarations ship in
  the package for editors and for projects that run `tsc`.

### 3.3 First recipes

- **Effects:** `keyboard.typing`, `keyboard.key`, `typewriter.typing`, `typewriter.key`, `typewriter.return`, `bell.ding`, `bell.chime`, `ui.click`, `ui.pop`,
  `motion.whoosh`, `motion.riser`, `motion.impact`, `camera.shutter`.
- **Materials:** `material.strike({ material, size, hardness })` for wood, metal, glass, plastic.
- **Drums:** kick, snare, clap, hat, open hat, crash, tom, shaker.
- **Synths:** bass, pluck, pad, keys, lead, bell.

Repeated hits must not be identical: each key press differs slightly in pitch, tone and level.

## 4. Rendering

1. **Load.** The CLI imports the file with Node's built-in type stripping (Node 22.18 or later)
   and resolves `acai-audio` to itself. A sound file is code and runs with the user's permissions.
2. **Score.** The build callback produces plain data: layers, events, levels, sends, duration.
3. **Layers.** Each layer renders to a stereo buffer at 48 kHz, from a DSP synth or a buffer
   function (voices use the latter).
4. **Mix.** Levels, pan, ducking and shared reverb are applied, then layers are summed.
5. **Master.** Gain is set to the target, then a limiter holds true peak at -1 dBTP.
   Targets: music -14 LUFS, voice -16 LUFS, effects -3 dBTP peak, because loudness readings are
   unreliable on very short sounds. The music limiter takes off at most 6 dB, so drums keep their
   punch; a mix with sharper peaks than that stays quieter, and lint names the layer responsible.
6. **Write.** 24-bit WAV. `--stems` writes one file per layer. `--mp3` uses ffmpeg if installed.

Maximum length is 300 seconds, the vendored renderer's own limit.

## 5. Voice

```
text -> words -> phonemes -> timing and pitch -> vocal-tract filter <- source wave
```

- **Phonemes:** CMU dictionary, then letter-to-sound rules. `{K AE1 T}` in the text sets a
  pronunciation directly. Numbers up to 9999 are spelled out.
- **Timing and pitch:** phoneme durations, stress, phrase-final lengthening, falling pitch for
  statements and rising pitch for yes/no questions.
- **Filter:** moving formants with interpolation between phonemes. Nasals, bursts, frication and
  aspiration have their own paths. Written for Acai, using klatt-syn (MIT) and Klatt (1980) as
  references, because klatt-syn cannot take an outside source.
- **Source:** `glottal` (default), `saw`, `strings`, `noise` (a whisper), or any Acai sound, including
  `wav('file.wav')`. Vowels carry no added breath when another sound speaks, so that the sound itself
  has to form the words.
  Built-in tonal sources follow the pitch curve; other sounds keep their own pitch. The source is
  spectrally evened out first, because a dull wave has nothing for the filter to shape. Consonant
  noise is always added.
- **Presets:** `narrator`, `bright`, `deep`, `robot`, `whisper`. Options `pitch`, `speed`,
  `tract` and `breath` make custom voices.

Expected result: understandable, robotic speech.

## 6. Lint

`acai lint` runs both passes. A finding is
`{ code, severity, message, fix, file, line?, layer?, time? }`. `--json` prints the list. Errors
exit 1 and stop `render`; warnings do not. A rule is switched off per file with
`allow: ['mix/masked-layer']` in the options.

**Source pass** (during load; line numbers come from the call site)

| Code | Severity | Catches |
|---|---|---|
| `code/load-failed` | error | syntax error, missing or wrong default export |
| `code/nondeterministic` | error | `Math.random`, `Date.now`, `performance.now` or `fetch` called while building; these are trapped, not text-matched |
| `code/unknown-option` | error | misspelt option or recipe, with a suggestion |
| `code/out-of-range` | error | value outside the allowed range |
| `code/not-a-sound` | error | something other than a sound placed on the timeline |
| `score/step-length` | error | step string not a whole number of bars |
| `score/bad-note` | error | unreadable note, chord or mini-notation |
| `score/mixed-sections` | error | layers both inside and outside sections |
| `score/note-clash` | warning | two layers hold notes a semitone (or an octave and a semitone) apart for a beat |
| `score/empty` | error | no layers, or a layer with no events |
| `score/past-end` | warning | event after the end of the track |
| `voice/unread-text` | warning | part of the text cannot be said |
| `voice/guessed-word` | info | pronunciation came from rules; prints the phonemes |

**Audio pass** (on rendered layers and mix)

| Code | Severity | Catches |
|---|---|---|
| `audio/invalid` | error | NaN or infinite samples; checked before the renderer clears them |
| `audio/silent` | error | silent mix or layer |
| `audio/clipped` | error | true peak above target after mastering |
| `audio/dc-offset` | warning | constant offset |
| `audio/edge-click` | warning | file starts or ends away from zero |
| `audio/tail-cut` | warning | still audible at the last sample |
| `mix/spiky-layer` | warning | one layer's peaks keep the mix more than 6 dB under its loudness target |
| `mix/masked-layer` | warning | layer too quiet in every band to be noticed |
| `mix/low-end-clash` | warning | two sustained layers both strong below 120 Hz without ducking |
| `mix/mono-loss` | warning | loses more than 6 dB when summed to mono |
| `voice/dull-source` | warning | source has too little high-frequency energy for speech |

Every rule has a test file that triggers it and one that does not. All shipped examples must
produce no errors or warnings.

## 7. CLI

| Command | Result |
|---|---|
| `acai init <name> --kind sfx\|track\|voice` | starter file that already passes lint |
| `acai lint <file> [--json]` | findings |
| `acai render <file> [-o out.wav] [--stems] [--mp3]` | lints, then writes audio |
| `acai inspect <file> [--json]` | waveform and spectrogram PNG, plus loudness, peak, duration, brightness, onsets and per-layer levels; for a track, how loud each layer is in each section |
| `acai compare <file> <recording>` | how loudness differs from a real recording, by frequency band and time after the hit; and the share of its clear tones that yours has at the same pitch |
| `acai trace <recording> [--at s] [--length s]` | a sound file for one recorded hit, written as `struck`: fading tones plus noise in eight bands, with `pitch`, `length`, `brightness` and `noiseLevel` to change it. Says so when the copy is not close. For things that are hit and ring, not speech, pitch slides or mixtures; the result is mono |
| `acai list [name]` | recipes, their options, ranges and defaults, generated from the validators |
| `acai --version` | engine version |

The engine also exports `load`, `lint`, `render` and `inspect` for use from other programs. The
CLI is a thin layer over them.

## 8. Skill

`skill/skills/acai-audio/` is Markdown only. `SKILL.md` has the contract and the loop: pick a kind,
start from a recipe, lint, inspect, render, report. `references/sfx.md`, `music.md` and `voice.md`
hold worked examples and the choices specific to each output.

- **Finding the engine:** the skill runs `acai --version`. If the command is missing or older than
  the version the skill names, it gives the user the install command and stops; it does not
  install anything unasked.
- **No duplicated facts:** recipe names, options and ranges come from `acai list`, and problems
  from `acai lint`. The skill teaches judgement, such as which recipe suits a video cut.
- **Honesty:** the skill tells the agent to say it has not heard the result and to hand over the
  file for listening.

skillz builds the Claude and Codex versions of the skill. More skills can be built on the same
engine later without changing it.

The engine's package name is `acai-audio`, because `acai` is taken on npm; the command is `acai`.
Until it is published, it is installed from a tarball made with `pnpm pack`. Publishing the engine
to npm and the skill to GitHub are separate steps for the owner.

## 9. Phases and acceptance

1. **Effects.** Vendored DSP code, `sfx`, effect recipes, CLI, core lint. Typing and a ding render
   and pass lint; the number of detected key presses equals the characters typed; the ding's
   pitch and decay match its options; two renders are byte-identical.
2. **Music.** `track`, drums, synths, sections, ducking, stems, mix lint. The beat in section 3
   renders with stems, and hits land within 1 ms of the grid.
3. **Voice.** A local speech recognizer (development only) transcribes ten tuning phrases and ten
   held-out phrases. On the held-out set, mean word accuracy is at least 70% with `glottal` and
   at least 50% with one other source. The unfiltered source is scored too, as a control, to show
   the recognizer is not guessing. If this is missed after focused iteration, the measured result
   goes to the owner before phase 4.
   Result, 2026-12-23, Whisper large v3 turbo: held-out accuracy 99% `glottal`, 99% `strings`, 96% with
   a recorded splash cymbal. Controls: unfiltered source 1% and 0%, consonants without a source 5%.
4. **Skill.** Local skillz builds succeed for Claude and Codex. A fresh agent given only the skill
   and an installed engine makes one effect, one beat and one voice line that pass lint.
   Result, 2026-12-24: met with Claude, 3 of 3, from requests that do not name the skill. With Codex, 2
   of 3: the effect and the voice pass, but Codex says it cannot compose music in code (4 of 4 tries, one a
   plain drum beat). It does edit an existing track. Codex also needs `$acai-audio` in the request, because it
   otherwise prefers its own Sound generator. The skill is named `acai-audio` because Codex shows only skill
   names, not descriptions, when many are installed.

Phases 1 to 3 finish the engine with no skill present. Each of them is accepted by installing the
packed tarball in an empty folder and running the CLI there, so hidden dependencies on this
repository show up early.

At the end of each phase the owner receives WAV files to listen to. Tests measure correctness and
intelligibility, not whether something sounds good.

## 10. Known risks

- Consonants are the hard part of formant speech, so phase 3 may need several rounds.
- The vendored DSP code gives every unseeded noise node the same sequence. Recipes must seed noise per layer
  and per hit, which may need a small, recorded change to that code.
- Loudness and masking thresholds are starting values, to be tuned against the owner's listening.
