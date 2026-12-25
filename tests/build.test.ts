import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { IS_CUBE } from '../src/core/blocks';
import { exportIsland } from '../src/core/export';
import { generate } from '../src/core/generate';
import { decodeNbt, encodeNbt, gzip, nbt, type Compound, type Tag } from '../src/core/nbt';
import type { Params } from '../src/core/params';
import { applyPreset, PRESETS } from '../src/core/presets';
import { readLitematic, stateKey, type Build } from '../src/core/schematic';
import { buildSite, ENCLOSED, FREE, guessBuried, OCCUPIED } from '../src/core/site';
import { findVersion } from '../src/core/versions';
import { blocks, params, solidGroups } from './helpers';

type Draw = (x: number, y: number, z: number) => string;

/** Builds a schematic from a function giving the block at each position; '' is air. */
function make(sizeX: number, sizeY: number, sizeZ: number, draw: Draw, extra: Partial<Build> = {}): Build {
  const palette: Build['palette'] = [{ id: 'minecraft:air', props: {} }];
  const known = new Map<string, number>([['', 0]]);
  const cells = new Uint16Array(sizeX * sizeY * sizeZ);
  for (let y = 0, i = 0; y < sizeY; y++) for (let z = 0; z < sizeZ; z++) for (let x = 0; x < sizeX; x++, i++) {
    const name = draw(x, y, z);
    if (!known.has(name)) {
      const [id, props] = name.split('|');
      known.set(name, palette.push({ id: `minecraft:${id}`, props: Object.fromEntries((props ?? '').split(',').filter(Boolean).map((p) => p.split('='))) }) - 1);
    }
    cells[i] = known.get(name)!;
  }
  return {
    name: 'Test', dataVersion: 4189, formatVersion: 7, sizeX, sizeY, sizeZ, cells, palette,
    blocks: cells.reduce((n, c) => n + (c ? 1 : 0), 0), blockEntities: [], entities: [], ...extra,
  };
}
const rim = (x: number, z: number, w: number, l: number) => x === 0 || z === 0 || x === w - 1 || z === l - 1;

/** Two layers of hollow foundations, a floor, then walls. */
const house = make(22, 12, 15, (x, y, z) => (y === 2 || rim(x, z, 22, 15) ? 'stone_bricks' : ''));
const ring = make(60, 6, 60, (x, _, z) => (Math.abs(Math.hypot(x - 29.5, z - 29.5) - 28) < 1.2 ? 'cobblestone' : ''));
const village = make(70, 5, 12, (x) => (x < 10 || x > 59 ? 'oak_planks' : ''));
const tower = make(5, 50, 5, (x, _, z) => (rim(x, z, 5, 5) ? 'stone' : ''));
const mushroom = make(31, 14, 31, (x, y, z) => ((y < 12 ? Math.hypot(x - 15, z - 15) < 2 : Math.hypot(x - 15, z - 15) < 15) ? 'red_mushroom_block' : ''));
const BUILDS = { house, ring, village, tower, mushroom };

describe('guessing the ground level', () => {
  const floor = (doorAt?: number) => make(9, 7, 9, (x, y, z) => (doorAt === y && x === 4 && z === 0 ? 'oak_door|half=lower' : y === 0 || rim(x, z, 9, 9) ? 'oak_planks' : ''));
  it.each([
    ['buries hollow foundations up to the first floor', house, 2],
    ['makes a floor flush when a door stands on it', floor(1), 1],
    ['sets a plain block of floor on the ground', floor(), 0],
    ['aligns the turf a build brings along', make(12, 9, 12, (x, y, z) => (y === 3 ? 'grass_block' : y < 3 ? 'dirt' : x === 5 && z === 5 ? 'oak_log' : '')), 4],
  ] as const)('%s', (_, build, expected) => {
    expect(guessBuried(build)).toBe(expected);
  });
});

describe('the site left for a build', () => {
  it('keeps rooms below ground but not bare yards', () => {
    const site = buildSite(house, 2, 5);
    const mark = (x: number, y: number, z: number) => site.marks[(y * 15 + z) * 22 + x];
    expect([mark(0, 0, 0), mark(5, 1, 5), mark(5, 5, 5)]).toEqual([OCCUPIED, ENCLOSED, FREE]);
    const walls = make(12, 6, 12, (x, _, z) => (rim(x, z, 12, 12) ? 'stone' : ''));
    expect(buildSite(walls, 2, 5).marks[(0 * 12 + 5) * 12 + 5]).toBe(FREE);
  });
});

const STYLES: Record<string, Partial<Params>> = {
  default: {}, tiny: { radius: 6, depth: 2 }, steep: { hillHeight: 40, hillScale: 0, terrace: 5 }, lush: { treeDensity: 100, treeSize: 2, vineDensity: 100 },
  ragged: { irregularity: 100, coastDetail: 100, edgeDrop: 8 }, archipelago: { satellites: 6 }, sand: { surface: blocks('sand'), soil: blocks('sand'), soilDepth: 8 }, sun: { rock: { pattern: 'sun', blend: 30, blocks: [{ key: 'calcite', weight: 1 }, { key: 'deepslate', weight: 1 }] } },
};
const CASES = Object.keys(BUILDS).flatMap((b) => Object.keys(STYLES).flatMap((s) => [0, 2].map((buried) => [b as keyof typeof BUILDS, s, buried] as const)));

describe('an island under a build', () => {
  it.each(CASES)('%s on a %s island, %i layers deep', (which, style, buried) => {
    const build = BUILDS[which];
    const site = buildSite(build, buried, 6);
    const p = params(STYLES[style]);
    const island = generate(p, site);
    const { grid } = island, at = island.buildAt!;
    expect(island.clipped).toBe(false);
    const problems: string[] = [];
    const layer = build.sizeX * build.sizeZ;
    for (let i = 0; i < build.cells.length; i++) {
      const x = at.x + (i % build.sizeX), z = at.z + Math.floor((i % layer) / build.sizeX), y = at.y + Math.floor(i / layer);
      if (site.marks[i] !== FREE && grid.get(x, y, z) !== 0) problems.push(`block inside the build at ${x}, ${y}, ${z}`);
    }
    const surface = at.y + buried - 1;
    for (let z = 0; z < build.sizeZ; z++) for (let x = 0; x < build.sizeX; x++) {
      const c = z * build.sizeX + x, wx = at.x + x, wz = at.z + z;
      if (site.base[c] && !IS_CUBE[grid.get(wx, at.y - 1, wz)]) problems.push(`no ground under column ${wx}, ${wz}`);
      if (site.base[c] && !IS_CUBE[grid.get(wx, at.y - 3, wz)]) problems.push(`ground too thin at ${wx}, ${wz}`);
      if (site.cover[c] && IS_CUBE[grid.get(wx, surface + 1, wz)]) problems.push(`ground above the surface at ${wx}, ${wz}`);
    }
    expect(problems.slice(0, 5)).toEqual([]);
    // Terrain cut in two by foundations is still held by the build, so count both together.
    for (let i = 0; i < build.cells.length; i++) {
      if (build.cells[i]) grid.set(at.x + (i % build.sizeX), at.y + Math.floor(i / layer), at.z + Math.floor((i % layer) / build.sizeX), 1);
    }
    if (which !== 'village' || buried === 0) expect(solidGroups(island)).toBe(1 + p.satellites);
  });

  it('leaves islands without a build untouched by the feature', () => {
    for (const preset of PRESETS) expect(generate(applyPreset(preset, 'azur')).buildAt).toBeNull();
  });
});

describe('.litematic files', () => {
  const chest: Compound = { id: nbt.string('minecraft:chest'), Items: nbt.list([nbt.compound({ Slot: { type: 'byte', value: 3 }, id: nbt.string('minecraft:apple') })]) };
  const painting: Compound = {
    id: nbt.string('minecraft:painting'), Pos: nbt.list([1.5, 4.5, 0.03].map(nbt.double)),
    TileX: nbt.int(1), TileY: nbt.int(4), TileZ: nbt.int(0), Rotation: nbt.list([{ type: 'float', value: 90.5 }]),
  };
  const furnished = make(9, 7, 11, (x, y, z) => (y === 0 ? 'oak_planks' : x === 2 && y === 1 && z === 3 ? 'chest|facing=east,type=single' : rim(x, z, 9, 11) ? 'oak_stairs|facing=north,half=top' : ''), {
    blockEntities: [{ x: 2, y: 1, z: 3, data: chest }], entities: [{ x: 1.5, y: 4.5, z: 0.03, data: painting }],
  });

  it('reads back any NBT it can write', () => {
    const all: Record<string, Tag> = {
      a: { type: 'byte', value: -5 }, b: nbt.short(-300), c: nbt.int(70000), d: nbt.long(-(2n ** 40n)), e: { type: 'float', value: 0.5 }, f: nbt.double(Math.PI),
      g: nbt.byteArray(Uint8Array.of(1, 255)), h: nbt.string('Île 🏝️\0'), i: nbt.intArray([1, -2]), j: nbt.longArray(new Uint8Array(16).fill(7)), k: nbt.list([nbt.list([]), nbt.list([nbt.int(1)])]),
    };
    const bytes = encodeNbt('root', all);
    const { name, root } = decodeNbt(bytes);
    expect(name).toBe('root');
    expect({ ...root }).toEqual(all);
    expect(encodeNbt(name, root)).toEqual(bytes);
  });

  it('merges regions, whichever way their size points', async () => {
    const region = (x: number, size: number, id: string): Tag => nbt.compound({
      Position: nbt.compound({ x: nbt.int(x), y: nbt.int(5), z: nbt.int(0) }),
      Size: nbt.compound({ x: nbt.int(size), y: nbt.int(1), z: nbt.int(1) }),
      BlockStatePalette: nbt.list(['minecraft:air', id].map((Name) => nbt.compound({ Name: nbt.string(Name) }))),
      BlockStates: nbt.longArray(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0b000101)),
      Entities: nbt.list([nbt.compound({ id: nbt.string('minecraft:cat'), Pos: nbt.list([0.5, 1, 0.5].map(nbt.double)) })]),
    });
    const file = await gzip(encodeNbt('', { Version: nbt.int(6), MinecraftDataVersion: nbt.int(3700), Regions: nbt.compound({ a: region(10, 2, 'minecraft:stone'), b: region(7, -2, 'minecraft:dirt') }) }));
    const build = await readLitematic(file);
    expect([build.sizeX, build.sizeY, build.sizeZ, build.dataVersion]).toEqual([6, 1, 1, 3700]);
    expect(Array.from(build.cells, (c) => build.palette[c]!.id.slice(10))).toEqual(['dirt', 'dirt', 'air', 'air', 'stone', 'stone']);
    expect(build.entities.map((e) => e.x)).toEqual([4.5, 1.5]);
  });

  it.each(['litematic', 'schem'] as const)('writes the island and the build into one .%s', async (format) => {
    const site = buildSite(furnished, 1, 4);
    const island = generate(params({ radius: 12 }), site);
    const version = { label: '1.21.4', dataVersion: 4189 };
    const bytes = await exportIsland(island, format, { name: 'Both', author: 'Test', version, now: 0 }, furnished);
    const at = island.buildAt!;
    if (format === 'schem') {
      const { root } = decodeNbt(gunzipSync(bytes));
      const entity = (root.BlockEntities as Tag & { type: 'list' }).value[0] as Tag & { type: 'compound' };
      expect(entity.value.Id).toEqual(nbt.string('minecraft:chest'));
      expect(entity.value.Items).toEqual(chest.Items);
      return;
    }
    const both = await readLitematic(bytes);
    expect(both.formatVersion).toBe(7);
    const originX = both.blockEntities[0]!.x - 2, originY = both.blockEntities[0]!.y - 1, originZ = both.blockEntities[0]!.z - 3;
    const stateAt = (b: Build, x: number, y: number, z: number) => {
      const s = b.palette[b.cells[(y * b.sizeZ + z) * b.sizeX + x]!]!;
      return stateKey(s.id, s.props);
    };
    for (let y = 0; y < 7; y++) for (let z = 0; z < 11; z++) for (let x = 0; x < 9; x++) {
      const mine = stateAt(furnished, x, y, z);
      if (mine !== 'minecraft:air') expect(stateAt(both, x + originX, y + originY, z + originZ)).toBe(mine);
    }
    expect(both.blocks).toBe(island.blocks + furnished.blocks);
    expect(both.blockEntities[0]!.data.Items).toEqual(chest.Items);
    const moved = both.entities[0]!;
    expect([moved.x - originX, moved.y - originY, moved.z - originZ].map((v) => Math.round(v * 100) / 100)).toEqual([1.5, 4.5, 0.03]);
    expect(moved.data.Rotation).toEqual(painting.Rotation);
    // The hanging position moves with the painting itself.
    const pos = (moved.data.Pos as Tag & { type: 'list' }).value.map((t) => Number(t.value));
    expect((moved.data.TileX as { value: number }).value).toBe(Math.floor(pos[0]!));
    expect(at.y).toBe(island.buildAt!.y);
  });

  it('explains what is wrong with a file it cannot use', async () => {
    await expect(readLitematic(new TextEncoder().encode('hello') as Uint8Array<ArrayBuffer>)).rejects.toThrow(/damaged/);
    await expect(readLitematic(await gzip(encodeNbt('', { Schematic: nbt.int(1) })))).rejects.toThrow(/not a Litematica/);
    const good = await exportIsland(generate(params({ radius: 8 })), 'litematic', { name: 'x', author: '', version: findVersion('1.21.11'), now: 0 });
    await expect(readLitematic(good.slice(0, good.length / 2))).rejects.toThrow(/damaged/);
  });
});
