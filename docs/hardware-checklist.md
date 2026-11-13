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
- The screen has four buttons: Export MIDI, Export WAV, Save project and Load project. Save,
  Export MIDI, Export WAV and Load project can also be bound to a pad or button in Map mode.
  Files go to the browser's download folder.

## 1. Setup

1. Load the page. Confirm a "Click to start" overlay covers the grid.
2. Click once. Confirm the overlay goes away and the grid is visible.
3. Confirm the setup screen appears (first run, or after clearing `localStorage`).
4. Confirm the setup screen says "AKAI MPK Mini Plus detected" and asks for a **Quick check:
   pads**. If it doesn't, write down the MIDI input name shown by Chrome; the name match in
   `src/midi-input/factory.ts` may need changing.
5. With Pad Bank A selected, hit pad 1. Record which of these you see:
   - "Factory layout found: all 16 pads are set": the factory guess was right for pads.
   - "isn't on the factory layout": the screen then asks for each pad by name. Confirm the
     prompts are clear, including the Bank B switch before Pad 1 (Bank B).
6. Turn knob 1. Record the same outcome for knobs.
7. Press each transport button when asked. For any button that sends nothing the app can see,
   click Skip, then bind that function to another pad in Map mode. Note which.
8. Confirm setup closes by itself after the last transport button and the grid appears.
9. In DevTools, copy `localStorage['acai.midiProfile']` into the test notes. These numbers let
   a later change correct the factory profile and add the transport buttons to it, so a
   factory-default MPK needs no setup at all. Note whether any knob shows `"relative": true`.
10. Play a key. Confirm sound comes out of the selected track's instrument.
11. Reload the page. Confirm the setup screen does not reappear.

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

1. Make a recognisable project: at least two tracks with clips in different scenes.
2. Click "Save project", then repeat with the control you bound to "Save project" in Map
   mode. Confirm each time that `project.acai.json` is downloaded.
3. Reload the page. Confirm autosave restores the project.
4. Click "Load project" and choose the saved `.acai.json` file. Confirm the project matches.
   Then repeat with the control you bound to "Load project" in Map mode. Confirm the picker
   opens and choosing the file loads the project. If the picker does not open, record that.
5. Open a file that is not a valid project, or a project with a newer version number.
   Confirm the app refuses it, shows an error banner starting "Load failed", and keeps the
   current project.
6. Load actions that carry no file open the picker themselves, but a browser only allows a
   file picker from a click or key press, and a MIDI message is not one. Record whether a
   MIDI-triggered load (if you can produce one) opens the picker or does nothing. This has
   not been tested in a browser.

## 11. MIDI export

1. With the scene from section 5 selected, click "Export MIDI" and then press the control
   you bound to "Export MIDI" in Map mode. Confirm `scene.mid` is downloaded each time.
2. Open the `.mid` file in a MIDI editor or player (for example, a DAW or an online viewer).
3. Confirm there is one track for each app track that has clips in that scene.
4. Confirm the notes match what you played, with synced and quantized views applied.
5. Confirm the tempo matches the project tempo.

## 12. WAV export

1. With the scene from section 5 selected, click "Export WAV" and then press the control
   you bound to "Export WAV" in Map mode. Confirm `scene.wav` is downloaded each time
   (it can take a few seconds).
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
