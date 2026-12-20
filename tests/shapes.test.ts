import { describe, expect, it } from 'vitest';
import type { Build } from '../src/core/schematic';
import { meshBuild, UV_STEPS } from '../src/render/buildmesh';
import { Shapes, SIDES } from '../src/render/shapes';

const cube = (texture: string) => ({ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(SIDES.map((s) => [s, { texture, cullface: s }])) });
const shapes = new Shapes({
  stone: { variants: { '': { model: 'minecraft:block/stone' } } },
  glass: { variants: { '': { model: 'block/glass' } } },
  furnace: { variants: { 'facing=north,lit=false': { model: 'block/furnace' }, 'facing=east,lit=false': { model: 'block/furnace', y: 90 } } },
  slab: { variants: { 'type=bottom': { model: 'block/slab' }, 'type=top': { model: 'block/slab', x: 180, uvlock: true } } },
  fence: { multipart: [{ apply: { model: 'block/post' } }, { when: { OR: [{ north: 'true' }, { south: 'true|low' }] }, apply: { model: 'block/post' } }] },
  flower: { variants: { '': [{ model: 'block/flower' }, { model: 'block/other' }] } },
} as never, {
  'block/cube': { elements: [cube('#all')] },
  'block/stone': { parent: 'minecraft:block/cube', textures: { all: 'minecraft:block/stone' } },
  'block/glass': { parent: 'block/cube', textures: { all: 'block/glass' } },
  'block/furnace': { textures: { front: '#f', f: 'block/furnace_front', side: 'block/furnace_side' }, elements: [{ ...cube('#side'), faces: { ...cube('#side').faces, north: { texture: '#front', cullface: 'north' } } }] },
  'block/slab': { elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: { down: { texture: 'block/s', cullface: 'down' }, up: { texture: 'block/s' }, north: { texture: 'block/s', cullface: 'north' } } }] },
  'block/post': { elements: [{ from: [6, 0, 6], to: [10, 16, 10], faces: { north: { texture: 'block/p' } } }] },
  'block/flower': { elements: [{ from: [0, 0, 8], to: [16, 16, 8], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { north: { texture: 'block/f' }, south: { texture: 'block/f' }, east: { texture: 'block/f' } } }] },
} as never);
const shape = (name: string, props: Record<string, string> = {}) => shapes.shape({ id: `minecraft:${name}`, props });
const heights = (q: { corners: Float32Array }) => [1, 4, 7, 10].map((i) => q.corners[i]!);

const row = (...names: string[]): Build => ({
  name: '', dataVersion: 4189, formatVersion: 7, sizeX: names.length, sizeY: 1, sizeZ: 1, cells: Uint16Array.from(names, (_, i) => i + 1),
  palette: [{ id: 'minecraft:air', props: {} }, ...names.map((n) => ({ id: `minecraft:${n}`, props: {} }))], blocks: names.length, blockEntities: [], entities: [],
});

describe('block shapes', () => {
  it('follows parents and texture references, and points faces outwards', () => {
    const { quads, solid, known } = shape('stone');
    expect([quads.length, solid, known]).toEqual([6, true, true]);
    expect(new Set(quads.map((q) => q.texture))).toEqual(new Set(['block/stone']));
    for (const q of quads) {
      const out = [0, 1, 2].map((axis) => ([0, 3, 6, 9].reduce((s, i) => s + q.corners[i + axis]!, 0) / 4 - 0.5) * 2);
      out.forEach((v, axis) => expect(q.normal[axis]).toBeCloseTo(v));
    }
  });

  it('turns north towards east', () => {
    const front = (props: Record<string, string>) => shape('furnace', props).quads.find((q) => q.texture === 'block/furnace_front')!;
    expect(SIDES[front({ facing: 'north', lit: 'false' }).cull]).toBe('north');
    expect(SIDES[front({ facing: 'east', lit: 'false' }).cull]).toBe('east');
    // Unknown to older files: the property is ignored rather than losing the block.
    expect(SIDES[front({ facing: 'east' }).cull]).toBe('east');
  });

  it('flips slabs over while keeping locked textures upright', () => {
    const side = (type: string) => shape('slab', { type }).quads.find((q) => q.texture && Math.abs(q.normal[1]) < 0.5)!;
    expect(Math.max(...heights(side('bottom')))).toBe(0.5);
    expect(Math.min(...heights(side('top')))).toBe(0.5);
    for (const q of [side('bottom'), side('top')]) {
      for (let c = 0; c < 4; c++) expect(q.uv[c * 2 + 1]).toBeCloseTo(1 - q.corners[c * 3 + 1]!);
    }
    expect(shape('slab', { type: 'top' }).solid).toBe(false);
  });

  it('assembles multipart blocks', () => {
    expect(shape('fence', { north: 'false', south: 'false' }).quads).toHaveLength(1);
    expect(shape('fence', { north: 'true', south: 'false' }).quads).toHaveLength(2);
    expect(shape('fence', { north: 'false', south: 'low' }).quads).toHaveLength(2);
  });

  it('turns crossed plants by 45° and drops faces without area', () => {
    const { quads } = shape('flower');
    expect(quads).toHaveLength(2);
    expect(Math.abs(quads[0]!.normal[0])).toBeCloseTo(Math.SQRT1_2);
    expect(Math.min(...quads[0]!.corners)).toBeCloseTo(0);
  });

  it.each([
    ['chest', { facing: 'west', type: 'single' }], ['chest', { facing: 'north', type: 'left' }], ['red_bed', { facing: 'east', part: 'head' }], ['spruce_wall_sign', { facing: 'south' }],
    ['oak_sign', { rotation: '3' }], ['spruce_wall_hanging_sign', { facing: 'north' }], ['white_wall_banner', { facing: 'north' }], ['decorated_pot', { facing: 'north' }], ['skeleton_skull', { rotation: '0' }],
  ] as [string, Record<string, string>][])('has a hand-made model for %s', (name, props) => {
    const { quads, known, solid } = shape(name, props);
    expect([known, solid]).toEqual([true, false]);
    expect(quads.length).toBeGreaterThan(5);
  });

  it('stands a wall sign against the wall behind it', () => {
    const z = (facing: string) => shape('oak_wall_sign', { facing }).quads.flatMap((q) => [2, 5, 8, 11].map((i) => q.corners[i]!));
    expect(Math.min(...z('north'))).toBeGreaterThan(0.8);
    expect(Math.max(...z('south'))).toBeLessThan(0.2);
  });

  it('leaves empty states empty', () => {
    const bare = new Shapes({ wall: { multipart: [{ when: { up: 'true' }, apply: { model: 'x' } }] } } as never, {});
    expect(bare.shape({ id: 'minecraft:wall', props: { up: 'false' } })).toEqual({ quads: [], solid: false, known: true });
  });

  it('shows a plain cube for unknown blocks', () => {
    expect(shape('mod_machine')).toMatchObject({ known: false, solid: true });
  });
});

describe('meshing a build', () => {
  it('hides faces between solid blocks, and inside a pane of glass', () => {
    expect(meshBuild(row('stone', 'stone'), shapes).mesh.solid.index.length / 6).toBe(10);
    expect(meshBuild(row('glass', 'glass'), shapes).mesh.solid.index.length / 6).toBe(10);
    expect(meshBuild(row('stone', 'glass'), shapes).mesh.solid.index.length / 6).toBe(11);
  });

  it('draws water as a translucent surface below the block top', () => {
    const { mesh } = meshBuild(row('water', 'water'), shapes);
    expect(mesh.solid.index.length).toBe(0);
    expect(mesh.glass.index.length / 6).toBe(10);
    expect(Math.max(...mesh.glass.position.filter((_, i) => i % 3 === 1))).toBe(14 / 16);
    expect(Math.max(...mesh.glass.tile)).toBe(UV_STEPS);
  });
});
