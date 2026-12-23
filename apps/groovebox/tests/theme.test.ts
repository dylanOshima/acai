// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { themeTokens, DEFAULT_TOKENS, drawTrace } from '../src/ui/theme';

const css = readFileSync(resolve(__dirname, '../src/ui/theme.css'), 'utf8');

const TOKEN_NAMES = ['--bg', '--panel', '--chip', '--line', '--teal', '--teal2', '--txt', '--dim'];

describe('themeTokens', () => {
  it('returns the Phosphor Terminal defaults in jsdom when no CSS variables are set', () => {
    expect(themeTokens()).toEqual({
      bg: '#020706',
      panel: '#061010',
      chip: '#0a1614',
      line: '#123430',
      teal: '#4fd1b9',
      teal2: '#2a7d70',
      txt: '#9fe8da',
      dim: '#3f7f74',
      fontMono: expect.any(String),
    });
    expect(DEFAULT_TOKENS.teal).toBe('#4fd1b9');
  });

  it('reads CSS custom properties from the root element when set', () => {
    document.documentElement.style.setProperty('--teal', '#ff0000');
    try {
      expect(themeTokens().teal).toBe('#ff0000');
    } finally {
      document.documentElement.style.removeProperty('--teal');
    }
  });
});

describe('theme.css', () => {
  it('defines every token on :root', () => {
    for (const name of TOKEN_NAMES) {
      expect(css).toMatch(new RegExp(`:root\\s*{[^}]*${name}\\s*:`));
    }
  });

  it('contains a prefers-reduced-motion block', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });

  it('contains the glow text-shadow, scanline overlay and vignette', () => {
    expect(css).toMatch(/text-shadow/);
    expect(css).toMatch(/\.scanlines|\.crt-overlay/);
    expect(css).toMatch(/radial-gradient/);
  });
});

describe('drawTrace', () => {
  it('strokes a path through the points using the teal token with a glow', () => {
    const ctx = {
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(),
      strokeStyle: '', lineWidth: 0, shadowColor: '', shadowBlur: 0, lineJoin: '', lineCap: '',
    };
    drawTrace(ctx as unknown as CanvasRenderingContext2D, [{ x: 0, y: 0 }, { x: 10, y: 5 }], DEFAULT_TOKENS);
    expect(ctx.moveTo).toHaveBeenCalledWith(0, 0);
    expect(ctx.lineTo).toHaveBeenCalledWith(10, 5);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.shadowBlur).toBeGreaterThan(0);
    expect(ctx.shadowColor).toBe(DEFAULT_TOKENS.teal);
  });

  it('is a no-op for fewer than two points', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
    drawTrace(ctx as unknown as CanvasRenderingContext2D, [{ x: 0, y: 0 }], DEFAULT_TOKENS);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });
});
