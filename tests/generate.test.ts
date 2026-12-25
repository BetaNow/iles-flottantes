import { describe, expect, it } from 'vitest';
import { AIR, blockId, IS_CUBE, STATES } from '../src/core/blocks';
import { generate, type Island } from '../src/core/generate';
import type { Params } from '../src/core/params';
import { TREES, type TreeKind } from '../src/core/trees';
import { layer } from '../src/core/layers';
import { blocks, params, solidGroups } from './helpers';

const CASES: Record<string, Partial<Params>> = {
  default: {},
  tiny: { radius: 6, hillHeight: 2, depth: 5, spikeLength: 6 },
  bare: { treeDensity: 0, grassDensity: 0, flowerDensity: 0, vineDensity: 0, centralSpike: 0, spikeDensity: 0 },
  steep: { hillHeight: 40, hillScale: 0, edgeDrop: 8, depth: 4, terrace: 5 },
  ragged: { irregularity: 100, coastDetail: 100, stretch: 100, roughness: 100 },
  needles: { spikeWidth: 1, spikeLength: 60, lean: 100, spikeDensity: 100, dripstoneTips: true },
  desert: { surface: blocks('sand'), soil: blocks('sand'), soilDepth: 8, rock: blocks('sandstone', 'sandstone', 'red_sandstone') },
  gravel: { surface: blocks('gravel'), soil: blocks('gravel'), soilDepth: 10, depth: 4, spikeDensity: 0, centralSpike: 0 },
  sunlit: { surface: layer('sun', 50, 'sand', 'grass_block', 'moss_block'), soil: layer('sun', 0, 'gravel', 'dirt'), rock: layer('sun', 30, 'calcite', 'stone', 'deepslate') },
  scattered: { surface: layer('random', 0, 'grass_block', ['podzol', 3]), soil: layer('patches', 80, 'dirt', 'sand'), rock: layer('patches', 20, 'stone', 'gravel', 'tuff') },
  archipelago: { satellites: 8, satelliteSize: 25, satelliteSpread: 40, satelliteHeight: 20 },
  dressed: { oreDensity: 100, surface: layer('patches', 35, 'grass_block', 'moss_block'), treeDensity: 100, treeSize: 2, vineDensity: 100, vineLength: 20 },
};
const SEEDS = ['azur', 'b', 'lune-42'];
const ALL = Object.entries(CASES).flatMap(([name, p]) => SEEDS.map((seed) => ({ name, seed, p: params({ ...p, seed }) })));
const at = (id: number) => STATES[id]!;

function eachBlock({ grid }: Island, visit: (id: number, x: number, y: number, z: number) => void): void {
  for (let i = 0, y = 0; y < grid.sizeY; y++) {
    for (let z = 0; z < grid.sizeZ; z++) {
      for (let x = 0; x < grid.sizeX; x++, i++) {
        if (grid.data[i] !== AIR) visit(grid.data[i]!, x + grid.minX, y + grid.minY, z + grid.minZ);
      }
    }
  }
}

describe('generate', () => {
  it('rebuilds the same island from the same seed, and another one otherwise', () => {
    const a = generate(params()), b = generate(params()), c = generate(params({ seed: 'autre' }));
    expect(b.grid.data).toEqual(a.grid.data);
    expect(c.grid.data).not.toEqual(a.grid.data);
  });

  it.each(ALL)('$name / $seed: every island is one solid piece, with nothing cut off', ({ p }) => {
    const island = generate(p);
    expect(island.blocks).toBeGreaterThan(50);
    expect(island.clipped).toBe(false);
    expect(solidGroups(island)).toBe(1 + p.satellites);
    expect(island.counts[255] ?? 0).toBe(0);
  });

  it.each(ALL)('$name / $seed: every block could stand in the game', ({ p }) => {
    const island = generate(p);
    const { grid } = island;
    const problems: string[] = [];
    eachBlock(island, (id, x, y, z) => {
      const block = at(id);
      const below = at(grid.get(x, y - 1, z)), above = at(grid.get(x, y + 1, z));
      const fail = (why: string) => problems.push(`${block.key} (${x}, ${y}, ${z}): ${why}`);
      if (block.supportedBy && below.key === 'air') fail('would fall');
      if (block.shape === 'vine') {
        const [dx, dz] = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[block.facing!] as [number, number];
        if (!IS_CUBE[grid.get(x + dx, y, z + dz)] && above.key !== block.key) fail('clings to nothing');
      } else if (block.name === 'pointed_dripstone') {
        if (above.shape !== 'cube' && above.name !== 'pointed_dripstone') fail('hangs from nothing');
      } else if (block.key === 'tall_grass_upper') {
        if (below.key !== 'tall_grass_lower') fail('has no lower half');
      } else if (block.shape === 'cross') {
        if (!below.flora) fail(`grows on ${below.key}`);
        if (block.key === 'tall_grass_lower' && above.key !== 'tall_grass_upper') fail('has no upper half');
      }
    });
    expect(problems.slice(0, 5)).toEqual([]);
  });

  it.each(Object.keys(TREES) as TreeKind[])('%s trees grow, at every size', (tree) => {
    for (const [treeSize, seed] of [0.6, 1, 1.6, 2, 2.5].flatMap((size) => SEEDS.map((name) => [size, name] as const))) {
      const island = generate(params({ tree, treeSize, seed, treeDensity: 80, vineDensity: 0 }));
      expect(island.counts[blockId(TREES[tree].log)]).toBeGreaterThan(0);
      expect(island.counts[blockId(TREES[tree].leaves)]).toBeGreaterThan(0);
      expect(island.clipped).toBe(false);
      expect(solidGroups(island)).toBe(1);
    }
  });

  it('follows the size and material settings', () => {
    const small = generate(params({ radius: 12, treeDensity: 0 })), large = generate(params({ radius: 40, treeDensity: 0 }));
    expect(large.grid.sizeX).toBeGreaterThan(small.grid.sizeX * 2);
    const deep = generate(params({ spikeLength: 60 })), shallow = generate(params({ spikeLength: 5 }));
    expect(-deep.grid.minY).toBeGreaterThan(-shallow.grid.minY + 20);
    const nether = generate(params({
      surface: blocks('crimson_nylium'), soil: blocks('netherrack'), rock: blocks('blackstone', 'blackstone', 'basalt'), tree: 'crimson',
    }));
    for (const key of ['grass_block', 'dirt', 'stone', 'andesite']) expect(nether.counts[blockId(key)]).toBe(0);
    for (const key of ['crimson_nylium', 'blackstone', 'basalt']) expect(nether.counts[blockId(key)]).toBeGreaterThan(0);
  });
});
