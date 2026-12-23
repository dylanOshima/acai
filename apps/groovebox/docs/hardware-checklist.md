# Hardware checklist: AKAI MPK Mini Plus

This checklist is for a person testing Açaí with a physical AKAI MPK Mini Plus. No automated
agent has run these steps: no test has been done on real hardware or in a real browser. Treat
every step as unverified until a tester has run it and recorded the result.

Record each step as **Pass**, **Fail** (write what happened), or **Blocked** (write why).

## Before you start

- Use Google Chrome or Microsoft Edge. Web MIDI is not available in other browsers.
- Connect the MPK by USB. Start the app with `corepack pnpm dev` and open the printed URL.
- Use headphones or speakers and turn the volume down before the first note.
- The MPK's active program, the control numbers it sends, and the transport buttons' messages
  are not known in advance. Do not write them into this document. The setup screen captures
  them, and they are stored in the browser's `localStorage`.
- Project files autosave to `localStorage` under `acai.project.v2`. Save and load use `.acai.json`
  files, which download to the browser's download folder.

## 1. Setup

1. Load the page. Confirm a "Click to start" overlay covers the screen.
2. Click once. Confirm the overlay goes away and the views and grid are visible.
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
   click Skip, then bind that function to another pad in MAP view. Note which.
8. Confirm setup closes by itself after the last transport button and the screen appears.
9. In DevTools, copy `localStorage['acai.midiProfile']` into the test notes. Note whether any
   knob shows `"relative": true`.
10. Play a key. Confirm sound comes out of the selected track's instrument.
11. Reload the page. Confirm the setup screen does not reappear.

## 2. Views on the MPK

Use `rew` and `ff` to move between views. Locked views are skipped; with Explore all off, the
baseline views are TRACK, LEARN and MAP, so STEP, SOUND and FX may be skipped until a lesson
unlocks them. Turn on Explore all in the top bar for this section, and note that you did.

1. **TRACK.** Confirm knobs 1–8 are labelled A–H and turning one changes only that track's volume.
2. Press `a3`. Confirm track C is selected. Press `a3` again. Confirm track C is muted, and
   press it once more to unmute.
3. **Pattern queue from TRACK.** Press play. Press `b2`. Confirm the top bar shows pattern 2 queued,
   and that it becomes current only at the end of the bar. Press `b2` again while pattern 2 is
   queued but not yet current. Confirm the queue is cancelled.
4. **STEP.** Confirm the pad strip shows step numbers 1–16 for the current bar and the knob strip
   shows Page, Bars, Vel, Len and Tempo.
5. **SOUND.** Confirm knob 1 is labelled Instrument. Confirm knobs 2–8 show the selected
   instrument's parameters (unlocked ones only, unless Explore all is on). Turn one and confirm
   the sound changes.
6. **FX.** Confirm knob 1 is the effect slot and knob 2 is the effect. Confirm knobs 3–8 show that
   effect's parameters. Turn one and confirm the sound changes.
7. **LEARN.** Confirm knob 1 scrolls the lesson list and that the lesson panel is visible.
8. **MAP.** Confirm knob 1 scrolls a list of actions shown on screen, and that the list includes
   "Re-run setup" and "Reset to defaults".
9. Confirm each view's knob labels match what is on the screen.

## 3. Step edit

1. Press `rew` until STEP view is shown. Press `a1` once. Confirm step 1 turns on and the step
   row shows it. Press `a1` again. Confirm step 1 turns off.
2. Set the track to play: press `a1` in TRACK view to select track A (or make sure it is
   selected), then press play. Confirm the step pads light as the playhead passes them.
3. Hold `a5` and play one key. Release `a5`. Confirm step 5 now plays the key you pressed, not
   the default note 60, and that it did not toggle off on release.
4. Hold `a5`, play three keys together, then release. Confirm step 5 plays a three-note chord.
5. Hold `a5`. Turn knob 3 (Vel). Confirm the step's velocity changes, and check the audible level
   on the next pass.
6. Hold `a5`. Turn knob 4 (Len). Confirm the step's length changes (the note's duration).
7. Turn knob 1 (Page) and confirm the step row shows bar 2. This needs more than one bar, so
   set knob 2 (Bars) to 2 first. Confirm the top bar shows bar n/2.
8. Press `b1` on bar 2. Confirm it is step 17 of the pattern.
9. Turn knob 8 (Tempo) and confirm the tempo changes.

## 4. Live record growth

1. In TRACK view, make sure pattern 1 is empty and track A is selected. Note the bar count in
   the top bar (expected: 1 bar, or an empty pattern).
2. Press `rec`. Confirm the screen shows recording and the playhead runs.
3. Play a phrase of four to six notes across the first bar, then keep playing through the second
   bar. Confirm the pattern length grows by one bar each time the playhead reaches the end while
   recording.
4. Press `rec` again to stop recording. Confirm the pattern length is the number of bars reached
   (not the total time played), and that the notes repeat with the same spacing as you played them.
5. Press `rec` on the non-empty pattern. Play a second phrase in a different register. Confirm it is
   added over the first (overdub), and that the pattern length does not change.
6. Press `rec` to stop. Confirm the original notes still play.
7. Hold `rec`, then press `a1`. Confirm track A's lane in the current pattern is cleared. Release
   `rec`.
8. Undo is not bound by default. Bind Undo to a control in MAP view, then press that control. Confirm
   the lane comes back. Note which control you used.

## 5. Pattern queue

1. Set up two patterns, each with a short phrase on track A (use sections 3 and 4).
2. Start play. Press `b1` to make sure pattern 1 is current, then press `b2`.
3. Confirm pattern 2 is shown as queued and does not start until the current bar ends.
4. Listen for the bar line. Confirm the sound switches to pattern 2 exactly at the bar line, not
   mid-bar.
5. Press `b1` while pattern 1 plays and pattern 2 is current. Confirm pattern 1 is queued and
   takes over at the next bar line.
6. Press Stop. Confirm all voices stop. Press play again and note where playback resumes.

## 6. Lesson u01 on hardware

Unit 1, "Sound as a Wave", is the one bundled lesson. Run it from start to finish.

1. In LEARN view, confirm the lesson list shows Unit 1 and that B8 starts the selected lesson.
   Press `b8` (start). Confirm the lesson panel opens and the first step is shown.
2. **hear.** Confirm a 220 Hz sine drone plays on track A without a key press, and that the
   centre area shows the oscilloscope. Press `b8` (next).
3. **cycle.** Confirm the scope shows one cycle and a period marker. Press `b8` (next).
4. **predict: frequency.** This is a prediction with no right answer. Answer with `b1`–`b3`
   (choices 1–3). Confirm the step passes and the answer is recorded in the notebook.
5. **freq.** Turn knob 2 (FREQ). Confirm the scope's cycle count changes and that the step advances
   once the frequency has changed by the required ratio (1.5×). Press `b8` if the step is manual.
6. **hz-period.** Confirm the readout shows frequency in Hz and the period. Press `b8` (next).
7. **predict: amplitude.** Another prediction with no right answer. Answer with `b1`–`b3`.
8. **amp.** Turn knob 3 (AMP). Confirm the wave's height changes and the step advances once AMP has
   moved by the amount the check requires (a change of 0.25).
9. **phase.** Turn knob 4 (PHASE). Confirm the step advances once PHASE has moved far enough (a change
   of 0.8). Confirm the reveal text says phase is about alignment and is not audible alone.
10. **which-knob.** This quiz is graded. Answer `b1` and `b3` first and confirm the step does not
    pass. Then answer `b2` ("K3 AMP changes height; K2 FREQ changes cycle count") and confirm it passes.
11. **match.** Turn knobs 2, 3 and 4 to match the ghost target (440 Hz, amp 0.5, phase π/2).
    Hold the match for one second. Confirm the step passes.
12. **play.** Play keys. Confirm `follow` is available and that keys change the pitch. Confirm the
    lesson completes at the end, and that `view.sound`, the FREQ/AMP/PHASE/FOLLOW params, and the
    oscilloscope and readout widgets are now unlocked (check that SOUND view shows them).
13. Press `b7` (back) at any step. Confirm the previous step returns and the knobs are restored
    to the values they had before that step.

Record any step where the knob does not do what the lesson says, and the value on screen.

## 7. Unplug → screen fallback

1. With a track playing, unplug the MPK's USB cable.
2. Confirm the screen shows a banner that the device is disconnected, and that the input source
   indicator in the top bar switches to SCREEN.
3. Confirm the audio keeps playing.
4. Turn a knob on screen (drag it). Confirm the value changes. Click a pad on screen. Confirm it
   acts.
5. Play a note on the computer keyboard (`z` for C). Confirm it sounds.
6. Replug the cable. Confirm the banner goes away without reloading the page, and that the input
   source indicator switches back to MPK.
7. Press a pad and turn a knob on the MPK. Confirm both respond.

## 8. No-MPK smoke test in Chrome

Run this with no MPK connected, in Chrome or Edge.

1. Open the app. Confirm the "Click to start" overlay appears, and click once.
2. Confirm a banner says the MPK is disconnected and the input source is SCREEN.
3. Confirm the top bar, the track list, the centre widget area, the knob strip, and the pad strip
   are visible, and that the views (TRACK, STEP, SOUND, FX, LEARN, MAP) can be reached with `[` and `]`
   or by clicking the view tabs.
4. Press `1` to `8` (pads A1–A8) and `q` to `i` (pads B1–B8). Confirm each selects a track or queues
   a pattern, depending on the view and bank.
5. Press `o`. Confirm recording starts. Press `o` again to stop. Confirm the behaviour matches
   section 4.
6. Press `Space`. Confirm play starts; press `Space` again and confirm stop silences all voices.
7. Play `z s x d c v g b h n j m`. Confirm they sound as one octave of notes from C4. Press `.` once
   and confirm the notes sound an octave higher; `,` returns them.
8. In a view with knobs, drag knob 1 with the mouse, use the wheel over a knob, then focus a knob and
   use the arrow keys. Confirm each changes the value.
9. In STEP view, click a step pad and confirm it toggles.
10. In LEARN view, click the lesson list, the lesson panel's buttons, and the answer buttons. Confirm
    they work without any MPK.
11. Click Explore all in the top bar. Confirm locked features appear marked "not learned yet".
    Click it again to turn it off.
12. Click Export MIDI and Export WAV, then Save project. Confirm each downloads its file.
13. Reload the page. Confirm the project autosave is restored.
14. Confirm no console errors appear in DevTools during steps 1–13.

## Results

| Section | Result | Notes |
|---|---|---|
| 1. Setup | | |
| 2. Views on the MPK | | |
| 3. Step edit | | |
| 4. Live record growth | | |
| 5. Pattern queue | | |
| 6. Lesson u01 on hardware | | |
| 7. Unplug → screen fallback | | |
| 8. No-MPK smoke test in Chrome | | |

Tester: ____________________  Date: ____________________  Browser and version: ____________________
