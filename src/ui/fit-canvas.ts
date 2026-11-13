// Sizes a widget canvas to its container (spec §3.3): width follows the observed element,
// height follows from the aspect ratio, both at least MIN_W x MIN_H CSS px. The backing store
// is scaled by devicePixelRatio and the context transform is set so drawing uses CSS px.

export const MIN_W = 240;
export const MIN_H = 120;

export type CanvasSize = { w: number; h: number };

export type FitCanvasOptions = {
  /** width / height; default 2.4 (the old 480x200). */
  aspect?: number;
  /** Max CSS height in px; default 360. */
  maxH?: number;
  /** Called after each resize with the new CSS size, to redraw. */
  onResize: (size: CanvasSize) => void;
};

export type FitCanvas = {
  size(): CanvasSize;
  /** 2D context with the DPR transform applied, or null (e.g. jsdom). */
  context(): CanvasRenderingContext2D | null;
  disconnect(): void;
};

const dpr = () => {
  const d = (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  return typeof d === 'number' && d > 0 ? d : 1;
};

export function fitCanvas(canvas: HTMLCanvasElement, container: Element, opts: FitCanvasOptions): FitCanvas {
  const aspect = opts.aspect ?? 2.4;
  const maxH = Math.max(opts.maxH ?? 360, MIN_H);
  let size: CanvasSize = { w: 0, h: 0 };
  let ratio = 1;

  const apply = (width: number) => {
    const w = Math.max(MIN_W, Math.round(width || 0));
    const h = Math.min(maxH, Math.max(MIN_H, Math.round(w / aspect)));
    ratio = dpr();
    size = { w, h };
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    canvas.style.height = `${h}px`;
  };

  apply((container as HTMLElement).clientWidth || 480);

  const RO = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  let ro: ResizeObserver | null = null;
  if (typeof RO === 'function') {
    ro = new RO((entries) => {
      const e = entries[entries.length - 1];
      if (!e) return;
      const width = e.contentRect.width;
      if (Math.max(MIN_W, Math.round(width)) === size.w && dpr() === ratio) return;
      apply(width);
      opts.onResize(size);
    });
    ro.observe(container);
  }

  return {
    size: () => size,
    context() {
      const g = canvas.getContext('2d') as CanvasRenderingContext2D | null;
      g?.setTransform(ratio, 0, 0, ratio, 0, 0);
      return g;
    },
    disconnect() { ro?.disconnect(); ro = null; },
  };
}
