// Human-readable value of a lesson target ("0.05 s", "440 Hz", "+7 st", "0.50π").
const SECONDS = new Set(['attack', 'decay', 'release', 'time', 'delayTime']);
const HERTZ = new Set(['freq', 'cutoff', 'lfoRate']);
const INTEGER = new Set(['harmonics', 'wave', 'follow', 'ftype', 'lfoTarget']);

const trim = (n: number, digits: number): string => n.toFixed(digits);

export function formatTargetValue(path: string, value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const leaf = path.split('.').pop() ?? '';
  if (path === 'transport.tempo') return `${Math.round(value)} BPM`;
  if (leaf === 'transpose') { const v = Math.round(value); return `${v > 0 ? '+' : ''}${v} st`; }
  if (leaf === 'phase') return `${trim(value / Math.PI, 2)}π`;
  if (SECONDS.has(leaf)) return `${trim(value, 2)} s`;
  if (HERTZ.has(leaf)) return `${value >= 1000 ? Math.round(value) : trim(value, 1)} Hz`;
  if (INTEGER.has(leaf)) return String(Math.round(value));
  return trim(value, 2);
}
