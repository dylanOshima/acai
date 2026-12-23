# Açaí

Açaí is a local web app that turns an AKAI MPK Mini Plus into a pattern-based groovebox
with a lesson layer. It has 8 tracks (A–H), each with a swappable instrument, two effect
slots, volume, mute and solo. It has 8 patterns of any whole number of bars. You write notes
by playing them live or by editing steps, and you queue patterns from the controller.

Features unlock as you learn them. A lesson is a JSON file that can lock and unlock
groovebox features, place widgets on screen, highlight controls, apply modifiers, and ask
quizzes and checks. The first lesson, Unit 1 "Sound as a Wave", is bundled. The screen
labels every control for the view you are in.

- Patterns have no fixed length. A pattern recorded into while empty grows one bar at a time.
- Step edit and live record write the same step events, so both can be mixed freely.
- Pattern changes are queued and happen at the end of the current bar.
- Views (TRACK, STEP, SOUND, FX, LEARN, MAP) put eight knobs and sixteen pads to different jobs.
- Instruments, effects, lessons and widgets are each a folder or a JSON file. Add one and reload.
- With no MPK connected, the on-screen controls and the computer keyboard take over.

The design is in [docs/mvp/specs/2026-11-13-groovebox-lab-design.md](../../docs/mvp/specs/2026-11-13-groovebox-lab-design.md).

## Requirements

- **Google Chrome or Microsoft Edge.** Web MIDI, which the app needs to read the MPK, is
  only available in Chromium-based browsers. Other browsers show a message that the app
  cannot run there.
- Node.js with Corepack enabled. The commands below use `corepack pnpm`, which runs pnpm
  without a global install.
- An AKAI MPK Mini Plus connected over USB is optional. Without it, the on-screen fallback
  controls are live (see [Keyboard fallback](#keyboard-fallback)).

## Run

Run these from `apps/groovebox`.

```sh
corepack pnpm install
corepack pnpm dev
```

`corepack pnpm dev` starts Vite and prints a local URL (usually `http://localhost:5173`).
Open it in Chrome or Edge, then click anywhere once. The click starts audio; Chrome does not
allow audio to start without a user gesture.

Other scripts:

- `corepack pnpm test`: run the Vitest suite.
- `corepack pnpm typecheck`: run `tsc --noEmit` over `src`, `tests`, `plugins` and `vite.config.ts`.
- `corepack pnpm build`: produce a static build with Vite.

### MPK setup

On first run, the app shows a setup screen so it can learn what your MPK sends. If the MIDI
input is named like an AKAI MPK Mini Plus, setup assumes the factory default program and checks
it with two touches: hit pad 1 and turn knob 1. If they match, all 16 pads and 8 knobs are set at
once; if not, that group is set up one control at a time. The transport buttons (Rewind,
Fast-forward, Stop, Play, Record) are always captured, one press each. The factory numbers live
in `src/midi-input/factory.ts` and have not yet been checked against real hardware. The result is
saved in the browser's `localStorage` and can be run again from MAP view ("Re-run setup").

## Views

Rew and FF move between views (`prevView` / `nextView`). A view whose feature is locked is
skipped. Pads are in two banks: A1–A8 and B1–B8. Keys and wheels always play the selected
track's instrument, in every view.

| View | Pads A1–A8 | Pads B1–B8 | Knobs K1–K8 |
|---|---|---|---|
| TRACK | Select track A–H. Tap the selected track again to mute it | Queue pattern 1–8 | Volume of tracks A–H |
| STEP | Toggle steps 1–8 of the current bar | Toggle steps 9–16 of the current bar | K1 bar page · K2 pattern bars · K3 held-step velocity · K4 held-step length · K8 tempo |
| SOUND | Select track | Queue pattern | K1 instrument of the selected track · K2–K8 the instrument's unlocked parameters |
| FX | Select track | Queue pattern | K1 effect slot (2 per track) · K2 effect · K3–K8 the effect's unlocked parameters |
| LEARN | Select track | B1–B4 answer the quiz · B7 back · B8 start or next | K1 scroll the lesson list |
| MAP | Touch a control after choosing an action to bind it there (pads and buttons; knobs for value actions) | | K1 scroll the list of bindable actions |

Other controls:

- **Play / Stop.** Start and stop the transport. Stop also silences all voices.
- **Rec.** On an empty pattern, starts recording into the selected track; the pattern grows a
  bar each time the playhead reaches its end. Press Rec again to stop. On a non-empty pattern,
  recording overdubs and the length is kept. See the hardware checklist for the full flow.
- **Hold Rec + track pad.** Clears that track's lane in the current pattern (outside STEP view).
  This can be undone once; Undo is not bound by default, so bind it in MAP view first.
- **Step pads (STEP view).** A tap toggles the step. A new step uses the last played note
  (default 60), velocity 100 and length 1. Hold a step pad and press keys to set its notes; several
  keys make a chord. Releasing after a key press keeps the notes; releasing without one toggles.
- **Pattern queue.** Pressing a pattern pad queues the switch for the end of the current bar.
  Queuing the pattern that is already current cancels the queue.

Knobs that belong to a locked feature show `· · ·` and do nothing. The Explore-all button in the
top bar reveals every feature, marked "not learned yet". MAP view lets you rebind any pad, button or
knob, and offers "Re-run setup" and "Reset to defaults".

While a lesson runs, B1–B4 answer its quiz, B7 goes back and B8 goes next, in every view. A lesson
can also reassign knobs with a `knobAssign` modifier.

## Keyboard fallback

The on-screen controls go live only when no MPK input is connected. The input router switches
source when a device is plugged in or unplugged, so you do not need to reload. The keyboard uses
the same events as the MPK.

| Key | Action |
|---|---|
| `z s x d c v g b h n j m` | Notes: Z-row white keys, S-row black keys. One octave, from the current base octave (C4 = MIDI 60) |
| `,` / `.` | Base octave down / up (range −1 to 9) |
| `1`–`8` | Pads A1–A8 |
| `q w e r t y u i` | Pads B1–B8 |
| `Space` | Play / stop |
| `o` | Rec |
| `[` / `]` | Rew / FF (previous / next view) |

Keys are ignored while focus is in a text field, and when Ctrl, Cmd or Alt is held. On screen, the
knob strip responds to drag, the mouse wheel and the arrow keys when focused. The pad strip and the
step row respond to clicks. The lesson panel, file buttons and Explore-all are always clickable.

## Writing a lesson

A lesson is a JSON file in `lessons/`, named `<lesson-id>.json`. The app loads every file in that
folder at build time, so adding one needs a reload. A lesson is not used until it is listed in
`lessons/course.json`.

1. **Add the lesson to the course.** Under the unit it belongs to, add its id to that unit's
   `lessons` array. The unit must exist in `course.json`. A unit with `"lessons": []` shows as
   "coming soon".
2. **Write the file.** Set `"protocol": 1`, a unique `id` (the file name without `.json`), `unit`,
   `title`, `objective`, `concepts`, `prerequisites` (lesson ids in the course), `competence`
   (`explore`, `understand` or `apply`), `unlocks`, and `steps`. Optional: `setup` (applied on start
   and restored on exit), `scope` (the features this lesson allows).
3. **Write the steps.** Each step has an `id`, a `kind` (`hear`, `predict`, `modify`, `observe`,
   `apply`, `explain` or `play`), a `title` and a `body` (light markdown). Optional fields:
   - `widgets`: replaces the widget area for this step. Each entry has `id`, `type` and `props`, and
     may `bind` a prop to a lab path.
   - `grant`: feature ids added to the lesson scope from this step on.
   - `highlight`: `knob.N`, feature ids, `pad.xN` or `widget:<id>`.
   - `modifiers`: `set`, `limit`, `knobAssign`, `drone`, `preset`, `snapshot`, `ghost` or `view`.
     They apply on step entry and are undone on exit.
   - `quiz`: a question with `choices`, an optional `answer` index (omit for a prediction) and
     `feedback`.
   - `check`: a condition that must pass before the step can advance. If it is missing, the step passes
     at once, or on the quiz answer when there is a quiz.
   - `hints`, `reveal`, `advance` (`manual` or `auto`), and `timerS` (a suggested time, never blocking).
4. **Use valid references.** Feature ids must exist in the feature registry. Targets must be valid
   paths such as `track.A.param.freq`, `selected.track` or `transport.tempo` (see the target list in
   `src/lesson/validate.ts`). Widget types must be folders in `widgets/`. Conditions use the ops in
   `src/lesson/types.ts`: `between`, `equals`, `changed`, `changedBy`, `noteOn`, `quiz`, `stepsOn`,
   `elapsed`, `holdFor`, `all`, `any` and `not`.
5. **Check it.** Run `corepack pnpm test`. The bundled lessons are validated in the test suite.
   An invalid lesson is listed with its errors in the LEARN view and cannot be started.

`lessons/u01-sound-as-a-wave.json` is the worked example. It uses a drone to hold a tone, knob
assignments for frequency, amplitude and phase, a ghost target, a `holdFor` check and a free-play step.

## Writing a widget

A widget is a folder `widgets/<type>/` with an `index.ts` that default-exports a `WidgetModule`
(see `src/widgets/registry.ts`). The registry discovers every `widgets/*/index.ts` at build time,
so there is no registration step. Full details are in [widgets/README.md](widgets/README.md).

```ts
import type { WidgetModule } from '../../src/widgets/registry';

const widget: WidgetModule = {
  type: 'level',
  name: 'Level',
  props: {
    label: { kind: 'string', default: 'LEVEL' },
    track: { kind: 'string', default: 'A', bindable: true },
  },
  mount(el, ctx) {
    el.textContent = String(ctx.props.label);
    const draw = () => {
      el.textContent = `${ctx.props.label} ${String(ctx.lab.get(`track.${ctx.props.track}.volume`) ?? '')}`;
    };
    const unsubscribe = ctx.lab.subscribe(draw);
    draw();
    return {
      update(props) {
        Object.assign(ctx.props, props);
        draw();
      },
      destroy() {
        unsubscribe();
      },
    };
  },
};

export default widget;
```

- `props` declares each prop as `number`, `string`, `boolean` or `enum` (with `values`). Mark a prop
  `bindable: true` to let a lesson bind it to a lab path.
- `mount` returns `update`, `destroy`, and optionally `frame(now)` for per-frame drawing. Unsubscribe
  everything in `destroy`.
- The context gives `lab.get(path)`, `lab.subscribe`, `lab.analysis` (time-domain and spectrum data),
  `dispatch(action)` and the theme tokens. A widget reads state and dispatches actions. It does not
  write to other widgets.
- Each widget gets a feature `widget.<type>`, generated from the registry. Lessons that use a removed
  widget fail validation with an "unknown widget type" message.
- A widget that throws in `mount`, `update` or `frame` is replaced by an error tile. The rest of
  the layout keeps running.

The bundled widgets are `oscilloscope`, `spectrum`, `envelope`, `controls`, `readout` and `quiz`.

## Writing a plugin

A plugin is an ES module at `plugins/<name>/index.ts` that default-exports a `Plugin`.
Vite discovers every `plugins/*/index.ts` at build time, so adding a plugin means adding a
folder and reloading the page. A plugin is either an `instrument` (makes sound from notes)
or an `effect` (processes audio between a track's instrument and its output).

The rules:

- Use only the `ctx` passed to `create`. Do not create or reference any other audio
  context.
- Every timed call takes a `time` argument (in context seconds). Use it; do not read the
  clock yourself.
- `create` is synchronous. If you need assets, export an optional `load(ctx)` that returns
  a promise; it is awaited before `create`.
- A plugin that throws in `load` or `create` is skipped and listed on screen. Its tracks
  fall back to `fm4` with a warning.
- Each `params` entry becomes a feature `param.<pluginId>.<paramId>`. Its knob appears in SOUND
  view (instruments) or FX view (effects), in declaration order, with `min` and `max` as its range
  and `default` as its starting value. A parameter is shown only once its feature is unlocked, or
  when Explore-all is on.

The types are in `src/types.ts` (`InstrumentPlugin`, `EffectPlugin`, `InstrumentInstance`,
`EffectInstance`). A minimal instrument:

```ts
import type { InstrumentInstance, InstrumentPlugin } from '../../src/types';

const example: InstrumentPlugin = {
  kind: 'instrument',
  id: 'example',
  name: 'Example sine',
  params: [{ id: 'level', label: 'Level', min: 0, max: 1, default: 0.5 }],
  create(ctx: BaseAudioContext): InstrumentInstance {
    const out = ctx.createGain();
    out.gain.value = 0.5;
    const voices = new Map<number, { osc: OscillatorNode; env: GainNode }>();

    const kill = (note: number) => {
      const v = voices.get(note);
      if (!v) return;
      voices.delete(note);
      v.osc.stop();
      v.env.disconnect();
    };

    return {
      output: out,
      noteOn(note, vel, time) {
        kill(note);
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
        env.gain.setValueAtTime(0, time);
        env.gain.linearRampToValueAtTime(vel / 127, time + 0.005);
        osc.connect(env);
        env.connect(out);
        osc.start(time);
        voices.set(note, { osc, env });
      },
      noteOff(note, time) {
        const v = voices.get(note);
        if (!v) return;
        v.env.gain.setTargetAtTime(0, time, 0.05);
        v.osc.stop(time + 0.3);
        voices.delete(note);
      },
      setParam(id, value, time) {
        if (id === 'level') out.gain.setValueAtTime(value, time);
      },
      allNotesOff() {
        for (const note of [...voices.keys()]) kill(note);
      },
      dispose() {
        for (const note of [...voices.keys()]) kill(note);
        out.disconnect();
      },
    };
  },
};

export default example;
```

To try it, copy the block above into `plugins/example/index.ts`, run
`corepack pnpm typecheck`, and reload the app. A `noteOn` for a note that is already
sounding cuts the earlier voice first. Delete the `plugins/example` folder when you are
done; it is not part of the app.

An effect has the same shape: `create(ctx)` returns `input` and `output` nodes, and
`setParam` and `dispose` as above. See `plugins/delay/index.ts` for a complete example.
