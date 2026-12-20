import { AIR, STATES } from './blocks';
import type { Island } from './generate';
import { encodeNbt, gzip, nbt, type Compound, type Tag } from './nbt';
import { stateKey, type Build, type BuildState } from './schematic';
import { existsIn, identifierIn, propsIn, type GameVersion } from './versions';

export type ExportFormat = 'litematic' | 'schem';

export interface ExportOptions {
  name: string;
  author: string;
  version: GameVersion;
  /** Milliseconds since the epoch. */
  now: number;
}

/** Everything a file holds, whichever the format. */
interface Volume {
  minX: number; minY: number; minZ: number;
  sizeX: number; sizeY: number; sizeZ: number;
  cells: Uint8Array | Uint16Array;
  /** Palette index of each cell value. */
  remap: Uint16Array;
  palette: BuildState[];
  blocks: number;
  blockEntities: Build['blockEntities'];
  entities: Build['entities'];
  formatVersion: number;
}

/**
 * Pass the build to write it into the same file, at the place the island made for it. One merged region is
 * needed: the air of two overlapping regions would erase part of the other when placed.
 */
export async function exportIsland(
  island: Island, format: ExportFormat, options: ExportOptions, build?: Build | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const volume = build && island.buildAt ? merge(islandVolume(island, options.version), build, island.buildAt) : islandVolume(island, options.version);
  return gzip(format === 'litematic' ? encodeLitematic(volume, options) : encodeSchem(volume, options));
}

function islandVolume({ grid, counts, blocks }: Island, version: GameVersion): Volume {
  const palette: BuildState[] = [{ id: 'minecraft:air', props: {} }];
  const remap = new Uint16Array(256);
  const missing = new Set<string>();
  STATES.forEach((state, id) => {
    if (id === AIR || !counts[id]) return;
    if (!existsIn(state, version)) missing.add(state.label);
    remap[id] = palette.push({ id: identifierIn(state, version), props: Object.fromEntries(propsIn(state, version)) }) - 1;
  });
  if (missing.size) {
    throw new Error(`Not in Minecraft ${version.label}: ${[...missing].join(', ')}. Pick another material or version.`);
  }
  const { minX, minY, minZ, sizeX, sizeY, sizeZ, data } = grid;
  // Version 7 only changed how entities are stored, and older Litematica builds refuse it.
  return { minX, minY, minZ, sizeX, sizeY, sizeZ, cells: data, remap, palette, blocks, blockEntities: [], entities: [], formatVersion: 6 };
}

function merge(v: Volume, build: Build, at: { x: number; y: number; z: number }): Volume {
  const minX = Math.min(v.minX, at.x), minY = Math.min(v.minY, at.y), minZ = Math.min(v.minZ, at.z);
  const sizeX = Math.max(v.minX + v.sizeX, at.x + build.sizeX) - minX;
  const sizeY = Math.max(v.minY + v.sizeY, at.y + build.sizeY) - minY;
  const sizeZ = Math.max(v.minZ + v.sizeZ, at.z + build.sizeZ) - minZ;
  const cells = new Uint16Array(sizeX * sizeY * sizeZ);
  const palette = v.palette.slice();
  const known = new Map(palette.map((s, i) => [stateKey(s.id, s.props), i]));
  const own = build.palette.map((state) => {
    const key = stateKey(state.id, state.props);
    let index = known.get(key);
    if (index === undefined) { index = palette.push(state) - 1; known.set(key, index); }
    return index;
  });

  const copy = (from: Volume['cells'], map: ArrayLike<number>, x0: number, y0: number, z0: number, sx: number, sy: number, sz: number) => {
    let added = 0;
    for (let y = 0, i = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) {
        let out = ((y + y0 - minY) * sizeZ + z + z0 - minZ) * sizeX + x0 - minX;
        for (let x = 0; x < sx; x++, i++, out++) {
          const value = map[from[i]!]!;
          if (value === 0) continue;
          if (cells[out] === 0) added++;
          cells[out] = value;
        }
      }
    }
    return added;
  };
  const blocks = copy(v.cells, v.remap, v.minX, v.minY, v.minZ, v.sizeX, v.sizeY, v.sizeZ)
    + copy(build.cells, own, at.x, at.y, at.z, build.sizeX, build.sizeY, build.sizeZ);

  const move = (e: Build['entities'][number]) => ({ ...e, x: e.x + at.x - minX, y: e.y + at.y - minY, z: e.z + at.z - minZ });
  return {
    minX, minY, minZ, sizeX, sizeY, sizeZ, cells, palette, blocks,
    remap: Uint16Array.from(palette, (_, i) => i),
    blockEntities: build.blockEntities.map(move),
    entities: build.entities.map(move),
    // The build's chests and signs keep the layout of the format they were saved in.
    formatVersion: Math.min(7, Math.max(6, build.formatVersion)),
  };
}

const vec = (x: number, y: number, z: number): Tag => nbt.compound({ x: nbt.int(x), y: nbt.int(y), z: nbt.int(z) });
const doubles = (...values: number[]): Tag => nbt.list(values.map(nbt.double));

function encodeLitematic(v: Volume, o: ExportOptions): Uint8Array<ArrayBuffer> {
  const bits = Math.max(2, 32 - Math.clz32(v.palette.length - 1));
  const palette = v.palette.map(({ id, props }) => {
    const entry: Compound = { Name: nbt.string(id) };
    const list = Object.entries(props);
    if (list.length) entry.Properties = nbt.compound(Object.fromEntries(list.map(([k, value]) => [k, nbt.string(value)])));
    return nbt.compound(entry);
  });
  const now = nbt.long(BigInt(o.now));
  return encodeNbt('', {
    MinecraftDataVersion: nbt.int(o.version.dataVersion),
    Version: nbt.int(v.formatVersion),
    SubVersion: nbt.int(1),
    Metadata: nbt.compound({
      Name: nbt.string(o.name),
      Author: nbt.string(o.author),
      Description: nbt.string(''),
      RegionCount: nbt.int(1),
      TotalVolume: nbt.int(v.cells.length),
      TotalBlocks: nbt.int(v.blocks),
      TimeCreated: now,
      TimeModified: now,
      EnclosingSize: vec(v.sizeX, v.sizeY, v.sizeZ),
    }),
    Regions: nbt.compound({
      [o.name]: nbt.compound({
        // The placement origin is the middle of the main island, at shore level.
        Position: vec(v.minX, v.minY, v.minZ),
        Size: vec(v.sizeX, v.sizeY, v.sizeZ),
        BlockStatePalette: nbt.list(palette),
        BlockStates: nbt.longArray(packLongs(v.cells, v.remap, bits)),
        TileEntities: nbt.list(v.blockEntities.map((e) => nbt.compound({ ...e.data, x: nbt.int(e.x), y: nbt.int(e.y), z: nbt.int(e.z) }))),
        Entities: nbt.list(v.entities.map((e) => nbt.compound(moveEntity(e)))),
        PendingBlockTicks: nbt.list([]),
        PendingFluidTicks: nbt.list([]),
      }),
    }),
  });
}

/** Paintings and item frames also store the block they hang in, under a name that changed in 1.21.5. */
function moveEntity({ x, y, z, data }: Build['entities'][number]): Compound {
  const old = data.Pos?.type === 'list' ? data.Pos.value.map((t) => Number(t.value)) : [x, y, z];
  const shift = [x - old[0]!, y - old[1]!, z - old[2]!].map(Math.round) as [number, number, number];
  const out: Compound = { ...data, Pos: doubles(x, y, z) };
  (['TileX', 'TileY', 'TileZ'] as const).forEach((key, axis) => {
    const tag = data[key];
    if (tag?.type === 'int') out[key] = nbt.int(tag.value + shift[axis]!);
  });
  const block = data.block_pos;
  if (block?.type === 'intArray' && block.value.length === 3) out.block_pos = nbt.intArray(block.value.map((n, axis) => n + shift[axis]!));
  return out;
}

/**
 * Packs indices back to back, lowest bits first, letting entries straddle two longs.
 * The bit stream is little-endian while NBT longs are big-endian, hence the `^ 7`.
 */
export function packLongs(data: Uint8Array | Uint16Array, remap: ArrayLike<number>, bits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil((data.length * bits) / 64) * 8);
  let pending = 0, held = 0, at = 0;
  for (let i = 0; i < data.length; i++) {
    pending |= remap[data[i]!]! << held;
    held += bits;
    while (held >= 8) {
      out[at++ ^ 7] = pending & 255;
      pending >>>= 8;
      held -= 8;
    }
  }
  if (held > 0) out[at ^ 7] = pending & 255;
  return out;
}

/** Sponge Schematic version 2, read by WorldEdit, FAWE, Axiom and Litematica. */
function encodeSchem(v: Volume, o: ExportOptions): Uint8Array<ArrayBuffer> {
  const palette = Object.fromEntries(v.palette.map(({ id, props }, i) => {
    const list = Object.entries(props).map(([k, value]) => `${k}=${value}`).join(',');
    return [id + (list ? `[${list}]` : ''), nbt.int(i)];
  }));
  const named = (data: Compound, drop: string[]): Compound => {
    const { id, ...rest } = data;
    for (const key of drop) delete rest[key];
    return id ? { ...rest, Id: id } : rest;
  };
  return encodeNbt('Schematic', {
    Version: nbt.int(2),
    DataVersion: nbt.int(o.version.dataVersion),
    Metadata: nbt.compound({
      Name: nbt.string(o.name),
      Author: nbt.string(o.author),
      Date: nbt.long(BigInt(o.now)),
      WEOffsetX: nbt.int(v.minX),
      WEOffsetY: nbt.int(v.minY),
      WEOffsetZ: nbt.int(v.minZ),
    }),
    Width: nbt.short(v.sizeX),
    Height: nbt.short(v.sizeY),
    Length: nbt.short(v.sizeZ),
    Offset: nbt.intArray([0, 0, 0]),
    PaletteMax: nbt.int(v.palette.length),
    Palette: nbt.compound(palette),
    BlockData: nbt.byteArray(varints(v.cells, v.remap)),
    BlockEntities: nbt.list(v.blockEntities.map((e) => nbt.compound({ ...named(e.data, ['x', 'y', 'z']), Pos: nbt.intArray([e.x, e.y, e.z]) }))),
    ...(v.entities.length ? { Entities: nbt.list(v.entities.map((e) => nbt.compound(named(moveEntity(e), [])))) } : {}),
  });
}

function varints(data: Uint8Array | Uint16Array, remap: ArrayLike<number>): Uint8Array {
  let length = data.length;
  for (let i = 0; i < data.length; i++) {
    const v = remap[data[i]!]!;
    if (v > 127) length += v > 16383 ? 2 : 1;
  }
  const out = new Uint8Array(length);
  for (let i = 0, at = 0; i < data.length; i++) {
    let v = remap[data[i]!]!;
    while (v > 127) { out[at++] = (v & 127) | 128; v >>= 7; }
    out[at++] = v;
  }
  return out;
}
