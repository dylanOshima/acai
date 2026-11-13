# Music Theory Lab — Product & Implementation Brief

**Status:** Visual implementation brief (v0.2)  
**Purpose:** Import into an existing software project as context for a coding LLM.  
**Hardware:** Akai MPK Mini Plus MIDI controller.  
**Primary output:** Interactive, practical-first music theory lessons that build from sound physics to musical composition.

> **Instruction to implementation agent:** Treat this document as the product requirements and curriculum roadmap, **not** a request to implement all 22 units at once. Inspect the existing repository, identify its stack and conventions, propose a small integration plan, then implement an extensible vertical slice of Unit 1. Do not replace working architecture or introduce a new framework without a clear need. Surface unresolved hardware/browser/runtime constraints rather than inventing capabilities.

## 1. Product goal

Build an interactive learning environment in which the learner discovers music theory by **hearing, predicting, manipulating, visualizing, and playing** musical phenomena using an MPK Mini Plus and custom software. The core concept is progressive abstraction:

`Sound waves → Notes and rhythm → Scales and keys → Chords and harmony → Composition and transformations`

Teach physical and perceptual intuition before formal musical notation. Visualizations should respond directly to sound-engine parameters and MIDI input. Later units must retain the ability to inspect earlier abstractions (e.g., inspect a chord's keys, frequencies, spectrum, and waveforms).

### Guiding principles

- **Practical first:** Every concept has a hands-on experiment and musical application.
- **Discover, then name:** Begin with observation, prediction, and manipulation; introduce terminology and formulas afterward.
- **One coherent lab:** Reuse modules and primitives across units instead of creating isolated lesson apps.
- **Audio and visuals agree:** Plot actual or analytically equivalent synthesis data. Show when a waveform is illustrative, frozen, downsampled, or computed rather than directly recorded.
- **Hardware optional:** Mouse, touch, and keyboard equivalents allow lessons to work without the MIDI controller.
- **Accessible progression:** Advance based on demonstrated understanding, not arbitrary time spent; never prevent free exploration.
- **Accurate distinctions:** Frequency is not identical to perceived pitch; amplitude is not identical to loudness; low-pass cutoff, damping, and release are related but distinct mechanisms. Avoid implying that musical conventions follow inevitably from physics.

## 2. Learning loop (every lesson)

1. **Hear:** Provide an example or generate an initial sound.
2. **Predict:** Ask what the learner expects when a parameter or note changes.
3. **Modify:** Manipulate via MPK hardware or an on-screen control.
4. **Observe:** Synchronized time-domain, spectral, pitch, rhythm, and/or harmonic visuals.
5. **Apply:** Reproduce the effect, play a pattern, or create a short artifact.

Each lesson should define:

- Plain-language goal and prerequisites.
- 1–3 discoverable concepts and a short theory explanation revealed after exploration.
- Default audio patch, parameter limits, input mappings, and visualizations.
- Experiment steps with prediction prompts and immediate feedback.
- A short performative challenge and objective, observable acceptance criteria.
- Optional extension exercises, hints, and a saved experiment state.

Competence levels: **Explore** (manipulate and notice), **Understand** (predict/explain), **Apply** (use deliberately in music). Learners can revisit any previous lesson.

## 3. Curriculum roadmap

The curriculum has **5 stages / 22 units**. The list below is the product scope and intended sequence, not the initial implementation scope.

### Stage I — The Physics of Sound (Units 1–5)

| Unit | Core concepts | Hands-on evidence of learning |
|---|---|---|
| **1. Sound as a Wave** | Air-pressure vibration, oscillation, sine wave, period, phase, time-domain graph | Generate a sine wave; vary phase and waveform; distinguish one cycle and one period. |
| **2. Frequency & Pitch** | Hertz, fundamental frequency, pitch, frequency ratios, octaves | Change oscillator frequency, notice changing cycles per time window, discover frequency doubling as octave. |
| **3. Amplitude & Envelopes** | Amplitude, perceived loudness, velocity, attack/decay/sustain/release (ADSR) | Shape organ-like, plucked, and struck sounds; observe note-on and note-off behavior. |
| **4. Harmonics & Timbre** | Overtone/harmonic series, spectrum, Fourier intuition, sine/square/saw waves, noise | Add sine components; compare waveform and spectrum of timbres. |
| **5. Filters & Sound Shaping** | Low-/high-pass cutoff, resonance, damping, LFO modulation | Sweep filters and envelope/filter parameters; distinguish brightness, decay, and release. |

**Stage milestone:** Make three recognizably different synthetic instrument patches and explain their waveforms, envelopes, and spectra.

### Stage II — Notes, Intervals, Scales & Rhythm (Units 6–10)

| Unit | Core concepts | Hands-on evidence of learning |
|---|---|---|
| **6. Rhythm & Time** | Pulse, BPM, subdivisions, duration, meter, swing/syncopation | Tap pads to a click; record and view events on a timeline. |
| **7. Notes, Tuning & Octaves** | Note names, pitch class, MIDI number, tuning, 12-tone equal temperament | Explore notes as quantized frequency points; compare continuous pitch bends and keys. |
| **8. Musical Intervals** | Semitones, whole tones, thirds/fourths/fifths, beating, consonance | Play pairs; inspect frequency ratios and spectral interaction; identify interval size. |
| **9. Building Scales** | Chromatic, major, natural minor, pentatonic, interval patterns | Construct scales using step patterns; improvise within each. |
| **10. Tonal Centers & Scale Degrees** | Tonic, degree numbers, expectation, tension and resolution | Use the same notes with alternative tonal centers; finish short phrases. |

**Stage milestone:** Construct major, natural minor, and pentatonic scales from interval patterns and improvise a short melody.

### Stage III — Musical Relationships (Units 11–14)

| Unit | Core concepts | Hands-on evidence of learning |
|---|---|---|
| **11. Major, Minor & Modes** | Relative keys, harmonic/melodic minor, diatonic modes | Hear the same collection reorganized around new centers. |
| **12. Keys & Transposition** | Key signatures, sharps/flats, interval-preserving transposition | Transpose a melody to several keys. |
| **13. Circle of Fifths** | Ascending fifths, key adjacency, relative minors, key signatures | Build an interactive circle by playing successive fifths. |
| **14. Melody & Phrasing** | Motifs, contour, phrase, repetition, sequence, variation | Compose and vary a short motif. |

**Stage milestone:** Create a melody, transpose it into three keys, and make a modal or motivic variation.

### Stage IV — Harmony (Units 15–19)

| Unit | Core concepts | Hands-on evidence of learning |
|---|---|---|
| **15. Constructing Chords** | Triads, stacking thirds, major/minor/diminished/augmented | Build chords; alter a single note to transform chord quality. |
| **16. Seventh & Extended Chords** | Seventh qualities, ninths, suspensions, extensions | Add/remove tones and compare color/tension. |
| **17. Inversions & Voice Leading** | Voicing, inversions, common tones, smooth note movement | Revoice a progression to minimize movement. |
| **18. Functional Harmony** | Tonic, predominant, dominant, Roman numerals, cadences | Compare resolving and nonresolving progressions. |
| **19. Chord Progressions & Harmonic Rhythm** | Diatonic progression, chord timing, repetition, expectation | Write and vary a four-chord progression. |

**Stage milestone:** Compose a 16-bar melody-plus-accompaniment with intentional harmonic motion.

### Stage V — Composition & Transformation (Units 20–22)

| Unit | Core concepts | Hands-on evidence of learning |
|---|---|---|
| **20. Chromatic Harmony & Modulation** | Modal mixture, secondary dominants, borrowed chords, key change | Introduce chromatic chords to a known progression. |
| **21. Negative Harmony & Symmetry** | Pitch-class inversion, specified reflection axes, interval symmetry | Reflect notes/chords around a selected axis; compare and discuss musical function separately. |
| **22. Reharmonization & Composition** | Harmonizing melody, substitutions, arrangement, form | Produce an original piece with two harmonizations or transformed versions. |

**Stage milestone:** Finish an original piece and explain its harmony and deliberate transformations.

### Explicit theoretical guardrails

- An octave corresponds to a 2:1 frequency ratio; examples at 220, 440, 880 Hz. Pitch perception depends on more than a waveform's cycle count.
- In common 12-tone equal temperament, adjacent notes use the ratio `2^(1/12)`; explain that this is a tuning choice, not an acoustic requirement.
- Beats, consonance, and pleasantness are distinct concepts; physical roughness does not exhaust cultural/psychological explanations of harmony.
- **Damping** concerns decay of vibrational energy (possibly frequency-dependent), **filter cutoff** alters spectral transfer, **release** is the post-note-off behavior of an envelope. Teach these independently before demonstrating combined effects.
- **Negative harmony** is a family of pitch-class inversion/axis-reflection techniques, not a universal theory of tonal function. Require a clear axis convention in every experiment.

## 4. Reusable software modules

Build as composable views powered by shared sound state and musical event data.

| Module | What it displays/does | Introduced |
|---|---|---|
| **Oscilloscope** | Time-domain waveform with labeled amplitude/time, scalable time window, freeze | Unit 1 |
| **Frequency spectrum** | Frequency vs magnitude; identify partials; logarithmic option | Unit 4 (can preview earlier) |
| **Envelope & modulation graph** | Parameter vs time for ADSR, amplitude, filter cutoff, LFO | Unit 3 |
| **Interactive keyboard / pitch map** | MIDI notes, frequency, pressed keys, scale/chord highlights | Unit 2/7 |
| **Piano roll / rhythm timeline** | Note-on/off, durations, beat grid, recorded MIDI | Unit 6 |
| **Circle of fifths / harmony map** | Keys, note collections, chord relationships, transforms | Unit 13 onward |
| **Experiment controls** | Knobs, sliders, presets, reset, compare A/B, prompts | Unit 1 |
| **Practice/evaluation** | Prediction, reproduction, objective checks, hints, reflection | Unit 1 |
| **Experiment notebook** | Save synth patch, MIDI snippet, lesson ID, predictions, observations | Early, can follow MVP |

### Linked representations

A note-on event should update: synth/audio (if enabled) → pressed-key state → detected pitch/frequency display → waveform/spectrum (as appropriate) → exercise evaluation. With chords, show component notes and contextual musical labels simultaneously.

When using captured audio rather than analytically generated waves, account for audio latency and display smoothing. Avoid a visual that asserts a single stable waveform during attacks, filter sweeps, or polyphonic passages.

## 4A. Visual references and executable sample widgets

This package includes **six screenshot references** and a **runnable, self-contained HTML demo** with six sample widgets. Screenshots were captured from that demo, **not from the learner's existing application**. They illustrate layout, interaction patterns, and visualization requirements. Adapt the designs to the application's current stack and component system rather than copying in a separate product.

**Prototype:** [`prototype/music_lab_widgets.html`](prototype/music_lab_widgets.html) — open directly in a browser. It contains interactive sliders, selectors, graphs, a playable on-screen keyboard, and simple browser Web Audio sound demos. No external dependencies are required.

**Prototype limits:** MIDI-controller integration, live FFT, persisted learner state, exercise grading, and production-grade synthesis are **not implemented**. Waveforms and spectra are analytical visualizations, not captured audio. The sine-wave phase slider shifts the visual only. Implementers must not confuse reference behavior with completed application functionality.

### A. Unit 1 — Oscilloscope and oscillator controls

![Unit 1 waveform prototype showing oscillator controls](assets/unit01_waveform.png)

A fixed 10 ms waveform view, a period marker, three controls (frequency, amplitude, phase), frequency presets, audio enable/stop, and an experiment prompt. Learners predict whether changing a parameter affects cycle count or wave height.

**Widget contract:** `Oscilloscope({ samples?, frequencyHz, amplitude, phaseRad, windowMs, showPeriod })`. Use measured synth data or clearly labeled analytical equivalents. Audio scheduling must not depend on UI redraw. The phase slider in the sample is visual-only; production behavior must be explained or correctly synthesized.

### B. Units 3/5 — ADSR envelope and filter

![Units 3 and 5 ADSR and filter prototype](assets/unit03_adsr_filter.png)

The envelope plot distinguishes note-on and note-off periods. Controls adjust attack, decay, sustain, release, and low-pass cutoff. Presets help compare percussive and sustained timbres.

**Widget contracts:** `EnvelopeGraph({ attackS, decayS, sustain, releaseS, noteOffS })`; `FilterControl({ cutoffHz, resonance? })`. Handle release beginning at the actual envelope level, even if a key is released before the attack/decay completes. Teach filtering separately from temporal amplitude shaping.

### C. Unit 4 — Harmonic synthesis and spectrum

![Unit 4 harmonic waveform and spectrum prototype](assets/unit04_harmonics.png)

A waveform and an idealized harmonic magnitude display respond to partial count, rolloff, and fundamental-frequency controls. The plot is computed from component settings, not a live FFT.

**Widget contract:** `SpectrumView({ harmonicComponents?, fftBins?, frequencyScale, magnitudeScale })`. Explicitly differentiate ideal harmonic components from measured audio spectra, and do not imply that the strongest spectral peak always equals perceived pitch.

### D. Unit 9 — Scale explorer and keyboard

![Unit 9 keyboard and scale explorer prototype](assets/unit09_scales.png)

A two-octave clickable keyboard and interval-step contour update with chosen scale and tonic. The widget displays scale notes and the sequence of whole/half steps.

**Widget contract:** `ScaleKeyboard({ rootPitchClass, scaleId, activeMidiNotes, onNoteOn, onNoteOff })`. Key presses from MIDI hardware, mouse, touch, and keyboard must use the same note-event model. Note spellings need key-aware enharmonic logic in the real theory engine (the demo simplifies them).

### E. Unit 13 — Circle of fifths

![Unit 13 circle of fifths reference](assets/unit13_circle_of_fifths.png)

An interactive map of the 12 conventional major-key positions, with selected-key highlighting and clockwise perfect-fifth movement.

**Widget contract:** `CircleOfFifths({ selectedKey, mode, onSelectKey })`. Use deterministic `pitchClass + 7 (mod 12)` for clockwise movement. Keep display spelling and relationship model separate.

### F. Unit 21 — Negative harmony / pitch-class inversion

![Unit 21 negative harmony pitch reflection prototype](assets/unit21_negative_harmony.png)

A specific pitch-class reflection with the visible rule `n′ = (7 − n) mod 12`. Under this chosen axis convention, C–E–G becomes G–E♭–C (the C-minor pitch-class collection). Original and reflected notes are highlighted separately.

**Widget contract:** `PitchClassInversionView({ pitchClasses, axisSum, onChange })` using `((axisSum - n) % 12 + 12) % 12`. Explain the axis convention and avoid promising a fixed harmonic or emotional effect from a mathematical reflection.

### Shared UI expectations

- Each widget has labeled values and units, an interactive experiment, a clear prediction/observation prompt, reset, and a route to a musical application.
- A single normalized event/state layer should power MIDI, pointer input, audio, and visualizations. Avoid bidirectional feedback loops when synchronizing controls.
- Add accessible labels, focus/navigation, alternatives to drag-only controls, and paused/reduced-motion visualization modes.
- Graphs are UI-rate representations of audio-engine data or analytical models; real-time audio must run on the appropriate audio thread or scheduling system.
- Add snapshots and A/B comparison as reusable primitives. Do not use visual matching alone as proof of audio correctness.

### Integration order

1. Implement screenshot **A** as Unit 1 in the existing app and connect it to the app's actual audio engine.
2. Layer in a configurable MIDI adapter and screen-based fallback using the same parameters and events.
3. Extend synthesis through **B** and **C**; establish audio/visual parity.
4. Add symbolic note representation and **D**, then relationships and **E**, then transformations and **F**.

The screenshots are visual references; the HTML file is example behavior; the **product requirements, repository conventions, and automated tests** govern implementation.

## 5. MPK Mini Plus input strategy

Map the physical controls through a configurable MIDI abstraction instead of hard-coding a single device layout.

| Input | Default use |
|---|---|
| 37 velocity-sensitive keys | Notes, intervals, melodies and chords |
| Eight pads | Trigger percussion, switch A/B examples, select variations, rhythm exercises |
| Eight rotary controls | Context-dependent patch parameters and transformations |
| Pitch wheel | Continuous bend, pitch/frequency exploration, tuning |
| Modulation wheel | Optional LFO depth / vibrato / timbre modulation |
| Octave buttons | Register navigation |
| Transport/sequencer functions | Recording/loop control **only when corresponding messages are available**; provide UI fallback |

Requirements:

- Discover available MIDI inputs/outputs and let learners pick a controller.
- Support note on/off, velocity, CC, pitch bend, all-notes-off/panic, and reconnect/disconnect.
- Show what each physical control currently changes, including values and units.
- Provide on-screen input fallbacks and a MIDI event monitor for debugging.
- Verify actual CC/note mappings from live events and user-configurable settings. Do **not** assume an Akai preset maps controls identically on all devices/configurations.
- In early scale/chord-construction exercises, avoid automatic chord/scale assistance that obscures the student's input.

## 6. Suggested domain model (adapt to repository conventions)

The following is **conceptual**, not a mandate to use a particular language, database, or framework.

```ts
type CurriculumStage = { id: string; title: string; orderedUnitIds: string[] };
type Unit = { id: string; stageId: string; title: string; prerequisites: string[]; lessonIds: string[]; milestone: string };
type Lesson = {
  id: string;
  unitId: string;
  title: string;
  objective: string;
  concepts: string[];
  steps: LessonStep[];             // hear, predict, modify, observe, apply
  synthesisPreset?: string;
  midiMapPreset?: string;
  visualizations: string[];
  challenge: ChallengeDefinition;
};
type LessonStep = { kind: 'hear'|'predict'|'modify'|'observe'|'apply'; instruction: string; config?: unknown };
type ChallengeDefinition = { successCriteria: string[]; evaluableSignals?: string[] };
type MidiEvent = { type: 'noteOn'|'noteOff'|'cc'|'pitchBend'; channel: number; data: unknown; timestamp: number };
type ExperimentSnapshot = { lessonId: string; audioPatch: unknown; recordedMidi?: MidiEvent[]; notes?: string; createdAt: string };
```

Architectural concerns to separate:

1. **MIDI adapter:** Decodes device MIDI messages into normalized events, tracks active notes and disconnects.
2. **Sound engine:** Oscillators, gain/envelopes, filtering and polyphony, with explicit parameter API.
3. **Theory engine:** Frequency↔note conversions, interval math, scales, pitch classes, chords, keys, transformations; preferably deterministic and independently testable.
4. **Visualization layer:** Receives parameters/audio analysis and musical events without assuming a particular synth engine implementation.
5. **Curriculum engine:** Drives lesson sequence, reveals explanations, evaluates observable criteria, saves progression.
6. **Persistence:** Stores patches, MIDI snippets, lesson state and notebook entries via existing app storage conventions.

Consider timing/audio constraints for the existing platform. If web-based, investigate Web Audio and Web MIDI support, permissions, and fallbacks; if native, use the platform's supported audio/MIDI APIs. Do not couple audio scheduling to UI rendering frequency.

## 7. MVP: a complete Unit 1 vertical slice

**Implement this first** rather than scaffolding every future unit.

### User story

> As a new learner, I can generate a sine wave, see it oscillate, change its amplitude, phase and frequency, and explain how each parameter changes the waveform. I can do this on screen or using a connected MPK Mini Plus.

### MVP interface

- One lesson page: instruction panel, audio enable/mute, waveform plot, parameter controls, current numeric values, short reflection prompt.
- Sine-wave oscillator, safely bounded output level, configurable sample/time window, and a visible period marker.
- Slider/on-screen input for frequency (e.g. 110–880 Hz), amplitude (0–1), and phase (0–2π). Label every axis with units.
- MIDI note input mapped to oscillator frequency; optional assignable knobs for parameters.
- Default reset, simple A/B snapshots, and a stable no-controller experience.
- At least one challenge: identify which parameter changes wave height versus cycle count; demonstrate matching a target waveform using the controls.
- Clearly distinguish conceptual *phase* changes from audible changes: a constant phase shift in an isolated steady sine wave may not be perceptible without a reference signal or transient.

### MVP acceptance criteria

- Generating an oscillator produces sound only after explicit enablement or necessary user activation.
- Frequency changes alter the wave's number of cycles in a fixed time window; amplitude changes its vertical extent; phase translates cycle alignment without altering frequency.
- Waveform labels and numerical readouts remain accurate through the full configured range.
- MIDI note-on/off works when hardware is connected, and UI interaction works when absent.
- The sound does not remain stuck after note-off/disconnect; provide panic/stop behavior.
- Learner can complete a listen → predict → modify → observe → apply sequence and see completion state.
- Core note/frequency conversion and oscillation math have automated tests; the lesson has a manual smoke test for sound and MIDI.
- Scope stays within the existing architecture, with reusable components and no needless new infrastructure.

## 8. Incremental delivery plan

**Phase A — Inspect and plan.** Read repository architecture, UI conventions, runtime/platform constraints, current audio and MIDI capabilities, and persistence. Produce a short integration plan identifying reusable code and one vertical-slice boundary.

**Phase B — Unit 1 MVP.** Implement oscillator, oscilloscope, parameter controls, MIDI adapter/fallback, lesson runner, and one exercise. Add tests and a short hardware verification checklist.

**Phase C — Sound synthesis foundation.** Units 2–5: frequency/pitch mappings, envelopes, spectrum, waveform types, filter controls, modulation, patch saving.

**Phase D — Symbolic music foundation.** Units 6–14: timing/piano roll, notation models, intervals/scales, modes, keys, circle of fifths, motif operations.

**Phase E — Harmony and composition.** Units 15–22: chord detection/building, inversion/voice leading, functional harmony, modulation, pitch-class inversion and reharmonization, multitrack/song artifact.

At every phase, prefer one thoroughly playable lesson over several incomplete screens. Introduce broader data abstractions only when required by working units.

## 9. Definition of done for future units

A unit is ready when: (1) all its exercises are playable with both MIDI and UI fallbacks; (2) audio and visual outputs are consistent; (3) its main concepts can be deliberately demonstrated; (4) its challenge has repeatable, observable completion signals; (5) previous units continue to work; and (6) the concepts are explained accurately without overstating what visualizations prove.

## 10. Out of scope for the initial implementation

- Implementing all 22 units, full notation engraving, advanced DAW editing, cloud accounts, social features, automated grading of musical expressiveness, and production-quality presets for many instruments.
- Assuming a fixed MIDI mapping, a particular application framework, or a native/browser runtime before inspecting the project.
- Treating visual pitch/chord detectors as infallible, or claiming subjective musical outcomes can be scored by a universal algorithm.

## 11. Request to coding agent

1. Review this brief and inspect the existing codebase.
2. Report current audio/MIDI capabilities, constraints, and reusable components.
3. Propose the smallest architecture change needed for Unit 1.
4. Implement the Unit 1 vertical slice and its automated tests.
5. Provide setup instructions, how to use the MPK Mini Plus, manual smoke-test steps, and any unresolved platform limitations.
6. Keep the full curriculum data available as the roadmap while treating future units as planned, not implemented.


## 12. Visual package import instructions

Keep this file beside `assets/`, `prototype/`, and `README.md` so all image links resolve. The coding agent should inspect the image references and optionally open the runnable HTML before implementing Unit 1. This package demonstrates desired behavior and visuals, not a finished implementation.
