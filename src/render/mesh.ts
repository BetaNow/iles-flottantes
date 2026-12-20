import { AIR, IS_CUBE, STATES } from '../core/blocks';
import type { Grid } from '../core/grid';
import { hash3 } from '../core/random';
import { TILE_NAMES } from './tiles';

export interface MeshData {
  position: Float32Array<ArrayBuffer>;
  normal: Int8Array<ArrayBuffer>;
  /** Per vertex: u, v, texture layer, ambient light (0 dark to 3 open). */
  tile: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}

export interface IslandMesh {
  cubes: MeshData;
  plants: MeshData;
}

export type Vec = readonly [number, number, number];

export class Builder {
  private position = new Float32Array(3 * 4096);
  private normal = new Int8Array(4 * 4096);
  private tile: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>;
  private index = new Uint32Array(6 * 1024);
  private vertices = 0;
  private indices = 0;

  /** Whole texture coordinates fit in bytes; finer ones need `Uint16Array`. */
  constructor(private readonly Tile: typeof Uint8Array | typeof Uint16Array = Uint8Array) {
    this.tile = new Tile(4 * 4096);
  }

  get quads(): number { return this.indices / 6; }

  vertex(x: number, y: number, z: number, n: Vec, u: number, v: number, layer: number, light: number): void {
    if ((this.vertices + 1) * 4 > this.tile.length) {
      this.position = grow(this.position, new Float32Array(this.position.length * 2));
      this.normal = grow(this.normal, new Int8Array(this.normal.length * 2));
      this.tile = grow(this.tile, new this.Tile(this.tile.length * 2));
    }
    const p = this.vertices * 3, q = this.vertices * 4;
    this.position[p] = x; this.position[p + 1] = y; this.position[p + 2] = z;
    this.normal[q] = n[0] * 127; this.normal[q + 1] = n[1] * 127; this.normal[q + 2] = n[2] * 127;
    this.tile[q] = u; this.tile[q + 1] = v; this.tile[q + 2] = layer; this.tile[q + 3] = light;
    this.vertices++;
  }

  /** Joins the last four vertices, splitting along 1–3 when `flip` is set. */
  quad(flip: boolean): void {
    if (this.indices + 6 > this.index.length) this.index = grow(this.index, new Uint32Array(this.index.length * 2));
    const a = this.vertices - 4;
    this.index.set(flip ? [a, a + 1, a + 3, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a, a + 2, a + 3], this.indices);
    this.indices += 6;
  }

  finish(): MeshData {
    return {
      position: this.position.slice(0, this.vertices * 3),
      normal: this.normal.slice(0, this.vertices * 4),
      tile: this.tile.slice(0, this.vertices * 4),
      index: this.index.slice(0, this.indices),
    };
  }
}

function grow<T extends { set(source: T): void }>(from: T, to: T): T {
  to.set(from);
  return to;
}

/** `across` × `up` = `normal`, which makes every quad wind outwards. */
const FACES: readonly { normal: Vec; across: Vec; up: Vec; part: 'top' | 'side' | 'bottom' }[] = [
  { normal: [1, 0, 0], across: [0, 0, -1], up: [0, 1, 0], part: 'side' },
  { normal: [-1, 0, 0], across: [0, 0, 1], up: [0, 1, 0], part: 'side' },
  { normal: [0, 0, 1], across: [1, 0, 0], up: [0, 1, 0], part: 'side' },
  { normal: [0, 0, -1], across: [-1, 0, 0], up: [0, 1, 0], part: 'side' },
  { normal: [0, 1, 0], across: [1, 0, 0], up: [0, 0, -1], part: 'top' },
  { normal: [0, -1, 0], across: [1, 0, 0], up: [0, 0, 1], part: 'bottom' },
];
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
const UP: Vec = [0, 1, 0];

/** Natural ground gets a random quarter turn per block, as in the game, to hide the repeating pattern. */
const TURNED = Uint8Array.from(STATES, (s) => (
  ['grass_block', 'dirt', 'sand', 'red_sand', 'stone', 'deepslate', 'netherrack', 'mycelium', 'podzol',
    'crimson_nylium', 'warped_nylium', 'moss_block'].includes(s.name) ? 1 : 0
));

const layerOf = new Map(TILE_NAMES.map((name, i) => [name, i]));
const LAYERS = STATES.map((s, i) => (i === AIR ? null : {
  top: layerOf.get(s.tiles.top)!, side: layerOf.get(s.tiles.side)!, bottom: layerOf.get(s.tiles.bottom)!,
}));

export function buildMesh(grid: Grid): IslandMesh {
  const { data, sizeX, sizeY, sizeZ, layer, minX, minY, minZ } = grid;
  const cubes = new Builder(), plants = new Builder();
  const solid = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && z >= 0 && x < sizeX && y < sizeY && z < sizeZ ? IS_CUBE[data[y * layer + z * sizeX + x]!]! : 0;

  for (let i = 0, y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++, i++) {
        const id = data[i]!;
        if (id === AIR) continue;
        const tiles = LAYERS[id]!;
        const wx = x + minX, wy = y + minY, wz = z + minZ;
        if (!IS_CUBE[id]) {
          const state = STATES[id]!;
          if (state.shape === 'vine') addVine(plants, wx, wy, wz, state.facing!, tiles.side);
          else addCross(plants, wx, wy, wz, tiles.side, state.name !== 'pointed_dripstone');
          continue;
        }
        for (const { normal: n, across: a, up: b, part } of FACES) {
          const nx = x + n[0], ny = y + n[1], nz = z + n[2];
          if (solid(nx, ny, nz)) continue;
          const light = [0, 0, 0, 0];
          const turn = part !== 'side' && TURNED[id] ? Math.floor(hash3(wx, wy, wz, 3) * 4) : 0;
          for (let c = 0; c < 4; c++) {
            const [u, v] = CORNERS[c]!;
            const s = u * 2 - 1, t = v * 2 - 1;
            const s1 = solid(nx + a[0] * s, ny + a[1] * s, nz + a[2] * s);
            const s2 = solid(nx + b[0] * t, ny + b[1] * t, nz + b[2] * t);
            const s3 = solid(nx + a[0] * s + b[0] * t, ny + a[1] * s + b[1] * t, nz + a[2] * s + b[2] * t);
            light[c] = s1 && s2 ? 0 : 3 - s1 - s2 - s3;
            cubes.vertex(
              wx + 0.5 + (n[0] + a[0] * s + b[0] * t) / 2,
              wy + 0.5 + (n[1] + a[1] * s + b[1] * t) / 2,
              wz + 0.5 + (n[2] + a[2] * s + b[2] * t) / 2,
              n, CORNERS[(c + turn) % 4]![0], CORNERS[(c + turn) % 4]![1], tiles[part], light[c]!,
            );
          }
          cubes.quad(light[0]! + light[2]! < light[1]! + light[3]!);
        }
      }
    }
  }
  return { cubes: cubes.finish(), plants: plants.finish() };
}

function addCross(out: Builder, x: number, y: number, z: number, layer: number, scatter: boolean): void {
  // A small offset keeps meadows from looking like a planted grid, as the game does.
  const ox = scatter ? (hash3(x, 0, z, 1) - 0.5) * 0.3 : 0, oz = scatter ? (hash3(x, 0, z, 2) - 0.5) * 0.3 : 0;
  const near = 0.1, far = 0.9;
  for (const [x0, z0, x1, z1] of [[near, near, far, far], [near, far, far, near]] as const) {
    out.vertex(x + ox + x0, y, z + oz + z0, UP, 0, 0, layer, 3);
    out.vertex(x + ox + x1, y, z + oz + z1, UP, 1, 0, layer, 3);
    out.vertex(x + ox + x1, y + 1, z + oz + z1, UP, 1, 1, layer, 3);
    out.vertex(x + ox + x0, y + 1, z + oz + z0, UP, 0, 1, layer, 3);
    out.quad(false);
  }
}

function addVine(out: Builder, x: number, y: number, z: number, facing: string, layer: number): void {
  const gap = 0.05;
  const [x0, z0, x1, z1, n] = ({
    north: [0, gap, 1, gap, [0, 0, 1]], south: [1, 1 - gap, 0, 1 - gap, [0, 0, -1]],
    west: [gap, 1, gap, 0, [1, 0, 0]], east: [1 - gap, 0, 1 - gap, 1, [-1, 0, 0]],
  } as Record<string, [number, number, number, number, Vec]>)[facing]!;
  out.vertex(x + x0, y, z + z0, n, 0, 0, layer, 3);
  out.vertex(x + x1, y, z + z1, n, 1, 0, layer, 3);
  out.vertex(x + x1, y + 1, z + z1, n, 1, 1, layer, 3);
  out.vertex(x + x0, y + 1, z + z0, n, 0, 1, layer, 3);
  out.quad(false);
}
