import type { BlockState } from './blocks';

export interface GameVersion {
  label: string;
  dataVersion: number;
}

/** Newest first. Data versions come from minecraft.wiki/w/Data_version. */
export const VERSIONS: readonly GameVersion[] = [
  { label: '26.4', dataVersion: 5136 },
  { label: '26.3', dataVersion: 5023 },
  { label: '26.2', dataVersion: 4903 },
  { label: '26.1.2', dataVersion: 4790 },
  { label: '1.21.11', dataVersion: 4671 },
  { label: '1.21.10', dataVersion: 4556 },
  { label: '1.21.8', dataVersion: 4440 },
  { label: '1.21.5', dataVersion: 4325 },
  { label: '1.21.4', dataVersion: 4189 },
  { label: '1.21.1', dataVersion: 3955 },
  { label: '1.20.6', dataVersion: 3839 },
  { label: '1.20.4', dataVersion: 3700 },
  { label: '1.20.1', dataVersion: 3465 },
  { label: '1.19.4', dataVersion: 3337 },
  { label: '1.18.2', dataVersion: 2975 },
];

export const DEFAULT_VERSION = '1.21.11';

export function findVersion(label: string): GameVersion {
  return VERSIONS.find((v) => v.label === label) ?? VERSIONS.find((v) => v.label === DEFAULT_VERSION)!;
}

export function existsIn(state: { since: number }, version: GameVersion): boolean {
  return state.since <= version.dataVersion;
}

/** Full identifier, accounting for the 1.20.3 rename of `grass` to `short_grass`. */
export function identifierIn(state: BlockState, version: GameVersion): string {
  const name = state.name === 'short_grass' && version.dataVersion < 3698 ? 'grass' : state.name;
  return `minecraft:${name}`;
}

/** Block properties as that version knows them: leaves only became waterloggable in 1.19. */
export function propsIn(state: BlockState, version: GameVersion): [string, string][] {
  const dry = version.dataVersion < 3105 && state.name.endsWith('_leaves');
  return Object.entries(state.props).filter(([key]) => !(dry && key === 'waterlogged'));
}
