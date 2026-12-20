import { paintTile, TILE } from './tiles';

/**
 * The game's own block textures. They belong to Mojang, so this project stores none of them: the page reads
 * the block atlas that misode/mcmeta publishes for each version. Without it, the painted look-alikes are used.
 */
const ATLAS = 'misode/mcmeta@1.21.11-atlas/blocks';
const HOSTS = [
  `https://cdn.jsdelivr.net/gh/${ATLAS}`,
  `https://raw.githubusercontent.com/${ATLAS.replace('@', '/')}`,
];
/** The first host is cached for a year, so it gets a short lead; the second steps in when it is slow or down. */
const HEAD_START_MS = 700;
const GIVE_UP_MS = 9000;

type Rgb = readonly [number, number, number];

export interface Atlas {
  /** Width of the whole image, in pixels. */
  width: number;
  rgba: Uint8ClampedArray;
  /** x, y, width and height of each texture. */
  regions: Record<string, readonly [number, number, number, number]>;
}

interface Source {
  file: string;
  /** Biome color, multiplied into textures the game stores in gray. */
  tint?: Rgb;
  /** Tinted layer drawn over an untinted base. */
  overlay?: string;
}

// Plains biome colors; birch and spruce are the same in every biome.
const GRASS: Rgb = [145, 189, 89];
const FOLIAGE: Rgb = [119, 171, 47];

/** Tiles whose file name or color differs from the plain `block/<tile>` texture. */
export const SPECIAL_TILES: Readonly<Record<string, Source>> = {
  grass_top: { file: 'grass_block_top', tint: GRASS },
  grass_side: { file: 'grass_block_side', overlay: 'grass_block_side_overlay', tint: GRASS },
  short_grass: { file: 'short_grass', tint: GRASS },
  fern: { file: 'fern', tint: GRASS },
  tall_grass_lower: { file: 'tall_grass_bottom', tint: GRASS },
  tall_grass_upper: { file: 'tall_grass_top', tint: GRASS },
  vine: { file: 'vine', tint: FOLIAGE },
  oak_leaves: { file: 'oak_leaves', tint: FOLIAGE },
  dark_oak_leaves: { file: 'dark_oak_leaves', tint: FOLIAGE },
  acacia_leaves: { file: 'acacia_leaves', tint: FOLIAGE },
  birch_leaves: { file: 'birch_leaves', tint: [128, 167, 85] },
  spruce_leaves: { file: 'spruce_leaves', tint: [97, 153, 97] },
  snow_block: { file: 'snow' },
  magma_block: { file: 'magma' },
  basalt: { file: 'basalt_side' },
  crimson_nylium_top: { file: 'crimson_nylium' },
  warped_nylium_top: { file: 'warped_nylium' },
  dripstone_base: { file: 'pointed_dripstone_down_base' },
  dripstone_middle: { file: 'pointed_dripstone_down_middle' },
  dripstone_frustum: { file: 'pointed_dripstone_down_frustum' },
  dripstone_tip: { file: 'pointed_dripstone_down_tip' },
};

let atlas: Atlas | null = null;

/** Pixels of a tile, top row first: the game's once loaded, painted otherwise. */
export function tilePixels(name: string): Uint8ClampedArray {
  return (atlas && extractTile(name, atlas)) ?? paintTile(name);
}

/** Resolves to false when no host answered, in which case painted tiles stay in use. */
export async function loadTextures(): Promise<boolean> {
  const settled = new AbortController();
  const signal = AbortSignal.any([settled.signal, AbortSignal.timeout(GIVE_UP_MS)]);
  try {
    atlas = await Promise.any(HOSTS.map(async (host, rank) => {
      if (rank > 0) await new Promise((resolve) => setTimeout(resolve, rank * HEAD_START_MS));
      return fetchAtlas(host, signal);
    }));
    return true;
  } catch (error) {
    console.warn('Minecraft textures unavailable, using painted ones.', error);
    return false;
  } finally {
    // Whoever lost the race stops downloading, or never starts.
    settled.abort();
  }
}

async function fetchAtlas(host: string, signal: AbortSignal): Promise<Atlas> {
  const get = async (file: string) => {
    const response = await fetch(`${host}/${file}`, { signal });
    if (!response.ok) throw new Error(`${response.status} for ${host}/${file}`);
    return response;
  };
  const [image, data] = await Promise.all([get('atlas.png'), get('data.min.json')]);
  const bitmap = await createImageBitmap(await image.blob(), { colorSpaceConversion: 'none' });
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  return {
    width: bitmap.width,
    rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
    regions: await data.json(),
  };
}

export function extractTile(name: string, from: Atlas): Uint8ClampedArray | null {
  const source = SPECIAL_TILES[name] ?? { file: name };
  const tile = crop(source.file, from);
  if (!tile) return null;
  if (source.overlay) {
    const layer = crop(source.overlay, from);
    if (!layer) return null;
    multiply(layer, source.tint);
    for (let i = 0; i < tile.length; i += 4) if (layer[i + 3]! > 127) tile.set(layer.subarray(i, i + 4), i);
  } else {
    multiply(tile, source.tint);
  }
  fillGaps(tile, name.endsWith('_leaves'));
  return tile;
}

/** Copies one 16×16 texture; animated ones are tall strips, of which the first frame is kept. */
function crop(file: string, { width, rgba, regions }: Atlas): Uint8ClampedArray | null {
  const region = regions[`block/${file}`];
  if (!region || region[2] !== TILE || region[3] < TILE) return null;
  const tile = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    const start = ((region[1] + y) * width + region[0]) * 4;
    tile.set(rgba.subarray(start, start + TILE * 4), y * TILE * 4);
  }
  return tile;
}

function multiply(tile: Uint8ClampedArray, tint?: Rgb): void {
  if (!tint) return;
  for (let i = 0; i < tile.length; i++) if (i % 4 < 3) tile[i] = (tile[i]! * tint[i % 4]!) / 255;
}

/**
 * Gives see-through pixels the tile's average color, so that plants get no dark fringe when scaled down.
 * Leaves become solid with dark gaps, like the game's "Fast" graphics: far fewer faces, and no sky showing through.
 */
function fillGaps(tile: Uint8ClampedArray, solid: boolean): void {
  const sum = [0, 0, 0];
  let opaque = 0;
  for (let i = 0; i < tile.length; i += 4) {
    if (tile[i + 3]! < 128) continue;
    opaque++;
    for (let c = 0; c < 3; c++) sum[c]! += tile[i + c]!;
  }
  if (opaque === 0 || opaque === TILE * TILE) return;
  const shade = solid ? 0.72 : 1;
  for (let i = 0; i < tile.length; i += 4) {
    if (tile[i + 3]! >= 128) continue;
    for (let c = 0; c < 3; c++) tile[i + c] = (sum[c]! / opaque) * shade;
    tile[i + 3] = solid ? 255 : 0;
  }
}
