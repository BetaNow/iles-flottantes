import type { BuildState } from '../core/schematic';
import { fromMirror } from './mcmeta';
import type { Vec } from './mesh';
import { specialModel, type ModelElement } from './special';

/** A flat piece of a block, in block units. */
export interface Quad {
  /** x, y, z of the top-left, bottom-left, bottom-right and top-right corners. */
  corners: Float32Array;
  /** u, v of each corner, v going down, from 0 to 1. */
  uv: Float32Array;
  texture: string;
  normal: Vec;
  /** Side of the cell (index in SIDE_STEPS) whose neighbour can hide this quad, or -1. */
  cull: number;
  /** True when it covers that whole side. */
  full: boolean;
}

export interface BlockShape {
  quads: Quad[];
  /** Hides whatever touches it. */
  solid: boolean;
  /** False when the game data does not know the block: a plain cube stands in for it. */
  known: boolean;
}

type Point = [number, number, number];
interface Variant { model: string; x?: number; y?: number; uvlock?: boolean }
type Condition = Record<string, unknown>;
interface Definition {
  variants?: Record<string, Variant | Variant[]>;
  multipart?: { when?: Condition; apply: Variant | Variant[] }[];
}
interface Model { parent?: string; textures?: Record<string, string>; elements?: ModelElement[] }

export const SIDES = ['east', 'west', 'up', 'down', 'south', 'north'] as const;
export const SIDE_STEPS: readonly Vec[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** Corners as 0 (from) or 1 (to) on each axis, in the order the game uses: top-left first, then counter-clockwise. */
const CORNERS: Record<string, readonly Vec[]> = {
  north: [[1, 1, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0]],
  south: [[0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1]],
  west: [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]],
  east: [[1, 1, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0]],
  up: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  down: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]],
};

/** Texture coordinates a point gets when the texture is projected straight onto a side. */
const PROJECT: Record<string, (p: Point) => [number, number]> = {
  north: ([x, y]) => [16 - x, 16 - y], south: ([x, y]) => [x, 16 - y],
  west: ([, y, z]) => [z, 16 - y], east: ([, y, z]) => [16 - z, 16 - y],
  up: ([x, , z]) => [x, z], down: ([x, , z]) => [x, 16 - z],
};

/** Blocks renamed since some of the versions we accept. */
const RENAMED: Record<string, string> = { grass: 'short_grass', chain: 'iron_chain', grass_path: 'dirt_path', sign: 'oak_sign', wall_sign: 'oak_wall_sign' };
const SEE_THROUGH = /glass|(^|_)ice$|slime_block|honey_block|copper_grate|spawner|mangrove_roots|beacon|vault|scaffolding|nether_portal/;

const bare = (id: string) => id.replace(/^minecraft:/, '');

export class Shapes {
  constructor(private readonly definitions: Record<string, Definition>, private readonly models: Record<string, Model>) {}

  static async load(): Promise<Shapes> {
    try {
      return await fromMirror('summary', async (get) => {
        const [definitions, models] = await Promise.all([
          get('assets/block_definition/data.min.json').then((r) => r.json()), get('assets/model/data.min.json').then((r) => r.json()),
        ]);
        return new Shapes(definitions, models);
      });
    } catch {
      throw new Error("Minecraft's block shapes could not be loaded. Check your connection and try again.");
    }
  }

  shape(state: BuildState): BlockShape {
    const name = RENAMED[bare(state.id)] ?? bare(state.id);
    const quads: Quad[] = [];
    const special = specialModel(name, state.props);
    if (special) {
      for (const element of special.elements) bake(element, (t) => t, { y: special.turn }, '', quads);
      return { quads, solid: false, known: true };
    }
    const tint = tintOf(name, state.props);
    for (const variant of this.variants(name, state.props)) {
      const { elements, textures } = this.model(variant.model);
      const lookup = (reference: string) => {
        // References start with '#', though a few models leave it out.
        let texture: string | undefined = reference;
        for (let hops = 0; texture && !texture.includes('/') && hops < 12; hops++) texture = textures[texture.replace('#', '')];
        return texture ? bare(texture) : 'block/missing';
      };
      for (const element of elements) bake(element, lookup, variant, tint, quads);
    }
    // Some states really are empty, like a wall without post or sides.
    if (quads.length === 0 && this.definition(name)) return { quads, solid: false, known: true };
    if (quads.length === 0) {
      const texture = 'block/light_gray_concrete';
      bake({ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(SIDES.map((s) => [s, { texture, cullface: s }])) }, (t) => t, {}, '', quads);
      return { quads, solid: true, known: false };
    }
    const covered = new Set(quads.filter((q) => q.full).map((q) => q.cull));
    return { quads, solid: covered.size === 6 && !SEE_THROUGH.test(name), known: true };
  }

  private definition(name: string): Definition | undefined {
    return this.definitions[name] ?? this.definitions[`minecraft:${name}`];
  }

  private variants(name: string, props: Record<string, string>): Variant[] {
    const definition = this.definition(name);
    const first = (v: Variant | Variant[]) => (Array.isArray(v) ? v[0]! : v);
    if (definition?.variants) {
      // Files from other versions may lack a property: it then matches anything.
      const variants = Object.entries(definition.variants);
      const match = variants.find(([key]) =>
        key.split(',').filter(Boolean).every((pair) => {
          const [k, v] = pair.split('=') as [string, string];
          return props[k] === undefined || props[k] === v;
        })) ?? variants[0];
      return match ? [first(match[1])] : [];
    }
    return (definition?.multipart ?? []).filter((part) => !part.when || meets(part.when, props)).map((part) => first(part.apply));
  }

  private model(id: string): { elements: ModelElement[]; textures: Record<string, string> } {
    let elements: ModelElement[] | undefined;
    let textures: Record<string, string> = {};
    let name: string | undefined = bare(id);
    for (let depth = 0; name && depth < 12; depth++) {
      const model: Model | undefined = this.models[name] ?? this.models[`minecraft:${name}`];
      elements ??= model?.elements;
      textures = { ...model?.textures, ...textures };
      name = model?.parent && bare(model.parent);
    }
    return { elements: elements ?? [], textures };
  }
}

function meets(when: Condition, props: Record<string, string>): boolean {
  if (Array.isArray(when.OR)) return when.OR.some((c) => meets(c as Condition, props));
  if (Array.isArray(when.AND)) return when.AND.every((c) => meets(c as Condition, props));
  return Object.entries(when).every(([key, value]) => String(value).split('|').includes(props[key] ?? ''));
}

function bake(
  element: ModelElement, lookup: (reference: string) => string,
  turn: { x?: number; y?: number; uvlock?: boolean }, tint: string, out: Quad[],
): void {
  const { from, to } = element;
  for (const [side, face] of Object.entries(element.faces)) {
    const original = CORNERS[side]!.map((c) => c.map((end, axis) => (end ? to[axis] : from[axis])) as Point);
    const [a, , b] = original.map(PROJECT[side]!);
    const [u0, v0, u1, v1] = face.uv ?? [a![0], a![1], b![0], b![1]];
    const box = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]] as const;
    const points = original.map((p) => turnPoint(turnElement(p, element), turn));

    const toward = direction(turnPoint(scaled(SIDE_STEPS[SIDES.indexOf(side as (typeof SIDES)[number])]!), turn));
    const locked = turn.uvlock && toward >= 0 && !element.rotation;
    const uv = points.flatMap((p, i) => {
      const [u, v] = locked ? PROJECT[SIDES[toward]!]!(p) : box[(i + (face.rotation ?? 0) / 90) % 4]!;
      return [u / 16, v / 16];
    });

    const normal = normalOf(points);
    if (!normal) continue;
    const hiddenBy = face.cullface ? direction(turnPoint(scaled(SIDE_STEPS[SIDES.indexOf(face.cullface as (typeof SIDES)[number])]!), turn)) : -1;
    const texture = lookup(face.texture) + (face.tintindex !== undefined && face.tintindex >= 0 ? tint : '');
    out.push({
      corners: Float32Array.from(points.flat(), (v) => v / 16), uv: Float32Array.from(uv), texture, normal,
      cull: hiddenBy, full: hiddenBy >= 0 && coversSide(points, hiddenBy),
    });
  }
}

/** A unit step as a point 8 pixels away from the block's centre. */
const scaled = (step: Vec): Point => [step[0] * 8 + 8, step[1] * 8 + 8, step[2] * 8 + 8];

function direction([x, y, z]: Point): number {
  return SIDE_STEPS.findIndex((s) => Math.abs(x - 8 - s[0] * 8) + Math.abs(y - 8 - s[1] * 8) + Math.abs(z - 8 - s[2] * 8) < 0.01);
}

function turnElement(p: Point, { rotation }: ModelElement): Point {
  if (!rotation || !rotation.angle) return p;
  const { origin: o, axis, angle, rescale } = rotation;
  const r = (angle * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), k = rescale ? 1 / Math.cos(r) : 1;
  const [x, y, z] = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const q: Point = axis === 'x' ? [x, (y * cos - z * sin) * k, (y * sin + z * cos) * k]
    : axis === 'y' ? [(x * cos + z * sin) * k, y, (z * cos - x * sin) * k]
      : [(x * cos - y * sin) * k, (x * sin + y * cos) * k, z];
  return [q[0] + o[0], q[1] + o[1], q[2] + o[2]];
}

/** Block definitions turn clockwise: first around x (top towards north), then around y (north towards east). */
function turnPoint(p: Point, { x = 0, y = 0 }: { x?: number; y?: number }): Point {
  let [px, py, pz] = [p[0] - 8, p[1] - 8, p[2] - 8];
  if (x) {
    const r = (x * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    [py, pz] = [py * cos + pz * sin, pz * cos - py * sin];
  }
  if (y) {
    const r = (y * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    [px, pz] = [px * cos - pz * sin, px * sin + pz * cos];
  }
  return [px + 8, py + 8, pz + 8];
}

/** Outward direction, or null for a face without area. */
function normalOf([a, b, c]: Point[]): Vec | null {
  const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]] as const, v = [c![0] - b![0], c![1] - b![1], c![2] - b![2]] as const;
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
  const length = Math.hypot(...n);
  return length < 1e-4 ? null : [n[0] / length, n[1] / length, n[2] / length];
}

function coversSide(points: Point[], side: number): boolean {
  return SIDE_STEPS[side]!.every((step, axis) => {
    const values = points.map((p) => p[axis]!), lo = Math.min(...values), hi = Math.max(...values);
    return step ? Math.abs(lo - (step > 0 ? 16 : 0)) < 0.01 && hi - lo < 0.01 : lo < 0.01 && hi > 15.99;
  });
}

/** Color suffix for faces the game tints, using the same plains biome as the island. */
function tintOf(name: string, props: Record<string, string>): string {
  if (name === 'birch_leaves') return '|#80a755';
  if (name === 'spruce_leaves') return '|#619961';
  if (/^(oak|jungle|acacia|dark_oak|mangrove)_leaves$|^vine$/.test(name)) return '|#77ab2f';
  if (/grass|fern|sugar_cane|pink_petals|wildflowers|^bush$/.test(name)) return '|#91bd59';
  if (name === 'lily_pad') return '|#208030';
  if (name === 'leaf_litter') return '|#9e814d';
  if (/water_cauldron/.test(name)) return '|#3f76e4';
  if (/attached_(melon|pumpkin)_stem/.test(name)) return '|#e0c71c';
  if (/(melon|pumpkin)_stem/.test(name)) {
    const age = Number(props.age ?? 7);
    return `|#${[age * 32, 255 - age * 8, age * 4].map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('')}`;
  }
  if (name === 'redstone_wire') {
    const power = Number(props.power ?? 0) / 15;
    return `|#${Math.round((power * 0.6 + (power ? 0.4 : 0.3)) * 255).toString(16).padStart(2, '0')}0000`;
  }
  return '';
}
