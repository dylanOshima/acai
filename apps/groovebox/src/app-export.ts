// Export (current pattern) and file handling behind an ActionSink. Browser effects (download, file picker) are
// injected so tests can observe the bytes; nothing here touches the reducer except loadProject.
import { exportMidi } from './export/midi';
import { exportWav, type OfflineCtor } from './export/wav';
import type { PluginRegistry } from './engine/plugins';
import { parseProject, serializeProject } from './session/storage';
import type { ActionSink, App } from './app';

export type DownloadSink = (filename: string, bytes: Uint8Array, mime: string) => void;

export type FileStatus = { kind: 'idle' | 'ok' | 'error'; message: string };

export type FileActionsOptions = {
  download: DownloadSink;
  registry: PluginRegistry;
  OfflineAudioContext?: OfflineCtor;
  /** Opens a file picker and resolves with the file text, or null if cancelled. Used by a `loadProject` action that carries no project. */
  pickFile?: () => Promise<string | null>;
  /** Called whenever the status changes, so the UI can redraw its banner. */
  onStatus?: (s: FileStatus) => void;
};

export type FileActions = {
  sink: ActionSink;
  status(): FileStatus;
  /** Parse a project file's text; on failure keep the current project and set an error status. */
  loadText(app: App, text: string): void;
};

const enc = new TextEncoder();

export function createFileActions(opts: FileActionsOptions): FileActions {
  let current: FileStatus = { kind: 'idle', message: '' };
  const set = (kind: FileStatus['kind'], message: string) => {
    current = { kind, message };
    opts.onStatus?.(current);
  };
  const fail = (what: string, e: unknown) => set('error', `${what} failed: ${e instanceof Error ? e.message : String(e)}`);

  const sink: ActionSink = (action, app) => {
    try {
      switch (action.type) {
        case 'saveProject':
          opts.download('project.acai.json', enc.encode(serializeProject(app.getState().project)), 'application/json');
          set('ok', 'Project saved');
          break;
        case 'loadProject':
          // A project-carrying action is the result of a load (see loadText); only a bare one asks for a file.
          if (!action.project && opts.pickFile) {
            void opts.pickFile().then(
              (text) => {
                if (text !== null) files.loadText(app, text);
              },
              (e) => fail('Load', e),
            );
          }
          break;
        case 'exportMidi': {
          const s = app.getState();
          opts.download('pattern.mid', exportMidi(s.project, s.project.current), 'audio/midi');
          set('ok', 'MIDI exported');
          break;
        }
        case 'exportWav': {
          const state = app.getState();
          exportWav(state, opts.registry, {
            ...(action.seconds !== undefined ? { seconds: action.seconds } : {}),
            ...(opts.OfflineAudioContext ? { OfflineAudioContext: opts.OfflineAudioContext } : {}),
          }).then(
            (bytes) => {
              opts.download('pattern.wav', bytes, 'audio/wav');
              set('ok', 'WAV exported');
            },
            (e) => fail('WAV export', e),
          );
          break;
        }
      }
    } catch (e) {
      fail(action.type === 'saveProject' ? 'Save' : 'Export', e);
    }
  };

  const files: FileActions = {
    sink,
    status: () => current,
    loadText(app, text) {
      try {
        app.dispatch({ type: 'loadProject', project: parseProject(text) });
        set('ok', 'Project loaded');
      } catch (e) {
        fail('Load', e);
      }
    },
  };
  return files;
}
