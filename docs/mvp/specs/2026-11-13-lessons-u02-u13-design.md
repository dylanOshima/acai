# Açaí — Lesson fixes, guardrails and Units 2–13

Status: approved by owner in chat on 2026-11-13. Extends `2026-11-13-groovebox-lab-design.md`
(the "base spec"); everything there still holds unless changed here. Curriculum source:
`docs/curriculum/music_theory_lab_implementation_brief.md` (the "brief"), §3 units 2–13.

## 1. Owner feedback this addresses

1. Lesson text is hard to read in the side panel → make it a card over the graph.
2. The MPK map should highlight what is relevant to the current step.
3. Bug: on U01 step 11/11 (free play, keys follow) playing keys did not change the wave.
4. Bug: after leaving the lesson the sound disappeared with no obvious way back.
5. U01 step 5/11 showed terms never taught (cents, MIDI number, note name).
6. "Make sure we don't make mistakes like this again" → automated guardrails.
7. Author lessons for Units 2–13.

## 2. Root causes (investigated before design)

| # | Root cause |
|---|---|
| 3 | Widgets bind to `track.A.param.freq` (the fixed-mode knob value). With `follow` = 1 the synth plays the key's frequency, but nothing in lab-state exposes it, so the bound prop never changes. |
| 4 | (a) Completing a lesson runs the same restore as exit, resetting `follow` to 0 and stopping the drone, so the key-follow just unlocked is lost. (b) Exit stops the drone silently. (c) With the MPK connected the on-screen view tabs are disabled (`top-bar.ts`), so if the MPK's Rew/FF are not mapped (transport never hardware-verified) LEARN is unreachable. |
| 5 | `readout` shows every field by default; nothing checks whether a term has been taught. |
| 2 | The map only highlights ids the lesson lists explicitly, with a thin outline. |

## 3. Fixes

### 3.1 Sounding frequency (bug 3)

New read-only lab-state paths:

- `track.<X>.sounding.hz`: if the track's instrument has `follow` = 0 (or no `follow` param),
  its `freq` param; otherwise `mtof` of the most recently pressed active note on that track
  (the selected track receives keys), or `null` if none is held.
- `track.<X>.sounding.note`: the MIDI note behind it, or `null`.
- `selected.sounding.hz` / `selected.sounding.note`: same for the selected track.

Widgets showing "what you hear" (oscilloscope, spectrum, readout) bind to `sounding.hz` in
lessons. A widget given `null` frequency draws a flat line labelled "play a key". U01 is updated.

### 3.2 Lesson lifecycle (bug 4)

- New optional lesson field `finish: { keep?: string[]; set?: { target: string; value: unknown }[] }`.
  On **completion**: restore the start snapshot, then re-apply the final values of the targets
  in `keep` and then `set`. Drones stop. U01 uses `finish.keep: ["track.A.param.follow"]` and
  `finish.set: [{ target: "track.A.param.follow", value: 1 }]`.
- On **exit** mid-lesson: restore as today, drones stop, and a one-line banner says
  "Lesson paused at step n · the tone stopped · resume from LEARN". `progress.started[lessonId]`
  keeps the step; LEARN shows "resume (n/m)" and starting resumes at that step.
- View tabs are **always clickable** (mouse is allowed in both input modes, base spec decision
  "MPK first, mouse allowed"). On-screen knobs/pads/steps remain SCREEN-only.

### 3.3 Lesson card (feedback 1)

- In a lesson, the lesson panel renders as a card **over the centre widget area** (top-right,
  max-width 420 px, panel background at 92 % opacity with a teal border and glow), body text
  14 px / line-height 1.5, title 15 px. The right side column is removed in lessons; widgets
  get the full centre width. A collapse button (and key `H`) shrinks the card to a pill showing
  the step title and n/m; click the pill to expand. Collapsed state is per lesson step.
- Widgets fill their container: oscilloscope, spectrum and envelope size their canvas with a
  `ResizeObserver` (device-pixel-ratio aware), minimum 240×120.
- The LEARN list (no lesson running) still uses the side column.

### 3.4 MPK map relevance highlighting (feedback 2)

The screen computes `autoHighlight` from the current step and merges it with `step.highlight`:

| Situation | Highlighted on the map |
|---|---|
| step has `knobAssign` for knob n | `knob.n` |
| a quiz is visible and unanswered | `pad.b1`… `pad.b<choices>` |
| `canAdvance` is true | `pad.b8` |
| step `check` contains `noteOn`, `notesPlayed`, `interval`, `pitchClasses`, or kind `play`, or `follow` = 1 is set by the step | `keys` (all keys) |
| step highlight `key.<midi>` | that key |
| step highlight `transport.<rew|ff|stop|play|rec>` | that button |

Highlights pulse (1.2 s ease, glow 0→strong) unless `prefers-reduced-motion`, which uses a
static strong glow. The on-screen knob/pad strip uses the same merged set.

## 4. Guardrails (feedback 5, 6)

### 4.1 Concept registry

`lessons/concepts.json`: `{ protocol: 1, concepts: [{ id, term, aliases?: string[], definition }] }`.
Lesson steps get optional `introduces: string[]` (concept ids). A concept is **known** at a step
if it is introduced at or before that step in this lesson, or in any lesson earlier in course
order, or is in `course.baselineConcepts`.

Widgets declare what their visible parts need, via an optional `concepts(props)` export on the
widget module returning concept ids (e.g. readout: field `cents` → `cent`, `midi` →
`midi-number`, `note` → `note-name`, `period` → `period`, `hz` → `hertz`; spectrum →
`harmonic`, `spectrum`; envelope → `envelope`; circle → `circle-of-fifths`; keyboard with
`labels: "degrees"` → `scale-degree`).

The validator (errors, not warnings):

- a step shows a widget whose `concepts(props)` include an unknown concept;
- a step's `title`, `body`, `quiz` or `hints` contains a concept's `term` or alias
  (case-insensitive, whole word, simple plural `s` allowed) before it is known — except in the
  step that introduces it;
- `introduces` names an id not in the registry; a concept introduced twice in the course.

`reveal` text may use the concepts the same step introduces.

### 4.2 Lesson walker (behavioural tests)

`tests/lesson-walk.test.ts` runs **every bundled lesson** through the real app (the
`tests/app.test.ts` rig: OfflineAudioContext + spy instruments, or the real `lab` where audio
matters) and for each step:

1. **Solves** the step: a solver per condition op produces inputs that satisfy it (knob value
   inside a range, note sequence, interval, quiz answer, steps toggled, elapsed/holdFor via
   frames). Steps without a check are advanced directly. The walk must complete the lesson.
2. **Responsiveness:** if the step assigns knob n, turning it must change at least one bound
   prop of a visible widget; if the step expects keys (as in §3.4), pressing a key must change
   at least one bound prop of a visible widget, or the keyboard widget's active notes.
3. **Lifecycle:** at every step, a separate run exits there and asserts no drone is held, every
   param is back to its start value, and a key press produces a note-on; after completion,
   `finish` targets have their declared values and a key press produces a note-on.

### 4.3 Browser e2e

`tests/e2e/lessons.e2e.mjs`, run with `corepack pnpm e2e` (builds, starts `vite preview` on a
free port, drives the cached headless Chromium through `playwright-core` found under
`~/.npm/_npx/*/node_modules/playwright-core` and `~/Library/Caches/ms-playwright/chromium_headless_shell-*`;
exits with a clear message if neither is found). For each lesson and step at 1440×900:

- no `pageerror`;
- `.lesson-card`, the centre widgets and `.mpk-map` are visible and inside the viewport, and the
  lesson card does not cover more than 45 % of the widget area;
- on steps with a drone or after pressing a key on key steps, `window.acai.level() > 0.001`;
- a screenshot `docs/mvp/e2e/<lessonId>/<nn>-<stepId>.png` (gitignored).

### 4.4 Authoring rules

`lessons/README.md`: hear → predict → modify → observe → apply; discover, then name; one action
per step; body ≤ 60 words; every term in the concept registry and introduced before use; every
widget showing "what you hear" binds to `sounding.*`; each lesson ends with a `play` step and a
`finish` block; accuracy guardrails from the brief §3.

## 5. Protocol additions

### 5.1 Conditions

| Op | Shape | True when |
|---|---|---|
| `notesPlayed` | `{ notes?: number[], pitchClasses?: number[], ordered?: boolean, count?: number }` | the note-on log since step entry contains the sequence (ordered) or set (unordered) — by MIDI note or pitch class; `count` = at least that many distinct |
| `interval` | `{ semitones: number, simultaneous?: boolean }` | two notes held together (or consecutive note-ons) `semitones` apart (absolute) |
| `pitchClasses` | `{ set: number[], exact?: boolean }` | the pitch classes played since entry ⊇ set (or = set when exact) |
| `rhythm` | `{ track, steps: number[], toleranceSteps?: number }` | alias of `stepsOn` that also accepts live-recorded hits within tolerance |

### 5.2 Modifiers

- `metronome`: `{ on: boolean, accent?: boolean }` → click on beats while transport plays
  (engine-side, sample-accurate, not a track).
- `transport`: `{ play: boolean }` → start/stop transport.
- `tempo`: `{ bpm: number }`.

### 5.3 Paths

`track.<X>.sounding.hz|note`, `selected.sounding.hz|note` (§3.1); `notes.recent` (last 16
note-ons, read-only); `metronome.on` (read-only).

## 6. Theory engine (pure, tested)

Extend `src/theory/theory.ts` (split into `src/theory/*.ts` if it passes ~300 lines):

- intervals: `intervalName(semitones)` up to 24 incl. quality (minor 3rd, perfect 5th, tritone),
  `ratio`, equal-tempered vs just ratio for teaching (2:1, 3:2, 5:4 …);
- pitch classes, `pc(midi)`, `transpose(notes, n)`;
- scales by step pattern: chromatic, major, natural/harmonic/melodic minor, major and minor
  pentatonic, the 7 diatonic modes; `scaleNotes(rootPc, scaleId)`, `scaleSteps(scaleId)` (W/H);
- key-aware spelling: `spell(midi, key)` choosing sharps/flats from the key signature;
  `keySignature(key)` (number of ♯/♭); relative major/minor;
- scale degrees `degreeOf(midi, key)`; circle of fifths `fifthsOrder()`, `neighbors(key)`
  using `(pc + 7) mod 12`.

## 7. New widgets

| Widget | Shows / does | Concepts |
|---|---|---|
| `keyboard` | 2-octave (configurable) keyboard; live active notes; highlights a note set (`highlightPcs`, `root`), labels `none`/`names`/`degrees`/`intervals`; interval arc between two held notes; clickable in SCREEN mode (emits notes through screen-input) | `note-name` when labels=names, `scale-degree` when degrees, `interval` when intervals |
| `steps-diagram` | W/H step pattern of a scale with the notes under it | `whole-step`, `half-step` |
| `timeline` | piano-roll/rhythm view of the selected track's pattern lane + live hits, beat grid, playhead | `beat`, `bar` (if bars shown) |
| `circle` | circle of fifths, 12 major keys (+ relative minors when `minors`), selected key, neighbours, key-signature counts (hidden when `signatures` is false, which also drops `key-signature`); clickable selects a key (dispatches setTarget on a bound key path) | `circle-of-fifths`, `key-signature` |
| `metronome` | beat lamp, BPM | `bpm` |

Each declares `concepts(props)` (§4.1) and follows the widget contract (base spec §6).

## 8. Lessons (one per unit)

Each lesson: 8–12 steps, the learning loop, uses only taught concepts, ends with a `play`
step and `finish`, unlocks the features it teaches so the groovebox grows:

| Unit | Lesson id | Core experiments (from the brief) | Unlocks (examples) |
|---|---|---|---|
| U02 | `u02-frequency-and-pitch` | sweep frequency, hear higher/lower; double → octave (220/440/880); keys = fixed frequencies | `param.lab.freq` range, `widget.readout` hz/note |
| U03 | `u03-amplitude-and-envelopes` | amplitude vs loudness; velocity; ADSR shapes: organ, pluck, strike; release from current level | `param.lab.attack/decay/sustain/release`, `widget.envelope` |
| U04 | `u04-harmonics-and-timbre` | add partials; sine/triangle/square/saw spectra; noise | `param.lab.wave/harmonics/rolloff`, `widget.spectrum` |
| U05 | `u05-filters-and-shaping` | LP/HP cutoff sweep, resonance, LFO on cutoff; cutoff ≠ release ≠ damping | `param.lab.cutoff/reso/ftype/lfo*`, `view.fx`, `effect.filter` |
| U06 | `u06-rhythm-and-time` | pulse, BPM, metronome; 16 steps = 4 beats; step-edit a kick on 1 and 3, snare on 2 and 4; hats on 8ths; live-record a pattern | `view.step`, `step.edit`, `rec.live`, `transport.tempo`, `pattern.bars`, `widget.timeline` |
| U07 | `u07-notes-tuning-octaves` | note names, pitch class, MIDI number, 12-TET `2^(1/12)` as a choice, cents vs pitch bend | `widget.keyboard`, readout note/midi/cents |
| U08 | `u08-intervals` | semitones, whole tones, 3rds/4ths/5ths, beating of near-unison, consonance vs pleasantness | `widget.keyboard` intervals |
| U09 | `u09-building-scales` | chromatic → major W-W-H-W-W-W-H, natural minor, pentatonic; improvise in each | `widget.steps-diagram` |
| U10 | `u10-tonal-centers` | tonic, degrees, tension/resolution; same notes, different centre; finish a phrase | keyboard degrees |
| U11 | `u11-major-minor-modes` | relative keys, harmonic/melodic minor, modes as recentring | — |
| U12 | `u12-keys-and-transposition` | key signatures, sharps/flats spelling, transpose a melody (step pattern copied up) | `track.transpose` if present, else via pattern |
| U13 | `u13-circle-of-fifths` | build the circle by playing successive fifths; neighbours share 6 notes; relative minors | `widget.circle` |

`course.json` lists these lessons; U14–U22 stay "coming soon".

## 9. Testing summary

Unit tests for theory, conditions, modifiers, paths, widgets, concept validator; the lesson
walker (§4.2) over all 13 lessons; `corepack pnpm e2e` (§4.3) passing; `typecheck`, `test`,
`build` green. Final manual review of every e2e screenshot by the agent before hand-off.
