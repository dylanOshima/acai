import type { EffectPlugin, InstrumentPlugin, Plugin } from '../types';

export type PluginFailure = { id: string; name: string; phase: 'load' | 'create' | 'invalid'; error: string };

export type PluginRegistry = {
  /** Awaits each plugin's optional load(ctx), then trial-creates (and disposes) an instance. */
  load(ctx: BaseAudioContext): Promise<void>;
  getInstrument(id: string): InstrumentPlugin | undefined;
  getEffect(id: string): EffectPlugin | undefined;
  /** Healthy plugins only (after load). */
  list(): Plugin[];
  /** Plugins that threw in load or create (skipped; shown on screen). */
  failures(): PluginFailure[];
};

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// Discovered at build time. Each plugins/<name>/index.ts default-exports a Plugin (or Plugin[]).
// An empty or missing plugins/ dir yields {}.
const globbed = import.meta.glob('../../plugins/*/index.ts', { eager: true }) as Record<
  string,
  { default?: Plugin | Plugin[] }
>;

export function discoverPlugins(): Plugin[] {
  return Object.values(globbed).flatMap((m) => (m.default === undefined ? [] : [m.default].flat()));
}

/** `plugins` defaults to the glob-discovered set; tests pass an explicit list. */
export function createPluginRegistry(plugins: Plugin[] = discoverPlugins()): PluginRegistry {
  let good: Plugin[] = [];
  let bad: PluginFailure[] = [];

  async function load(ctx: BaseAudioContext): Promise<void> {
    const ok: Plugin[] = [];
    const failed: PluginFailure[] = [];
    const seen = new Set<string>();
    for (const [i, plugin] of plugins.entries()) {
      const id = plugin?.id ?? `#${i}`;
      const name = plugin?.name ?? id;
      if (!plugin || typeof plugin.create !== 'function' || (plugin.kind !== 'instrument' && plugin.kind !== 'effect')) {
        failed.push({ id, name, phase: 'invalid', error: 'not a valid plugin' });
        continue;
      }
      if (seen.has(plugin.id)) {
        failed.push({ id, name, phase: 'invalid', error: 'duplicate plugin id' });
        continue;
      }
      let phase: 'load' | 'create' = 'load';
      try {
        await plugin.load?.(ctx);
        phase = 'create';
        const inst = plugin.create(ctx);
        inst.dispose();
        seen.add(plugin.id);
        ok.push(plugin);
      } catch (e) {
        failed.push({ id, name, phase, error: messageOf(e) });
      }
    }
    good = ok;
    bad = failed;
  }

  return {
    load,
    getInstrument: (id) => good.find((p): p is InstrumentPlugin => p.kind === 'instrument' && p.id === id),
    getEffect: (id) => good.find((p): p is EffectPlugin => p.kind === 'effect' && p.id === id),
    list: () => [...good],
    failures: () => [...bad],
  };
}
