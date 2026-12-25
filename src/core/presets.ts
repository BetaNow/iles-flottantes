import { layer } from './layers';
import { DEFAULT_PARAMS, type Params } from './params';

export interface Preset {
  label: string;
  changes: Partial<Params>;
}

export const PRESETS: readonly Preset[] = [
  { label: 'Classic', changes: {} },
  {
    label: 'Great spire', changes: {
      radius: 22, stretch: 5, irregularity: 35, hillHeight: 4, depth: 26, taper: 150, centralSpike: 100,
      spikeLength: 42, spikeWidth: 2.5, spikeDensity: 75, rock: layer('gradient', 45, 'stone', 'andesite', 'tuff'), treeDensity: 15,
    },
  },
  {
    label: 'Plateau', changes: {
      radius: 44, irregularity: 60, hillHeight: 12, hillScale: 60, terrace: 3, edgeDrop: 0, depth: 12, taper: 70,
      centralSpike: 20, spikeLength: 16, spikeWidth: 4, spikeDensity: 45, treeDensity: 20,
    },
  },
  {
    label: 'Archipelago', changes: {
      radius: 24, satellites: 7, satelliteSize: 34, satelliteSpread: 35, satelliteHeight: 16, tree: 'birch', vineDensity: 25,
    },
  },
  {
    label: 'Cherry grove', changes: {
      tree: 'cherry', treeDensity: 45, flowerDensity: 35, grassDensity: 35,
      rock: layer('gradient', 45, 'calcite', 'diorite', 'andesite'), vineDensity: 0, hillHeight: 5,
    },
  },
  {
    label: 'Jungle', changes: {
      surface: layer('patches', 35, ['grass_block', 45], ['moss_block', 55]), tree: 'azalea', treeDensity: 60, treeSize: 1.2, grassDensity: 60,
      rock: layer('gradient', 45, 'mossy_cobblestone', 'stone', 'tuff'), vineDensity: 65, vineLength: 14, dripstoneTips: true,
    },
  },
  {
    label: 'Snowy peak', changes: {
      surface: layer('patches', 35, ['snow_block', 88], ['stone', 12]), soil: layer('gradient', 40, 'snow_block'), soilDepth: 2, tree: 'spruce',
      treeDensity: 45, hillHeight: 20, hillScale: 60, rock: layer('gradient', 45, 'stone', 'andesite', 'packed_ice'), vineDensity: 0,
    },
  },
  {
    label: 'Mesa', changes: {
      surface: layer('patches', 35, 'red_sand'), soil: layer('gradient', 40, 'orange_terracotta'), soilDepth: 4,
      rock: layer('gradient', 15, 'terracotta', 'red_terracotta', 'brown_terracotta'), terrace: 3, hillHeight: 14, tree: 'acacia', treeDensity: 12,
      grassDensity: 12, vineDensity: 0,
    },
  },
  {
    label: 'Nether', changes: {
      surface: layer('patches', 35, 'crimson_nylium'), soil: layer('gradient', 40, 'netherrack'),
      rock: layer('gradient', 45, 'netherrack', 'blackstone', 'basalt'),
      ore: 'magma_block', oreDensity: 45, tree: 'crimson', treeDensity: 35, grassDensity: 40, vineDensity: 0,
      spikeLength: 30, spikeWidth: 2.5, spikeDensity: 75,
    },
  },
];

/** A preset sets everything but the seed, so the same coastline can be compared across looks. */
export function applyPreset(preset: Preset, seed: string): Params {
  return { ...DEFAULT_PARAMS, ...preset.changes, seed };
}
