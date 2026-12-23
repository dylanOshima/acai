# Writing lessons

This is the guide for authors of lesson files in this folder. A lesson is a JSON file
(`protocol: 1`) that the app reads at startup. The code that checks it is in `src/lesson/`;
the design it follows is `docs/mvp/specs/2026-11-13-lessons-u02-u13-design.md`. When this guide
and the validator disagree, the validator wins, and the guide should be fixed.

The rules below are what makes a lesson teach well. Read them before writing a step.

## Rules

Write for a beginner who has never heard the word.

- **Plain language.** Short sentences. Say what the learner will do and see, then what it means.
- **Discover, then name.** Let the learner hear, predict, turn a knob and watch first. Give the
  term in a later step, after they have seen the thing. The `reveal` text is the usual place for
  the name.
- **One action per step.** A step asks for one thing: turn one knob, answer one question, play one
  pattern. If a step says "turn K2 and then K3", split it.
- **No term before it is introduced.** Each concept in `lessons/concepts.json` is introduced once,
  with `introduces` on the step that first names it. Until then, its words are not used in `title`,
  `body`, `quiz`, `hints` or `reveal`. The validator checks this (see [Concepts](#concepts)).
- **Body length.** Keep a step body to 60 words or fewer.
- **Only taught things.** Widgets, knobs and feature ids are unlocked by `grant` and `unlocks`
  as they are taught. Do not point a learner at something they have not been given yet.
- **No impossible tasks: show the number you ask for.** If a `check` asks for a value in a range
  (`between`, or a numeric `equals`), the learner must be able to read that value. It counts as shown
  when the step `knobAssign`s it (the card shows a live chip such as `K6 DECAY 0.05 s`), when an
  on-screen widget `displays` it (envelope stages, readout, controls sliders), or for tempo. Ranges
  at an end of the step's `limit` ("turn it fully left") are exempt. The validator checks this.
  Otherwise the only number in view, such as the envelope's total time, gets read as the answer.
- **Accurate distinctions.** Frequency is not the same as perceived pitch. Amplitude is not the
  same as loudness. Cutoff, damping and release are related but separate, so teach them apart.
  Follow the guardrails in §3 of `docs/curriculum/music_theory_lab_implementation_brief.md`.
- **Shape of a lesson.** Hear, predict, modify, observe, apply (see the brief §2). Each lesson is
  8 to 12 steps, ends with a `play` step, and has a `finish` block.
- **Check it on screen.** After a lesson runs, open every e2e screenshot for it and look at it:
  is the card readable, is the widget visible, is the highlight on the right control, does the
  text match the picture. The validator cannot see any of this.

## Step anatomy

A lesson has these top-level fields. `protocol`, `id`, `unit`, `title`, `objective`, `concepts`,
`prerequisites`, `competence`, `unlocks` and `steps` are required. `setup`, `scope` and `finish`
are optional.

| Field | Meaning |
|---|---|
| `protocol` | Must be `1`. |
| `id` | Lesson id, the file name without `.json` by convention (e.g. `u02-frequency-and-pitch`). |
| `unit`, `title`, `objective` | Unit id, title shown in LEARN, and a one-line goal. |
| `concepts` | Concept ids the lesson is about (documentation for authors and the index). |
| `prerequisites` | Lesson ids in the course that must come first. |
| `competence` | `explore`, `understand` or `apply`. |
| `setup` | Starting state: `selectTrack`, `instrument` (`{ track, id, params }`), `transport` (`stopped` or `playing`). |
| `scope` | Feature ids the lesson may use. Default is baseline plus unlocked plus step grants. |
| `unlocks` | Feature ids unlocked when the lesson is completed. |
| `finish` | Completion block; see [Lifecycle](#lifecycle). |
| `steps` | At least one step, in order. |

Each step:

| Field | Meaning |
|---|---|
| `id` | Unique within the lesson. Used by `lesson.answer.<stepId>` and step highlights. |
| `kind` | `hear`, `predict`, `modify`, `observe`, `apply`, `explain` or `play`. |
| `title`, `body` | Shown in the lesson card. `body` may use `**bold**`. |
| `introduces` | Concept ids this step names for the first time (optional). |
| `widgets` | Widgets on screen in this step: `{ id, type, props?, bind? }`. Omit to keep the previous step's widgets. `bind` maps a widget prop to a target path. |
| `grant` | Feature ids unlocked from this step on. |
| `highlight` | Things to highlight on the MPK map (see below). |
| `modifiers` | Actions run on entering the step (see [Modifiers](#modifiers)). |
| `quiz` | `{ question, choices (1–4), answer?, feedback? }`. `answer` is the index of the right choice; omit it for a pure prediction. `feedback` is `{ correct?, incorrect? }`. |
| `check` | A [condition](#conditions) that must be true before the learner can advance. Omit it for a step that is advanced directly. |
| `hints` | `[{ afterS, text }]`, shown after that many seconds without progress. |
| `reveal` | Text shown after the step succeeds, usually the name of what was just seen. |
| `advance` | `manual` (the learner presses Next) or `auto` (advance when `check` passes). |
| `timerS` | Optional time limit in seconds. |

`highlight` entries are validated as follows:

- `widget:<id>`: a widget with that id must be on screen in this step.
- `knob.1` to `knob.8`.
- `pad.A1` to `pad.B8`. Quiz choices use `pad.B1` to `pad.B4`.
- `keys`: all keys on the MPK map.
- `key.0` to `key.127`: one key by MIDI number.
- `transport.rew`, `transport.ff`, `transport.stop`, `transport.play` or `transport.rec`.
- Otherwise, a feature id from the registry.

### Worked example

This is an illustrative U02 fragment, not a bundled lesson. It shows the two steps a learner
would meet in order: the first names the terms, the second uses them.

```json
{
  "id": "hear-tone",
  "kind": "hear",
  "title": "Hear a tone",
  "body": "Listen to this tone. How many times the air pushes back and forth each second is its **frequency**, measured in **hertz (Hz)**.",
  "introduces": ["frequency", "hertz"],
  "widgets": [
    { "id": "scope", "type": "oscilloscope", "props": { "mode": "computed", "windowMs": 10 },
      "bind": { "frequencyHz": "track.A.param.freq" } }
  ],
  "highlight": ["widget:scope"],
  "modifiers": [
    { "type": "set", "target": "track.A.param.freq", "value": 220 },
    { "type": "drone", "track": "A", "on": true }
  ]
},
{
  "id": "turn-freq",
  "kind": "modify",
  "title": "Turn the tone",
  "body": "Turn **K2**. Listen as the tone gets higher or lower.",
  "grant": ["param.lab.freq"],
  "highlight": ["knob.2"],
  "modifiers": [
    { "type": "knobAssign", "knob": 2, "target": "track.A.param.freq" },
    { "type": "limit", "target": "track.A.param.freq", "min": 110, "max": 880 },
    { "type": "set", "target": "track.A.param.freq", "value": 220 },
    { "type": "drone", "track": "A", "on": true }
  ],
  "check": { "op": "changedBy", "target": "track.A.param.freq", "ratio": 1.5 },
  "hints": [{ "afterS": 20, "text": "K2 is the second knob from the left." }],
  "reveal": "Higher frequency means more pushes per second, and the tone sounds higher."
}
```

What to notice:

- `frequency` and `hertz` are introduced in the first step, so they may appear in the second.
- The second step uses only plain words for the idea ("higher", "lower") until it has taught more.
- `knobAssign` lets K2 control `track.A.param.freq`; `limit` keeps it in a range the learner can
  hear; `set` resets the start value so every attempt begins the same.
- `changedBy` with `ratio` passes once the frequency has moved by 1.5 times (or to 1/1.5 of) its
  value at step entry.

## Conditions

A `check` is an object with `op` and the fields below. Compound ops (`all`, `any`, `not`,
`holdFor`) hold other conditions. Targets are path strings; see [Paths](#paths).

| Op | Shape | True when |
|---|---|---|
| `between` | `{ target, min, max }` | the target's number is within `min`–`max`. |
| `equals` | `{ target, value, tolerance? }` | the target equals `value`, or is within `tolerance` if both are numbers. |
| `changed` | `{ target }` | the target differs from its value at step entry. |
| `changedBy` | `{ target, ratio?, delta? }` | the target moved by at least `delta`, or its ratio to the entry value is at least `ratio` (or at most 1/ratio). One of `ratio` or `delta` is required. |
| `noteOn` | `{ note?, count? }` | at least `count` (default 1) note-ons since step entry, optionally of one MIDI `note`. |
| `quiz` | `{ result: "answered" \| "correct" }` | the step's quiz has been answered, or answered correctly. |
| `stepsOn` | `{ track, steps, exact? }` | the track's pattern has every listed step index on; with `exact`, no others. |
| `elapsed` | `{ s }` | at least `s` seconds since step entry. |
| `notesPlayed` | `{ notes?, pitchClasses?, ordered?, count? }` | since step entry the notes played contain `notes` (by MIDI number) or `pitchClasses` (by pitch class, when `notes` is absent); `ordered` requires them in order; `count` requires that many distinct notes. At least one of `notes`, `pitchClasses` or `count` is required. |
| `interval` | `{ semitones, simultaneous? }` | two notes `semitones` apart (absolute) are held together (`simultaneous`) or are consecutive note-ons. |
| `pitchClasses` | `{ set, exact? }` | since step entry the pitch classes played contain `set`; with `exact`, they equal `set`. |
| `rhythm` | `{ track, steps, toleranceSteps? }` | the track's pattern has each listed step on, within `toleranceSteps`. |
| `holdFor` | `{ s, cond }` | `cond` has been true continuously for `s` seconds. |
| `all` | `{ conds }` | every condition in `conds` is true. |
| `any` | `{ conds }` | at least one condition in `conds` is true. |
| `not` | `{ cond }` | `cond` is false. |

Use `holdFor` for "hold it there": the step in the bundled lesson U01 requires frequency, amplitude
and phase to stay within tolerance for one second before it passes.

## Modifiers

`modifiers` run when the step is entered. Each has a `type`.

| Type | Shape | Effect |
|---|---|---|
| `set` | `{ target, value }` | sets a writable target to `value`. |
| `limit` | `{ target, min, max }` | clamps a writable target to `min`–`max` while the step is shown. `min` must not be greater than `max`. |
| `knobAssign` | `{ knob, target }` | connects knob `knob` (1–8) to a writable target. |
| `drone` | `{ track, on }` | starts (`on: true`) or stops a sustained tone on a track. |
| `preset` | `{ track, id?, params }` | sets numeric `params` on a track's instrument; `id` (a known instrument) also sets `track.<X>.instrument`, which switches the instrument (see [Paths](#paths)). |
| `snapshot` | `{ slot, compare? }` | records the current sound in slot `A` or `B`. `compare` is passed to the screen. |
| `ghost` | `{ widget, props }` | draws a dim reference copy of a widget that is on screen in this step, with the given props. |
| `view` | `{ view }` | switches to a view by its bare name, e.g. `sound` or `step` (`view.<name>` must be a known feature). |
| `metronome` | `{ on, accent? }` | turns the click on or off while the transport plays. `accent` (default true) makes the first beat louder. |
| `transport` | `{ play }` | starts (`true`) or stops (`false`) the transport. It is a plain `set` of `transport.playing`, so it persists into later steps until the lesson restores its start snapshot. |
| `tempo` | `{ bpm }` | sets the tempo; `bpm` must be between 40 and 240. Also a plain `set`, so it persists the same way. |

Targets in `set`, `limit`, `knobAssign`, `preset` and `finish` must be writable paths (see
[Paths](#paths)). A `ghost` must name a widget on screen in the same step.

## Paths

Paths are dotted strings. The track letter is `A` to `H`, and `<id>` is a parameter name such as
`freq`, `amp`, `phase`, `follow`, `wave`.

Writable targets (the validator accepts these in `set`, `limit`, `knobAssign` and `finish`):

- `track.<X>.param.<id>`: a parameter on track X's instrument.
- `track.<X>.volume`, `track.<X>.mute`, `track.<X>.instrument`.
- `selected.param.<id>`: the same, for the selected track.
- `selected.track`.
- `transport.tempo`, `transport.playing`.
- `pattern.bars`.
- `lesson.var.<name>`: a lesson-local value (number or text), such as the key a circle widget has selected. It can be read back by the same path.

Writing `track.<X>.instrument` (an instrument id such as `fm4`) switches the instrument on that track and
resets its params to the new instrument's defaults, so set the instrument before any `track.<X>.param.<id>`
values. `transport.bar` and `transport.step` are live playhead positions and are read-only.

Read-only targets (usable in `equals`, `between`, `changed`, `changedBy`, `highlight` and widget `bind`):

- `track.<X>.sounding.hz` and `track.<X>.sounding.note`, and `selected.sounding.hz` and
  `selected.sounding.note`. These are what the track is actually sounding. If the instrument has
  `follow` set to a non-zero value, they follow the most recently pressed key on that track and are
  `null` when no key is held. Otherwise they report the `freq` parameter (note is rounded to the
  nearest MIDI number). Bind "what you hear" widgets to these, not to `param.freq`.
- `pattern.lane.<X>`: the step pattern of track X.
- `notes.active`: MIDI numbers of keys currently held.
- `notes.recent`: the last 16 note-on MIDI numbers, oldest first.
- `transport.bar` and `transport.step`: the playhead position.
- `metronome.on`: `1` when the metronome is on, otherwise `0`.
- `lesson.answer.<stepId>`: the answer index picked on that step's quiz.

## Concepts

Concepts are the terms the course teaches: "frequency", "period", "octave", "midi-number" and so on.
The registry is `lessons/concepts.json`:

```json
{ "id": "octave", "term": "octave", "aliases": [], "definition": "The distance between two pitches whose frequencies are in a 2:1 ratio." }
```

- `id` is kebab-case and unique. `term` is the word as the learner sees it. `aliases` are other
  spellings or forms that count as the same term. No two concepts may share a term or alias.
- `definition` is plain text, one or two sentences. It is for authors and any future glossary.

How the validator uses them:

- **Matching.** A term matches case-insensitively as a whole word, with an optional plural `s`
  (so "cycle" matches "cycles"). A space and a hyphen in a term are interchangeable, so
  "low-pass" matches "low pass".
- **Known.** A concept is known at a step if it is in `course.baselineConcepts`, if an earlier
  lesson in course order introduced it, or if this lesson introduced it at or before this step.
- **Introduce once.** `introduces` names a registered id, and each concept is introduced once in the
  course. Introducing a concept that is already known is an error.
- **Errors.** A step's `title`, `body`, `quiz` (question, choices and feedback), `hints` text and
  `reveal` may not use a term of a concept that is not known yet. A step may use the concepts it
  introduces itself. A widget that shows a concept (its `concepts(props)` export, see below) must
  not be placed before that concept is known.

Practical consequences:

- Common words are concept terms too. "scale", "beat", "bar", "pulse", "phase", "pitch", "filter",
  "release", "attack", "decay" and "sustain" all match. Introduce them before you use them, or
  choose other words in the body.
- `reveal` may use the concepts the same step introduces, so the name can go there after the
  learner has seen the thing.

Widgets name their concepts with an optional `concepts(props)` export that returns concept ids
for the parts they show. For example, a readout that shows cents needs `cent`, and one that shows a
MIDI number needs `midi-number`. The mapping for each widget is in §4.1 of the lessons design spec.
Those exports are not all written yet; until a widget has one, the validator does not check its
concepts.

## Lifecycle

- **Start.** The start snapshot is taken: the values of every target the lesson touches. Steps run
  their `modifiers` as the learner reaches them.
- **Finish.** On completion, the start snapshot is restored, then the `finish.keep` targets are set
  to their final values, then each `finish.set` target is set to its `value` (later sets win).
  Drones stop. Use `finish` to keep what was unlocked: U01 keeps `track.A.param.follow` and sets it
  to `1`, so key-follow survives completion.
- **Exit mid-lesson.** The start snapshot is restored and drones stop. The step is kept, so LEARN
  shows the lesson as resumable at that step.
- Each `finish` target must be a writable path. `keep` targets are read at completion, so they
  need no value.

## Testing a lesson

Run the checks in this order.

1. **Validation.** `corepack pnpm test` runs `tests/lesson-library.test.ts` and
   `tests/lesson-validate.test.ts`, which validate every bundled lesson. An error prints as the JSON
   path of the bad value, e.g. `$.steps[2].check.op: unknown condition op ...`. Fix the lesson; do
   not loosen the validator.
2. **Walker.** `tests/lesson-walk.test.ts` (task T079, not written yet) runs every bundled lesson
   through the app and solves each step: it sets knobs, presses keys and answers quizzes to meet
   the `check`. Then it checks responsiveness and the lifecycle (drones stop, values return to the
   start, `finish` targets hold). When it exists, run it with
   `corepack pnpm test -- lesson-walk`.
3. **Browser.** `corepack pnpm e2e -- --lesson <id>` (task T080, not written yet) builds the app,
   serves it, and drives the steps of one lesson at 1440×900 in headless Chromium. It fails on page
   errors, on the card or widgets being off screen, and on silence where a drone or key is expected.
   It writes one screenshot per step to `docs/mvp/e2e/<lessonId>/<nn>-<stepId>.png`. The folder is
   gitignored, so look at the files on disk.
4. **Look.** Open every screenshot for the lesson, in order. Check that the card is readable, the
   widgets fill their area, the highlight is on the control named in the step, and the picture shows
   what the text says.

Run `corepack pnpm typecheck` and `corepack pnpm test` before you commit. Both must be green.
