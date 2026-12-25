import { layer, type Layer } from './layers';
import type { TreeKind } from './trees';

export interface Params {
  seed: string;
  // Shape
  radius: number;
  stretch: number;
  irregularity: number;
  coastDetail: number;
  // Relief
  hillHeight: number;
  hillScale: number;
  terrace: number;
  edgeDrop: number;
  // Underside
  depth: number;
  taper: number;
  roughness: number;
  centralSpike: number;
  spikeDensity: number;
  spikeLength: number;
  spikeWidth: number;
  lean: number;
  dripstoneTips: boolean;
  // Materials
  surface: Layer;
  soil: Layer;
  soilDepth: number;
  rock: Layer;
  /** Where the sun stands, for layers shaded by it and for the preview's light. Degrees. */
  sunAzimuth: number;
  sunElevation: number;
  ore: string;
  oreDensity: number;
  // Vegetation
  tree: TreeKind;
  treeDensity: number;
  treeSize: number;
  grassDensity: number;
  flowerDensity: number;
  vineDensity: number;
  vineLength: number;
  // Archipelago
  satellites: number;
  satelliteSize: number;
  satelliteSpread: number;
  satelliteHeight: number;
}

export const DEFAULT_PARAMS: Params = {
  seed: 'azur',
  radius: 28, stretch: 20, irregularity: 45, coastDetail: 40,
  hillHeight: 7, hillScale: 50, terrace: 1, edgeDrop: 2,
  depth: 11, taper: 110, roughness: 40, centralSpike: 65,
  spikeDensity: 70, spikeLength: 28, spikeWidth: 3.5, lean: 15, dripstoneTips: false,
  surface: layer('patches', 35, 'grass_block'),
  soil: layer('gradient', 40, 'dirt'),
  soilDepth: 3,
  rock: layer('gradient', 45, ['stone', 100], 'andesite'),
  sunAzimuth: 36, sunElevation: 46,
  ore: 'coal_ore', oreDensity: 0,
  tree: 'oak', treeDensity: 25, treeSize: 1, grassDensity: 25, flowerDensity: 10,
  vineDensity: 15, vineLength: 6,
  satellites: 0, satelliteSize: 30, satelliteSpread: 30, satelliteHeight: 12,
};

export const LAYER_KEYS = ['surface', 'soil', 'rock'] as const;
export type LayerKey = (typeof LAYER_KEYS)[number];
