// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { OfflineAudioContext, AudioContext } from 'node-web-audio-api';
import fm4 from '../plugins/fm4';
import { createApp } from '../src/app';
import { createFileActions } from '../src/app-export';
import { createPluginRegistry } from '../src/engine/plugins';
import { exportMidi } from '../src/export/midi';
import type { OfflineCtor } from '../src/export/wav';
import { serializeProject } from '../src/session/storage';
import { mountFileControls } from '../src/ui/file-controls';
import type { Clip } from '../src/types';

const clip: Clip = {
  length: 1, events: [{ t: 0.1, dur: 0.3, note: 60, vel: 100 }],
  volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0,
};
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));

async function rig(pickFile?: () => Promise<string | null>) {
  const registry = createPluginRegistry([fm4]);
  const downloads: { name: string; bytes: Uint8Array; mime: string }[] = [];
  const files = createFileActions({
    download: (name, bytes, mime) => downloads.push({ name, bytes, mime }),
    registry,
    OfflineAudioContext: OfflineAudioContext as unknown as OfflineCtor,
    ...(pickFile ? { pickFile } : {}),
  });
  const root = document.createElement('div');
  const app = createApp({
    root, ctx: new AudioContext() as unknown as BaseAudioContext, registry, tickMs: 0,
    requestAccess: undefined, sinks: [files.sink],
  });
  await app.start();
  app.dispatch({ type: 'setClip', track: 0, scene: 0, clip });
  return { app, files, downloads };
}

describe('app export and files', () => {
  it('saveProject downloads the serialised project', async () => {
    const { app, downloads } = await rig();
    app.dispatch({ type: 'saveProject' });
    expect(downloads).toHaveLength(1);
    expect(new TextDecoder().decode(downloads[0]!.bytes)).toBe(serializeProject(app.getState().project));
    app.dispose();
  });

  it('exportMidi downloads the scene as a MIDI file', async () => {
    const { app, downloads } = await rig();
    app.dispatch({ type: 'exportMidi' });
    const s = app.getState();
    expect(downloads[0]!.bytes).toEqual(exportMidi(s.project, s.currentScene));
    expect(ascii(downloads[0]!.bytes, 0, 4)).toBe('MThd');
    app.dispose();
  });

  it('exportWav downloads a RIFF/WAVE file', async () => {
    const { app, downloads, files } = await rig();
    app.dispatch({ type: 'exportWav', seconds: 1 });
    await new Promise((r) => setTimeout(r, 500));
    expect(downloads).toHaveLength(1);
    expect(ascii(downloads[0]!.bytes, 0, 4)).toBe('RIFF');
    expect(ascii(downloads[0]!.bytes, 8, 4)).toBe('WAVE');
    expect(files.status().kind).toBe('ok');
    app.dispose();
  });

  it('loads a saved project', async () => {
    const { app, files } = await rig();
    const other = { ...app.getState().project, tempo: 99 };
    files.loadText(app, serializeProject(other));
    expect(app.getState().project.tempo).toBe(99);
    expect(files.status().kind).toBe('ok');
    app.dispose();
  });

  it('a corrupt file keeps the current project and shows an error banner', async () => {
    const { app, files } = await rig();
    const before = app.getState();
    const host = document.createElement('div');
    const ui = mountFileControls(host, app, files, async () => null);
    files.loadText(app, '{not json');
    expect(app.getState()).toBe(before);
    expect(files.status().kind).toBe('error');
    ui.update(files.status());
    expect(host.querySelector<HTMLElement>('.file-status')!.hidden).toBe(false);
    expect(host.querySelector('.file-status')!.textContent).toMatch(/Load failed/);
    app.dispose();
  });

  it('buttons dispatch the actions', async () => {
    const { app, files, downloads } = await rig();
    const host = document.createElement('div');
    mountFileControls(host, app, files, async () => null);
    host.querySelectorAll('button')[2]!.click();
    expect(downloads[0]!.name).toMatch(/\.acai\.json$/);
    app.dispose();
  });

  it('a bare loadProject action opens the picker and replaces the project', async () => {
    const { app, files } = await rig();
    const other = { ...app.getState().project, tempo: 77 };
    const r = await rig(async () => serializeProject(other));
    r.app.dispatch({ type: 'loadProject' });
    await new Promise((res) => setTimeout(res, 0));
    expect(r.app.getState().project.tempo).toBe(77);
    expect(r.files.status().kind).toBe('ok');
    app.dispose();
    r.app.dispose();
    expect(files.status().kind).toBe('idle');
  });

  it('a bare loadProject action with corrupt bytes keeps state and sets an error', async () => {
    const r = await rig(async () => '{not json');
    const before = r.app.getState();
    r.app.dispatch({ type: 'loadProject' });
    await new Promise((res) => setTimeout(res, 0));
    expect(r.app.getState().project).toBe(before.project);
    expect(r.files.status().kind).toBe('error');
    expect(r.files.status().message).toMatch(/Load failed/);
    r.app.dispose();
  });

  it('a cancelled picker changes nothing', async () => {
    const r = await rig(async () => null);
    const before = r.app.getState();
    r.app.dispatch({ type: 'loadProject' });
    await new Promise((res) => setTimeout(res, 0));
    expect(r.app.getState().project).toBe(before.project);
    expect(r.files.status().kind).toBe('idle');
    r.app.dispose();
  });
});
