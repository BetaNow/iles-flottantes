import { AIR, STATES, type BlockState } from './blocks';
import type { Island } from './generate';
import { encodeNbt, gzip, nbt, type Tag } from './nbt';
import { existsIn, identifierIn, propsIn, type GameVersion } from './versions';

export type ExportFormat = 'litematic' | 'schem';

export interface ExportOptions {
  name: string;
  author: string;
  version: GameVersion;
  /** Milliseconds since the epoch. */
  now: number;
}

export async function exportIsland(island: Island, format: ExportFormat, options: ExportOptions): Promise<Uint8Array<ArrayBuffer>> {
  return gzip(format === 'litematic' ? encodeLitematic(island, options) : encodeSchem(island, options));
}

/** Air first, then only the states this island uses. */
function usedPalette(island: Island, version: GameVersion): { states: BlockState[]; remap: Uint8Array } {
  const states: BlockState[] = [STATES[AIR]!];
  const remap = new Uint8Array(256);
  const missing = new Set<string>();
  STATES.forEach((state, id) => {
    if (id === AIR || !island.counts[id]) return;
    if (!existsIn(state, version)) missing.add(state.label);
    remap[id] = states.length;
    states.push(state);
  });
  if (missing.size) {
    throw new Error(`Absent de Minecraft ${version.label} : ${[...missing].join(', ')}. Change de matériau ou de version.`);
  }
  return { states, remap };
}

const vec = (x: number, y: number, z: number): Tag => nbt.compound({ x: nbt.int(x), y: nbt.int(y), z: nbt.int(z) });

function encodeLitematic(island: Island, o: ExportOptions): Uint8Array<ArrayBuffer> {
  const { grid, blocks } = island;
  const { states, remap } = usedPalette(island, o.version);
  const bits = Math.max(2, 32 - Math.clz32(states.length - 1));
  const palette = states.map((s) => {
    const entry: Record<string, Tag> = { Name: nbt.string(identifierIn(s, o.version)) };
    const props = propsIn(s, o.version);
    if (props.length) entry.Properties = nbt.compound(Object.fromEntries(props.map(([k, v]) => [k, nbt.string(v)])));
    return nbt.compound(entry);
  });
  const now = nbt.long(BigInt(o.now));
  return encodeNbt('', {
    MinecraftDataVersion: nbt.int(o.version.dataVersion),
    // Version 7 only changed how entities are stored, and older Litematica builds refuse it.
    Version: nbt.int(6),
    SubVersion: nbt.int(1),
    Metadata: nbt.compound({
      Name: nbt.string(o.name),
      Author: nbt.string(o.author),
      Description: nbt.string(''),
      RegionCount: nbt.int(1),
      TotalVolume: nbt.int(grid.data.length),
      TotalBlocks: nbt.int(blocks),
      TimeCreated: now,
      TimeModified: now,
      EnclosingSize: vec(grid.sizeX, grid.sizeY, grid.sizeZ),
    }),
    Regions: nbt.compound({
      [o.name]: nbt.compound({
        // The placement origin is the middle of the main island, at shore level.
        Position: vec(grid.minX, grid.minY, grid.minZ),
        Size: vec(grid.sizeX, grid.sizeY, grid.sizeZ),
        BlockStatePalette: nbt.list(palette),
        BlockStates: nbt.longArray(packLongs(grid.data, remap, bits)),
        TileEntities: nbt.list([]),
        Entities: nbt.list([]),
        PendingBlockTicks: nbt.list([]),
        PendingFluidTicks: nbt.list([]),
      }),
    }),
  });
}

/**
 * Packs indices back to back, lowest bits first, letting entries straddle two longs.
 * The bit stream is little-endian while NBT longs are big-endian, hence the `^ 7`.
 */
export function packLongs(data: Uint8Array, remap: Uint8Array, bits: number): Uint8Array {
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
function encodeSchem(island: Island, o: ExportOptions): Uint8Array<ArrayBuffer> {
  const { grid } = island;
  const { states, remap } = usedPalette(island, o.version);
  const palette = Object.fromEntries(states.map((s, i) => {
    const props = propsIn(s, o.version).map(([k, v]) => `${k}=${v}`).join(',');
    return [identifierIn(s, o.version) + (props ? `[${props}]` : ''), nbt.int(i)];
  }));
  return encodeNbt('Schematic', {
    Version: nbt.int(2),
    DataVersion: nbt.int(o.version.dataVersion),
    Metadata: nbt.compound({
      Name: nbt.string(o.name),
      Author: nbt.string(o.author),
      Date: nbt.long(BigInt(o.now)),
      WEOffsetX: nbt.int(grid.minX),
      WEOffsetY: nbt.int(grid.minY),
      WEOffsetZ: nbt.int(grid.minZ),
    }),
    Width: nbt.short(grid.sizeX),
    Height: nbt.short(grid.sizeY),
    Length: nbt.short(grid.sizeZ),
    Offset: nbt.intArray([0, 0, 0]),
    PaletteMax: nbt.int(states.length),
    Palette: nbt.compound(palette),
    BlockData: nbt.byteArray(varints(grid.data, remap)),
    BlockEntities: nbt.list([]),
  });
}

function varints(data: Uint8Array, remap: Uint8Array): Uint8Array {
  let length = data.length;
  for (let i = 0; i < data.length; i++) if (remap[data[i]!]! > 127) length++;
  const out = new Uint8Array(length);
  for (let i = 0, at = 0; i < data.length; i++) {
    const v = remap[data[i]!]!;
    if (v > 127) { out[at++] = (v & 127) | 128; out[at++] = v >> 7; } else out[at++] = v;
  }
  return out;
}
