import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractTile, loadTextures, SPECIAL_TILES, tilePixels, type Atlas } from '../src/render/textures';
import { paintTile, TILE, TILE_NAMES } from '../src/render/tiles';

type Pixel = [number, number, number, number];

/** Lays textures side by side, each described by a function of its own pixel coordinates. */
function atlasOf(textures: Record<string, { height?: number; at: (x: number, y: number) => Pixel }>): Atlas {
  const names = Object.keys(textures), width = names.length * TILE, height = TILE * 4;
  const atlas: Atlas = { width, rgba: new Uint8ClampedArray(width * height * 4), regions: {} };
  names.forEach((name, i) => {
    const t = textures[name]!, h = t.height ?? TILE;
    atlas.regions = { ...atlas.regions, [`block/${name}`]: [i * TILE, 0, TILE, h] };
    for (let y = 0; y < h; y++) for (let x = 0; x < TILE; x++) atlas.rgba.set(t.at(x, y), (y * width + i * TILE + x) * 4);
  });
  return atlas;
}
const pixel = (tile: Uint8ClampedArray | null, x: number, y: number) => Array.from(tile!.subarray((y * TILE + x) * 4, (y * TILE + x) * 4 + 4));

describe('game textures', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('falls back to painted tiles when no host answers', async () => {
    const request = vi.fn((_url: string) => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', request);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadTextures()).toBe(false);
    expect(new Set(request.mock.calls.map(([url]) => new URL(url).host))).toEqual(new Set(['cdn.jsdelivr.net', 'raw.githubusercontent.com']));
    expect(warning).toHaveBeenCalledOnce();
    expect(tilePixels('stone')).toEqual(paintTile('stone'));
  });

  it('only remaps tiles that exist', () => {
    for (const name of Object.keys(SPECIAL_TILES)) expect(TILE_NAMES).toContain(name);
  });

  it('copies a texture from its place in the atlas', () => {
    const atlas = atlasOf({ dirt: { at: () => [1, 2, 3, 255] }, stone: { at: (x, y) => [x, y, 99, 255] } });
    expect(pixel(extractTile('stone', atlas), 5, 11)).toEqual([5, 11, 99, 255]);
  });

  it('tints gray textures, and only the overlay of a grass side', () => {
    const atlas = atlasOf({
      grass_block_top: { at: () => [255, 255, 255, 255] },
      grass_block_side: { at: () => [100, 80, 60, 255] },
      grass_block_side_overlay: { at: (_, y) => (y < 3 ? [255, 255, 255, 255] : [0, 0, 0, 0]) },
    });
    expect(pixel(extractTile('grass_top', atlas), 0, 0)).toEqual([145, 189, 89, 255]);
    expect(pixel(extractTile('grass_side', atlas), 0, 0)).toEqual([145, 189, 89, 255]);
    expect(pixel(extractTile('grass_side', atlas), 0, 9)).toEqual([100, 80, 60, 255]);
  });

  it('makes leaves solid but keeps plants see-through', () => {
    const half = { at: (x: number): Pixel => (x < 8 ? [200, 100, 40, 255] : [0, 0, 0, 0]) };
    const atlas = atlasOf({ cherry_leaves: half, poppy: half });
    expect(pixel(extractTile('cherry_leaves', atlas), 12, 0)).toEqual([144, 72, 29, 255]);
    expect(pixel(extractTile('poppy', atlas), 12, 0)).toEqual([200, 100, 40, 0]);
  });

  it('keeps the first frame of animated textures, and reports missing ones', () => {
    const atlas = atlasOf({ prismarine: { height: 64, at: (_, y) => [Math.floor(y / TILE) * 50, 0, 0, 255] } });
    expect(pixel(extractTile('prismarine', atlas), 3, 15)).toEqual([0, 0, 0, 255]);
    expect(extractTile('stone', atlas)).toBeNull();
  });
});
