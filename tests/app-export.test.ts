import { describe, expect, it, vi } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import type { App } from '../src/app';
import { createFileActions } from '../src/app-export';
import { createPluginRegistry } from '../src/engine/plugins';
import { exportMidi } from '../src/export/midi';
import type { OfflineCtor } from '../src/export/wav';
import type { Action } from '../src/model';
import { createProject, createSession, reduce, type SessionState } from '../src/session/session';

// Keep this test independent of the storage format (rewritten separately).
vi.mock('../src/session/storage', () => ({
  serializeProject: (p: unknown) => JSON.stringify(p),
  parseProject: (t: string) => JSON.parse(t),
}));

const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));

// Minimal App: real reducer, sinks run after each action.
function rig(pickFile?: () => Promise<string | null>) {
  const downloads: { name: string; bytes: Uint8Array; mime: string }[] = [];
  const files = createFileActions({
    download: (name, bytes, mime) => downloads.push({ name, bytes, mime }),
    registry: createPluginRegistry([fm4]),
    OfflineAudioContext: OfflineAudioContext as unknown as OfflineCtor,
    ...(pickFile ? { pickFile } : {}),
  });
  const p = createProject();
  p.tracks[0].instrument = { id: 'fm4', params: {} };
  p.patterns[0].lanes[0] = [{ step: 0, note: 60, vel: 100, len: 4 }];
  let state: SessionState = createSession(p);
  const app = {
    getState: () => state,
    dispatch(a: Action) {
      state = reduce(state, a);
      files.sink(a, app);
    },
  } as unknown as App;
  return { app, files, downloads };
}

describe('app export and files', () => {
  it('saveProject downloads the serialised project', () => {
    const { app, downloads, files } = rig();
    app.dispatch({ type: 'saveProject' });
    expect(downloads[0]!.name).toBe('project.acai.json');
    expect(JSON.parse(new TextDecoder().decode(downloads[0]!.bytes))).toEqual(app.getState().project);
    expect(files.status().kind).toBe('ok');
  });

  it('exportMidi downloads the current pattern as a MIDI file', () => {
    const { app, downloads } = rig();
    app.dispatch({ type: 'exportMidi' });
    const s = app.getState();
    expect(downloads[0]!.name).toBe('pattern.mid');
    expect(downloads[0]!.bytes).toEqual(exportMidi(s.project, s.project.current));
    expect(ascii(downloads[0]!.bytes, 0, 4)).toBe('MThd');
  });

  it('exportWav downloads a RIFF/WAVE file', async () => {
    const { app, downloads, files } = rig();
    app.dispatch({ type: 'exportWav', seconds: 1 });
    await vi.waitFor(() => expect(downloads).toHaveLength(1), { timeout: 5000 });
    expect(downloads[0]!.name).toBe('pattern.wav');
    expect(ascii(downloads[0]!.bytes, 0, 4)).toBe('RIFF');
    expect(ascii(downloads[0]!.bytes, 8, 4)).toBe('WAVE');
    expect(files.status().kind).toBe('ok');
  });

  it('loads a saved project', () => {
    const { app, files } = rig();
    files.loadText(app, JSON.stringify({ ...app.getState().project, tempo: 99 }));
    expect(app.getState().project.tempo).toBe(99);
    expect(files.status().kind).toBe('ok');
  });

  it('a corrupt file keeps the current project and sets an error', () => {
    const { app, files } = rig();
    const before = app.getState();
    files.loadText(app, '{not json');
    expect(app.getState()).toBe(before);
    expect(files.status().kind).toBe('error');
    expect(files.status().message).toMatch(/Load failed/);
  });

  it('a bare loadProject action opens the picker and replaces the project', async () => {
    const base = rig();
    const other = JSON.stringify({ ...base.app.getState().project, tempo: 77 });
    const p = rig(async () => other);
    p.app.dispatch({ type: 'loadProject' });
    await vi.waitFor(() => expect(p.app.getState().project.tempo).toBe(77));
    expect(p.files.status().kind).toBe('ok');
  });

  it('a corrupt pick keeps state; a cancelled pick changes nothing', async () => {
    const bad = rig(async () => '{not json');
    const before = bad.app.getState();
    bad.app.dispatch({ type: 'loadProject' });
    await vi.waitFor(() => expect(bad.files.status().kind).toBe('error'));
    expect(bad.app.getState().project).toBe(before.project);

    const none = rig(async () => null);
    none.app.dispatch({ type: 'loadProject' });
    await new Promise((r) => setTimeout(r, 0));
    expect(none.files.status().kind).toBe('idle');
  });
});
