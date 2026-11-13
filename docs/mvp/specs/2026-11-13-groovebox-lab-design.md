# Açaí Groovebox Lab — Design

Status: approved for implementation by owner on 2026-11-13 (sections 1–3 reviewed in
brainstorming; sections 4–5 written to the agreed decisions; owner asked to implement
directly on `main`, no worktree, overriding the v1 test build).

Supersedes `2026-11-13-acai-design.md` (the free-clip looper). Curriculum source:
`docs/curriculum/music_theory_lab_implementation_brief.md` (the "brief").

## 1. Goal

Turn Açaí into a pattern-based groovebox for the AKAI MPK Mini Plus, in the spirit of
OberVave / VIBE GROOVE (tracks with swappable sounds, patterns, a screen that labels every
control) but cleaner, with **no fixed pattern length**, and with a **lesson layer**: a JSON
lesson protocol that can lock and unlock groovebox features, place widgets, highlight
controls, apply modifiers, run quizzes and checks, and give free-play time. Features unlock
as concepts are learned, so the box grows with the learner.

This build ships: the groovebox, the lesson protocol and runtime, the widget registry, the
Stage I widgets, the `lab` synth with its full Stage I parameter set, and **one complete
lesson (Unit 1, Sound as a Wave)** as the end-to-end proof. The other 21 units are future
lesson JSON + widgets written against this protocol.

### Decisions (from brainstorming)

| Topic | Decision |
|---|---|
| Beat limit | Patterns are any whole number of bars; all tracks share the pattern length |
| Note entry | Both live record (quantized to steps, pattern grows while recording) and step edit |
| Custom UI | Fixed catalog of built-in widgets, each a self-registering folder `widgets/<type>/` |
| Interaction | MPK first; lesson UI also clickable |
| Gating | Free play shows unlocked features; an always-available **Explore all** reveals the rest, marked "not learned yet". Lessons can restrict further while running |
| No MPK | If the MPK is connected it drives everything; otherwise on-screen fallback controls go live. Same event path |
| Look | "Phosphor Terminal": black glass, teal phosphor glow, scanlines, monospace, outlined controls |
| Workspace | Overwrite v1 on `main`; v1 project files are refused, not migrated |

## 2. Groovebox model

- **8 tracks (A–H).** Each: instrument plugin (swappable any time, params kept per track),
  2 effect slots, volume, mute, solo.
- **8 pattern slots.** A pattern has `bars` (integer ≥ 1, no upper bound beyond memory)
  and one lane of step events per track. Grid: 4/4, 16 steps per bar (16th notes).
- **Step event:** `{ step, note, vel, len }`; `step` is absolute within the pattern,
  `len` in steps (≥ 1). Several events may share a step (chords).
- **Pattern switch** is queued and happens at the end of the current bar.
- **Live record:** Rec arms recording into the selected track of the playing pattern.
  Notes snap to the nearest step (and their length to the nearest whole step, min 1) and are
  added (overdub). If the pattern was empty when recording started, the pattern grows one bar
  each time the playhead reaches its end while recording; on Rec-off its length is the bars
  reached. A non-empty pattern keeps its length and wraps.
- **Step edit:** STEP view shows one bar (16 steps) of the selected track; pads toggle
  steps (a new step uses the last played note, default 60, vel 100, len 1); hold a step
  pad + press keys to set that step's notes (several keys = chord).
- **Clear:** hold Rec + track pad clears that track's lane in the current pattern (one undo).
- Dropped: free clips, sync/quantize views, scene grid. Out: song/chain mode, swing,
  per-track lengths, triplets.

## 3. Controls, views and screen

Rew / FF cycle views (locked views are skipped).

| View | Pads bank A | Pads bank B | Knobs |
|---|---|---|---|
| TRACK | Select track A–H; tap selected again = mute | Queue pattern 1–8 | K1–K8 track volumes |
| STEP | Steps 1–8 of current bar | Steps 9–16 | K1 bar page · K2 pattern bars · K3 held-step vel · K4 held-step len · K8 tempo |
| SOUND | Select track | Queue pattern | K1 instrument · K2–K8 instrument params (first 7 unlocked) |
| FX | Select track | Queue pattern | K1 slot · K2 effect · K3–K8 effect params |
| LEARN | Select track | B1–B4 quiz answers · B7 back · B8 next/start | K1 scroll lesson list |
| MAP | existing learn/remap, re-run setup, reset | | |

- Keys and wheels always play the selected track. Play / Stop transport (Stop silences
  all). Rec as §2.
- **While a lesson is running**, regardless of view: B1–B4 answer the visible quiz,
  B7 = back, B8 = next. A lesson can reassign knobs with a `knobAssign` modifier.
- **Gating:** a locked knob shows `· · ·` and does nothing; locked pads/views are skipped.
  The SOUND view lists only unlocked params of the instrument, in declared order.
- **Screen:** top bar (pattern, bar n/m, ♩ tempo, view tabs, input source: MPK / SCREEN,
  Explore-all toggle); left track list with mini previews; centre widget area (outside a
  lesson: whichever of oscilloscope, spectrum, envelope, readout are in capabilities; if
  none, a "Start Unit 1 in LEARN" prompt; lessons place widgets here); right lesson panel (hidden with no
  lesson, widget area widens); bottom: selected track's current bar, knob strip labelled for
  the current view, pad strip labelled for the current view.
- **On-screen fallback** (only when no MPK input is connected): knob strip responds to
  drag, wheel and arrow keys when focused; pad strip and step row respond to clicks; the
  computer keyboard plays notes (Z-row white / S-row black keys, one octave + `,`/`.` for
  octave down/up), `1–8` = pads bank A, `Q–I` = bank B, Space = play/stop, `O` = rec,
  `[` / `]` = rew / ff. Lesson panel, file buttons and Explore-all are always clickable.

## 4. Architecture

One direction: **input → actions → state → audio and screen**. Widgets read `lab-state`
and dispatch actions; they never write to each other.

```
MPK ─► midi-input ─┐
                   ├─► input-router ─► control-map ─► actions ─► session ─┐
screen-input ──────┘                                                       ▼
                                          lesson ◄──────────────── lab-state ───► ui + widgets
                                             └─► features (capabilities) ┘   ▲
                                                                  engine ────┘ (analysis taps)
```

| Unit | Status | Job | Depends on |
|---|---|---|---|
| `midi-input` | kept | Web MIDI, setup, profile → `ControlEvent` + note/wheel events | browser |
| `screen-input` | new | On-screen controls + computer keyboard → the same events | DOM |
| `input-router` | new | Active source = MPK when a MIDI input is connected, else screen; switches on hot-plug | — |
| `control-map` | reworked | Views, bindings, learn; drops events for features not in capabilities. Pure | `features` |
| `session` | rewritten | Project v2 reducer: tracks, patterns, tempo, undo. Pure | — |
| `sequencer` | replaces `recorder` | Step math: quantize, record capture, growth, step toggles, events-for-window. Pure | — |
| `engine` | extended | Scheduler plays pattern steps; plugin host; per-track and master `AnalyserNode` taps | Web Audio |
| `theory` | new | `mtof`, `ftom`, note names, cents, ratio→interval name, period. Grows per unit. Pure | — |
| `features` | new | Feature registry + `capabilities(progress, exploreAll, lessonScope)`. Pure | — |
| `lab-state` | new | Single live state: session snapshot, active notes, transport position, recent events, analysis reader; `get(path)`, `subscribe` | session, engine |
| `lesson` | new | Lesson validator, condition evaluator, runtime reducer. Pure | features, theory |
| `widgets` | new | Registry discovered from `widgets/*/index.ts`; mounts instances from layout specs | lab-state |
| `progress` | new | Unlocks, completed lessons, step bookmarks, snapshots, notebook → localStorage | — |
| `ui` | reworked | Phosphor theme, layout, panels, render loop | all above |
| `export` | kept | MIDI file (one pattern) and offline WAV (N loops of one pattern) | engine, session |
| `plugins/lab` | new | Teaching synth (below) | plugin API |

Existing plugins (`fm4`, `acid`, `drums808`, `sampler`, `delay`, `reverb`, `filter`) and
the plugin API are unchanged.

### Data model (v2)

```ts
type StepEvent = { step: number; note: number; vel: number; len: number };
type Pattern = { bars: number; lanes: StepEvent[][] };             // lanes[trackIndex]
type Track = { instrument: PluginSlot; effects: (PluginSlot|null)[]; volume: number; mute: boolean; solo: boolean };
type Project = { version: 2; tempo: number; tracks: Track[]; patterns: Pattern[]; current: number };
```

### Target paths (shared by widgets, modifiers and conditions)

`track.<A–H>.param.<id>`, `track.<A–H>.volume|mute|instrument`, `selected.param.<id>`,
`selected.track`, `transport.tempo|playing|bar|step`, `pattern.bars`,
`pattern.lane.<A–H>` (read-only), `notes.active` (read-only, MIDI numbers),
`lesson.answer.<stepId>` (read-only). Unknown paths are a validation error.

### The `lab` synth (Stage I parameter set)

8-voice polyphonic teaching synth (one voice in `follow` = fixed mode). Every param is a feature `param.lab.<id>`.

| Param | Range | Notes |
|---|---|---|
| `wave` | 0 sine · 1 triangle · 2 square · 3 saw · 4 noise | |
| `follow` | 0 fixed · 1 keys | fixed: one tone at `freq` while any key or the lesson "drone" is on |
| `freq` | 20–2000 Hz (exp) | used when `follow` = 0 |
| `amp` | 0–1 | output capped at −6 dBFS |
| `phase` | 0–2π | real phase via `PeriodicWave` coefficients; inaudible alone (lessons say so) |
| `harmonics` | 1–32 | additive partials when `wave` = sine; amplitude 1/nᵏ |
| `rolloff` | 0.5–3 (k) | |
| `attack` `decay` `sustain` `release` | s / 0–1 | release starts from the current level |
| `cutoff` `reso` `ftype` | 20–20000 Hz · 0–20 · 0 LP / 1 HP | |
| `lfoRate` `lfoDepth` `lfoTarget` | 0.1–20 Hz · 0–1 · 0 amp / 1 cutoff / 2 pitch | |

It exposes an analytic description (`describe(params)` → partial list and envelope) so
widgets can draw **computed** views that match the audio. A lesson `drone` modifier holds a
fixed-frequency tone without a key (so Unit 1 works with no keyboard input at all).

## 5. Feature registry and gating

- Feature ids: `view.<track|step|sound|fx|learn|map>`, `track.select|mute|volume|solo`,
  `pattern.select|bars`, `step.edit|vel|len`, `rec.live`, `transport.tempo`,
  `instrument.<pluginId>`, `effect.<pluginId>`, `param.<pluginId>.<paramId>` (generated
  from plugin `params`), `widget.<type>` (generated from the widget registry), `ui.explore-all`.
- `capabilities = (baseline ∪ unlocked) ∩ lessonScope` when a lesson runs, else
  `baseline ∪ unlocked`, or **all** when Explore-all is on. When Explore-all reveals a
  feature that is not learned, its UI shows a dim "not learned yet" marker.
- `baseline` is defined by the course file (§6). Gating is enforced in `control-map`
  (MPK and screen input) and in `ui` (hidden/dimmed), so hidden means unreachable.

## 6. Lesson protocol (JSON, `protocol: 1`)

Lessons are data. Files: `lessons/course.json` (stages, units, ordering, baseline) and
`lessons/<lessonId>.json`, discovered with `import.meta.glob`. A validator runs at load;
an invalid lesson is listed in a LEARN-view error panel with its errors and is not
startable. All bundled lessons are validated in tests.

### course.json

```json
{
  "protocol": 1,
  "baseline": ["view.track", "view.learn", "view.map", "track.select", "instrument.lab"],
  "stages": [{ "id": "I", "title": "The Physics of Sound",
    "units": [{ "id": "u01", "title": "Sound as a Wave", "lessons": ["u01-sound-as-a-wave"],
                "milestone": "…" }] }]
}
```

Units listed with `"lessons": []` appear as "coming soon".

### Lesson

```jsonc
{
  "protocol": 1,
  "id": "u01-sound-as-a-wave",
  "unit": "u01",
  "title": "Sound as a Wave",
  "objective": "Generate a sine wave and explain what frequency, amplitude and phase change.",
  "concepts": ["oscillation", "period", "phase"],
  "prerequisites": [],                       // lesson ids
  "competence": "explore",                   // explore | understand | apply
  "setup": {                                  // applied on start; restored on exit
    "selectTrack": "A",
    "instrument": { "track": "A", "id": "lab", "params": { "wave": 0, "follow": 0, "freq": 220, "amp": 0.5 } },
    "transport": "stopped"
  },
  "scope": ["view.track", "view.sound", "widget.oscilloscope"],   // lessonScope (optional; default = baseline ∪ unlocked ∪ step grants)
  "unlocks": ["param.lab.freq", "param.lab.amp", "param.lab.phase", "view.sound", "widget.oscilloscope"],
  "steps": [ /* Step */ ]
}
```

### Step

```jsonc
{
  "id": "freq",
  "kind": "modify",              // hear | predict | modify | observe | apply | explain | play
  "title": "Turn the frequency",
  "body": "Turn **K2 FREQ**. Watch the number of cycles in the window.",   // light markdown: **bold**, `code`, line breaks
  "widgets": [                   // replaces the widget area for this step (omit = keep previous)
    { "id": "scope", "type": "oscilloscope",
      "props": { "windowMs": 10, "showPeriod": true, "mode": "computed" },
      "bind": { "frequencyHz": "track.A.param.freq", "amplitude": "track.A.param.amp", "phaseRad": "track.A.param.phase" } }
  ],
  "grant": ["param.lab.freq"],   // added to lessonScope from this step on
  "highlight": ["knob.2", "param.lab.freq", "widget:scope"],
  "modifiers": [
    { "type": "knobAssign", "knob": 2, "target": "track.A.param.freq" },
    { "type": "limit", "target": "track.A.param.freq", "min": 110, "max": 880 },
    { "type": "set", "target": "track.A.param.freq", "value": 220 },
    { "type": "drone", "track": "A", "on": true }
  ],
  "quiz": {                      // optional; answered by click or pads B1–B4
    "question": "If you raise FREQ, what happens to the wave?",
    "choices": ["It gets taller", "More cycles fit in the window", "It slides sideways"],
    "answer": 1,                 // omit for a pure prediction (no right answer; recorded)
    "feedback": { "correct": "…", "incorrect": "…" }
  },
  "check": { "op": "changedBy", "target": "track.A.param.freq", "ratio": 1.5 },
  "hints": [{ "afterS": 20, "text": "K2 is the second knob from the left." }],
  "reveal": "Frequency is cycles per second (Hz). …",   // shown after check passes
  "advance": "manual",           // manual (B8 / Next) | auto (on check pass)
  "timerS": 120                  // play steps: optional suggested duration, never blocking
}
```

Modifiers are applied on step enter and undone on step exit / lesson exit (the lesson
restores the snapshot taken at start). Types in protocol 1:

| Modifier | Effect |
|---|---|
| `set` | Set a target value |
| `limit` | Clamp a numeric target to `[min, max]` (knob range rescales to it) |
| `knobAssign` | Bind knob n to a target for this step, overriding the view |
| `drone` | Hold a fixed tone on a track without a key |
| `preset` | Apply a full instrument patch to a track |
| `snapshot` | Store current params as slot `A`/`B`; `compare` toggles between them |
| `ghost` | Show a target overlay on a widget (`widget`, `props`) — used for "match this wave" |
| `view` | Switch to a view |

### Conditions (`check`)

Pure, evaluated each animation frame against `lab-state` plus the step's event log
(events since step entry). A missing `check` means the step passes immediately (or on the
quiz answer if a quiz is present).

| Op | Shape | True when |
|---|---|---|
| `between` | `{target, min, max}` | value in range |
| `equals` | `{target, value, tolerance?}` | |
| `changed` | `{target}` | value differs from its value at step entry |
| `changedBy` | `{target, ratio? , delta?}` | moved by at least ratio× or delta |
| `noteOn` | `{note?, count?}` | that many note-ons (optionally that note) since entry |
| `quiz` | `{result: "answered" \| "correct"}` | |
| `stepsOn` | `{track, steps, exact?}` | pattern lane has those steps on |
| `elapsed` | `{s}` | time in step |
| `holdFor` | `{s, cond}` | `cond` continuously true for s seconds |
| `all` / `any` / `not` | `{conds}` / `{cond}` | boolean combinators |

### Runtime

`lesson` reducer state: `{ lessonId, stepIndex, stepEnteredAt, passed, quizAnswer,
hintsShown, log }`. Actions: `start`, `next`, `back`, `answer`, `tick(now, lab)`,
`exit`. `next` is allowed when the step has passed, or always on `play`/`explain`/
`observe`/`hear` steps without a check. Finishing the last step marks the lesson complete
and adds its `unlocks` to progress. Learners can revisit any started or completed lesson;
lessons whose prerequisites are incomplete show as locked but can be opened under
Explore-all. Predictions and quiz answers are saved to the notebook.

### Widget API

```ts
type WidgetModule = {
  type: string; name: string;
  props: Record<string, { kind: 'number'|'string'|'boolean'|'enum'; default?: unknown; values?: string[]; bindable?: boolean }>;
  mount(el: HTMLElement, ctx: WidgetContext): { update(props: Record<string, unknown>): void; frame?(now: number): void; destroy(): void };
};
type WidgetContext = {
  props: Record<string, unknown>;          // static props merged with resolved binds
  lab: { get(path: string): unknown; subscribe(fn: () => void): () => void;
         analysis: { timeDomain(track?: string): Float32Array; spectrum(track?: string): Float32Array; sampleRate: number } };
  dispatch(action: Action): void;
  theme: ThemeTokens;
};
```

Adding a widget = adding `widgets/<type>/index.ts`; removing = deleting the folder (lessons
using it then fail validation with a clear message). The validator checks widget types,
props (kinds, enum values), and bind targets. Each widget declares feature `widget.<type>`.

**Widgets in this build:**

| Widget | Shows / does | Brief contract |
|---|---|---|
| `oscilloscope` | Time-domain; `mode` measured (analyser, zero-crossing trigger) or computed (from lab params); `windowMs`, `showPeriod`, freeze, ghost overlay; axes labelled ms / amplitude | A |
| `spectrum` | Measured FFT or computed partials; linear/log frequency; labelled Hz / dB | C |
| `envelope` | ADSR (+ filter/LFO trace) over time from bound params; live note-on/off marker; release from current level | B |
| `controls` | Experiment sliders bound to targets, presets, reset, A/B compare | "Experiment controls" |
| `readout` | Live numbers: Hz, note name, cents, MIDI number, period ms | — |
| `quiz` | Renders the step quiz (also used inline in the lesson panel) | "Practice/evaluation" |

Every plot shows a `MEASURED` or `COMPUTED` tag, and honours reduced motion (no glow
flicker, frozen scanlines) and a pause/freeze control.

## 7. Unit 1 lesson (`u01-sound-as-a-wave`)

Steps (brief §7 acceptance): hear a 220 Hz sine drone on the scope → observe one cycle and
the period marker → predict (FREQ: taller / more cycles / sideways) → modify K2 FREQ
(check `changedBy` ratio 1.5) → reveal Hz and period → predict + modify K3 AMP → modify K4
PHASE with a ghost reference (reveal: phase is alignment, not audible on its own) → graded
quiz (which knob changes height vs cycle count) → apply: match a ghost target (440 Hz, amp
0.5, phase π/2) within tolerance, `holdFor` 1 s → play: free play with keys (`follow` = 1
unlocked at the end). Completing unlocks `view.sound`, `param.lab.freq|amp|phase|follow`,
`widget.oscilloscope`, `widget.readout`.

## 8. Errors

As v1 (MPK unplug banner + automatic switch to screen input; no Web MIDI → screen input,
with a banner rather than a blocking message; plugin load failure skipped and listed;
Stop = all notes off; corrupt/v1/newer project refused). Added: invalid lessons listed and
not startable; a widget that throws in `mount`/`frame` is replaced by an error tile and
the rest of the layout keeps running; a lesson with a missing widget fails validation.

## 9. Saving and export

Project autosaves to localStorage (`acai.project.v2`); save/load `.acai.json`. Progress
in `acai.progress`. MIDI export: current pattern, one track per lane, at tempo. WAV: the
current pattern rendered offline for 4 loops (or chosen seconds).

## 10. Test plan

- Vitest, tests first, for all pure units: `session` (v2 reducer, undo, pattern queue),
  `sequencer` (quantize, growth, wrap, toggles, chords), `control-map` (views, gating,
  lesson pad overrides, knobAssign), `features` (capability algebra), `theory`,
  `lesson` (validator incl. unknown widget/feature/target, every condition op, runtime
  transitions, modifier apply/undo, unlock on completion), `input-router`, `screen-input`
  (keyboard mapping), `progress`.
- Scheduler against a fake clock: steps land on time across bar boundaries, pattern switch
  at bar end, growth while recording.
- Plugin contract test for `lab` (non-silent, dispose clean) plus analytic parity: computed
  partials of `describe()` match an FFT of an offline render within tolerance; phase via
  PeriodicWave measurably shifts the waveform.
- Widget contract tests (jsdom): each widget mounts with a fake `lab`, updates, frames,
  destroys without leaking subscriptions; error tile on throw.
- Lesson integration test: walk `u01-sound-as-a-wave` end to end with synthetic events and
  assert completion + unlocks. All bundled lessons pass validation.
- Remove tests for deleted v1 units (recorder, view, clip/scene behaviour).
- Manual: updated `docs/hardware-checklist.md` (MPK views, step edit, live record growth,
  lesson on hardware) and a no-MPK smoke test in Chrome.

## 11. Risks

| Risk | Mitigation |
|---|---|
| Transport buttons not reachable over Web MIDI | Already handled by setup; views also reachable from screen tabs and Map bindings |
| Measured scope looks unstable during attacks/sweeps | Zero-crossing trigger, freeze, and `computed` mode with clear tags |
| Glow/scanline effects cost frame time | Single canvas per widget, CSS overlay for scanlines, reduced-motion path |
| Lesson JSON grows inconsistent across 22 units | Validator + "all bundled lessons validate" test; protocol version field |
