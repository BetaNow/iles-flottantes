import { STATES } from '../core/blocks';
import { Rng } from '../core/random';

/** 16×16 look-alike textures painted from code, for when the game's own cannot be loaded (see textures.ts). */
export const TILE = 16;

type Rgb = readonly [number, number, number];
type Painter = (tile: Tile, rng: Rng) => void;

class Tile {
  readonly rgba = new Uint8ClampedArray(TILE * TILE * 4);

  put(x: number, y: number, [r, g, b]: Rgb, alpha = 255): void {
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return;
    this.rgba.set([r, g, b, alpha], (y * TILE + x) * 4);
  }
}

const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as unknown as Rgb;
const shift = (c: Rgb, by: number): Rgb => {
  const k = 1 + by;
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
};
/** Five tones around a base color, from dark to light. */
const tones = (base: string, spread = 0.12): Rgb[] => [-1, -0.45, 0, 0.4, 0.9].map((k) => shift(hex(base), k * spread));

/** Tileable value noise on a coarse lattice. */
function lattice(rng: Rng, cellsX: number, cellsY: number): (x: number, y: number) => number {
  const v = Array.from({ length: cellsX * cellsY }, () => rng.next());
  const at = (i: number, j: number) => v[(j % cellsY) * cellsX + (i % cellsX)]!;
  return (x, y) => {
    const fx = (x / TILE) * cellsX, fy = (y / TILE) * cellsY;
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
}

/** Spreads a palette evenly over a noise field, so every tone keeps its share. */
function spread(tile: Tile, colors: readonly Rgb[], field: (x: number, y: number) => number): void {
  const cells = Array.from({ length: TILE * TILE }, (_, i) => ({ i, v: field(i % TILE, Math.floor(i / TILE)) }));
  cells.sort((a, b) => a.v - b.v);
  cells.forEach(({ i }, rank) => tile.put(i % TILE, Math.floor(i / TILE), colors[Math.floor((rank / cells.length) * colors.length)]!));
}

/** Mottled surface. Small `cx` with large `cy` gives wide horizontal smears. */
const mottle = (colors: readonly Rgb[], cx = 5, cy = 8, grain = 0.4): Painter => (tile, rng) => {
  const n = lattice(rng, cx, cy);
  spread(tile, colors, (x, y) => n(x, y) * (1 - grain) + rng.next() * grain);
};

const cobbled = (base: string, mortar: string, stones = 9, accent?: string): Painter => (tile, rng) => {
  const shades = tones(base, 0.14), gap = hex(mortar);
  const centers = Array.from({ length: stones }, (_, i) => ({
    x: ((i % 3) + 0.5 + rng.range(-0.34, 0.34)) * (TILE / 3),
    y: (Math.floor(i / 3) + 0.5 + rng.range(-0.34, 0.34)) * (TILE / Math.ceil(stones / 3)),
    tone: accent && rng.next() < 0.4 ? tones(accent, 0.12) : shades,
    light: rng.int(1, 3),
  }));
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let near = Infinity, next = Infinity, best = centers[0]!;
      for (const c of centers) {
        const dx = Math.abs(x - c.x), dy = Math.abs(y - c.y);
        const d = Math.hypot(Math.min(dx, TILE - dx), Math.min(dy, TILE - dy));
        if (d < near) { next = near; near = d; best = c; } else if (d < next) next = d;
      }
      if (next - near < 1) tile.put(x, y, shift(gap, rng.range(-0.08, 0.08)));
      else tile.put(x, y, best.tone[Math.min(4, best.light + (rng.next() < 0.25 ? 1 : 0))]!);
    }
  }
};

const strata = (colors: readonly Rgb[], wobble = 0.25): Painter => (tile, rng) => {
  const rows = Array.from({ length: TILE }, () => rng.next());
  const n = lattice(rng, 3, 8);
  spread(tile, colors, (x, y) => rows[y]! * (1 - wobble) * 0.6 + n(x, y) * 0.4 + rng.next() * wobble);
};

const bark = (colors: readonly Rgb[]): Painter => (tile, rng) => {
  const columns = Array.from({ length: TILE }, () => rng.next());
  const n = lattice(rng, 8, 3);
  spread(tile, colors, (x, y) => columns[x]! * 0.5 + n(x, y) * 0.4 + rng.next() * 0.15);
};

const rings = (edge: string, wood: string): Painter => (tile, rng) => {
  const rim = tones(edge), core = tones(wood, 0.16);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      tile.put(x, y, d > 7 ? rim[rng.int(0, 4)]! : core[Math.floor(d) % 2 === 0 ? 3 : 1 + (rng.next() < 0.3 ? 1 : 0)]!);
    }
  }
};

/** Leaves stay opaque, with dark gaps: cleaner at a distance than see-through pixels. */
const foliage = (base: string, accent?: string): Painter => (tile, rng) => {
  const c = hex(base);
  const palette = [-0.5, -0.32, -0.18, -0.06, 0.04, 0.14, 0.26].map((k) => shift(c, k));
  mottle(palette, 7, 7, 0.65)(tile, rng);
  if (!accent) return;
  for (let k = 0; k < 7; k++) {
    const x = rng.int(0, 14), y = rng.int(0, 14);
    tile.put(x, y, hex(accent)); tile.put(x + 1, y, shift(hex(accent), 0.2)); tile.put(x, y + 1, shift(hex(accent), -0.18));
  }
};

/** Cover hanging over a soil texture, as on the side of a grass block. */
const draped = (soil: Painter, cover: readonly Rgb[], deepest = 4): Painter => (tile, rng) => {
  soil(tile, rng);
  for (let x = 0; x < TILE; x++) {
    const depth = rng.int(2, deepest);
    for (let y = 0; y < depth; y++) tile.put(x, y, cover[rng.int(y === depth - 1 ? 0 : 1, cover.length - 1)]!);
  }
};

const veined = (host: Painter, gem: string): Painter => (tile, rng) => {
  host(tile, rng);
  const c = hex(gem);
  for (const [cx, cy] of [[3, 3], [10, 2], [6, 7], [12, 8], [3, 11], [10, 13]] as const) {
    const x = cx + rng.int(-1, 1), y = cy + rng.int(-1, 0);
    for (const [dx, dy, k] of [[0, 0, 0.25], [1, 0, 0], [0, 1, 0], [1, 1, -0.2], [2, 1, -0.3], [-1, 1, -0.1]] as const) {
      if (Math.abs(k) < 0.28 || rng.next() < 0.6) tile.put(x + dx, y + dy, shift(c, k));
    }
    tile.put(x, y + 2, [70, 70, 72]);
  }
};

const cracked = (base: Painter, crack: string, count: number): Painter => (tile, rng) => {
  base(tile, rng);
  const c = hex(crack);
  for (let k = 0; k < count; k++) {
    let x = rng.int(0, 15), y = rng.int(0, 15);
    for (let n = rng.int(4, 8); n > 0; n--) {
      tile.put(x, y, shift(c, rng.range(-0.15, 0.15)));
      if (rng.next() < 0.6) x = (x + 1) % TILE; else y = (y + 1) % TILE;
    }
  }
};

// --- Plants: transparent tiles ------------------------------------------------------------------
const blades = (base: string, count: number, tallest: number, rootRow = 15): Painter => (tile, rng) => {
  const shades = tones(base, 0.28);
  for (let k = 0; k < count; k++) {
    let x = 1 + Math.round((k / (count - 1)) * 13) + rng.int(0, 1);
    const height = Math.round(tallest * rng.range(0.45, 1)), lean = rng.pick([-1, 0, 1]), tone = rng.int(0, 2);
    for (let n = 0; n < height; n++) {
      if (n > 0 && n % 5 === 0) x += lean;
      tile.put(x, rootRow - n, shades[Math.min(4, tone + Math.floor((n / height) * 3))]!);
    }
  }
};

const flower = (petal: string, heart: string, size: 1 | 2, top: number): Painter => (tile, rng) => {
  const stem = tones('#4f8a35', 0.2);
  for (let y = top + 1; y < TILE; y++) tile.put(7, y, stem[rng.int(1, 3)]!);
  for (const [x, y] of [[6, 13], [5, 12], [8, 12], [9, 11]] as const) tile.put(x, y, stem[3]!);
  const p = tones(petal, 0.18);
  for (let dy = -size; dy <= size; dy++) {
    for (let dx = -size; dx <= size; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= size + (size === 2 ? 0 : 1)) tile.put(7 + dx, top + dy, p[dy < 0 ? 4 : rng.int(1, 3)]!);
    }
  }
  tile.put(7, top, hex(heart));
};

const mushroom = (cap: string, stalk: string, dots?: string): Painter => (tile) => {
  const c = tones(cap, 0.2), s = tones(stalk);
  for (let y = 11; y < TILE; y++) { tile.put(7, y, s[3]!); tile.put(8, y, s[1]!); }
  for (const [row, from, to] of [[8, 6, 9], [9, 5, 10], [10, 4, 11]] as const) {
    for (let x = from; x <= to; x++) tile.put(x, row, c[row === 8 ? 4 : x > 8 ? 1 : 2]!);
  }
  if (dots) for (const [x, y] of [[6, 9], [9, 8], [10, 10]] as const) tile.put(x, y, hex(dots));
};

const icicle = (widths: readonly number[]): Painter => (tile, rng) => {
  const c = tones('#866b5c', 0.24);
  widths.forEach((w, y) => {
    for (let k = 0; k < w; k++) tile.put(8 - Math.ceil(w / 2) + k, y, c[k === 0 ? 4 : k === w - 1 ? 0 : rng.int(1, 3)]!);
  });
};

const creeper: Painter = (tile, rng) => {
  const c = tones('#4c7a2b', 0.3);
  for (let strand = 0; strand < 6; strand++) {
    let x = 1 + strand * 3 - (strand > 4 ? 1 : 0);
    for (let y = 0; y < TILE; y++) {
      if (rng.next() < 0.22) x += rng.pick([-1, 1]);
      tile.put(x, y, c[rng.int(0, 3)]!);
      if (rng.next() < 0.45) tile.put(x + rng.pick([-1, 1]), y, c[rng.int(1, 4)]!);
    }
  }
};

const plain = (base: string, contrast = 0.1, cx = 5, cy = 7, grain = 0.45) => mottle(tones(base, contrast), cx, cy, grain);
const DIRT = plain('#866043', 0.24, 6, 6, 0.65);
const STONE = plain('#7e7e7f', 0.1, 4, 9, 0.3);
const NETHERRACK = plain('#6b2a2a', 0.26, 6, 7, 0.5);
const TURF = tones('#83b553', 0.17);

const PAINTERS: Record<string, Painter> = {
  grass_top: mottle(TURF, 7, 7, 0.65),
  grass_side: draped(DIRT, TURF, 5),
  moss_block: plain('#5d7330', 0.18, 6, 6, 0.5),
  pale_moss_block: plain('#6f7670', 0.14, 6, 6, 0.5),
  podzol_top: plain('#6b4a1f', 0.26, 5, 5, 0.6),
  podzol_side: draped(DIRT, tones('#6b4a1f', 0.22), 4),
  mycelium_top: plain('#74686b', 0.16, 6, 6, 0.6),
  mycelium_side: draped(DIRT, tones('#74686b', 0.16), 4),
  crimson_nylium_top: plain('#8a2323', 0.22, 6, 6, 0.6),
  crimson_nylium_side: draped(NETHERRACK, tones('#8a2323', 0.22), 5),
  warped_nylium_top: plain('#2c7567', 0.2, 6, 6, 0.6),
  warped_nylium_side: draped(NETHERRACK, tones('#2c7567', 0.2), 5),
  dirt: DIRT,
  coarse_dirt: plain('#77553b', 0.3, 7, 7, 0.75),
  rooted_dirt: cracked(plain('#90674c', 0.2, 6, 6, 0.6), '#b98e6b', 4),
  mud: plain('#3d3a3e', 0.14, 5, 6, 0.4),
  packed_mud: cracked(plain('#8f6b50', 0.08), '#7a5840', 3),
  snow_block: plain('#f3f9fb', 0.035, 4, 5, 0.5),
  sand: plain('#dbcfa3', 0.07, 6, 6, 0.7),
  red_sand: plain('#bf6722', 0.09, 6, 6, 0.7),
  gravel: plain('#85807e', 0.22, 8, 8, 0.45),
  clay: plain('#a0a6b3', 0.06, 4, 6, 0.4),

  stone: STONE,
  cobblestone: cobbled('#868686', '#565656'),
  mossy_cobblestone: cobbled('#848684', '#4f5645', 9, '#6d8a43'),
  andesite: plain('#88898a', 0.13, 6, 5, 0.55),
  diorite: plain('#bdbdbe', 0.16, 7, 6, 0.6),
  granite: plain('#966857', 0.16, 6, 6, 0.6),
  tuff: plain('#6d6e67', 0.13, 5, 9, 0.4),
  calcite: plain('#dfe0dc', 0.06, 4, 7, 0.4),
  dripstone_block: strata(tones('#866b5c', 0.17), 0.35),
  deepslate: strata(tones('#515153', 0.18), 0.25),
  deepslate_top: plain('#57575a', 0.14, 5, 5, 0.5),
  cobbled_deepslate: cobbled('#555558', '#343436'),
  blackstone: plain('#2d262d', 0.24, 5, 7, 0.4),
  basalt: bark(tones('#525257', 0.22)),
  basalt_top: rings('#47474b', '#5f5f64'),
  smooth_basalt: plain('#49494f', 0.11, 4, 6, 0.4),
  netherrack: NETHERRACK,
  soul_soil: plain('#4c3a2f', 0.18, 5, 6, 0.5),
  end_stone: plain('#dbdea0', 0.09, 6, 6, 0.4),
  obsidian: plain('#140e20', 0.5, 5, 5, 0.4),
  magma_block: cracked(cobbled('#6a2a15', '#e0741f'), '#f5a431', 2),
  sandstone: strata(tones('#d8ca9a', 0.08), 0.15),
  sandstone_top: plain('#dfd3a6', 0.04, 4, 4, 0.5),
  sandstone_bottom: plain('#d6c795', 0.07, 5, 5, 0.5),
  red_sandstone: strata(tones('#b8611d', 0.1), 0.15),
  red_sandstone_top: plain('#b9632a', 0.05, 4, 4, 0.5),
  red_sandstone_bottom: plain('#b25c1c', 0.08, 5, 5, 0.5),
  terracotta: plain('#985e44', 0.04),
  white_terracotta: plain('#d1b2a1', 0.03),
  orange_terracotta: plain('#a25426', 0.04),
  yellow_terracotta: plain('#ba8524', 0.04),
  red_terracotta: plain('#8f3d2f', 0.04),
  brown_terracotta: plain('#4e3424', 0.06),
  packed_ice: cracked(plain('#8eb5fa', 0.06, 4, 6, 0.3), '#abcafd', 3),
  blue_ice: cracked(plain('#74a8fd', 0.07, 4, 6, 0.3), '#93bffe', 3),
  prismarine: cobbled('#669e97', '#4b7f83', 9, '#78a88f'),
  amethyst_block: cobbled('#8762c1', '#6b48a6', 9, '#b691e6'),

  coal_ore: veined(STONE, '#2e2e2e'),
  iron_ore: veined(STONE, '#d8af93'),
  copper_ore: veined(STONE, '#e0734d'),
  gold_ore: veined(STONE, '#f8d64a'),
  redstone_ore: veined(STONE, '#e3170a'),
  lapis_ore: veined(STONE, '#2a56c6'),
  emerald_ore: veined(STONE, '#17dd62'),
  diamond_ore: veined(STONE, '#5decf5'),
  glowstone: cobbled('#dba45a', '#8a6034', 9, '#fbdb95'),
  shroomlight: plain('#f2994a', 0.16, 5, 5, 0.4),

  oak_log: bark(tones('#6e5633', 0.24)), oak_log_top: rings('#6e5633', '#b08d57'),
  birch_log: cracked(plain('#dad9d4', 0.05, 5, 8, 0.4), '#3b3a36', 3), birch_log_top: rings('#dad9d4', '#c4b57d'),
  spruce_log: bark(tones('#3d2812', 0.28)), spruce_log_top: rings('#3d2812', '#7c5c35'),
  dark_oak_log: bark(tones('#3f301b', 0.26)), dark_oak_log_top: rings('#3f301b', '#4f3318'),
  acacia_log: bark(tones('#69635a', 0.18)), acacia_log_top: rings('#69635a', '#b3623a'),
  cherry_log: bark(tones('#3a242f', 0.26)), cherry_log_top: rings('#3a242f', '#dba59d'),
  crimson_stem: bark(tones('#5f1b2b', 0.3)), crimson_stem_top: rings('#5f1b2b', '#703048'),
  warped_stem: bark(tones('#35425a', 0.3)), warped_stem_top: rings('#35425a', '#2f7271'),
  oak_leaves: foliage('#5c9433'),
  birch_leaves: foliage('#7da456'),
  spruce_leaves: foliage('#4b7a4e'),
  dark_oak_leaves: foliage('#497d29'),
  acacia_leaves: foliage('#7ba23a'),
  cherry_leaves: foliage('#eab3c8', '#f8d5e2'),
  azalea_leaves: foliage('#67853a'),
  flowering_azalea_leaves: foliage('#67853a', '#d66fc4'),
  nether_wart_block: plain('#7c0a0a', 0.26, 7, 7, 0.6),
  warped_wart_block: plain('#177b7a', 0.2, 7, 7, 0.6),

  short_grass: blades('#7cb04b', 9, 10),
  fern: blades('#6ba143', 11, 13),
  tall_grass_lower: blades('#7cb04b', 11, 16),
  tall_grass_upper: blades('#82b752', 8, 12),
  dead_bush: blades('#8d6434', 7, 11),
  dandelion: flower('#ffd83d', '#f1a71c', 1, 9),
  poppy: flower('#e0352b', '#37201c', 2, 7),
  cornflower: flower('#5a7fee', '#2d3f9e', 2, 6),
  oxeye_daisy: flower('#f2f3f1', '#f3cf3a', 2, 6),
  azure_bluet: flower('#eef2f5', '#f2d94a', 1, 9),
  allium: flower('#c184e8', '#d9a7f5', 2, 4),
  red_mushroom: mushroom('#d32a24', '#d8d3c8', '#f5f1ea'),
  brown_mushroom: mushroom('#96705a', '#cfc4b4'),
  crimson_roots: blades('#a3233d', 8, 10),
  crimson_fungus: mushroom('#a8262a', '#e8b27a', '#f39a4f'),
  warped_roots: blades('#1c9384', 8, 10),
  warped_fungus: mushroom('#1d8f87', '#e2b98c', '#f39a4f'),
  vine: creeper,
  dripstone_base: icicle([12, 12, 12, 11, 12, 11, 11, 10, 11, 10, 10, 10, 10, 9, 10, 10]),
  dripstone_middle: icicle([10, 10, 9, 9, 9, 9, 8, 9, 8, 8, 8, 8, 8, 7, 8, 8]),
  dripstone_frustum: icicle([8, 8, 8, 7, 7, 7, 7, 6, 6, 6, 6, 6, 5, 5, 6, 6]),
  dripstone_tip: icicle([6, 6, 6, 5, 5, 4, 4, 4, 3, 3, 2, 2, 1, 1]),
};

/** Layer order of the texture array. */
export const TILE_NAMES: readonly string[] = [
  ...new Set(STATES.slice(1).flatMap((s) => [s.tiles.top, s.tiles.side, s.tiles.bottom])),
];

export function paintTile(name: string): Uint8ClampedArray {
  const painter = PAINTERS[name];
  if (!painter) throw new Error(`Missing texture: ${name}`);
  const tile = new Tile();
  painter(tile, new Rng(`tile/${name}`));
  return tile.rgba;
}
