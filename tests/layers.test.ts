import { describe, expect, it } from 'vitest';
import { AIR, blockId } from '../src/core/blocks';
import { deserialize, serialize } from '../src/core/fields';
import { generate, type Island } from '../src/core/generate';
import { decodeLayer, encodeLayer, layer, type Layer } from '../src/core/layers';
import { DEFAULT_PARAMS } from '../src/core/params';
import { params } from './helpers';

const rockKeys = new Set(['stone', 'andesite', 'tuff', 'calcite', 'deepslate', 'gravel']);

/** Counts blocks among the cells that touch air, which are the ones anyone sees. */
function visible({ grid }: Island, keys: string[]): number[] {
  const ids = keys.map(blockId), counts = keys.map(() => 0);
  const { data, sizeX, sizeY, sizeZ, layer: plane } = grid;
  for (let y = 1, i = 0; y < sizeY - 1; y++) for (let z = 1; z < sizeZ - 1; z++) for (let x = 1; x < sizeX - 1; x++) {
    i = y * plane + z * sizeX + x;
    const k = ids.indexOf(data[i]!);
    if (k < 0) continue;
    if ([1, -1, sizeX, -sizeX, plane, -plane].some((d) => data[i + d] === AIR)) counts[k]!++;
  }
  return counts;
}
const shares = (counts: number[]) => counts.map((c) => c / counts.reduce((a, b) => a + b, 0));

describe('layer settings', () => {
  it('survive a trip through the address bar', () => {
    const rock = layer('sun', 30, 'calcite', ['stone', 7], 'deepslate');
    expect(encodeLayer(rock)).toBe('sun.30.calcite.stone~7.deepslate');
    expect(encodeLayer(DEFAULT_PARAMS.rock)).toBe('gradient.45.stone~100.andesite');
    expect(decodeLayer(encodeLayer(rock), rockKeys)).toEqual(rock);
    const p = { ...DEFAULT_PARAMS, rock, surface: layer('random', 0, 'grass_block', ['moss_block', 3]) };
    expect(deserialize(serialize(p))).toEqual(p);
  });

  it('drop what they do not understand', () => {
    expect(decodeLayer('sun.30.lava.stone~999.stone~x', rockKeys)).toEqual(layer('sun', 30, ['stone', 100]));
    expect(decodeLayer('glitter.30.stone', rockKeys)).toBeNull();
    expect(decodeLayer('gradient.20.lava', rockKeys)).toBeNull();
    expect(decodeLayer(`gradient.20.${'stone.'.repeat(20)}`, rockKeys)!.blocks).toHaveLength(8);
  });

  it('read links from before, as the same island', () => {
    const old = deserialize('rockTop=calcite&rockMid=calcite&rockLow=tuff&rockBlend=15&surface=snow_block&surfaceAlt=stone&surfaceAltAmount=12&soil=gravel');
    expect(old.rock).toEqual(layer('gradient', 15, ['calcite', 100], 'tuff'));
    expect(old.surface).toEqual(layer('patches', 35, ['snow_block', 88], ['stone', 12]));
    expect(old.soil).toEqual(layer('gradient', 40, 'gravel'));
    expect(deserialize('rockLow=tuff').rock).toEqual(layer('gradient', 45, ['stone', 100], 'tuff'));
    expect(deserialize('surface=lava&soil=__proto__')).toEqual(DEFAULT_PARAMS);
  });
});

describe('patterns', () => {
  const rock = (l: Layer, extra = {}) => generate(params({ rock: l, oreDensity: 0, ...extra }));

  it('give one block wherever a layer has only one, whatever the pattern', () => {
    const plain = rock(layer('gradient', 45, 'tuff')).grid.data;
    for (const pattern of ['random', 'patches', 'sun'] as const) expect(rock(layer(pattern, 45, 'tuff')).grid.data).toEqual(plain);
  });

  it('share blocks by weight when random', () => {
    const [stone, tuff] = shares(visible(rock(layer('random', 0, ['stone', 75], ['tuff', 25])), ['stone', 'tuff']));
    expect(stone).toBeCloseTo(0.75, 1);
    expect(tuff).toBeCloseTo(0.25, 1);
  });

  it('put the first block of a gradient on top', () => {
    const { grid } = rock(layer('gradient', 0, 'calcite', 'stone', 'deepslate'));
    const meanY = (key: string) => {
      let sum = 0, n = 0;
      grid.data.forEach((id, i) => { if (id === blockId(key)) { sum += Math.floor(i / grid.layer); n++; } });
      return sum / n;
    };
    expect(meanY('calcite')).toBeGreaterThan(meanY('stone'));
    expect(meanY('stone')).toBeGreaterThan(meanY('deepslate'));
  });

  /** Blocks found on cells whose only open side is above, or below. */
  function facing({ grid }: Island, keys: string[]) {
    const ids = keys.map(blockId), up = keys.map(() => 0), down = keys.map(() => 0);
    const { data, sizeX, layer: plane } = grid;
    data.forEach((id, i) => {
      const k = ids.indexOf(id);
      if (k < 0 || [1, -1, sizeX, -sizeX].some((d) => data[i + d] === AIR)) return;
      if (data[i + plane] === AIR && data[i - plane] !== AIR) up[k]!++;
      if (data[i - plane] === AIR && data[i + plane] !== AIR) down[k]!++;
    });
    return { up, down };
  }

  it('give sunlit faces the first block and shaded ones the last', () => {
    const lit = rock(layer('sun', 0, 'calcite', 'stone', 'deepslate'));
    const { down } = facing(lit, ['calcite', 'stone', 'deepslate']);
    // Most undersides take the darkest block; the brightest one is rare there.
    expect(down[2]).toBeGreaterThan((down[0]! + down[1]!) * 2);
    expect(down[0]).toBeLessThan(down[2]! / 5);
    const sunny = generate(params({ surface: layer('sun', 0, 'sand', 'grass_block'), treeDensity: 0, hillHeight: 0, edgeDrop: 0 }));
    const { up } = facing(sunny, ['sand', 'grass_block']);
    expect(up[0]).toBeGreaterThan(up[1]! * 4);
    const west = rock(layer('sun', 0, 'calcite', 'stone', 'deepslate'), { sunAzimuth: 216 });
    expect(west.grid.data).not.toEqual(lit.grid.data);
  });

  it('shade the surface and subsoil too', () => {
    const island = generate(params({ surface: layer('sun', 0, 'sand', 'grass_block'), soil: layer('sun', 0, ['gravel', 3], 'dirt'), hillHeight: 20, edgeDrop: 6 }));
    expect(visible(island, ['sand', 'grass_block']).every((n) => n > 0)).toBe(true);
    expect(visible(island, ['gravel', 'dirt']).every((n) => n > 0)).toBe(true);
  });
});
