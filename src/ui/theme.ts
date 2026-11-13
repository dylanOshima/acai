// Phosphor Terminal theme tokens. Values are defined in theme.css on :root;
// these defaults are used when the CSS variables are absent (tests, SSR, canvas-only use).

export type ThemeTokens = {
  bg: string;
  panel: string;
  chip: string;
  line: string;
  teal: string;
  teal2: string;
  txt: string;
  dim: string;
  fontMono: string;
};

export const DEFAULT_TOKENS: ThemeTokens = {
  bg: '#020706',
  panel: '#061010',
  chip: '#0a1614',
  line: '#123430',
  teal: '#4fd1b9',
  teal2: '#2a7d70',
  txt: '#9fe8da',
  dim: '#3f7f74',
  fontMono: '"SF Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", monospace',
};

const CSS_VARS: Record<Exclude<keyof ThemeTokens, 'fontMono'>, string> = {
  bg: '--bg',
  panel: '--panel',
  chip: '--chip',
  line: '--line',
  teal: '--teal',
  teal2: '--teal2',
  txt: '--txt',
  dim: '--dim',
};

/** Read the theme tokens from CSS custom properties on the root element, falling back to defaults. */
export function themeTokens(root?: Element): ThemeTokens {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!el || typeof getComputedStyle !== 'function') return { ...DEFAULT_TOKENS };
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string): string => {
    const v = style.getPropertyValue(name).trim();
    return v ? v : fallback;
  };
  const out = { ...DEFAULT_TOKENS };
  for (const key of Object.keys(CSS_VARS) as Array<keyof typeof CSS_VARS>) {
    out[key] = read(CSS_VARS[key], DEFAULT_TOKENS[key]);
  }
  out.fontMono = read('--font-mono', DEFAULT_TOKENS.fontMono);
  return out;
}

export type TracePoint = { x: number; y: number };

/**
 * Stroke a phosphor-glowing trace through points. Draws a wide faint halo in teal2
 * and then a crisp teal line on top. Leaves the context state as it found it.
 */
export function drawTrace(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<TracePoint>,
  tokens: ThemeTokens = DEFAULT_TOKENS,
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const path = (): void => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  };
  // Halo pass.
  path();
  ctx.strokeStyle = tokens.teal2;
  ctx.lineWidth = 5;
  ctx.shadowColor = tokens.teal2;
  ctx.shadowBlur = 14;
  ctx.stroke();
  // Core pass.
  path();
  ctx.strokeStyle = tokens.teal;
  ctx.lineWidth = 2;
  ctx.shadowColor = tokens.teal;
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.restore();
}
