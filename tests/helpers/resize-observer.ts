// Test stub for ResizeObserver: records instances so tests can fire resize callbacks by hand.
import { expect } from 'vitest';
import type { WidgetInstance } from '../../src/widgets/registry';

type Cb = (entries: { target: Element; contentRect: { width: number; height: number } }[]) => void;

export class StubResizeObserver {
  static instances: StubResizeObserver[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(public cb: Cb) { StubResizeObserver.instances.push(this); }
  observe(t: Element) { this.targets.push(t); }
  unobserve(t: Element) { this.targets = this.targets.filter((x) => x !== t); }
  disconnect() { this.disconnected = true; this.targets = []; }
  fire(width: number, height = 0) {
    this.cb(this.targets.map((target) => ({ target, contentRect: { width, height } })));
  }
}

/** Installs the stub and sets devicePixelRatio; returns a restore function. */
export function installResizeObserver(dpr = 2): () => void {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevRO = g.ResizeObserver;
  const prevDpr = window.devicePixelRatio;
  StubResizeObserver.instances = [];
  g.ResizeObserver = StubResizeObserver;
  Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
  return () => {
    g.ResizeObserver = prevRO;
    Object.defineProperty(window, 'devicePixelRatio', { value: prevDpr, configurable: true });
  };
}

/** Shared assertions: the canvas follows the observed width, DPR aware, min 240x120, and disconnects on destroy. */
export function expectCanvasFollowsResize(el: HTMLElement, inst: WidgetInstance, dpr = 2): void {
  const canvas = el.querySelector('canvas')!;
  const ro = StubResizeObserver.instances.at(-1)!;
  expect(ro).toBeTruthy();
  expect(ro.targets.length).toBe(1);
  ro.fire(600, 300);
  expect(canvas.width).toBe(600 * dpr);
  const h = parseFloat(canvas.style.height);
  expect(h).toBeGreaterThanOrEqual(120);
  expect(canvas.height).toBe(Math.round(h * dpr));
  ro.fire(100, 50);
  expect(canvas.width).toBe(240 * dpr);
  expect(canvas.height).toBe(120 * dpr);
  inst.destroy();
  expect(ro.disconnected).toBe(true);
}
