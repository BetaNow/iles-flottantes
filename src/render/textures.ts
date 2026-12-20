import { fromMirror } from './mcmeta';
import { paintTile, TILE } from './tiles';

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
  try {
    atlas = await fromMirror('atlas', async (get) => {
      const [image, data] = await Promise.all([get('blocks/atlas.png'), get('blocks/data.min.json')]);
      return { ...await decode(image), regions: await data.json() };
    });
    return true;
  } catch (error) {
    console.warn('Minecraft textures unavailable, using painted ones.', error);
    return false;
  }
}

async function decode(image: Response): Promise<{ width: number; rgba: Uint8ClampedArray }> {
  const bitmap = await createImageBitmap(await image.blob(), { colorSpaceConversion: 'none' });
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  return { width: bitmap.width, rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
}

/** Splits `block/vine|#77ab2f` or `entity/chest/normal@14,0,14,14` into file, crop and tint. */
export function parseTextureName(name: string): { file: string; crop?: number[]; tint?: Rgb } {
  const [, file, crop, tint] = /^([^@|]+)(?:@([\d,]+))?(?:\|#([0-9a-f]{6}))?$/.exec(name) ?? [];
  if (!file) throw new Error(`Bad texture name: ${name}`);
  return {
    file,
    crop: crop?.split(',').map(Number),
    tint: tint ? [0, 2, 4].map((i) => parseInt(tint.slice(i, i + 2), 16)) as unknown as Rgb : undefined,
  };
}

/** Pixels of any block texture of the game, or null if it is unknown. */
export function blockPixels(name: string): Uint8ClampedArray | null {
  const { file, tint } = parseTextureName(name);
  const tile = atlas && crop(file.replace(/^block\//, ''), atlas);
  if (!tile) return null;
  multiply(tile, tint);
  if (!isTranslucent(file)) fillGaps(tile, file.endsWith('_leaves'));
  return tile;
}

/** Textures whose partly clear pixels have to be blended rather than cut out. */
export function isTranslucent(file: string): boolean {
  return /stained_glass|tinted_glass|\/(frosted_)?ice|slime_block|honey_block|water_still|nether_portal/.test(file);
}

/** Pixels for each texture a build uses. Chests and the like have their own image files, fetched here. */
export async function buildPixels(names: readonly string[]): Promise<Uint8ClampedArray[]> {
  const files = [...new Set(names.map((n) => parseTextureName(n).file).filter((f) => f.startsWith('entity/')))];
  const images = new Map(await Promise.all(files.map(async (file) => {
    const image = await fromMirror('assets', async (get) => decode(await get(`assets/minecraft/textures/${file}.png`))).catch(() => null);
    return [file, image] as const;
  })));
  return names.map((name) => {
    const { file, crop: area = [0, 0, TILE, TILE] } = parseTextureName(name);
    const image = images.get(file);
    const tile = image ? cut(image, area) : file.startsWith('block/') ? blockPixels(name) : null;
    return tile ?? new Uint8ClampedArray(TILE * TILE * 4).map((_, i) => [138, 112, 84, 255][i % 4]!);
  });
}

/** Copies up to 16×16 pixels into the top-left corner of a tile. */
function cut({ width, rgba }: { width: number; rgba: Uint8ClampedArray }, [x0, y0, w, h]: number[]): Uint8ClampedArray {
  const tile = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < Math.min(h!, TILE); y++) {
    const start = ((y0! + y) * width + x0!) * 4;
    tile.set(rgba.subarray(start, start + Math.min(w!, TILE) * 4), y * TILE * 4);
  }
  return tile;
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
  if (!region || region[2] < TILE || region[3] < TILE) return null;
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
