import { AIR, blockId, blockState, IS_CUBE, STATES, type Flora } from './blocks';
import { Grid } from './grid';
import { Noise } from './noise';
import { compileLayer, patchValue, type CompiledLayer } from './layers';
import type { Params } from './params';
import { hash3, hashString, Rng } from './random';
import { buildShape, spikeSection, type IslandShape, type Spike } from './shape';
import { ENCLOSED, OCCUPIED, type Site } from './site';
import { growTree, treeMargin } from './trees';

/** Above this, browsers start running out of memory while meshing. */
export const MAX_CELLS = 120_000_000;

const ROCK = 255;
/** Cells the build fills, and the rooms it keeps below ground: the island leaves both alone. */
const BUILD = 254;
const ROOM = 253;
/** Surface and subsoil cells waiting for the sun to choose their block; rock waits as ROCK. */
const SUNLIT_SURFACE = 252;
const SUNLIT_SOIL = 251;

interface Placed {
  shape: IslandShape;
  seed: string;
  x: number;
  y: number;
  z: number;
}

export interface Island {
  grid: Grid;
  /** Number of blocks of each state, indexed like STATES. */
  counts: Uint32Array;
  blocks: number;
  /** True if something reached the border of the working box and may have been cut. */
  clipped: boolean;
  /** Where the build's lowest corner goes. */
  buildAt: { x: number; y: number; z: number } | null;
}

export function generate(p: Params, site?: Site): Island {
  const placed = layOut(p, site);
  const trees = p.treeDensity > 0 ? treeMargin(p.tree, p.treeSize) : { side: 2, up: 3 };
  const grid = allocate(placed, trees.side, trees.up);
  const layers = { surface: compileLayer(p.surface), soil: compileLayer(p.soil), rock: compileLayer(p.rock) };

  for (const island of placed) {
    fillColumns(grid, island, p, layers);
    for (const spike of island.shape.spikes) fillSpike(grid, island, spike, p);
  }
  const buildAt = site ? { x: site.x, y: placed[0]!.shape.ground + 1 - site.buried, z: site.z } : null;
  if (site && buildAt) reserve(grid, site, buildAt);
  const exposed = paintRock(grid, placed, layers.rock);
  shadeBySun(grid, p, [[SUNLIT_SURFACE, layers.surface], [SUNLIT_SOIL, layers.soil], [ROCK, layers.rock]]);
  if (site) smother(grid, layers.soil);
  addOre(grid, exposed, p);
  supportFallingBlocks(grid);
  for (const island of placed) decorate(grid, island, p, island === placed[0] ? site : undefined);
  return finish(grid, buildAt);
}

/** Clears the ground where the build goes. */
function reserve(grid: Grid, site: Site, at: { x: number; y: number; z: number }): void {
  for (let y = 0, i = 0; y < site.sizeY; y++) {
    for (let z = 0; z < site.sizeZ; z++) {
      for (let x = 0; x < site.sizeX; x++, i++) {
        const mark = site.marks[i];
        if (mark !== OCCUPIED && mark !== ENCLOSED) continue;
        // A build taller than the trees leaves the box; its last layer has to stay empty (see paintRock).
        if (at.y + y >= grid.minY + grid.sizeY - 1) return;
        grid.set(at.x + x, at.y + y, at.z + z, mark === OCCUPIED ? BUILD : ROOM);
      }
    }
  }
}

/** Turf under the build becomes soil, as it would in the game. */
function smother(grid: Grid, soil: CompiledLayer): void {
  const turf = new Set(['grass_block', 'podzol', 'mycelium', 'crimson_nylium', 'warped_nylium'].map(blockId));
  const { data, layer } = grid;
  for (let i = layer; i < data.length; i++) if (data[i] === BUILD && turf.has(data[i - layer]!)) data[i - layer] = soil.ids[0]!;
}

/** The main island at the origin, then satellites on a loose spiral, never overlapping. */
function layOut(p: Params, site?: Site): Placed[] {
  const main = buildShape(p, p.radius, 1, `${p.seed}/0`, site);
  // Upper floors may reach further out than the land below them.
  if (site) main.extent = Math.max(main.extent, site.reach);
  const placed: Placed[] = [{ shape: main, seed: `${p.seed}/0`, x: 0, y: 0, z: 0 }];
  const rng = new Rng(`${p.seed}/archipelago`);
  const turn = rng.range(0, Math.PI * 2);
  const canopy = p.treeDensity > 0 ? treeMargin(p.tree, p.treeSize).side * 0.5 : 0;
  for (let i = 1; i <= p.satellites; i++) {
    const radius = Math.max(3, p.radius * (p.satelliteSize / 100) * rng.range(0.6, 1.25));
    const scale = Math.min(1, (radius / p.radius) ** 0.75);
    const seed = `${p.seed}/${i}`;
    const shape = buildShape(p, radius, scale, seed);
    const angle = turn + i * 2.39996 + rng.range(-0.3, 0.3);
    const y = Math.round(rng.range(-1, 1) * p.satelliteHeight);
    let distance = main.extent + shape.extent + 3 + canopy + p.radius * (p.satelliteSpread / 100) * rng.range(0.3, 1);
    let x = 0, z = 0;
    for (;;) {
      x = Math.round(Math.cos(angle) * distance);
      z = Math.round(Math.sin(angle) * distance);
      const free = placed.every((o) => Math.hypot(o.x - x, o.z - z) >= o.shape.extent + shape.extent + 3);
      if (free) break;
      distance += 2;
    }
    placed.push({ shape, seed, x, y, z });
  }
  return placed;
}

function allocate(placed: Placed[], side: number, up: number): Grid {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const { shape, x, y, z } of placed) {
    const r = Math.ceil(shape.extent) + side;
    x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r);
    z0 = Math.min(z0, z - r); z1 = Math.max(z1, z + r);
    y0 = Math.min(y0, y + shape.minY - 5); y1 = Math.max(y1, y + shape.maxY + up);
  }
  const sx = x1 - x0 + 1, sy = y1 - y0 + 1, sz = z1 - z0 + 1;
  if (sx * sy * sz > MAX_CELLS) {
    throw new Error('This island is too large for the browser. Lower the radius, the spread or the number of islets.');
  }
  return new Grid(x0, y0, z0, sx, sy, sz);
}

function fillColumns(
  grid: Grid, { shape, seed, x, y, z }: Placed, p: Params, { surface, soil }: { surface: CompiledLayer; soil: CompiledLayer },
): void {
  const noise = new Noise(`${seed}/soil`);
  const salt = hashString(`${seed}/layers`);
  let highest = -Infinity, lowest = Infinity;
  forEachColumn(shape, (i) => { highest = Math.max(highest, shape.top[i]!); lowest = Math.min(lowest, shape.top[i]!); });

  const surfaceAt = (lx: number, top: number, lz: number): number => {
    if (surface.single) return surface.ids[0]!;
    switch (surface.pattern) {
      case 'patches': return surface.pick(patchValue(noise.fbm2(lx / surface.wave + 40, lz / surface.wave - 40, 2)));
      case 'random': return surface.pick(hash3(lx, top, lz, salt));
      case 'sun': return SUNLIT_SURFACE;
      case 'gradient': return surface.pick((highest - top) / Math.max(1, highest - lowest)
        + surface.mix * (0.34 * noise.noise2(lx / 6 + 13, lz / 6 - 7) + 0.3 * (hash3(lx, top, lz, salt) - 0.5)));
    }
  };
  const soilAt = (lx: number, h: number, lz: number, depth: number): number => {
    if (soil.single) return soil.ids[0]!;
    switch (soil.pattern) {
      case 'patches': return soil.pick(patchValue(noise.noise3(lx / soil.wave + 90, h / soil.wave, lz / soil.wave - 90)));
      case 'random': return soil.pick(hash3(lx, h, lz, salt ^ 0x5bd1));
      case 'sun': return SUNLIT_SOIL;
      case 'gradient': return soil.pick(depth
        + soil.mix * (0.34 * noise.noise3(lx / 5 - 21, h / 4, lz / 5 + 33) + 0.3 * (hash3(lx, h, lz, salt ^ 0x5bd1) - 0.5)));
    }
  };

  forEachColumn(shape, (i, lx, lz) => {
    const top = shape.top[i]!, bottom = shape.bottom[i]!;
    const wanted = p.soilDepth === 0 ? 0 : Math.max(1, Math.round(p.soilDepth + noise.noise2(lx / 7, lz / 7) * 0.9));
    // Keep rock visible from below wherever the column is thick enough.
    const soilDepth = Math.min(wanted, Math.max(0, top - bottom - 1));
    for (let h = bottom; h <= top; h++) {
      const id = h === top ? surfaceAt(lx, top, lz)
        : h >= top - soilDepth ? soilAt(lx, h, lz, (top - 1 - h) / Math.max(1, soilDepth - 1)) : ROCK;
      grid.set(x + lx, y + h, z + lz, id);
    }
  });
}

function fillSpike(grid: Grid, { shape, seed, x, y, z }: Placed, s: Spike, p: Params): void {
  const salt = hashString(seed);
  const roughness = 0.16 * (p.roughness / 100);
  const end = s.yBase - s.length;
  const fill = (lx: number, h: number, lz: number) => {
    const i = grid.index(x + lx, y + h, z + lz);
    if (i >= 0 && grid.data[i] === AIR) grid.data[i] = ROCK;
  };
  let { coreX: px, coreZ: pz } = spikeSection(s, 0);
  for (let h = s.yStart; h > end; h--) {
    // Counting from the next layer down makes the last one a single block, however short the spike.
    const c = spikeSection(s, h >= s.yBase ? 0 : Math.min(1, (s.yBase - h + 1) / s.length));
    // Step the axis one face at a time: a leaning tip must never hang by an edge.
    fill(px, h, pz);
    while (px !== c.coreX) { px += Math.sign(c.coreX - px); fill(px, h, pz); }
    while (pz !== c.coreZ) { pz += Math.sign(c.coreZ - pz); fill(px, h, pz); }

    // Thin sections stay perfectly regular; only thick ones get a chiselled surface.
    const wobble = c.radius > 1.8 ? roughness : 0;
    const reach = c.radius * (1 + wobble);
    for (let lz = Math.ceil(c.z - reach); lz <= c.z + reach; lz++) {
      for (let lx = Math.ceil(c.x - reach); lx <= c.x + reach; lx++) {
        const limit = wobble ? c.radius * (1 + wobble * (hash3(lx, h >> 2, lz, salt) * 2 - 1)) : c.radius;
        if (Math.hypot(lx - c.x, lz - c.z) > limit) continue;
        if (h >= s.yBase) {
          const column = (lz + shape.half) * shape.size + lx + shape.half;
          if (!shape.mask[column] || h >= shape.bottom[column]!) continue;
        }
        // Thin sections only ever shrink on the way down, so no block juts out near the tip.
        if (h < s.yBase && c.radius < 1.3 && grid.get(x + lx, y + h + 1, z + lz) === AIR) continue;
        fill(lx, h, lz);
      }
    }
  }
}

/**
 * Walks each island from its heart, turning placeholder rock into real materials.
 * Whatever the walk cannot reach is floating debris and gets removed.
 * Returns the rock cells that touch air.
 */
function paintRock(grid: Grid, placed: Placed[], rock: CompiledLayer): number[] {
  const { data, sizeX, layer } = grid;
  const seen = new Uint8Array(data.length);
  const exposed: number[] = [];
  let stack = new Int32Array(1 << 16);

  for (const { shape, seed, x, y, z } of placed) {
    const noise = new Noise(`${seed}/rock`);
    const salt = hashString(`${seed}/dither`);
    const hx = (shape.heart % shape.size) - shape.half, hz = Math.floor(shape.heart / shape.size) - shape.half;
    let start = grid.index(x + hx, y + shape.top[shape.heart]!, z + hz);
    if (data[start]! >= ROOM && data[start] !== ROCK) start = grid.index(x + hx, y + shape.bottom[shape.heart]!, z + hz);
    const span = Math.max(1, -shape.minY);
    let length = 0;
    stack[length++] = start;
    seen[start] = 1;
    while (length > 0) {
      const c = stack[--length]!;
      if (length + 6 > stack.length) {
        const bigger = new Int32Array(stack.length * 2);
        bigger.set(stack);
        stack = bigger;
      }
      let touchesAir = false;
      // The box always keeps an empty border, so these six offsets stay inside it.
      for (const n of [c - 1, c + 1, c - sizeX, c + sizeX, c - layer, c + layer]) {
        if (data[n] === AIR) touchesAir = true;
        else if (!seen[n]) { seen[n] = 1; stack[length++] = n; }
      }
      if (data[c] !== ROCK) continue;
      if (touchesAir) exposed.push(c);
      // Sunlit rock keeps its placeholder until the whole island stands (see shadeBySun).
      if (rock.pattern === 'sun' && !rock.single) continue;
      const wy = Math.floor(c / layer), wz = Math.floor((c % layer) / sizeX), wx = (c % layer) % sizeX;
      const lx = wx + grid.minX - x, ly = wy + grid.minY - y, lz = wz + grid.minZ - z;
      if (rock.pattern === 'random') data[c] = rock.pick(hash3(lx, ly, lz, salt));
      else if (rock.pattern === 'patches') data[c] = rock.pick(patchValue(noise.noise3(lx / rock.wave + 7, ly / rock.wave, lz / rock.wave - 7)));
      else {
        let t = -ly / span;
        if (rock.mix > 0) t += rock.mix * (0.34 * noise.noise3(lx / 6, ly / 5, lz / 6) + 0.3 * (hash3(lx, ly, lz, salt) - 0.5));
        data[c] = rock.pick(t);
      }
    }
  }
  for (let i = 0; i < data.length; i++) if (data[i] !== AIR && !seen[i]) data[i] = AIR;
  return exposed;
}

/** Small veins that start on visible rock, since buried ore would never be seen. */
function addOre(grid: Grid, exposed: number[], p: Params): void {
  if (p.oreDensity === 0 || exposed.length === 0) return;
  const rng = new Rng(`${p.seed}/ore`);
  const ore = blockId(p.ore);
  const rocks = new Set(compileLayer(p.rock).ids);
  const steps = [1, -1, grid.sizeX, -grid.sizeX, grid.layer, -grid.layer];
  const veins = Math.round(exposed.length * (p.oreDensity / 100) * 0.06);
  for (let v = 0; v < veins; v++) {
    let c = rng.pick(exposed);
    for (let n = rng.int(2, 6); n > 0; n--) {
      if (rocks.has(grid.data[c]!)) grid.data[c] = ore;
      const next = c + rng.pick(steps);
      if (grid.data[next] !== AIR) c = next;
    }
  }
}

/**
 * Like Axiom's Autoshade: every visible cell of a sunlit layer gets a light level from the sun's direction,
 * its shadow and how open it is around it. The blocks split the range of light, brightest first, each over a
 * span set by its weight; hidden cells take the last, darkest one. The range runs down from the brightest cells
 * of the layer, so a mostly shaded underside still uses the whole list, while an evenly lit plain stays even.
 */
function shadeBySun(grid: Grid, p: Params, waiting: [number, CompiledLayer][]): void {
  const sunlit = waiting.filter(([, l]) => l.pattern === 'sun' && !l.single);
  if (sunlit.length === 0) return;
  const { data, sizeX, sizeY, sizeZ, layer } = grid;
  const az = (p.sunAzimuth * Math.PI) / 180, el = (p.sunElevation * Math.PI) / 180;
  const sun = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)] as const;
  const salt = hashString(`${p.seed}/sun`);
  const at = (x: number, y: number, z: number) =>
    (x < 0 || y < 0 || z < 0 || x >= sizeX || y >= sizeY || z >= sizeZ ? AIR : data[y * layer + z * sizeX + x]!);
  const open = (id: number) => id === AIR || id === ROOM;

  const cells = new Map<number, number[]>(sunlit.map(([placeholder]) => [placeholder, []]));
  for (let i = 0; i < data.length; i++) cells.get(data[i]!)?.push(i);

  for (const [placeholder, l] of sunlit) {
    const lit: number[] = [], levels: number[] = [];
    for (const c of cells.get(placeholder)!) {
      const y = Math.floor(c / layer), z = Math.floor((c % layer) / sizeX), x = c % sizeX;
      // Open cells within two blocks, nearer ones weighing more, point away from the surface: a smoother normal
      // than the six faces alone, which would speckle every step of a slope.
      let nx = 0, ny = 0, nz = 0, air = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (!(dx || dy || dz) || !open(at(x + dx, y + dy, z + dz))) continue;
        const w = 1 / (dx * dx + dy * dy + dz * dz);
        nx += dx * w; ny += dy * w; nz += dz * w;
        air++;
      }
      const exposed = open(at(x + 1, y, z)) || open(at(x - 1, y, z)) || open(at(x, y + 1, z)) || open(at(x, y - 1, z)) || open(at(x, y, z + 1)) || open(at(x, y, z - 1));
      if (!exposed) { data[c] = l.ids[l.ids.length - 1]!; continue; }
      const length = Math.hypot(nx, ny, nz) || 1;
      const toward = (nx * sun[0] + ny * sun[1] + nz * sun[2]) / length;
      const facing = Math.max(0, toward);
      // March towards the sun from just outside the surface; any block on the way casts a shadow.
      let shadow = 1;
      for (let s = 1; s <= 64 && facing > 0; s++) {
        const px = Math.round(x + (nx / length + sun[0] * s) * 0.75), py = Math.round(y + (ny / length + sun[1] * s) * 0.75);
        const pz = Math.round(z + (nz / length + sun[2] * s) * 0.75);
        if ((px !== x || py !== y || pz !== z) && !open(at(px, py, pz))) { shadow = 0.2; break; }
      }
      // Faces turned slightly away still catch some light, undersides none: shade deepens all the way round.
      const direct = Math.min(1, Math.max(0, (toward + 0.4) / 1.4)) * (toward > 0 ? shadow : 1);
      const light = 0.8 * direct + 0.2 * Math.min(1, Math.max(0, (air / 124 - 0.25) / 0.45))
        + l.mix * 0.15 * (hash3(x, y, z, salt) - 0.5);
      lit.push(c);
      levels.push(light);
    }
    const sorted = Float64Array.from(levels).sort();
    const quantile = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
    const top = quantile(0.98), span = Math.max(top - quantile(0.02), 0.5);
    lit.forEach((c, i) => { data[c] = l.pick(Math.max(0, (top - levels[i]!) / span)); });
  }
}

/** Sand and gravel over a void would fall as soon as the schematic is placed. */
function supportFallingBlocks(grid: Grid): void {
  const solidFor = STATES.map((s) => (s.supportedBy ? blockId(s.supportedBy) : 0));
  const { data, layer } = grid;
  for (let i = layer; i < data.length; i++) {
    const solid = solidFor[data[i]!]!;
    if (solid && (data[i - layer] === AIR || data[i - layer] === ROOM)) data[i] = solid;
  }
}

const MEADOW_FLOWERS = ['dandelion', 'poppy', 'cornflower', 'oxeye_daisy', 'azure_bluet', 'allium'];
const PLANTS: Record<Flora, { low: string[]; flowers: string[] }> = {
  meadow: { low: ['short_grass', 'short_grass', 'short_grass', 'fern'], flowers: MEADOW_FLOWERS },
  desert: { low: ['dead_bush'], flowers: [] },
  mycelium: { low: [], flowers: ['red_mushroom', 'brown_mushroom'] },
  crimson: { low: ['crimson_roots'], flowers: ['crimson_fungus'] },
  warped: { low: ['warped_roots'], flowers: ['warped_fungus'] },
};

function decorate(grid: Grid, island: Placed, p: Params, site?: Site): void {
  const { shape, seed, x, y, z } = island;
  if (p.treeDensity > 0) plantTrees(grid, island, p);

  const rng = new Rng(`${seed}/plants`);
  const noise = new Noise(`${seed}/plants`);
  const tallLower = blockId('tall_grass_lower'), tallUpper = blockId('tall_grass_upper');
  forEachColumn(shape, (i, lx, lz) => {
    const roll = rng.next(), flowerRoll = rng.next(), kind = rng.next(), tall = rng.next();
    const gx = x + lx, gy = y + shape.top[i]!, gz = z + lz;
    const flora = STATES[grid.get(gx, gy, gz)]?.flora;
    if (!flora || grid.get(gx, gy + 1, gz) !== AIR || (site && isRoofed(site, gx, gz))) return;
    const { low, flowers } = PLANTS[flora];
    // Flowers gather in patches of one kind.
    const patch = noise.noise2(lx / 6, lz / 6) * 0.5 + 0.5;
    if (flowers.length && flowerRoll < (p.flowerDensity / 100) * patch ** 2) {
      const species = Math.floor((noise.noise2(lx / 15 + 50, lz / 15) * 0.5 + 0.5) * flowers.length * 0.999 + kind * 0.6);
      grid.set(gx, gy + 1, gz, blockId(flowers[species % flowers.length]!));
    } else if (low.length && roll < (p.grassDensity / 100) * (0.4 + 0.8 * noise.fbm2(lx / 8 - 30, lz / 8, 2) + 0.3)) {
      if (flora === 'meadow' && tall < 0.14 && grid.get(gx, gy + 2, gz) === AIR) {
        grid.set(gx, gy + 1, gz, tallLower);
        grid.set(gx, gy + 2, gz, tallUpper);
      } else {
        grid.set(gx, gy + 1, gz, blockId(low[Math.floor(kind * low.length)]!));
      }
    }
  });

  if (p.vineDensity > 0) hangVines(grid, island, p);
  if (p.dripstoneTips) hangDripstone(grid, island);
}

/** True where the build has a block at any height: nothing grows indoors. */
function isRoofed(site: Site, x: number, z: number): boolean {
  const i = x - site.x, j = z - site.z;
  return i >= 0 && j >= 0 && i < site.sizeX && j < site.sizeZ && site.roofed[j * site.sizeX + i] === 1;
}

function plantTrees(grid: Grid, { shape, seed, x, y, z }: Placed, p: Params): void {
  const rng = new Rng(`${seed}/trees`);
  const spacing = lerp(17, 4.5, p.treeDensity / 100) * Math.max(0.8, p.treeSize);
  const stems: { x: number; z: number }[] = [];
  const turfToDirt = new Set([blockId('grass_block'), blockId('podzol'), blockId('mycelium')]);
  const tries = Math.ceil((shape.area / (spacing * spacing)) * 5);
  // Far enough from the build for a full canopy.
  const clearance = treeMargin(p.tree, p.treeSize).side * 0.6 + 1;
  for (let t = 0; t < tries; t++) {
    const i = rng.int(0, shape.size - 1), j = rng.int(0, shape.size - 1);
    const gap = spacing * rng.range(0.75, 1.35);
    const c = j * shape.size + i;
    if (!shape.mask[c] || shape.edge[c]! < Math.min(3, 1.5 + p.treeSize)) continue;
    if (shape.toBuild && shape.toBuild[c]! < clearance) continue;
    const h = shape.top[c]!;
    const slope = Math.max(...[c - 1, c + 1, c - shape.size, c + shape.size].map((n) => Math.abs(shape.top[n]! - h)));
    if (slope > 1 || stems.some((s) => Math.hypot(s.x - i, s.z - j) < gap)) continue;
    stems.push({ x: i, z: j });
    const gx = x + i - shape.half, gz = z + j - shape.half;
    if (turfToDirt.has(grid.get(gx, y + h, gz))) grid.set(gx, y + h, gz, blockId('dirt'));
    growTree(grid, rng, p.tree, p.treeSize, gx, y + h + 1, gz);
  }
}

const SIDES = [
  // A vine in the cell at (dx, dz) clings to the block on the opposite side.
  { dx: 1, dz: 0, key: 'vine_west' },
  { dx: -1, dz: 0, key: 'vine_east' },
  { dx: 0, dz: 1, key: 'vine_north' },
  { dx: 0, dz: -1, key: 'vine_south' },
] as const;

function hangVines(grid: Grid, { shape, seed, x, y, z }: Placed, p: Params): void {
  const rng = new Rng(`${seed}/vines`);
  forEachColumn(shape, (i, lx, lz) => {
    if (shape.edge[i]! > 1.5) return;
    for (const { dx, dz, key } of SIDES) {
      const roll = rng.next(), reach = rng.range(0.3, 1);
      if (shape.mask[i + dz * shape.size + dx] || roll >= (p.vineDensity / 100) * 0.8) continue;
      const length = Math.max(1, Math.round(p.vineLength * reach));
      for (let n = 0; n < length; n++) {
        const h = y + shape.top[i]! - n;
        if (grid.get(x + lx + dx, h, z + lz + dz) !== AIR) break;
        grid.set(x + lx + dx, h, z + lz + dz, blockId(key));
      }
    }
  });
}

function hangDripstone(grid: Grid, { shape, seed, x, y, z }: Placed): void {
  const rng = new Rng(`${seed}/dripstone`);
  for (const s of shape.spikes) {
    const length = rng.int(1, 4);
    const tip = spikeSection(s, 1);
    const gx = x + tip.coreX, gz = z + tip.coreZ;
    let gy = y + Math.floor(s.yBase - s.length) - 1;
    while (gy < y && !IS_CUBE[grid.get(gx, gy, gz)]) gy++;
    if (gy >= y) continue;
    const chain = ['dripstone_tip', 'dripstone_frustum', 'dripstone_middle', 'dripstone_base'].slice(0, length).reverse();
    if (chain.some((_, n) => grid.get(gx, gy - 1 - n, gz) !== AIR)) continue;
    chain.forEach((key, n) => grid.set(gx, gy - 1 - n, gz, blockId(key)));
  }
}

/** Crops the box to its content and counts blocks. */
function finish(grid: Grid, buildAt: Island['buildAt']): Island {
  const { data, sizeX, sizeY, sizeZ, layer } = grid;
  if (buildAt) for (let i = 0; i < data.length; i++) if (data[i] === BUILD || data[i] === ROOM) data[i] = AIR;
  let x0 = sizeX, y0 = sizeY, z0 = sizeZ, x1 = -1, y1 = -1, z1 = -1, blocks = 0;
  const counts = new Uint32Array(STATES.length);
  for (let i = 0, y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++, i++) {
        const id = data[i]!;
        if (id === AIR) continue;
        counts[id]!++;
        blocks++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  const out = new Grid(grid.minX + x0, grid.minY + y0, grid.minZ + z0, x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1);
  for (let y = 0; y < out.sizeY; y++) {
    for (let z = 0; z < out.sizeZ; z++) {
      const from = (y + y0) * layer + (z + z0) * sizeX + x0;
      out.data.set(data.subarray(from, from + out.sizeX), y * out.layer + z * out.sizeX);
    }
  }
  const clipped = x0 === 0 || y0 === 0 || z0 === 0 || x1 === sizeX - 1 || y1 === sizeY - 1 || z1 === sizeZ - 1;
  return { grid: out, counts, blocks, clipped, buildAt };
}

function forEachColumn(shape: IslandShape, visit: (index: number, x: number, z: number) => void): void {
  for (let j = 0, i = 0; j < shape.size; j++) {
    for (let k = 0; k < shape.size; k++, i++) if (shape.mask[i]) visit(i, k - shape.half, j - shape.half);
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Display name of a material key. */
export function materialLabel(key: string): string {
  return blockState(key).label;
}
