# Music Theory Lab — Visual Implementation Brief

A project-importable specification for a practical-first music theory learning app, built around an MPK Mini Plus MIDI controller.

## Contents

- `music_theory_lab_implementation_brief.md` — Product goals, full 22-unit curriculum, architecture, proposed lesson schema, prototype design, widget requirements, acceptance tests, and implementation sequence.
- `assets/*.png` — Six screenshots captured from the included runnable reference prototype. **These are design mockups, not screenshots of an existing product.**
- `prototype/music_lab_widgets.html` — Dependency-free reference prototype containing six interactive UI examples, with basic browser Web Audio sound demos where supported. It is illustrative rather than a production app.

## How to use

1. Unzip the archive into your repository, ideally in a `docs/music-theory-lab/` folder.
2. Give your coding agent the Markdown brief and tell it to inspect the repository before coding.
3. Keep relative paths intact so the Markdown images render correctly.
4. Open `prototype/music_lab_widgets.html` in a browser to try the examples. Click **Enable sound** or **Play envelope** to enable the audio demonstrations. You can use the interface without MIDI hardware.
5. Implement the **Unit 1 vertical slice** first, reusing the current app's framework and architecture; do not import the prototype as the production solution wholesale.

## Prototype limitations

- The prototype intentionally does **not** connect to MIDI hardware, evaluate exercise mastery, record performances, or save progress.
- Its plots are calculated from parameters (not measured from an audio input or an FFT analyzer).
- Absolute sine-wave phase is shown in the waveform plot but not applied to the simple playback oscillator.
- Keyboard note spellings are simplified using a chromatic pitch-class list; a production theory engine must handle enharmonic spelling by musical key and context.
- The ADSR and additive examples demonstrate principles; they are not production-grade synthesizers.

## Visual assets

| File | Reference purpose |
|---|---|
| `assets/unit01_waveform.png` | Oscilloscope, phase/frequency/amplitude controls, experiment prompt |
| `assets/unit03_adsr_filter.png` | ADSR envelope and low-pass filter cutoff controls |
| `assets/unit04_harmonics.png` | Waveform plus idealized harmonic spectrum |
| `assets/unit09_scales.png` | Interval-step diagram, interactive keyboard, scale-degree notes |
| `assets/unit13_circle_of_fifths.png` | Selectable circle-of-fifths key map |
| `assets/unit21_negative_harmony.png` | Pitch-class inversion/negative-harmony example |
