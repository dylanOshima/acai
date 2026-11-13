// First-run setup screen. Drives the pure setup state machine in midi-input/profile.ts:
// prompts for each control in turn, lists what was captured, allows skipping, and resolves
// `done` with the completed DeviceProfile. Raw MIDI bytes are fed in by the caller.
import { ALL_CONTROLS, KNOB_CONTROLS } from '../types';
import type { ControlName, RawMidiBinding } from '../types';
import {
  KNOB_SAMPLES, setupCurrent, setupDone, setupFeed, setupProfile, setupSkip, setupStart,
} from '../midi-input/profile';
import type { DeviceProfile, SetupState } from '../midi-input/profile';

export type SetupScreen = {
  feed(bytes: ArrayLike<number>): void; // one raw MIDI message from the controller
  skip(): void; // leave the current control unbound
  current(): ControlName | null;
  done: Promise<DeviceProfile>; // resolves once every control has been captured or skipped
};

export type SetupOptions = { controls?: ControlName[] };

const describeBinding = (b: RawMidiBinding): string => {
  const base = `${b.type} ch ${b.channel + 1}${b.type === 'pitchbend' ? '' : ` #${b.number}`}`;
  return b.relative ? `${base} (relative)` : base;
};

export function mountSetup(root: HTMLElement, opts: SetupOptions = {}): SetupScreen {
  const doc = root.ownerDocument;
  const el = (tag: string, role?: string, text = '') => {
    const node = doc.createElement(tag);
    if (role) node.dataset.role = role;
    node.textContent = text;
    return node;
  };

  let state: SetupState = setupStart(opts.controls ?? ALL_CONTROLS);
  let resolveDone!: (p: DeviceProfile) => void;
  const done = new Promise<DeviceProfile>((resolve) => { resolveDone = resolve; });

  const title = el('h2', undefined, 'Set up your controller');
  const progress = el('p', 'progress');
  const prompt = el('p', 'prompt');
  const skipButton = doc.createElement('button');
  skipButton.dataset.role = 'skip';
  skipButton.type = 'button';
  skipButton.textContent = 'Skip';
  const captured = el('ul', 'captured');
  root.replaceChildren(title, progress, prompt, skipButton, captured);

  const render = () => {
    const control = setupCurrent(state);
    const total = state.controls.length;
    const index = Math.min(state.index + 1, total);
    progress.textContent = `Control ${index} of ${total}`;

    if (control) {
      const hint = (KNOB_CONTROLS as ControlName[]).includes(control)
        ? ` Turn it (${state.samples.length}/${KNOB_SAMPLES} readings).`
        : ' Press it once.';
      prompt.textContent = `Touch the control for ${control}.${hint}`;
    } else {
      prompt.textContent = 'Setup complete.';
      skipButton.disabled = true;
    }

    captured.replaceChildren(
      ...state.controls
        .filter((c) => state.bindings[c])
        .map((c) => el('li', undefined, `${c}: ${describeBinding(state.bindings[c]!)}`)),
    );

    if (setupDone(state)) resolveDone(setupProfile(state));
  };

  const api: SetupScreen = {
    feed(bytes) {
      if (setupDone(state)) return;
      state = setupFeed(state, bytes);
      render();
    },
    skip() {
      if (setupDone(state)) return;
      state = setupSkip(state);
      render();
    },
    current: () => setupCurrent(state),
    done,
  };

  skipButton.addEventListener('click', () => api.skip());
  render();
  return api;
}
