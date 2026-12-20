import { DEFAULT_PARAMS, type Params } from './params';

export interface Preset {
  label: string;
  changes: Partial<Params>;
}

export const PRESETS: readonly Preset[] = [
  { label: 'Classique', changes: {} },
  {
    label: 'Grande flèche', changes: {
      radius: 22, stretch: 5, irregularity: 35, hillHeight: 4, depth: 26, taper: 150, centralSpike: 100,
      spikeLength: 42, spikeWidth: 2.5, spikeDensity: 75, rockMid: 'andesite', rockLow: 'tuff', treeDensity: 15,
    },
  },
  {
    label: 'Plateau', changes: {
      radius: 44, irregularity: 60, hillHeight: 12, hillScale: 60, terrace: 3, edgeDrop: 0, depth: 12, taper: 70,
      centralSpike: 20, spikeLength: 16, spikeWidth: 4, spikeDensity: 45, treeDensity: 20,
    },
  },
  {
    label: 'Archipel', changes: {
      radius: 24, satellites: 7, satelliteSize: 34, satelliteSpread: 35, satelliteHeight: 16, tree: 'birch', vineDensity: 25,
    },
  },
  {
    label: 'Cerisaie', changes: {
      surface: 'grass_block', tree: 'cherry', treeDensity: 45, flowerDensity: 35, grassDensity: 35,
      rockTop: 'calcite', rockMid: 'diorite', rockLow: 'andesite', vineDensity: 0, hillHeight: 5,
    },
  },
  {
    label: 'Jungle', changes: {
      surfaceAlt: 'moss_block', surfaceAltAmount: 55, tree: 'azalea', treeDensity: 60, treeSize: 1.2, grassDensity: 60,
      rockTop: 'mossy_cobblestone', rockMid: 'stone', rockLow: 'tuff', vineDensity: 65, vineLength: 14, dripstoneTips: true,
    },
  },
  {
    label: 'Sommet enneigé', changes: {
      surface: 'snow_block', surfaceAlt: 'stone', surfaceAltAmount: 12, soil: 'snow_block', soilDepth: 2, tree: 'spruce',
      treeDensity: 45, hillHeight: 20, hillScale: 60, rockTop: 'stone', rockMid: 'andesite', rockLow: 'packed_ice', vineDensity: 0,
    },
  },
  {
    label: 'Mesa', changes: {
      surface: 'red_sand', soil: 'orange_terracotta', soilDepth: 4, rockTop: 'terracotta', rockMid: 'red_terracotta',
      rockLow: 'brown_terracotta', rockBlend: 15, terrace: 3, hillHeight: 14, tree: 'acacia', treeDensity: 12,
      grassDensity: 12, vineDensity: 0,
    },
  },
  {
    label: 'Nether', changes: {
      surface: 'crimson_nylium', soil: 'netherrack', rockTop: 'netherrack', rockMid: 'blackstone', rockLow: 'basalt',
      ore: 'magma_block', oreDensity: 45, tree: 'crimson', treeDensity: 35, grassDensity: 40, vineDensity: 0,
      spikeLength: 30, spikeWidth: 2.5, spikeDensity: 75,
    },
  },
];

/** A preset sets everything but the seed, so the same coastline can be compared across looks. */
export function applyPreset(preset: Preset, seed: string): Params {
  return { ...DEFAULT_PARAMS, ...preset.changes, seed };
}
