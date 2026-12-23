// Widget registry: discovers widgets/<type>/index.ts and mounts layouts (spec §6 "Widget API").
import type { Action } from '../model';
import type { ThemeTokens } from '../ui/theme';

export type PropSchema = { kind: 'number' | 'string' | 'boolean' | 'enum'; default?: unknown; values?: string[]; bindable?: boolean };

export type LabApi = {
  get(path: string): unknown;
  subscribe(fn: () => void): () => void;
  analysis: { timeDomain(track?: string): Float32Array; spectrum(track?: string): Float32Array; sampleRate: number };
};

export type WidgetContext = {
  props: Record<string, unknown>;
  lab: LabApi;
  dispatch(action: Action): void;
  theme: ThemeTokens;
};

export type WidgetInstance = { update(props: Record<string, unknown>): void; frame?(now: number): void; destroy(): void };

export type WidgetModule = {
  type: string;
  name: string;
  props: Record<string, PropSchema>;
  mount(el: HTMLElement, ctx: WidgetContext): WidgetInstance;
  /** Concept ids (lessons/concepts.json) the visible parts need, given resolved props. */
  concepts?(props: Record<string, unknown>): string[];
  /** Target paths this instance shows as readable numbers (lesson rule: a range a check asks for must be visible). */
  displays?(spec: { props?: Record<string, unknown>; bind?: Record<string, string> }): string[];
};

export type WidgetSpec = { id: string; type: string; props?: Record<string, unknown>; bind?: Record<string, string> };

export type WidgetRegistry = Record<string, WidgetModule>;

export function discoverWidgets(): WidgetRegistry {
  const found = import.meta.glob('/widgets/*/index.ts', { eager: true }) as Record<string, { default?: WidgetModule } & Partial<WidgetModule>>;
  const out: WidgetRegistry = {};
  for (const mod of Object.values(found)) {
    const w = (mod.default ?? mod) as WidgetModule;
    if (w && typeof w.type === 'string' && typeof w.mount === 'function') out[w.type] = w;
  }
  return out;
}

export function schemas(registry: WidgetRegistry = discoverWidgets()): Record<string, { name: string; props: Record<string, PropSchema> }> {
  const out: Record<string, { name: string; props: Record<string, PropSchema> }> = {};
  for (const [type, w] of Object.entries(registry)) out[type] = { name: w.name, props: w.props };
  return out;
}

export type MountedLayout = { frame(now: number): void; destroy(): void };

export function mountLayout(
  host: HTMLElement,
  specs: WidgetSpec[],
  ctx: Omit<WidgetContext, 'props'>,
  registry: WidgetRegistry = discoverWidgets(),
): MountedLayout {
  type Entry = { spec: WidgetSpec; el: HTMLElement; inst: WidgetInstance | null; failed: boolean };
  const entries: Entry[] = [];
  const doc = host.ownerDocument;

  const resolve = (spec: WidgetSpec): Record<string, unknown> => {
    const props: Record<string, unknown> = {};
    const schema = registry[spec.type]?.props ?? {};
    for (const [k, p] of Object.entries(schema)) if (p.default !== undefined) props[k] = p.default;
    Object.assign(props, spec.props ?? {});
    for (const [k, path] of Object.entries(spec.bind ?? {})) props[k] = ctx.lab.get(path);
    return props;
  };

  const fail = (e: Entry, err: unknown): void => {
    if (e.failed) return;
    e.failed = true;
    try { e.inst?.destroy(); } catch { /* ignore */ }
    e.inst = null;
    e.el.replaceChildren();
    const tile = doc.createElement('div');
    tile.className = 'widget-error';
    tile.setAttribute('role', 'alert');
    tile.textContent = `Widget "${e.spec.type}" failed: ${err instanceof Error ? err.message : String(err)}`;
    e.el.appendChild(tile);
  };

  for (const spec of specs) {
    const el = doc.createElement('div');
    el.className = 'widget';
    el.dataset.widget = spec.id;
    host.appendChild(el);
    const e: Entry = { spec, el, inst: null, failed: false };
    entries.push(e);
    const mod = registry[spec.type];
    if (!mod) { fail(e, new Error('unknown widget type')); continue; }
    try { e.inst = mod.mount(el, { ...ctx, props: resolve(spec) }); } catch (err) { fail(e, err); }
  }

  const hasBinds = entries.some((e) => e.spec.bind && Object.keys(e.spec.bind).length > 0);
  const unsubscribe = hasBinds
    ? ctx.lab.subscribe(() => {
        for (const e of entries) {
          if (!e.inst || !e.spec.bind) continue;
          try { e.inst.update(resolve(e.spec)); } catch (err) { fail(e, err); }
        }
      })
    : () => {};

  return {
    frame(now) {
      for (const e of entries) {
        if (!e.inst?.frame) continue;
        try { e.inst.frame(now); } catch (err) { fail(e, err); }
      }
    },
    destroy() {
      unsubscribe();
      for (const e of entries) {
        try { e.inst?.destroy(); } catch { /* ignore */ }
        e.inst = null;
        e.el.remove();
      }
      entries.length = 0;
    },
  };
}
