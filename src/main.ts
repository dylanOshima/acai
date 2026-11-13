// Browser entry. The only mouse interaction is the click that unlocks audio: Chrome will not
// start an AudioContext without a user gesture, so the context is created inside that click.
import './ui/style.css';
import { createApp, type App } from './app';
import { BINDABLE_ACTIONS, knobLabels } from './control-map/control-map';
import { createSession } from './session/session';
import { render } from './ui/render';
import { createFileActions } from './app-export';
import { createPluginRegistry } from './engine/plugins';
import { browserDownload, browserPickFile, mountFileControls, type FileControls } from './ui/file-controls';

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
      const registry = createPluginRegistry();
      let controls: FileControls | null = null;
      const files = createFileActions({ download: browserDownload, pickFile: browserPickFile, registry, onStatus: (s) => controls?.update(s) });
      app = createApp({ root, ctx, storage, registry, sinks: [files.sink], scheduleRender: (draw) => requestAnimationFrame(draw) });
      const bar = document.createElement('div');
      root.before(bar);
      controls = mountFileControls(bar, app, files, browserPickFile);
      app.start().catch(fail);
    } catch (e) {
      fail(e);
    }
  };
  root.addEventListener('click', begin, { once: true });

  // The autosave is debounced; do not lose the last change when the tab goes away.
  window.addEventListener('pagehide', () => app?.flush());
}
