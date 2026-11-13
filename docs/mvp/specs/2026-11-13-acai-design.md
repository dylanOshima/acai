# Açaí — Design Document

> [!tldr] TL;DR
> Açaí is a local web app (TypeScript, Web MIDI, Web Audio) that turns an AKAI MPK Mini Plus into a self-contained clip-grid looper with built-in instruments, driven entirely from the controller, extensible with instrument and effect plugins, and able to export MIDI and WAV.

Status: **approved in brainstorming 2026-11-13; awaiting written-spec review.**

## Problem

The M-VAVE FM-1 and its community firmware (https://thefirmwarehub.com/) show how much
instrument fits behind a small set of controls: SLOOP (live groovebox), ORBIT (four-track
groovebox with OP-1-style screens), Skiff and TRIBE (any engine on any track), X0X
(808/909 drums and 303 basses). The owner has an AKAI MPK Mini Plus and no software that
lets them build loops and songs from it without reaching for the computer.

## Goal

Plug in the MPK, run one command, open Chrome, and make music without touching the
keyboard or mouse again:

- Record loops into an 8 × 8 grid of tracks and scenes, replayed exactly as played.
- Optionally sync or quantize any clip later, reversibly.
- Switch modes and remap controls from the MPK itself.
- Add instruments and effects by dropping a module into `plugins/`.
- Export a scene as a MIDI file or a WAV file.

## Decisions

| Topic | Decision |
|---|---|
| Sound source | Built-in engines; the app renders its own audio |
| Form | Local web app: TypeScript + Vite, opened in Chrome (Web MIDI needs Chrome or Edge) |
| Loop model | Clip grid, 8 tracks × 8 scenes, one instrument per track, one clip per cell |
| Timing | Clips are stored as raw note events and replay as played. Fully free length by default |
| Sync | Per-clip, non-destructive: rounds length to whole bars at project tempo; optional note quantize |
| Control | Everything from the MPK: mode layers plus learn. Screen is display only |
| Plugins (MVP) | Instruments and effects |
| Audio architecture | Plain Web Audio with our own lookahead scheduler (approach A) |
| Out of MVP | Themes, control-mode plugins, song chaining, stems, MIDI out to external gear |

## Design

### Overview

Clips are note events, never audio. A lookahead scheduler plays them against the audio
clock through plugin instruments that build Web Audio nodes on a context handed to them.
Because plugins never touch a global context or clock, the same code renders into an
`OfflineAudioContext` for WAV export.

### Hardware and first-run setup

Assumed MPK Mini Plus surface: 37 keys, 8 pads with A/B banks (16 pad slots), 8 knobs,
pitch and mod wheels, transport buttons (Rew, FF, Stop, Play, Rec). What each control
sends depends on the device's active program and has **not** been verified against the
hardware. Therefore nothing is hardcoded:

- First run shows a setup screen that asks the user to touch each control once and stores
  the raw message (type, channel, number) under a logical name: `pad.a1`–`pad.a8`,
  `pad.b1`–`pad.b8`, `knob.1`–`knob.8`, `rew`, `ff`, `stop`, `play`, `rec`.
- Keys and wheels are whatever is left: note and pitch-bend/CC messages not claimed by a
  named control.
- The profile is saved in `localStorage` and can be re-run from Map mode.
- Knobs may be absolute or relative; setup detects which from the values received.
- If a transport button sends nothing reachable over Web MIDI, the user binds that
  function to another control in setup (for example a bank-B pad).

### Default control layout

| Control | Action |
|---|---|
| Keys, wheels | Play the selected track's instrument |
| `pad.a1–a8` | Tracks 1–8. Tap selects the track. Tap the selected track again to stop or restart its clip in the current scene |
| `pad.b1–b8` | Scenes 1–8. Tap launches the scene |
| `rec` | Empty cell: start recording; press again to close the loop and start playback. Cell with a clip: toggle overdub |
| Hold `rec` + track pad | Clear that track's clip in the current scene (one level of undo) |
| `play` / `stop` | Transport start / stop. Stop also silences all voices |
| `rew` / `ff` | Previous / next mode |

Modes set what the eight knobs do:

| Mode | Knobs |
|---|---|
| Clip | Selected clip: 1 volume, 2 sync (off / bars), 3 quantize (off, 1/8, 1/16, 1/32), 4 length (÷2, ×1, ×2), 5 transpose, 8 project tempo |
| Mixer | Volume of tracks 1–8 |
| Instrument | 1 chooses the track's instrument; 2–8 are the instrument's first seven declared parameters |
| FX | 1 chooses the effect slot (2 slots per track); 2 chooses the effect; 3–8 are its first six parameters |
| Map | 1 scrolls the list of bindable actions shown on screen; touching any named control binds it. Also offers "re-run setup" and "reset to defaults" |

The screen always shows the grid, clip states, the mode, and a label for each knob.

### Loop timing rules

- **Recording** starts the moment `rec` is pressed and ends when `rec` is pressed again.
  Clip length is exactly that elapsed time, so silence before the first note and after
  the last one is part of the loop. Nothing is trimmed.
  Events store time in seconds relative to clip start.
- **Free clips** (default) loop at exactly their recorded length, independently of each
  other and of the tempo.
- **Synced clips** round their length to the nearest whole bar (minimum one bar) at the
  project tempo, in 4/4. Notes are not stretched: they keep their recorded offsets, and
  notes beyond a shortened end are not played. Synced clips start on bar lines of the
  transport.
- **Length scale** (Clip-mode knob 4) is also a playback view: ÷2 loops the first half of
  the clip; ×2 adds a silent second half, giving room to overdub a longer phrase.
- **Quantize** is applied at playback as a view over the raw events: each note start moves
  to the nearest grid step; durations are preserved. It is only available on synced clips.
- Turning sync or quantize off restores the original playback, since raw events are never
  modified.
- **Scene launch:** free clips in the launched scene start immediately; synced clips start
  at the next bar. Clips from the previous scene on the same tracks stop at the moment
  their replacement starts; tracks with an empty cell in the new scene stop immediately.
- **Tempo** defaults to 120 BPM, set with Clip-mode knob 8. A Map-bindable action "tempo
  from clip" sets the tempo so the selected free clip is a whole number of bars (choosing
  the bar count that lands nearest 120 BPM).
- **Overdub** adds events to the clip at the current loop position without changing its
  length. Undo removes the last overdub pass.

### Architecture

One-directional flow: MPK → `midi-input` → `control-map` → actions → `session` →
`engine` and `ui`. Live notes also go directly from `midi-input` to `engine` so playing
never waits on a state update.

| Unit | Job | Depends on |
|---|---|---|
| `midi-input` | Web MIDI connection, hot-plug handling, setup capture, raw message → named control events | Browser |
| `control-map` | Modes, bindings, learn. Named control events → actions. Pure | — |
| `session` | Project state (tracks, scenes, clips, tempo, undo) and an action reducer. Pure | — |
| `recorder` | Captures timestamped notes into clips; overdub; computes sync/quantize playback views. Pure | — |
| `engine` | Lookahead scheduler on the audio clock; hosts plugins; per-track gain and FX chain; master output | Web Audio |
| `export` | MIDI file writer; offline WAV renderer reusing `engine` with an `OfflineAudioContext` | `engine`, `session` |
| `ui` | Renders session state. No input handling beyond the unlock-audio click and file save/load | `session` |

Chrome requires a user gesture before audio starts, so the app shows a single "click to
start" overlay on load. That and file dialogs are the only mouse interactions.

### Data model

```ts
type NoteEvent = { t: number; dur: number; note: number; vel: number }; // seconds from clip start
type Clip = {
  length: number;            // seconds, as recorded
  events: NoteEvent[];       // raw, never mutated by sync/quantize
  volume: number;
  sync: boolean;
  quantize: 0 | 8 | 16 | 32;
  lengthScale: 0.5 | 1 | 2;
  transpose: number;
};
type Track = {
  instrument: { id: string; params: Record<string, number> };
  effects: ({ id: string; params: Record<string, number> } | null)[]; // 2 slots
  volume: number;
  clips: (Clip | null)[];    // index = scene, length 8
};
type Project = { version: 1; tempo: number; tracks: Track[] }; // 8 tracks
```

### Plugin API

A plugin is an ES module in `plugins/<name>/index.ts`, discovered at build time with
Vite's `import.meta.glob`. Adding a plugin means adding a folder and reloading.

```ts
type Param = { id: string; label: string; min: number; max: number; default: number };

type InstrumentPlugin = {
  kind: 'instrument'; id: string; name: string; params: Param[];
  create(ctx: BaseAudioContext): {
    output: AudioNode;
    noteOn(note: number, vel: number, time: number): void;
    noteOff(note: number, time: number): void;
    setParam(id: string, value: number, time: number): void;
    allNotesOff(): void;
    dispose(): void;
  };
};

type EffectPlugin = {
  kind: 'effect'; id: string; name: string; params: Param[];
  create(ctx: BaseAudioContext): {
    input: AudioNode; output: AudioNode;
    setParam(id: string, value: number, time: number): void;
    dispose(): void;
  };
};
```

Rules: plugins receive the context and must not create or reference any other; all timing
uses the `time` argument; `create` is synchronous. A plugin that needs assets exports an
optional `load(ctx)` returning a promise, which is awaited before `create`. A plugin may register its own
AudioWorklet in `load`. A plugin that throws in `load` or `create` is skipped and listed
on screen.

Built-ins, written against the same API:

| Plugin | Kind | Inspiration |
|---|---|---|
| `fm4` | 4-operator FM synth | SLOOP Floyd FM, DX-style firmware |
| `acid` | Saw/square bass with resonant filter and slide | X0X |
| `drums808` | Synthesised kick, snare, hats, clap, toms mapped across keys | X0X, Hortator |
| `sampler` | Plays WAV files from `plugins/sampler/samples/` mapped across keys | zp12 |
| `delay`, `reverb`, `filter` | Effects | — |

### Saving and export

- **Project:** autosaved to `localStorage` on every change (debounced); explicit save and
  load as a `.acai.json` file.
- **MIDI export:** one Standard MIDI File (format 1) for the current scene, one track per
  app track, at the project tempo, with sync/quantize views applied. Free clips are
  written as played against that tempo.
- **WAV export:** the current scene rendered offline to 16-bit stereo 44.1 kHz for a
  chosen number of seconds (default: four loops of the longest clip), each clip looping
  for the duration.
- Export is triggered by Map-bindable actions and by buttons on screen.

### Errors

- MPK unplugged: input pauses, a banner shows, playback continues; reconnect is automatic.
- No Web MIDI (wrong browser) or permission denied: a full-screen message explains.
- Plugin load failure: skipped and listed; tracks referencing it fall back to `fm4` with
  a warning, without rewriting the saved project.
- Stuck notes: `stop` calls `allNotesOff` on every instrument.
- Corrupt or newer-version project file: refused with a message; current project kept.

## Implementation phases

| Phase | Description | Deliverable |
|---|---|---|
| 1 | Scaffold, `session`, `recorder`, `control-map` with unit tests | Pure core passing tests |
| 2 | `engine` scheduler, plugin host, `fm4` and `drums808` | Clips play in the browser from a fixture project |
| 3 | `midi-input`, setup screen, default layout, `ui` grid | Record and loop from the MPK |
| 4 | Modes, Map-mode learn, sync and quantize, remaining built-ins and effects | Full control from the MPK |
| 5 | Save/load, MIDI and WAV export | Exportable music |

## Alternatives considered

| Alternative | Why not |
|---|---|
| Tone.js foundation | Global transport complicates offline export and tests; plugin authors tied to Tone's API |
| Single AudioWorklet/WASM engine | Much slower to build; plugins become DSP code. Still possible per plugin |
| MIDI-only looper driving a DAW | Not self-contained; export depends on another tool |
| Audio looper | Baked audio cannot be quantized, re-voiced or exported as MIDI |
| Native Swift or Tauri app | Slower start, harder plugin story. A wrapper can come later |
| Extending rondocode | Different product: code-first live coding versus controller-first looping |

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| MPK transport buttons not visible to Web MIDI in the default program | Med | Setup captures whatever arrives; any function can be bound to a pad instead |
| Web Audio latency makes live playing feel late | Med | `latencyHint: 'interactive'`; live notes bypass the scheduler; measure in phase 3 |
| Free clips of different lengths sound chaotic in scenes | Med | Sync per clip, "tempo from clip", both reversible |
| 16 pad slots and 8 knobs are too few for all functions | Med | Modes plus Map mode; add a shift layer only if testing shows the need |
| Main-thread scheduler jitter under UI load | Low | Lookahead scheduling on the audio clock; UI renders from state at animation-frame rate |

## Test plan

- Unit tests written first (Vitest) for `session`, `recorder` and `control-map`: reducer
  actions, undo, record/overdub capture, sync rounding, quantize views, mode switching,
  learn.
- Scheduler tested against a fake clock: events for free and synced clips land at the
  expected times across loop boundaries and scene launches.
- Plugin contract test run against every built-in: creates on an `OfflineAudioContext`,
  plays a note, output is non-silent, `dispose` leaves no nodes connected.
- Export tests: MIDI file round-trips through a parser; offline WAV of a known clip has
  the expected length and non-silent content.
- `midi-input` tested with synthetic MIDI messages for setup capture and decoding.
- Manual hardware checklist (requires the physical MPK): setup, record, overdub, clear,
  scene launch, each mode, learn, unplug and replug, export.

## Related

- Prior art: rondocode MIDI controller support (MPK Mini Plus over Web MIDI, never
  hardware-tested)
- Inspiration: https://thefirmwarehub.com/
