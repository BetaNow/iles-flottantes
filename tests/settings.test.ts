import { describe, expect, it } from 'vitest';
import { blockId } from '../src/core/blocks';
import { deserialize, FIELD_GROUPS, serialize } from '../src/core/fields';
import { generate } from '../src/core/generate';
import { DEFAULT_PARAMS } from '../src/core/params';
import { applyPreset, PRESETS } from '../src/core/presets';
import { buildMesh } from '../src/render/mesh';
import { paintTile, TILE_NAMES } from '../src/render/tiles';
import { params, solidGroups } from './helpers';

const fields = FIELD_GROUPS.flatMap((g) => g.fields);

describe('settings', () => {
  it('exposes every parameter exactly once', () => {
    expect(['seed', ...fields.map((f) => f.key)].sort()).toEqual(Object.keys(DEFAULT_PARAMS).sort());
  });

  it.each(PRESETS.map((p) => [p.label, p] as const))('%s survives a trip through the address bar', (_, preset) => {
    const p = applyPreset(preset, 'graine & co');
    expect(deserialize(serialize(p))).toEqual(p);
  });

  it('ignores nonsense in a shared link', () => {
    const p = deserialize('radius=99999&depth=abc&lean=&surface=lava&tree=__proto__&dripstoneTips=1&unknown=3');
    expect(p).toEqual({ ...DEFAULT_PARAMS, radius: 72 });
  });

  it.each(PRESETS.map((p) => [p.label, p] as const))('%s builds whole islands', (_, preset) => {
    for (const seed of ['azur', 'k3']) {
      const p = applyPreset(preset, seed);
      const island = generate(p);
      expect(island.clipped).toBe(false);
      expect(solidGroups(island)).toBe(1 + p.satellites);
    }
  });

  it('builds with every slider at either end', () => {
    for (const f of fields) {
      if (f.kind !== 'range') continue;
      for (const value of [f.min, f.max]) {
        const p = params({ satellites: 2, [f.key]: value });
        const island = generate(p);
        expect(island.clipped, `${f.key}=${value}`).toBe(false);
        expect(solidGroups(island), `${f.key}=${value}`).toBe(1 + p.satellites);
      }
    }
  }, 60_000);
});

describe('preview', () => {
  it('has a texture for every block face', () => {
    expect(TILE_NAMES.length).toBeLessThan(256);
    for (const name of TILE_NAMES) expect(paintTile(name).some((v) => v > 0), name).toBe(true);
  });

  it('draws exactly the faces that touch air, facing outwards', () => {
    const { grid } = generate(params({ radius: 10, grassDensity: 0, flowerDensity: 0, vineDensity: 0 }));
    let open = 0;
    const leaf = blockId('air');
    for (let y = 0; y < grid.sizeY; y++) for (let z = 0; z < grid.sizeZ; z++) for (let x = 0; x < grid.sizeX; x++) {
      const [wx, wy, wz] = [x + grid.minX, y + grid.minY, z + grid.minZ];
      if (grid.get(wx, wy, wz) === leaf) continue;
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
        if (grid.get(wx + dx, wy + dy, wz + dz) === leaf) open++;
      }
    }
    const { cubes } = buildMesh(grid);
    expect(cubes.index.length / 6).toBe(open);
    for (let t = 0; t < cubes.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => cubes.position.subarray(cubes.index[t + k]! * 3, cubes.index[t + k]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const n = cubes.normal.subarray(cubes.index[t]! * 4, cubes.index[t]! * 4 + 3);
      const facing = (u[1]! * v[2]! - u[2]! * v[1]!) * n[0]! + (u[2]! * v[0]! - u[0]! * v[2]!) * n[1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * n[2]!;
      if (facing <= 0) throw new Error(`Triangle ${t / 3} faces inwards`);
    }
  });
});
