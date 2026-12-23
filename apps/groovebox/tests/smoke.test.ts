// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { OfflineAudioContext } from 'node-web-audio-api';
import { createApp } from '../src/app';

// jsdom has no canvas: widgets draw nothing.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];

describe('smoke', () => {
  it('constructs an OfflineAudioContext and renders', async () => {
    const ctx = new OfflineAudioContext(2, 4410, 44100);
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start(0);
    const buf = await ctx.startRendering();
    expect(buf.length).toBe(4410);
    expect(buf.sampleRate).toBe(44100);
  });

  it('starts the v2 app with the discovered plugins, widgets and bundled lessons, without MIDI', async () => {
    const root = document.createElement('div');
    const app = createApp({
      root,
      ctx: new OfflineAudioContext(2, 4410, 44100) as unknown as BaseAudioContext,
      requestAccess: undefined,
      tickMs: 0,
      keyTarget: new EventTarget(),
    });
    await app.start();
    const s = app.status();
    // (the sampler cannot fetch its samples under Node; it is skipped and listed, not fatal)
    expect(s.failedPlugins).not.toContain('Lab');
    expect(s.source).toBe('screen');
    expect(root.querySelectorAll('.view-tab').length).toBe(6);
    expect(root.querySelectorAll('.kn[data-knob]').length).toBe(8);
    expect(root.querySelectorAll('.mpk-knob[data-knob]').length).toBe(8);
    expect(root.querySelectorAll('.pd[data-pad]').length).toBe(16);
    expect(root.querySelectorAll('.mpk-pad[data-pad]').length).toBe(8);
    expect(root.querySelector('.start-prompt')).not.toBeNull();
    expect(app.capabilities().has('instrument.lab')).toBe(true);

    app.dispatch({ type: 'lessonStart', lessonId: 'u01-sound-as-a-wave' });
    expect(app.status().lesson?.id).toBe('u01-sound-as-a-wave');
    app.frame(16);
    expect(root.querySelector('[data-widget="scope"]')).not.toBeNull();
    app.dispose();
  });
});
