// On-screen Export MIDI / Export WAV / Save / Load buttons and a status banner. Lives in its own
// element beside the app root because the app redraws the root wholesale.
import type { App } from '../app';
import type { FileActions, FileStatus } from '../app-export';

export type FilePicker = () => Promise<string | null>;

export function browserDownload(filename: string, bytes: Uint8Array, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function browserPickFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, () => resolve(null));
    };
    input.click();
  });
}

export type FileControls = { update(s: FileStatus): void };

export function mountFileControls(host: HTMLElement, app: App, files: FileActions, pick: FilePicker): FileControls {
  const doc = host.ownerDocument;
  const bar = doc.createElement('div');
  bar.className = 'file-controls';
  const banner = doc.createElement('div');
  banner.className = 'banner file-status';
  banner.hidden = true;
  const button = (label: string, onClick: () => void) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    bar.append(b);
  };
  button('Export MIDI', () => app.dispatch({ type: 'exportMidi' }));
  button('Export WAV', () => app.dispatch({ type: 'exportWav' }));
  button('Save project', () => app.dispatch({ type: 'saveProject' }));
  button('Load project', () => {
    void pick().then((text) => {
      if (text !== null) files.loadText(app, text);
    });
  });
  host.replaceChildren(bar, banner);
  return {
    update(s) {
      banner.hidden = s.kind !== 'error';
      banner.textContent = s.kind === 'error' ? s.message : '';
    },
  };
}
