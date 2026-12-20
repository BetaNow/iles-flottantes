import type { Build } from '../core/schematic';
import { Builder, type MeshData } from './mesh';
import type { BlockShape, Shapes } from './shapes';
import { SIDE_STEPS } from './shapes';
import { isTranslucent } from './textures';

export interface BuildMesh {
  /** Opaque and cut-out faces. */
  solid: MeshData;
  /** Faces to blend with what is behind them. */
  glass: MeshData;
  /** Texture name of each layer. */
  textures: string[];
}

/** Texture coordinates are stored as whole numbers of 1/4096. */
export const UV_STEPS = 4096;
const MAX_QUADS = 2_500_000;
const FLUID = /^minecraft:(flowing_)?(water|lava)$/;

export function meshBuild(build: Build, shapes: Shapes): { mesh: BuildMesh; looks: BlockShape[] } {
  const { cells, palette, sizeX, sizeY, sizeZ } = build;
  const layer = sizeX * sizeZ;
  const looks = palette.map((state, i): BlockShape => (i === 0 || FLUID.test(state.id) ? { quads: [], solid: false, known: true } : shapes.shape(state)));
  const solids = Uint8Array.from(looks, (l) => (l.solid ? 1 : 0));
  // Panes of one kind merge into each other, like the game's glass and ice.
  const merges = palette.map((s) => (/glass$|ice$|slime_block$|honey_block$/.test(s.id) ? s.id : ''));

  const textures: string[] = [];
  const layers = new Map<string, number>();
  const layerOf = (texture: string) => {
    let index = layers.get(texture);
    if (index === undefined) { index = textures.push(texture) - 1; layers.set(texture, index); }
    return index;
  };
  const solid = new Builder(Uint16Array), glass = new Builder(Uint16Array);
  const at = (x: number, y: number, z: number) =>
    (x >= 0 && y >= 0 && z >= 0 && x < sizeX && y < sizeY && z < sizeZ ? cells[y * layer + z * sizeX + x]! : 0);
  const blocks = (x: number, y: number, z: number) => solids[at(x, y, z)]!;

  for (let y = 0, i = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++, i++) {
        const id = cells[i]!;
        if (id === 0) continue;
        const fluid = FLUID.exec(palette[id]!.id);
        if (fluid) {
          addFluid(fluid[2]! === 'water', x, y, z);
          continue;
        }
        for (const q of looks[id]!.quads) {
          const step = q.cull >= 0 ? SIDE_STEPS[q.cull]! : null;
          if (step) {
            const other = at(x + step[0], y + step[1], z + step[2]);
            if (solids[other] || (q.full && merges[id] && merges[id] === merges[other])) continue;
          }
          const out = isTranslucent(q.texture) ? glass : solid;
          const texture = layerOf(q.texture);
          const light = [3, 3, 3, 3];
          for (let c = 0; c < 4; c++) {
            const cx = q.corners[c * 3]!, cy = q.corners[c * 3 + 1]!, cz = q.corners[c * 3 + 2]!;
            if (step && q.full) {
              // The two directions lying in the face, pointing from its centre to this corner.
              const sides = [cx, cy, cz].map((v, axis) => (step[axis] ? 0 : v > 0.5 ? 1 : -1));
              const nx = x + step[0], ny = y + step[1], nz = z + step[2];
              const [a, b] = [0, 1, 2].filter((axis) => !step[axis]).map((axis) => sides.map((s, k) => (k === axis ? s : 0)));
              const s1 = blocks(nx + a![0]!, ny + a![1]!, nz + a![2]!), s2 = blocks(nx + b![0]!, ny + b![1]!, nz + b![2]!);
              light[c] = s1 && s2 ? 0 : 3 - s1 - s2 - blocks(nx + sides[0]!, ny + sides[1]!, nz + sides[2]!);
            }
            out.vertex(
              x + cx, y + cy, z + cz, q.normal,
              toSteps(q.uv[c * 2]!), toSteps(1 - q.uv[c * 2 + 1]!), texture, light[c]!,
            );
          }
          out.quad(light[0]! + light[2]! < light[1]! + light[3]!);
        }
        if (solid.quads + glass.quads > MAX_QUADS) throw new Error('This schematic is too detailed to preview in the browser.');
      }
    }
  }
  return { mesh: { solid: solid.finish(), glass: glass.finish(), textures }, looks };

  function addFluid(water: boolean, x: number, y: number, z: number): void {
    const out = water ? glass : solid;
    const texture = layerOf(water ? 'block/water_still|#3f76e4' : 'block/lava_still');
    const same = (id: number) => FLUID.exec(palette[id]!.id)?.[2] === (water ? 'water' : 'lava');
    const height = same(at(x, y + 1, z)) ? 1 : 14 / 16;
    SIDE_STEPS.forEach((step) => {
      const other = at(x + step[0], y + step[1], z + step[2]);
      if (same(other) || (solids[other] && step[1] <= 0)) return;
      // Two directions spanning the side, with `across` × `up` pointing outwards.
      const up = step[1] ? [0, 0, -step[1]] : [0, 1, 0];
      const across = [up[1]! * step[2] - up[2]! * step[1], up[2]! * step[0] - up[0]! * step[2], up[0]! * step[1] - up[1]! * step[0]];
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        const p = [0, 1, 2].map((k) => 0.5 + (step[k]! + across[k]! * (u * 2 - 1) + up[k]! * (v * 2 - 1)) / 2);
        out.vertex(x + p[0]!, y + p[1]! * height, z + p[2]!, step, u * UV_STEPS, v * UV_STEPS, texture, 3);
      }
      out.quad(false);
    });
  }
}

const toSteps = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * UV_STEPS);
