import { decodeNbt, gunzip, type Compound, type Tag } from './nbt';

/** A block state as found in a file; any block of any version, unlike our own catalogue. */
export interface BuildState {
  /** Full identifier, namespace included. */
  id: string;
  props: Record<string, string>;
}

/** A schematic, with all its regions merged into one box cropped to its blocks. */
export interface Build {
  name: string;
  dataVersion: number;
  /** Version of the .litematic format itself. */
  formatVersion: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  /** Palette indices in y, z, x order; 0 is air. */
  cells: Uint16Array;
  palette: BuildState[];
  blocks: number;
  /** Positions are relative to the box corner. */
  blockEntities: { x: number; y: number; z: number; data: Compound }[];
  entities: { x: number; y: number; z: number; data: Compound }[];
}

/** Larger boxes would not fit in memory next to the island. */
const MAX_VOLUME = 80_000_000;
const EMPTY = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air', 'minecraft:structure_void']);

const num = (c: Compound | undefined, key: string, fallback = 0): number => {
  const tag = c?.[key];
  return tag && typeof tag.value === 'number' ? tag.value : fallback;
};
const text = (c: Compound | undefined, key: string): string => {
  const tag = c?.[key];
  return tag?.type === 'string' ? tag.value : '';
};
const compound = (tag: Tag | undefined): Compound | undefined => (tag?.type === 'compound' ? tag.value : undefined);
const list = (tag: Tag | undefined): readonly Tag[] => (tag?.type === 'list' ? tag.value : []);

export async function readLitematic(bytes: Uint8Array<ArrayBuffer>): Promise<Build> {
  let root: Compound;
  try {
    root = decodeNbt(await gunzip(bytes)).root;
  } catch {
    throw new Error('This file is damaged, or is not a .litematic.');
  }
  const regions = Object.values(compound(root.Regions) ?? {}).map(compound).filter((r) => r !== undefined);
  if (regions.length === 0) throw new Error('This file is not a Litematica schematic.');

  const boxes = regions.map((region) => {
    const at = compound(region.Position), size = compound(region.Size);
    const axis = (key: string) => {
      const start = num(at, key), length = num(size, key);
      // A negative size extends from the region's position towards smaller coordinates.
      return { start, min: length < 0 ? start + length + 1 : start, length: Math.abs(length) };
    };
    return { region, x: axis('x'), y: axis('y'), z: axis('z') };
  }).filter((b) => b.x.length * b.y.length * b.z.length > 0);
  const span = (key: 'x' | 'y' | 'z') => {
    const min = Math.min(...boxes.map((b) => b[key].min));
    return { min, size: Math.max(...boxes.map((b) => b[key].min + b[key].length)) - min };
  };
  const X = span('x'), Y = span('y'), Z = span('z');
  if (!(X.size * Y.size * Z.size <= MAX_VOLUME)) throw new Error('This schematic is too large for the browser.');

  const palette: BuildState[] = [{ id: 'minecraft:air', props: {} }];
  const known = new Map<string, number>();
  const cells = new Uint16Array(X.size * Y.size * Z.size);
  const blockEntities: Build['blockEntities'] = [], entities: Build['entities'] = [];

  for (const { region, x, y, z } of boxes) {
    const states = list(region.BlockStatePalette).map((tag) => {
      const entry = compound(tag);
      const id = text(entry, 'Name').includes(':') ? text(entry, 'Name') : `minecraft:${text(entry, 'Name')}`;
      if (EMPTY.has(id)) return 0;
      const props: Record<string, string> = {};
      for (const [key, value] of Object.entries(compound(entry?.Properties) ?? {})) props[key] = String(value.value);
      const key = stateKey(id, props);
      let index = known.get(key);
      if (index === undefined) {
        index = palette.push({ id, props }) - 1;
        known.set(key, index);
      }
      return index;
    });
    if (palette.length > 65535) throw new Error('This schematic uses too many different blocks.');
    const packed = region.BlockStates;
    const volume = x.length * y.length * z.length;
    const bits = Math.max(2, 32 - Math.clz32(states.length - 1));
    if (packed?.type !== 'longArray' || packed.value.length * 8 < volume * bits) throw new Error('This file is damaged: some blocks are missing.');
    const ox = x.min - X.min, oy = y.min - Y.min, oz = z.min - Z.min;
    for (let j = 0, i = 0; j < y.length; j++) {
      for (let k = 0; k < z.length; k++) {
        let out = ((oy + j) * Z.size + oz + k) * X.size + ox;
        for (let n = 0; n < x.length; n++, i++, out++) {
          const state = states[unpack(packed.value, i, bits)];
          if (state) cells[out] = state;
        }
      }
    }
    for (const tag of list(region.TileEntities)) {
      const data = compound(tag);
      // Block entities count from the region's lowest corner, entities from its position.
      if (data) blockEntities.push({ x: num(data, 'x') + ox, y: num(data, 'y') + oy, z: num(data, 'z') + oz, data });
    }
    for (const tag of list(region.Entities)) {
      const data = compound(tag);
      const [px, py, pz] = list(data?.Pos).map((t) => Number(t.value));
      if (!data || px === undefined || py === undefined || pz === undefined) continue;
      entities.push({ x: x.start - X.min + px, y: y.start - Y.min + py, z: z.start - Z.min + pz, data });
    }
  }

  return crop({
    name: text(compound(root.Metadata), 'Name').trim(),
    dataVersion: num(root, 'MinecraftDataVersion'),
    formatVersion: num(root, 'Version', 6),
    sizeX: X.size, sizeY: Y.size, sizeZ: Z.size, cells, palette, blocks: 0, blockEntities, entities,
  });
}

export function stateKey(id: string, props: Record<string, string>): string {
  const list = Object.entries(props).map(([k, v]) => `${k}=${v}`).sort();
  return list.length ? `${id}[${list.join(',')}]` : id;
}

/** Entries are packed lowest bits first across big-endian longs (see `packLongs`). */
function unpack(bytes: Uint8Array, index: number, bits: number): number {
  const bit = index * bits, at = Math.floor(bit / 8);
  const word = bytes[at ^ 7]! | ((bytes[(at + 1) ^ 7] ?? 0) << 8) | ((bytes[(at + 2) ^ 7] ?? 0) << 16);
  return (word >>> (bit % 8)) & ((1 << bits) - 1);
}

function crop(b: Build): Build {
  let x0 = b.sizeX, y0 = b.sizeY, z0 = b.sizeZ, x1 = -1, y1 = -1, z1 = -1, blocks = 0;
  for (let y = 0, i = 0; y < b.sizeY; y++) {
    for (let z = 0; z < b.sizeZ; z++) {
      for (let x = 0; x < b.sizeX; x++, i++) {
        if (!b.cells[i]) continue;
        blocks++;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        y0 = Math.min(y0, y); y1 = y;
      }
    }
  }
  if (blocks === 0) throw new Error('This schematic is empty.');
  const sizeX = x1 - x0 + 1, sizeY = y1 - y0 + 1, sizeZ = z1 - z0 + 1;
  const cells = new Uint16Array(sizeX * sizeY * sizeZ);
  for (let y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      const from = ((y + y0) * b.sizeZ + z + z0) * b.sizeX + x0;
      cells.set(b.cells.subarray(from, from + sizeX), (y * sizeZ + z) * sizeX);
    }
  }
  const move = <T extends { x: number; y: number; z: number }>(items: T[]) =>
    items.map((e) => ({ ...e, x: e.x - x0, y: e.y - y0, z: e.z - z0 }));
  return { ...b, sizeX, sizeY, sizeZ, cells, blocks, blockEntities: move(b.blockEntities), entities: move(b.entities) };
}
