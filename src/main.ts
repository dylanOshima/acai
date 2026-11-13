// Browser entry. The only mouse interaction is the click that unlocks audio: Chrome will not
// start an AudioContext without a user gesture, so the context is created inside that click.
import './ui/style.css';
import { createApp, type App } from './app';
import { BINDABLE_ACTIONS, knobLabels } from './control-map/control-map';
import { createSession } from './session/session';
import { render } from './ui/render';

const root = document.getElementById('app');
if (root) {
  let app: App | null = null;

  // Empty grid behind the "click to start" overlay.
  const idle = createSession();
  render(
    root,
    idle,
    knobLabels(idle.mode, { selectedTrack: 0, currentScene: 0, instrumentParams: [], effectParams: [] }),
    {
      deviceConnected: true,
      failedPlugins: [],
      warnings: [],
      started: false,
      recording: null,
      overdubbing: null,
      mapActions: BINDABLE_ACTIONS.map((b) => b.label),
      mapIndex: 0,
    },
  );

  const fail = (e: unknown) => {
    const el = document.createElement('div');
    el.className = 'fatal';
    el.textContent = `Açaí could not start: ${e instanceof Error ? e.message : String(e)}`;
    root.replaceChildren(el);
  };

  const begin = () => {
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      void ctx.resume();
      let storage: Storage | undefined;
      try {
        storage = window.localStorage;
      } catch {
        storage = undefined; // storage blocked: run without persistence
      }
      app = createApp({ root, ctx, storage, scheduleRender: (draw) => requestAnimationFrame(draw) });
      app.start().catch(fail);
    } catch (e) {
      fail(e);
    }
  };
  root.addEventListener('click', begin, { once: true });

  // The autosave is debounced; do not lose the last change when the tab goes away.
  window.addEventListener('pagehide', () => app?.flush());
}
