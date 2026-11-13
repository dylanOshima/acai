# Hardware checklist: AKAI MPK Mini Plus

This checklist is for a person testing Açaí with a physical AKAI MPK Mini Plus. No automated
agent has run these steps: no test has been done on real hardware or in a real browser. Treat
every step as unverified until a tester has run it and recorded the result.

Record each step as **Pass**, **Fail** (write what happened), or **Blocked** (write why).

## Before you start

- Use Google Chrome or Microsoft Edge. Web MIDI is not available in other browsers.
- Connect the MPK by USB. Start the app with `corepack pnpm dev` and open the printed URL.
- Use a set of headphones or speakers and turn the volume down before the first note.
- The MPK's active program, the control numbers it sends, and the transport buttons' messages
  are not known in advance. Do not write them into this document. The setup screen captures
  them, and they are stored in the browser's `localStorage`.
- **Known gap at the time of writing:** `src/main.ts` passes no action sinks to the app, and
  the screen has no save, load or export buttons. The save and load section and the export
  section can only be tested once those are wired. If that is still the case, mark them
  Blocked and do not mark them Pass.

## 1. Setup

1. Load the page. Confirm a "Click to start" overlay covers the grid.
2. Click once. Confirm the overlay goes away and the grid is visible.
3. Confirm the setup screen appears (first run, or after clearing `localStorage`).
4. Touch each control in the order the screen asks for: pads `a1`–`a8`, pads `b1`–`b8`,
   knobs 1–8, `rew`, `ff`, `stop`, `play`, `rec`. Confirm each one is recognised as it is touched.
5. For any transport button that sends nothing the app can see, use the setup screen's skip
   or bind option, then bind that function to another pad. Note which.
6. Play a key. Confirm sound comes out of the selected track's instrument.
7. Turn a knob. Confirm the setup screen reports whether it is absolute or relative. Note which.
8. Finish setup. Reload the page. Confirm the setup screen does not reappear.

## 2. Record with a leading pause

1. Select track 1 (pad `a1`). Confirm the grid shows track 1 as selected.
2. Select scene 1 (pad `b1`). Confirm the grid shows scene 1 as selected.
3. Press `rec` on the empty cell. Confirm the screen shows recording.
4. Wait about two seconds without playing anything.
5. Play a short phrase of four to six notes. Note how long you played.
6. Wait about one second, then press `rec` again. Confirm the clip starts playing.
7. Confirm the loop repeats after the same silence you recorded at the start. The first
   note should come back after the pause, not immediately at the loop start.
8. Confirm the clip plays the same notes at the same spacing as you played them.

## 3. Overdub

1. With the clip from section 2 playing, press `rec` on the clip's cell. Confirm overdub is on.
2. Play a second phrase in a different register. Confirm it is added over the first.
3. Press `rec` again to stop overdub. Confirm the original notes still play.
4. Confirm the clip length did not change.

## 4. Clear and undo

1. Hold `rec`, then press pad `a1`. Confirm the clip in scene 1 on track 1 is cleared.
2. Release `rec`. Confirm the cell is empty.
3. Press `undo` (see the Map mode section if `undo` is not bound to a control). Confirm the
   clip comes back. Note which control you used.
4. Press `undo` again. Confirm the overdub from section 3 is removed and the original clip
   remains.

## 5. Scene launch

1. Record a clip into track 1, scene 2, and another into track 2, scene 2.
2. Launch scene 1 (pad `b1`), then scene 2 (pad `b2`).
3. Confirm the free clips in scene 2 start immediately.
4. Launch a scene in which track 2 is empty. Confirm track 2 stops immediately.
5. Tap the selected track's pad a second time. Confirm its clip in the current scene stops,
   and tapping again restarts it.

## 6. Modes

Use `rew` and `ff` to move between modes, or bind them differently in Map mode.

1. **Clip mode.** Confirm the screen labels knobs 1–5 and 8 (volume, sync, quantize, length,
   transpose, tempo). Turn each one and confirm the selected clip changes.
2. **Mixer mode.** Confirm knobs 1–8 are labelled Track 1–8. Turn knob 1 and confirm only
   track 1's level changes.
3. **Instrument mode.** Confirm knob 1 chooses the instrument. Confirm knobs 2–8 show the
   instrument's parameters. Turn one and confirm the sound changes.
4. **FX mode.** Confirm knob 1 chooses the effect slot and knob 2 chooses the effect.
   Confirm knobs 3–8 show that effect's parameters. Turn one and confirm the sound changes.
5. **Map mode.** Confirm knob 1 scrolls a list of actions shown on screen. Confirm the list
   includes "Re-run setup" and "Reset to defaults".

Note that each mode's knob labels match what is on screen.

## 7. Learn

1. Enter Map mode. Turn knob 1 until the screen shows "Track 2" (or another action).
2. Touch pad `a5`. Confirm the screen reports that pad `a5` is now bound to that action.
3. Press `a5`. Confirm the action runs (here, track 2 is selected).
4. Turn knob 1 until the screen shows "Reset to defaults", then touch any control. Confirm
   pad `a5` selects track 5 again.
5. Bind a knob to "Clip volume" and confirm that knob now changes the clip volume in every mode.
6. Return to the defaults.

## 8. Sync and quantize

1. Record a clip that is not a whole number of bars long (for example, about 2.3 bars at
   120 BPM).
2. In Clip mode, set knob 2 (sync) to bars. Confirm the loop length rounds to whole bars
   and the clip starts on a bar line.
3. Set knob 2 back to off. Confirm the clip returns to its recorded length and timing.
4. Set knob 3 (quantize) to 1/16 on a synced clip. Confirm the notes snap to the grid when
   played. Confirm note lengths are unchanged.
5. Set knob 3 back to off. Confirm the notes return to their recorded timing.
6. Set knob 8 (tempo) and confirm the tempo changes. Use "Tempo from clip" if it is bound,
   and confirm the free clip's length becomes a whole number of bars.

## 9. Unplug and replug

1. With a clip playing, unplug the MPK's USB cable.
2. Confirm the screen shows a banner that the device is disconnected.
3. Confirm the clip keeps playing.
4. Replug the cable. Confirm the banner goes away without reloading the page.
5. Play a note and press a pad. Confirm both respond.

## 10. Save and load

Blocked until save and load are wired (see "Before you start").

1. Make a recognisable project: at least two tracks with clips in different scenes.
2. Trigger save (bind "Save project" in Map mode if no control does it). Confirm a
   `.acai.json` file is offered for download or saved.
3. Reload the page. Confirm autosave restores the project.
4. Trigger load and choose the saved `.acai.json` file. Confirm the project matches.
5. Open a file that is not a valid project, or a project with a newer version number.
   Confirm the app refuses it and keeps the current project.

## 11. MIDI export

Blocked until export is wired (see "Before you start").

1. Trigger export MIDI (bind "Export MIDI" in Map mode if no control does it) with the
   scene from section 5 selected.
2. Open the `.mid` file in a MIDI editor or player (for example, a DAW or an online viewer).
3. Confirm there is one track for each app track that has clips in that scene.
4. Confirm the notes match what you played, with synced and quantized views applied.
5. Confirm the tempo matches the project tempo.

## 12. WAV export

Blocked until export is wired (see "Before you start").

1. Trigger export WAV (bind "Export WAV" in Map mode if no control does it) with the
   scene from section 5 selected.
2. Open the file in an audio player.
3. Confirm it is stereo, 16-bit, 44.1 kHz (check with a file inspector).
4. Confirm its length matches the requested duration (the default is four loops of the
   longest clip).
5. Confirm the audio is not silent and the clips repeat as they did on screen.

## Results

| Section | Result | Notes |
|---|---|---|
| 1. Setup | | |
| 2. Record with leading pause | | |
| 3. Overdub | | |
| 4. Clear and undo | | |
| 5. Scene launch | | |
| 6. Modes | | |
| 7. Learn | | |
| 8. Sync and quantize | | |
| 9. Unplug and replug | | |
| 10. Save and load | | |
| 11. MIDI export | | |
| 12. WAV export | | |

Tester: ____________________  Date: ____________________  Browser and version: ____________________
