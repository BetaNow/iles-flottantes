import type { Build } from './schematic';

/** Values of `Site.marks`. */
export const FREE = 0;
export const OCCUPIED = 1;
/** Air the build closes off below ground, such as a cellar: the island must not fill it. */
export const ENCLOSED = 2;

/** What the island needs to know about a build. Plans are sizeX × sizeZ maps, in z, x order. */
export interface Site {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  marks: Uint8Array;
  /** Columns standing on the ground, courtyards included. They always get land. */
  base: Uint8Array;
  /** Columns covered at any height, courtyards included. They are kept level. */
  cover: Uint8Array;
  /** Columns that really hold a block. */
  roofed: Uint8Array;
  /** Layers of the build below the island's surface. */
  buried: number;
  /** Land to keep around the base. */
  margin: number;
  /** World position of the box corner, which centres the base on the island. */
  x: number;
  z: number;
  /** Furthest covered column from the island's centre. */
  reach: number;
}

const TURF = new Set(['grass_block', 'podzol', 'mycelium', 'dirt_path', 'crimson_nylium', 'warped_nylium'].map((n) => `minecraft:${n}`));

/**
 * Guesses how many layers belong below ground: up to the last layer of turf if the build brings its own,
 * else everything under its first wide floor (foundations), else the floor its lowest door stands on.
 */
export function guessBuried({ sizeX, sizeY, sizeZ, cells, palette }: Build): number {
  const top = Math.min(sizeY - 1, 12, Math.max(2, Math.floor(sizeY / 3)));
  const turf = palette.map((s) => TURF.has(s.id));
  const door = palette.map((s) => s.id.endsWith('_door') && s.props.half === 'lower');
  const layer = sizeX * sizeZ;
  const filled: number[] = [], grass: number[] = [], columns = new Uint8Array(layer);
  let lowestDoor = -1;
  for (let y = 0; y <= top; y++) {
    let blocks = 0, green = 0;
    for (let i = 0; i < layer; i++) {
      const state = cells[y * layer + i]!;
      if (!state) continue;
      blocks++;
      columns[i] = 1;
      if (turf[state]) green++;
      if (door[state] && lowestDoor < 0) lowestDoor = y;
    }
    filled.push(blocks);
    grass.push(green);
  }
  const area = columns.reduce((a, b) => a + b, 0);
  const ownGround = grass.findLastIndex((count) => count >= area * 0.15);
  if (ownGround >= 0) return ownGround + 1;
  const floor = filled.findIndex((count) => count >= area * 0.5);
  if (floor > 0) return floor;
  return lowestDoor > 0 && lowestDoor <= 2 ? lowestDoor : 0;
}

export function buildSite(build: Build, buried: number, margin: number): Site {
  const { sizeX, sizeY, sizeZ, cells } = build;
  const layer = sizeX * sizeZ;
  const roofed = new Uint8Array(layer), standing = new Uint8Array(layer);
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue;
    roofed[i % layer] = 1;
    if (i < (buried + 3) * layer) standing[i % layer] = 1;
  }
  const base = fillHoles(standing, sizeX, sizeZ), cover = fillHoles(roofed, sizeX, sizeZ);

  let x0 = sizeX, x1 = 0, z0 = sizeZ, z1 = 0;
  for (let i = 0; i < layer; i++) {
    if (!base[i]) continue;
    const x = i % sizeX, z = Math.floor(i / sizeX);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const x = -Math.round((x0 + x1) / 2), z = -Math.round((z0 + z1) / 2);
  let reach = 0;
  for (let i = 0; i < layer; i++) if (cover[i]) reach = Math.max(reach, Math.hypot((i % sizeX) + x, Math.floor(i / sizeX) + z));
  return { sizeX, sizeY, sizeZ, marks: markCells(build, buried), base, cover, roofed, buried, margin, x, z, reach };
}

/**
 * Below ground, the island fills whatever is open to the sides. An enclosed cell stays empty when the build
 * gives it a floor or a ceiling; without either it is a bare yard between foundations, and gets soil.
 */
function markCells({ sizeX, sizeY, sizeZ, cells }: Build, buried: number): Uint8Array {
  const layer = sizeX * sizeZ, depth = Math.min(buried, sizeY);
  const marks = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) if (cells[i]) marks[i] = OCCUPIED;

  const open = new Uint8Array(layer * depth);
  const stack: number[] = [];
  const visit = (i: number) => { if (!cells[i] && !open[i]) { open[i] = 1; stack.push(i); } };
  for (let i = 0; i < open.length; i++) {
    const x = i % sizeX, z = Math.floor((i % layer) / sizeX);
    if (x === 0 || z === 0 || x === sizeX - 1 || z === sizeZ - 1) visit(i);
  }
  while (stack.length) {
    const i = stack.pop()!, x = i % sizeX, z = Math.floor((i % layer) / sizeX);
    if (x > 0) visit(i - 1);
    if (x < sizeX - 1) visit(i + 1);
    if (z > 0) visit(i - sizeX);
    if (z < sizeZ - 1) visit(i + sizeX);
    if (i >= layer) visit(i - layer);
    if (i + layer < open.length) visit(i + layer);
  }
  for (let column = 0; column < layer; column++) {
    let hasFloorOrCeiling = false;
    for (let y = 0; y <= Math.min(depth, sizeY - 1); y++) if (cells[y * layer + column]) hasFloorOrCeiling = true;
    if (!hasFloorOrCeiling) continue;
    for (let y = 0; y < depth; y++) {
      const i = y * layer + column;
      if (!cells[i] && !open[i]) marks[i] = ENCLOSED;
    }
  }
  return marks;
}

/** Adds the cells of a plan that cannot be reached from outside it. */
function fillHoles(plan: Uint8Array, sizeX: number, sizeZ: number): Uint8Array {
  const outside = new Uint8Array(plan.length);
  const stack: number[] = [];
  const visit = (i: number) => { if (!plan[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < sizeX; x++) { visit(x); visit((sizeZ - 1) * sizeX + x); }
  for (let z = 0; z < sizeZ; z++) { visit(z * sizeX); visit(z * sizeX + sizeX - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % sizeX;
    if (x > 0) visit(i - 1);
    if (x < sizeX - 1) visit(i + 1);
    if (i >= sizeX) visit(i - sizeX);
    if (i + sizeX < plan.length) visit(i + sizeX);
  }
  return outside.map((o) => 1 - o);
}
