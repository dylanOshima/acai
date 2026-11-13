// Sizes a widget canvas to its container (spec §3.3): width follows the observed element,
// height follows from the aspect ratio, capped by the height the widget's screen cell leaves
// (so the lesson screen fits the window), both at least MIN_W x MIN_H CSS px. The backing store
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
  // In a screen layout the widget's cell (.widget) gets its height from the page grid, so the
  // canvas also fits the height left in the cell (the screen fits the window, spec §4.3).
  // Observing the cell, not the canvas's parent, keeps that size independent of the canvas.
  const cell = container.closest('.widget') as HTMLElement | null;
  const observed: Element = cell ?? container;

  /** Height the cell leaves for the canvas: its content height minus the widget's other content. */
  const roomH = (cellH: number): number => {
    if (!cell || !(cellH > 0)) return Infinity;
    const other = container.getBoundingClientRect().height - canvas.getBoundingClientRect().height;
    return Math.floor(cellH - Math.max(0, other));
  };
  const cellContentH = () => {
    if (!cell) return 0;
    const cs = cell.ownerDocument.defaultView?.getComputedStyle(cell);
    const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    return cell.clientHeight - pad;
  };

  const apply = (width: number, cellH: number) => {
    const w = Math.max(MIN_W, Math.round(width || 0));
    const h = Math.max(MIN_H, Math.min(maxH, roomH(cellH), Math.round(w / aspect)));
    ratio = dpr();
    size = { w, h };
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    canvas.style.height = `${h}px`;
  };

  apply((container as HTMLElement).clientWidth || 480, cellContentH());

  const RO = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
  let ro: ResizeObserver | null = null;
  let lastCellH = -1;
  if (typeof RO === 'function') {
    ro = new RO((entries) => {
      const e = entries[entries.length - 1];
      if (!e) return;
      const width = e.contentRect.width;
      const cellH = cell ? e.contentRect.height : 0;
      if (Math.max(MIN_W, Math.round(width)) === size.w && dpr() === ratio && Math.round(cellH) === lastCellH) return;
      lastCellH = Math.round(cellH);
      apply(width, cellH);
      opts.onResize(size);
    });
    ro.observe(observed);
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
