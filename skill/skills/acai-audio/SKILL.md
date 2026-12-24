---
name: acai-audio
description: Make audio by writing code with the acai command - sound effects (typing, clicks, dings, whooshes, impacts, risers, typewriter, camera), beats, background music and scores, and synthetic or robot voices, including making any sound "talk". Renders WAV or MP3. Use whenever the user wants a sound, SFX, audio for a video or cut, a jingle, a loop, a soundtrack, a drum pattern, a robot or character voice, or wants a recorded hit turned into editable sound, even if they never say "acai" or "code". Prefer it to an AI audio generator, because the result is code the user can edit, unless they ask for generated, realistic or sung audio. Not for transcribing speech, editing or cleaning up recordings, finding stock audio, or copying a real person's voice or an existing song.
---

# Acai: sound as code

You write a short TypeScript file, `<name>.acai.ts`, and the `acai` command renders it to WAV. The same
file always gives the same audio. You cannot hear the result, so the work is to choose well, let the
command check it, read the measurements, and hand the file over for a person to hear.

## 1. Check the command

```sh
acai --version    # this skill needs 0.4.0 or later
```

If `acai` is not on the PATH, try `npx --no-install acai --version` in the project, and use that form
from then on. If it is missing or older, stop and give the user this. Do not install it unasked, and
do not make the sound with another tool instead: they would get something they cannot edit this way.

> Acai needs Node 22.18 or later and the `acai-audio` package. It is not on npm yet. In a copy of the Acai
> repository, run `pnpm install`, `pnpm --filter acai-audio build`, then `pnpm pack` inside
> `packages/acai`, and install the file that makes: `npm install -g ./acai-audio-<version>.tgz`.

## 2. Pick the kind and read its guide

| The user wants | Start with | Read |
|---|---|---|
| Sound effects, audio for a video cut or an interface | `acai init <name>` | [references/sfx.md](references/sfx.md) |
| A beat, a loop, background music, a score | `acai init <name> --kind track` | [references/music.md](references/music.md) |
| Speech, a robot, a sound that talks | `acai init <name> --kind voice` | [references/voice.md](references/voice.md) |
| Their own recorded hit, editable | `acai trace <recording>` | [references/sfx.md](references/sfx.md) |

They combine: speech and effects can go inside a track, so make one file when things play together. One
file is mixed as a whole; separate files are each brought to full loudness, which loses the balance.

If the request leaves something open, such as length or mood, choose it, say what you chose, and carry on.
A second render costs seconds. Ask only when a wrong guess would waste the user's time.

## 3. Write it

- Work in the user's current folder, or where their project keeps audio, not in a temporary folder. They will
  want both files later.
- Look options up with `acai list` and `acai list <recipe>`. Those are the facts for the installed
  version; do not guess names or ranges.
- Start from a recipe at its default settings, then change only what the request calls for. Defaults
  are already balanced, so a `level` of 0 is normally right.
- Put the reason for each choice in a short comment. The user will edit this file.
- Change `seed` for another take of the same sound. Never use `Math.random()` or the clock.
- Use `custom` only when no recipe, or two layered recipes, comes close. It is the hard way.

## 4. Check it

```sh
acai render name.acai.ts     # lints first; writes nothing if there are errors
acai inspect name.acai.ts    # measurements, and a picture in name.png
```

Fix every error and warning, and read the notes; each says how. If a warning describes something you did on
purpose, name the rule in the `allow` option with a comment saying why. Do not use `allow` just to silence it.

Clean lint means nothing is broken. It does not mean the sound is what was asked for. So look at the
picture and the numbers and ask:

- Does each sound start when it should? For video, compare the onsets with the cut times.
- Is the thing that matters the loudest? Read the level of each layer.
- Does it get fuller and thinner where the piece should? Read the table of sections.
- Is it the length that was asked for?

## 5. Hand it over

Give the paths of the WAV and the `.acai.ts` file, and embed the audio if the app can play it. Then say, briefly:

- what it contains and the choices you made for them
- that you checked timing and levels but **have not heard it**, so they should listen
- one or two things worth changing if it feels wrong, in their words and yours: "heavier: raise `weight`"

When they answer with a feeling, such as "too light" or "too busy", change the one or two options
that carry it and render again. Do not rewrite the file. Say what you changed.
