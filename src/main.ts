// Browser entry. Chrome will not start an AudioContext without a user gesture, so the context
// is created inside the "click to start" gesture; after that the app runs the v2 screen.
import './ui/style.css';
import './ui/screen.css';
import { createApp, type App } from './app';
import { createFileActions } from './app-export';
import { createPluginRegistry } from './engine/plugins';
import { browserDownload, browserPickFile, mountFileControls, type FileControls } from './ui/file-controls';

const root = document.getElementById('app');
if (root) {
  let app: App | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'start-overlay';
  overlay.textContent = 'Click to start Açaí';
  root.replaceChildren(overlay);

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
      app = createApp({
        root,
        ctx,
        storage,
        registry,
        sinks: [files.sink],
        scheduleRender: (draw) => requestAnimationFrame(() => draw()),
        requestFrame: (cb) => requestAnimationFrame(cb),
      });
      // Diagnostics handle for the console and the browser e2e tests (local app, no secrets).
      (window as unknown as { acai?: App }).acai = app;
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
