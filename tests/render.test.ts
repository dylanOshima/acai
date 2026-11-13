// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, type RenderStatus } from '../src/ui/render';
import { createSession, type SessionState } from '../src/session/session';
import type { Clip } from '../src/types';

const clip: Clip = { length: 2, events: [], volume: 1, sync: false, quantize: 0, lengthScale: 1, transpose: 0 };
const labels = ['Volume', 'Sync', 'Quantize', 'Length', 'Transpose', '', '', 'Tempo'];
const status = (o: Partial<RenderStatus> = {}): RenderStatus => ({
  deviceConnected: true, failedPlugins: [], warnings: [], started: true,
  recording: null, overdubbing: null, mapActions: [], mapIndex: 0, ...o,
});
let root: HTMLElement;
beforeEach(() => { root = document.createElement('div'); });
const cell = (t: number, s: number) => root.querySelector(`.cell[data-track="${t}"][data-scene="${s}"]`)!;

describe('render', () => {
  it('draws 64 cells', () => {
    render(root, createSession(), labels, status());
    expect(root.querySelectorAll('.cell').length).toBe(64);
  });
  it('marks clip states', () => {
    const s: SessionState = createSession();
    for (let t = 0; t < 4; t++) s.project.tracks[t].clips[0] = clip;
    s.clipPlay[1] = 0;
    render(root, s, labels, status({ recording: { track: 4, scene: 0 }, overdubbing: { track: 2, scene: 0 } }));
    expect(cell(7, 7).classList.contains('empty')).toBe(true);
    expect(cell(0, 0).classList.contains('stopped')).toBe(true);
    expect(cell(1, 0).classList.contains('playing')).toBe(true);
    expect(cell(4, 0).classList.contains('recording')).toBe(true);
    expect(cell(2, 0).classList.contains('overdubbing')).toBe(true);
  });
  it('highlights selected track and current scene', () => {
    const s = createSession();
    s.selectedTrack = 3; s.currentScene = 5;
    render(root, s, labels, status());
    expect(root.querySelectorAll('.track-head.selected').length).toBe(1);
    expect(root.querySelector('.track-head.selected')!.getAttribute('data-track')).toBe('3');
    expect(root.querySelector('.scene-head.current')!.getAttribute('data-scene')).toBe('5');
    expect(cell(3, 0).classList.contains('selected')).toBe(true);
    expect(cell(0, 5).classList.contains('current')).toBe(true);
  });
  it('shows mode, tempo and knob labels', () => {
    render(root, createSession(), labels, status());
    expect(root.querySelector('.mode')!.textContent).toContain('clip');
    expect(root.querySelector('.tempo')!.textContent).toContain('120');
    const k = [...root.querySelectorAll('.knob-label')].map((e) => e.textContent);
    expect(k).toEqual(labels);
  });
  it('shows map action list in map mode only', () => {
    const s = createSession(); s.mode = 'map';
    render(root, s, labels, status({ mapActions: ['A', 'B', 'C'], mapIndex: 1 }));
    expect(root.querySelectorAll('.map-action').length).toBe(3);
    expect(root.querySelector('.map-action.selected')!.textContent).toBe('B');
    render(root, createSession(), labels, status({ mapActions: ['A'] }));
    expect(root.querySelector('.map-actions')).toBeNull();
  });
  it('shows banners and start overlay, none when healthy', () => {
    render(root, createSession(), labels, status());
    expect(root.querySelector('.banner')).toBeNull();
    expect(root.querySelector('.start-overlay')).toBeNull();
    render(root, createSession(), labels, status({
      deviceConnected: false, failedPlugins: ['fm4'], warnings: ['careful'], started: false,
    }));
    expect(root.querySelector('.banner.disconnected')).not.toBeNull();
    expect(root.querySelector('.banner.plugins')!.textContent).toContain('fm4');
    expect(root.querySelector('.banner.warning')!.textContent).toContain('careful');
    expect(root.querySelector('.start-overlay')).not.toBeNull();
  });
});
