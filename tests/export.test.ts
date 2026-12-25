import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { STATES } from '../src/core/blocks';
import { exportIsland, packLongs } from '../src/core/export';
import { generate } from '../src/core/generate';
import { findVersion } from '../src/core/versions';
import { layer } from '../src/core/layers';
import { params, readNbt } from './helpers';

const options = { name: 'Île céleste', author: 'Test', version: findVersion('1.21.11'), now: 1_700_000_000_000 };
const island = generate(params({ radius: 14, dripstoneTips: true, oreDensity: 40, surface: layer('patches', 35, ['grass_block', 60], ['moss_block', 40]) }));
const { grid } = island;

const describeState = (name: string, props: Record<string, string> = {}) =>
  `${name}[${Object.entries(props).map(([k, v]) => `${k}=${v}`).sort().join(',')}]`;
const expected = Array.from(grid.data, (id) => describeState(`minecraft:${STATES[id]!.name}`, STATES[id]!.props));

describe('packLongs', () => {
  it.each([2, 3, 4, 5, 6, 7, 8])('lays %i-bit entries out like LitematicaBitArray', (bits) => {
    const identity = Uint8Array.from({ length: 256 }, (_, i) => i);
    const data = Uint8Array.from({ length: 133 }, (_, i) => (i * 37 + 11) % (1 << bits));
    const packed = packLongs(data, identity, bits);
    expect(packed.length).toBe(Math.ceil((data.length * bits) / 64) * 8);
    const view = new DataView(packed.buffer);
    let stream = 0n;
    for (let i = 0; i < packed.length / 8; i++) stream |= view.getBigUint64(i * 8) << BigInt(i * 64);
    const read = Array.from(data, (_, i) => Number((stream >> BigInt(i * bits)) & ((1n << BigInt(bits)) - 1n)));
    expect(read).toEqual(Array.from(data));
  });
});

describe('.litematic', () => {
  it('restores every block at its position', async () => {
    const { name, value } = readNbt(gunzipSync(await exportIsland(island, 'litematic', options)));
    expect(name).toBe('');
    expect(value).toMatchObject({ Version: 6, MinecraftDataVersion: 4671 });
    expect(value.Metadata).toMatchObject({
      Name: 'Île céleste', Author: 'Test', RegionCount: 1, TotalBlocks: island.blocks, TotalVolume: grid.data.length,
      EnclosingSize: { x: grid.sizeX, y: grid.sizeY, z: grid.sizeZ }, TimeCreated: 1_700_000_000_000n,
    });
    const region = value.Regions['Île céleste'];
    expect(region.Position).toEqual({ x: grid.minX, y: grid.minY, z: grid.minZ });
    expect(region.Size).toEqual({ x: grid.sizeX, y: grid.sizeY, z: grid.sizeZ });
    const palette = region.BlockStatePalette.map((e: any) => describeState(e.Name, e.Properties));
    expect(palette[0]).toBe('minecraft:air[]');
    const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));
    const longs: bigint[] = region.BlockStates;
    expect(longs.length).toBe(Math.ceil((grid.data.length * bits) / 64));
    const mask = (1n << BigInt(bits)) - 1n;
    const read = expected.map((_, i) => {
      const bit = i * bits, word = Math.floor(bit / 64), shift = BigInt(bit % 64);
      const pair = longs[word]! | ((longs[word + 1] ?? 0n) << 64n);
      return palette[Number((pair >> shift) & mask)];
    });
    expect(read).toEqual(expected);
  });
});

describe('.schem', () => {
  it('restores every block at its position', async () => {
    const { name, value } = readNbt(gunzipSync(await exportIsland(island, 'schem', options)));
    expect(name).toBe('Schematic');
    expect(value).toMatchObject({ Version: 2, DataVersion: 4671, Width: grid.sizeX, Height: grid.sizeY, Length: grid.sizeZ });
    const palette: string[] = [];
    for (const [key, index] of Object.entries<number>(value.Palette)) {
      const [, id, props] = /^([^[]+)(?:\[(.*)\])?$/.exec(key)!;
      palette[index] = describeState(id!, props ? Object.fromEntries(props.split(',').map((kv) => kv.split('='))) : {});
    }
    expect(palette.length).toBe(value.PaletteMax);
    expect(value.BlockData.map((v: number) => palette[v])).toEqual(expected);
  });
});

describe('game versions', () => {
  it('uses the old grass name before 1.20.3', async () => {
    const names = async (label: string) => {
      const { value } = readNbt(gunzipSync(await exportIsland(island, 'litematic', { ...options, version: findVersion(label) })));
      return value.Regions['Île céleste'].BlockStatePalette.map((e: any) => e.Name) as string[];
    };
    expect(await names('1.20.1')).toContain('minecraft:grass');
    expect(await names('1.20.4')).toContain('minecraft:short_grass');
  });

  it('leaves out the leaf property 1.18.2 does not know', async () => {
    const leafProps = async (label: string) => {
      const { value } = readNbt(gunzipSync(await exportIsland(island, 'litematic', { ...options, version: findVersion(label) })));
      const leaf = value.Regions['Île céleste'].BlockStatePalette.find((e: any) => e.Name === 'minecraft:oak_leaves');
      return Object.keys(leaf.Properties).sort();
    };
    expect(await leafProps('1.18.2')).toEqual(['distance', 'persistent']);
    expect(await leafProps('1.19.4')).toEqual(['distance', 'persistent', 'waterlogged']);
  });

  it('refuses blocks the chosen version does not have', async () => {
    const pale = generate(params({ radius: 8, surface: layer('patches', 35, 'pale_moss_block') }));
    await expect(exportIsland(pale, 'litematic', { ...options, version: findVersion('1.20.1') })).rejects.toThrow(/Pale Moss Block/);
    await expect(exportIsland(pale, 'litematic', options)).resolves.toBeInstanceOf(Uint8Array);
  });
});
