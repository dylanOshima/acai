// Feature registry and capability algebra (spec §5). Pure.

export const STATIC_FEATURES: readonly string[] = [
  'view.track', 'view.step', 'view.sound', 'view.fx', 'view.learn', 'view.map',
  'track.select', 'track.mute', 'track.volume', 'track.solo', 'track.transpose',
  'pattern.select', 'pattern.bars',
  'step.edit', 'step.vel', 'step.len',
  'rec.live',
  'transport.tempo',
  'ui.explore-all',
];

export interface PluginMeta {
  id: string;
  params: ReadonlyArray<{ id: string }>;
}

export const instrumentFeatures = (plugins: ReadonlyArray<{ id: string }>): string[] =>
  plugins.map((p) => `instrument.${p.id}`);

export const effectFeatures = (plugins: ReadonlyArray<{ id: string }>): string[] =>
  plugins.map((p) => `effect.${p.id}`);

export const paramFeatures = (plugins: ReadonlyArray<PluginMeta>): string[] =>
  plugins.flatMap((p) => p.params.map((q) => `param.${p.id}.${q.id}`));

export const widgetFeatures = (types: readonly string[]): string[] =>
  types.map((t) => `widget.${t}`);

export interface Registry {
  readonly ids: ReadonlySet<string>;
  readonly all: string[];
  isKnown(id: string): boolean;
}

export interface RegistryInput {
  instruments?: ReadonlyArray<PluginMeta>;
  effects?: ReadonlyArray<PluginMeta>;
  widgets?: readonly string[];
}

export function buildRegistry(input: RegistryInput = {}): Registry {
  const instruments = input.instruments ?? [];
  const effects = input.effects ?? [];
  const all = [
    ...STATIC_FEATURES,
    ...instrumentFeatures(instruments),
    ...effectFeatures(effects),
    ...paramFeatures(instruments),
    ...paramFeatures(effects),
    ...widgetFeatures(input.widgets ?? []),
  ];
  const ids = new Set(all);
  return { ids, all: [...ids], isKnown: (id) => ids.has(id) };
}

export interface CapabilityInput {
  baseline: Iterable<string>;
  unlocked: Iterable<string>;
  exploreAll?: boolean;
  lessonScope?: Iterable<string> | null;
  /** Features granted by lesson steps so far; usable (has) while the lesson runs, but not learned. */
  grants?: Iterable<string>;
  all: Iterable<string>;
}

export interface Capabilities {
  has(id: string): boolean;
  learned(id: string): boolean;
}

export function capabilities(input: CapabilityInput): Capabilities {
  const learnedSet = new Set<string>([...input.baseline, ...input.unlocked]);
  const all = new Set<string>(input.all);
  const grants = new Set<string>(input.grants ?? []);
  const scope = input.lessonScope ? new Set<string>(input.lessonScope) : null;
  return {
    has(id) {
      if (input.exploreAll) return all.has(id);
      if (!learnedSet.has(id) && !grants.has(id)) return false;
      return scope ? scope.has(id) : true;
    },
    learned: (id) => learnedSet.has(id),
  };
}
