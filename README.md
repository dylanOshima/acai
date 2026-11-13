# Açaí

Açaí is a local web app that turns an AKAI MPK Mini Plus into a self-contained clip-grid
looper. Record loops into an 8 × 8 grid of tracks and scenes, play them with built-in
instruments and effects, and do everything from the controller: no keyboard or mouse after
the first click.

- Clips are stored as the note events you played and replay exactly as played.
- Clips can be synced to whole bars or quantized, both reversibly.
- Modes put eight knobs to different jobs; a Map mode lets you rebind controls from the MPK.
- Instruments and effects are plugins: drop a folder into `plugins/` and reload.
- Scenes can be exported as a Standard MIDI File or a 16-bit stereo WAV file.
- On-screen buttons export MIDI and WAV, save the project to a file, and load one back.

The design is in [docs/mvp/specs/2026-11-13-acai-design.md](docs/mvp/specs/2026-11-13-acai-design.md).

## Requirements

- **Google Chrome or Microsoft Edge.** Web MIDI, which the app needs to read the MPK, is
  only available in Chromium-based browsers. Other browsers show a message that the app
  cannot run there.
- Node.js with Corepack enabled. The commands below use `corepack pnpm`, which runs pnpm
  without a global install.
- An AKAI MPK Mini Plus connected over USB. Without it the app shows a banner that the
  device is disconnected and the controls do nothing.

## Run

```sh
corepack pnpm install
corepack pnpm dev
```

`pnpm dev` starts Vite and prints a local URL (usually `http://localhost:5173`). Open it in
Chrome or Edge, with the MPK connected, then click anywhere once. The click starts audio;
Chrome does not allow audio to start without a user gesture.

On first run the app shows a setup screen so it can learn what your MPK sends. If the MIDI
input is named like an AKAI MPK Mini Plus, setup assumes the factory default program and checks
it with two touches: hit pad 1 and turn knob 1. If they match, all 16 pads and 8 knobs are set at
once; if not, that group is set up one control at a time. The transport buttons (Rewind,
Fast-forward, Stop, Play, Record) are always captured, one press each. Other controllers go
through the full one-control-at-a-time setup. The factory numbers live in
`src/midi-input/factory.ts` and have not yet been checked against real hardware. The result is saved in the browser's `localStorage` and can
be run again from Map mode.

Other scripts:

- `corepack pnpm test`: run the Vitest suite.
- `corepack pnpm typecheck`: run `tsc --noEmit` over `src`, `tests`, `plugins` and `vite.config.ts`.
- `corepack pnpm build`: produce a static build with Vite.

## Controls

These are the default bindings. Keys and wheels always play the selected track's
instrument. Map mode can rebind any pad, button or knob.

| Control | Action |
|---|---|
| Keys, wheels | Play the selected track's instrument |
| `pad.a1`–`pad.a8` | Tracks 1–8. Tap selects the track. Tap the selected track again to stop or restart its clip in the current scene |
| `pad.b1`–`pad.b8` | Scenes 1–8. Tap launches the scene |
| `rec` | Empty cell: start recording; press again to close the loop and start playback. Cell with a clip: toggle overdub |
| Hold `rec` + track pad | Clear that track's clip in the current scene (one level of undo) |
| `play` / `stop` | Transport start / stop. Stop also silences all voices |
| `rew` / `ff` | Previous / next mode |

The eight knobs do different things in each mode:

| Mode | Knobs |
|---|---|
| Clip | Selected clip: 1 volume, 2 sync (off / bars), 3 quantize (off, 1/8, 1/16, 1/32), 4 length (÷2, ×1, ×2), 5 transpose, 8 project tempo |
| Mixer | Volume of tracks 1–8 |
| Instrument | 1 chooses the track's instrument; 2–8 are the instrument's first seven declared parameters |
| FX | 1 chooses the effect slot (2 slots per track); 2 chooses the effect; 3–8 are its first six parameters |
| Map | 1 scrolls the list of bindable actions shown on screen; touching any named control binds it. Also offers "re-run setup" and "reset to defaults" |

The screen shows the grid, clip states, the current mode, and a label for each knob.

Sync and quantize never change what you recorded: turning them off restores the original
playback. Synced clips round to whole bars at the project tempo; quantize is only
available on synced clips.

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
- Each `params` entry becomes a knob in Instrument or FX mode, in declaration order, with
  `min` and `max` as its range and `default` as its starting value.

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
