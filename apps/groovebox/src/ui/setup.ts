// First-run setup screen. Drives the pure setup state machine in midi-input/profile.ts:
// prompts for each control in turn in plain words, lists what was captured, allows skipping,
// and resolves `done` with the completed DeviceProfile. Raw MIDI bytes are fed in by the caller.
// With a `candidate` profile (a known controller's factory default), pads and knobs are each
// checked with a single touch instead of one prompt per control.
import { ALL_CONTROLS, KNOB_CONTROLS, PAD_CONTROLS } from '../types';
import type { ControlName, MidiProfile, RawMidiBinding } from '../types';
import {
  KNOB_SAMPLES, setupCheckGroup, setupCurrent, setupDone, setupFeed, setupProfile, setupSkip, setupStart,
} from '../midi-input/profile';
import type { DeviceProfile, SetupNotice, SetupState } from '../midi-input/profile';

export type SetupScreen = {
  feed(bytes: ArrayLike<number>): void; // one raw MIDI message from the controller
  skip(): void; // leave the current control unbound (on a check step: set the group up by hand)
  current(): ControlName | null;
  done: Promise<DeviceProfile>; // resolves once every control has been captured or skipped
};

export type SetupOptions = {
  controls?: ControlName[];
  /** Guessed profile for the connected device, checked with one touch per group. */
  candidate?: MidiProfile;
  /** Name of the recognised device, shown when a candidate is in use. */
  deviceLabel?: string;
};

const isPad = (c: ControlName) => (PAD_CONTROLS as ControlName[]).includes(c);
const isKnob = (c: ControlName) => (KNOB_CONTROLS as ControlName[]).includes(c);

const TRANSPORT_LABELS: Partial<Record<ControlName, string>> = {
  rew: 'Rewind (◀◀) button',
  ff: 'Fast-forward (▶▶) button',
  stop: 'Stop (■) button',
  play: 'Play (▶) button',
  rec: 'Record (●) button',
};

/** Plain-language name for a control, e.g. "Pad 3 (Bank B)", "Knob 5", "Record (●) button". */
export function controlLabel(c: ControlName): string {
  const pad = /^pad\.([ab])(\d)$/.exec(c);
  if (pad) return `Pad ${pad[2]} (Bank ${pad[1].toUpperCase()})`;
  const knob = /^knob\.(\d)$/.exec(c);
  if (knob) return `Knob ${knob[1]}`;
  return TRANSPORT_LABELS[c] ?? c;
}

/** What to physically do for a capture step. */
function captureHint(c: ControlName, readings: number): string {
  const pad = /^pad\.([ab])(\d)$/.exec(c);
  if (pad) {
    const [, bank, n] = pad;
    if (bank === 'a' && n === '1') {
      return 'Make sure Pad Bank A is selected, then hit pad 1. Pad 1 is bottom-left: the bottom row is pads 1–4, the top row 5–8.';
    }
    if (bank === 'b' && n === '1') {
      return 'Press the Pad Bank A/B button once to switch to Bank B, then hit pad 1 again. The same 8 pads now send different notes.';
    }
    return bank === 'b' ? `Still on Bank B: hit pad ${n}.` : `Hit pad ${n}.`;
  }
  if (isKnob(c)) {
    const where = c === 'knob.1' ? ' Knobs 1–4 are the top row, 5–8 the bottom row.' : '';
    return `Turn knob ${c.slice(5)} back and forth a little (${readings}/${KNOB_SAMPLES} readings).${where}`;
  }
  return `Press the ${controlLabel(c)} once. If nothing happens, it may not send MIDI: click Skip and bind that function to a pad later in Map mode.`;
}

/** Prompt for a check step that tests the candidate on one control of a group. */
function checkHint(c: ControlName, groupSize: number, device: string): string {
  if (isPad(c)) {
    return `${device} detected. With Pad Bank A selected, hit pad 1 (bottom-left). If it sends the factory default, all ${groupSize} pads are set at once.`;
  }
  return `Turn knob 1 (top-left knob). If it sends the factory default, all ${groupSize} knobs are set at once.`;
}

const groupNoun = (c: ControlName) => (isPad(c) ? 'pads' : 'knobs');

function noticeText(n: SetupNotice | undefined, previous: ControlName | undefined): string {
  if (!n) return '';
  switch (n.kind) {
    case 'confirmed':
      return `✓ Factory layout found: all ${n.count} ${groupNoun(n.control)} are set.`;
    case 'custom':
      return `This controller isn't on the factory layout, so the ${groupNoun(n.control)} are set one at a time.`;
    case 'taken': {
      // A knob still being turned after its step ended is expected; don't nag about it.
      if (previous && (n.control === previous || (isKnob(n.control) && isKnob(previous)))) return '';
      const bank = isPad(n.control) ? ' If you meant a different pad, check which pad bank is selected.' : '';
      return `That control is already set as ${controlLabel(n.control)}.${bank}`;
    }
  }
}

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

  let state: SetupState = setupStart(opts.controls ?? ALL_CONTROLS, opts.candidate);
  const device = opts.deviceLabel ?? 'Your controller';
  let resolveDone!: (p: DeviceProfile) => void;
  const done = new Promise<DeviceProfile>((resolve) => { resolveDone = resolve; });

  const container = el('div');
  container.className = 'setup';
  const title = el('h2', undefined, 'Set up your controller');
  const progress = el('p', 'progress');
  const control = el('p', 'control');
  const prompt = el('p', 'prompt');
  const notice = el('p', 'notice');
  const skipButton = doc.createElement('button');
  skipButton.dataset.role = 'skip';
  skipButton.type = 'button';
  const captured = el('ul', 'captured');
  container.append(title, progress, control, prompt, notice, skipButton, captured);
  root.replaceChildren(container);

  const render = () => {
    const current = setupCurrent(state);
    const group = setupCheckGroup(state);
    const total = state.controls.length;
    progress.textContent = `Step ${Math.min(state.index + 1, total)} of ${total}`;

    if (current && group) {
      control.textContent = `Quick check: ${groupNoun(current)}`;
      prompt.textContent = checkHint(current, group.length, device);
      skipButton.textContent = `Set up ${groupNoun(current)} by hand`;
    } else if (current) {
      control.textContent = controlLabel(current);
      prompt.textContent = captureHint(current, state.samples.length);
      skipButton.textContent = 'Skip';
    } else {
      control.textContent = 'All set';
      prompt.textContent = 'Setup complete.';
      skipButton.disabled = true;
    }
    notice.textContent = noticeText(state.notice, state.controls[state.index - 1]);

    captured.replaceChildren(
      ...(Object.keys(state.bindings) as ControlName[])
        .sort((a, b) => ALL_CONTROLS.indexOf(a) - ALL_CONTROLS.indexOf(b))
        .map((c) => el('li', undefined, `${controlLabel(c)}: ${describeBinding(state.bindings[c]!)}`)),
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
