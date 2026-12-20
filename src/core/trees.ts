import { blockId, SINCE } from './blocks';
import type { Grid } from './grid';
import { hash3, type Rng } from './random';

export type TreeKind =
  | 'oak' | 'birch' | 'spruce' | 'dark_oak' | 'acacia' | 'cherry' | 'azalea' | 'crimson' | 'warped';

interface TreeSpec {
  label: string;
  log: string;
  leaves: string;
  /** Blocks sprinkled through the foliage. */
  accent?: { key: string; chance: number };
  form: 'round' | 'cone' | 'umbrella' | 'flat' | 'fungus';
  height: [number, number];
  radius: number;
  since: number;
}

export const TREES: Record<TreeKind, TreeSpec> = {
  oak: { label: 'Chêne', log: 'oak_log', leaves: 'oak_leaves', form: 'round', height: [4, 6], radius: 2.7, since: SINCE.base },
  birch: { label: 'Bouleau', log: 'birch_log', leaves: 'birch_leaves', form: 'round', height: [6, 8], radius: 2.4, since: SINCE.base },
  spruce: { label: 'Sapin', log: 'spruce_log', leaves: 'spruce_leaves', form: 'cone', height: [7, 10], radius: 2.9, since: SINCE.base },
  dark_oak: { label: 'Chêne noir', log: 'dark_oak_log', leaves: 'dark_oak_leaves', form: 'umbrella', height: [5, 7], radius: 3.6, since: SINCE.base },
  acacia: { label: 'Acacia', log: 'acacia_log', leaves: 'acacia_leaves', form: 'flat', height: [5, 7], radius: 3.4, since: SINCE.base },
  cherry: { label: 'Cerisier', log: 'cherry_log', leaves: 'cherry_leaves', form: 'umbrella', height: [5, 7], radius: 4, since: SINCE.v1_20 },
  azalea: {
    label: 'Azalée', log: 'oak_log', leaves: 'azalea_leaves', accent: { key: 'flowering_azalea_leaves', chance: 0.3 },
    form: 'round', height: [4, 5], radius: 2.8, since: SINCE.base,
  },
  crimson: {
    label: 'Champignon carmin', log: 'crimson_stem', leaves: 'nether_wart_block', accent: { key: 'shroomlight', chance: 0.06 },
    form: 'fungus', height: [6, 9], radius: 3.2, since: SINCE.base,
  },
  warped: {
    label: 'Champignon biscornu', log: 'warped_stem', leaves: 'warped_wart_block', accent: { key: 'shroomlight', chance: 0.06 },
    form: 'fungus', height: [6, 9], radius: 3.2, since: SINCE.base,
  },
};

/** Space to reserve around the island so that no canopy is cut off. */
export function treeMargin(kind: TreeKind, size: number): { side: number; up: number } {
  const t = TREES[kind];
  return { side: Math.ceil(t.radius * size * 1.8 + 4), up: Math.ceil(t.height[1] * size + t.radius * size * 1.5 + 5) };
}

/** Grows one tree whose first log sits at (x, y, z). */
export function growTree(grid: Grid, rng: Rng, kind: TreeKind, size: number, x: number, y: number, z: number): void {
  const spec = TREES[kind];
  const logId = blockId(spec.log);
  const leafId = blockId(spec.leaves);
  const accentId = spec.accent ? blockId(spec.accent.key) : 0;
  const accentChance = spec.accent?.chance ?? 0;
  const salt = Math.floor(rng.next() * 0x7fffffff);
  const height = Math.max(3, Math.round(rng.range(spec.height[0], spec.height[1]) * size));
  const radius = Math.max(1.5, spec.radius * size * rng.range(0.9, 1.12));
  const wide = size >= 1.6 ? 1 : 0;

  const leaf = (lx: number, ly: number, lz: number) => {
    if (grid.get(lx, ly, lz) !== 0) return;
    grid.set(lx, ly, lz, accentId && hash3(lx, ly, lz, salt ^ 0x55aa) < accentChance ? accentId : leafId);
  };
  const trunk = (tx: number, ty: number, tz: number) => {
    for (let ox = 0; ox <= wide; ox++) for (let oz = 0; oz <= wide; oz++) grid.set(tx + ox, ty, tz + oz, logId);
  };
  const ellipsoid = (cx: number, cy: number, cz: number, r: number, ry: number, floor: number) => {
    const R = Math.ceil(r), RY = Math.ceil(ry);
    const inside = (dx: number, dy: number, dz: number) =>
      (dx * dx + dz * dz) / (r * r) + (dy * dy) / (ry * ry) <= 1 - 0.22 * hash3(cx + dx, cy + dy, cz + dz, salt);
    // The ragged outline may drop any leaf, so keep only those with an unbroken path to the middle.
    const attached = (dx: number, dy: number, dz: number) => {
      while (dx || dy || dz) {
        if (!inside(dx, dy, dz)) return false;
        const ax = Math.abs(dx) / r, ay = Math.abs(dy) / ry, az = Math.abs(dz) / r;
        if (ay >= ax && ay >= az) dy -= Math.sign(dy);
        else if (ax >= az) dx -= Math.sign(dx);
        else dz -= Math.sign(dz);
      }
      return true;
    };
    for (let dy = Math.ceil(-ry * floor); dy <= RY; dy++) {
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) if (attached(dx, dy, dz)) leaf(cx + dx, cy + dy, cz + dz);
      }
    }
  };
  const disc = (cx: number, cy: number, cz: number, r: number, inner = 0) => {
    const R = Math.ceil(r);
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const d = Math.hypot(dx, dz);
        if (d <= r && d >= inner) leaf(cx + dx, cy, cz + dz);
      }
    }
  };

  if (spec.form === 'round') {
    const ry = Math.max(1.6, radius * 0.85);
    const cy = Math.max(height, Math.ceil(2 + ry * 0.7));
    for (let i = 0; i <= cy; i++) trunk(x, y + i, z);
    ellipsoid(x, y + cy, z, radius, ry, 0.75);
  } else if (spec.form === 'cone') {
    // The trunk stops short of the top, where the foliage gets too thin to hide it.
    for (let i = 0; i <= height - 2; i++) trunk(x, y + i, z);
    const start = Math.max(1, Math.round(2 * size));
    const layers = height + 1 - start;
    for (let n = 1; n <= layers; n++) {
      // Counted from the top: wide and narrow tiers alternate, never thinner than a plus shape.
      const tier = n % 2 === 0 ? 0.62 : 1;
      disc(x, y + height + 1 - n, z, Math.max(1, radius * (n / layers) ** 0.9 * tier + 0.3));
    }
    leaf(x, y + height + 1, z);
  } else if (spec.form === 'umbrella') {
    const angle = rng.range(0, Math.PI * 2);
    const bend = Math.max(1, Math.round(size));
    const bx = x + Math.round(Math.cos(angle) * bend), bz = z + Math.round(Math.sin(angle) * bend);
    const top = bentTrunk(trunk, x, y, z, bx, bz, height);
    const ry = Math.max(1.6, radius * 0.62);
    ellipsoid(top.x, y + height, top.z, radius, ry, 0.5);
    const side = radius * 0.62;
    ellipsoid(
      top.x - Math.round(Math.cos(angle) * radius * 0.6), y + height - 1,
      top.z - Math.round(Math.sin(angle) * radius * 0.6), side, Math.max(1.4, side * 0.6), 0.5,
    );
  } else if (spec.form === 'flat') {
    const angle = rng.range(0, Math.PI * 2);
    const bend = Math.max(1, Math.round(2 * size));
    const bx = x + Math.round(Math.cos(angle) * bend), bz = z + Math.round(Math.sin(angle) * bend);
    const top = bentTrunk(trunk, x, y, z, bx, bz, height);
    disc(top.x, y + height, top.z, radius);
    disc(top.x, y + height + 1, top.z, radius * 0.62);
  } else {
    for (let i = 0; i <= height; i++) trunk(x, y + i, z);
    const skirt = Math.max(1, Math.round(size));
    for (let i = 1; i <= skirt + 1; i++) disc(x, y + height - i, z, radius, Math.max(1.2, radius - 0.9));
    disc(x, y + height, z, radius);
    disc(x, y + height + 1, z, radius * 0.72);
    disc(x, y + height + 2, z, radius * 0.35);
  }
}

/** Walks from the foot to the canopy one axis at a time so that logs always share a face. */
function bentTrunk(
  trunk: (x: number, y: number, z: number) => void,
  x: number, y: number, z: number, tx: number, tz: number, height: number,
): { x: number; z: number } {
  const straight = Math.max(1, Math.floor(height * 0.4));
  let cx = x, cz = z;
  for (let i = 0; i <= height; i++) {
    trunk(cx, y + i, cz);
    if (i < straight) continue;
    const t = (i - straight + 1) / Math.max(1, height - straight);
    const gx = Math.round(x + (tx - x) * Math.min(1, t)), gz = Math.round(z + (tz - z) * Math.min(1, t));
    while (cx !== gx) { cx += Math.sign(gx - cx); trunk(cx, y + i, cz); }
    while (cz !== gz) { cz += Math.sign(gz - cz); trunk(cx, y + i, cz); }
  }
  return { x: cx, z: cz };
}
