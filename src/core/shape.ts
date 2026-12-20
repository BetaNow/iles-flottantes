import { Noise } from './noise';
import type { Params } from './params';
import { Rng } from './random';
import type { Site } from './site';

/** One stalactite: a tapering cone hanging from the underside, in island-local coordinates. */
export interface Spike {
  /** Axis position. Sitting off the block grid lets the cone lose a few cells per layer instead of a whole ring. */
  x: number;
  z: number;
  /** First layer to fill, inside the rock body, so that the cone never hangs loose. */
  yStart: number;
  /** Underside height at the centre: tapering starts here. */
  yBase: number;
  length: number;
  radius: number;
  sharpness: number;
  leanX: number;
  leanZ: number;
}

/** Column description of an island before it becomes voxels. y = 0 is the shoreline level. */
export interface IslandShape {
  /** Side of the square column map; local (0, 0) sits at index (half, half). */
  size: number;
  half: number;
  mask: Uint8Array;
  /** Distance to the shore, in blocks. */
  edge: Float32Array;
  top: Int16Array;
  bottom: Int16Array;
  spikes: Spike[];
  /** Furthest land column from the local origin. */
  extent: number;
  area: number;
  minY: number;
  maxY: number;
  /** Map index of the most inland column. */
  heart: number;
  /** Surface height under the build, if there is one. */
  ground: number;
  /** Distance from each column to the build's outline, zero underneath it. */
  toBuild: Float32Array | null;
}

/** Axis column and radius of a spike, `k` going from 0 at its base to 1 at its tip. */
export function spikeSection(s: Spike, k: number): { x: number; z: number; coreX: number; coreZ: number; radius: number } {
  // The tip hangs straight: a sideways step in the last blocks would look like a hook.
  const bend = Math.min(k, 0.8) ** 2;
  const x = s.x + s.leanX * bend, z = s.z + s.leanZ * bend;
  // A flared root melts into the ceiling; the body then narrows down to a short one-block tip.
  const flare = Math.max(0, 1 - k * 3.5) ** 2;
  const radius = 0.45 + (s.radius - 0.45) * (0.84 * (1 - k) ** s.sharpness + 0.16 * flare);
  return { x, z, coreX: Math.round(x), coreZ: Math.round(z), radius };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function buildShape(p: Params, radius: number, scale: number, seed: string, site?: Site): IslandShape {
  const rng = new Rng(`${seed}/shape`);
  const noise = new Noise(`${seed}/noise`);
  const irregularity = p.irregularity / 100;
  const detail = p.coastDetail / 100;
  const stretch = Math.sqrt(1 + (p.stretch / 100) * 1.5);

  let half = Math.ceil(radius * stretch * (1 + irregularity * 0.45 + detail * 0.16) + radius * irregularity * 0.35) + 4;
  if (site) half = Math.max(half, Math.ceil(site.reach + site.margin * 1.6) + 6);
  const size = half * 2 + 1;
  const mask = coastline(noise, rng.range(0, Math.PI * 2), { size, half, radius, stretch, irregularity, detail });
  const near = site && { base: distanceTo(site.base, site, size, half), cover: distanceTo(site.cover, site, size, half) };
  if (site && near) joinSite(mask, noise, near.base, site.margin, { size, half, irregularity, detail });
  else cleanMask(mask, size, half * size + half);

  const edge = distanceToShore(mask, size);
  let maxEdge = 1, heart = half * size + half, area = 0, extent = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    area++;
    if (edge[i]! > maxEdge) { maxEdge = edge[i]!; heart = i; }
    extent = Math.max(extent, Math.hypot((i % size) - half, Math.floor(i / size) - half));
  }
  // Blurring hides the hard creases a raw distance field has along its ridge lines.
  const inland = blur(edge.map((e) => e / maxEdge), mask, size, Math.max(1, Math.round(maxEdge * 0.12)));

  const { top, ground } = relief(p, noise, { mask, edge, size, half, maxEdge, radius, scale, near });
  // Three layers of island always remain below the deepest layer of the build.
  const support = site && near && { distance: near.base, y: ground - site.buried - 2 };
  const bottom = underside(p, noise, { mask, inland, top, size, half, scale, support });
  const spikes = placeSpikes(p, rng, { mask, edge, inland, bottom, size, half, scale, maxEdge, area, heart });

  let minY = 0, maxY = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    minY = Math.min(minY, bottom[i]!);
    maxY = Math.max(maxY, top[i]!);
  }
  for (const s of spikes) minY = Math.min(minY, s.yBase - Math.ceil(s.length));
  return { size, half, mask, edge, top, bottom, spikes, extent, area, minY, maxY, heart, ground, toBuild: near?.cover ?? null };
}

/** Distance from every column of the map to the nearest one set in a site plan. */
function distanceTo(plan: Uint8Array, site: Site, size: number, half: number): Float32Array {
  const away = new Uint8Array(size * size).fill(1);
  for (let z = 0; z < site.sizeZ; z++) {
    for (let x = 0; x < site.sizeX; x++) {
      if (plan[z * site.sizeX + x]) away[(z + site.z + half) * size + x + site.x + half] = 0;
    }
  }
  return distanceToShore(away, size);
}

/** Adds land around the build's base, widening it until separate buildings share one island. */
function joinSite(
  mask: Uint8Array, noise: Noise, toBase: Float32Array, margin: number,
  o: { size: number; half: number; irregularity: number; detail: number },
): void {
  const own = mask.slice();
  let anchor = -1, best = Infinity;
  for (let i = 0; i < mask.length; i++) {
    if (toBase[i] !== 0) continue;
    const d = Math.hypot((i % o.size) - o.half, Math.floor(i / o.size) - o.half);
    if (d < best) { best = d; anchor = i; }
  }
  const wave = margin + 9;
  for (let extra = 0; extra < 120; extra += 3) {
    for (let j = 2; j < o.size - 2; j++) {
      for (let i = 2; i < o.size - 2; i++) {
        const c = j * o.size + i, x = i - o.half, z = j - o.half;
        const wobble = 1 + o.irregularity * 0.7 * noise.fbm2(x / wave + 11, z / wave + 71, 2)
          + o.detail * 0.35 * noise.noise2(x / 6 - 37, z / 6 + 5);
        mask[c] = own[c] || toBase[c]! <= Math.max(2.5, margin * wobble) + extra ? 1 : 0;
      }
    }
    cleanMask(mask, o.size, anchor);
    if (toBase.every((d, i) => d > 0 || mask[i] === 1)) break;
  }
  for (let i = 0; i < mask.length; i++) if (toBase[i]! < 2) mask[i] = 1;
}

interface CoastOptions {
  size: number; half: number; radius: number; stretch: number; irregularity: number; detail: number;
}

function coastline(noise: Noise, angle: number, o: CoastOptions): Uint8Array {
  const mask = new Uint8Array(o.size * o.size);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const wave = 4 + o.radius * 0.22;
  for (let j = 2; j < o.size - 2; j++) {
    for (let i = 2; i < o.size - 2; i++) {
      const x = i - o.half, z = j - o.half;
      const nx = x / o.radius, nz = z / o.radius;
      const wx = nx + o.irregularity * 0.35 * noise.noise2(nx * 1.1 + 7.3, nz * 1.1 - 2.1);
      const wz = nz + o.irregularity * 0.35 * noise.noise2(nx * 1.1 - 4.7, nz * 1.1 + 9.2);
      const d = Math.hypot((ca * wx + sa * wz) / o.stretch, (ca * wz - sa * wx) * o.stretch);
      const field = 1 - d
        + o.irregularity * 0.45 * noise.fbm2(nx * 1.4 + 31, nz * 1.4 - 17, 2)
        + o.detail * 0.16 * noise.fbm2(x / wave + 63, z / wave + 12, 2);
      if (field > 0) mask[j * o.size + i] = 1;
    }
  }
  // The middle always exists, whatever the noise says.
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) mask[(o.half + dz) * o.size + o.half + dx] = 1;
  return mask;
}

/** Removes one-block nubs and notches, detached crumbs and inner holes. */
function cleanMask(mask: Uint8Array, size: number, heart: number): void {
  for (let pass = 0; pass < 2; pass++) {
    const before = mask.slice();
    for (let j = 1; j < size - 1; j++) {
      for (let i = 1; i < size - 1; i++) {
        const c = j * size + i;
        let n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) n += before[c + dj * size + di]!;
        if (n <= 3) mask[c] = 0;
        else if (n >= 5) mask[c] = 1;
      }
    }
  }
  for (const o of [0, 1, -1, size, -size]) mask[heart + o] = 1;
  const land = flood(mask, size, heart, 1);
  for (let i = 0; i < mask.length; i++) mask[i] = land[i]!;
  const sea = flood(mask, size, 0, 0);
  for (let i = 0; i < mask.length; i++) if (!sea[i]) mask[i] = 1;
}

function flood(mask: Uint8Array, size: number, start: number, value: number): Uint8Array {
  const seen = new Uint8Array(mask.length);
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % size;
    const next = [x > 0 ? c - 1 : -1, x < size - 1 ? c + 1 : -1, c - size, c + size];
    for (const n of next) {
      if (n < 0 || n >= mask.length || seen[n] || mask[n] !== value) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

/** Exact Euclidean distance transform (Felzenszwalb & Huttenlocher), one axis at a time. */
function distanceToShore(mask: Uint8Array, size: number): Float32Array {
  const d = Float64Array.from(mask, (m) => (m ? 1e9 : 0));
  const f = new Float64Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  const pass = (offset: number, stride: number) => {
    for (let q = 0; q < size; q++) f[q] = d[offset + q * stride]!;
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < size; q++) {
      let s: number;
      do {
        const r = v[k]!;
        s = (f[q]! + q * q - f[r]! - r * r) / (2 * q - 2 * r);
      } while (s <= z[k]! && --k > -1);
      k++;
      v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < size; q++) {
      while (z[k + 1]! < q) k++;
      d[offset + q * stride] = (q - v[k]!) ** 2 + f[v[k]!]!;
    }
  };
  for (let i = 0; i < size; i++) pass(i, size);
  for (let j = 0; j < size; j++) pass(j * size, 1);
  return Float32Array.from(d, Math.sqrt);
}

function blur(values: Float32Array, mask: Uint8Array, size: number, radius: number): Float32Array {
  let current = values;
  for (const stride of [1, size, 1, size]) {
    const out = new Float32Array(current.length);
    for (let i = 0; i < current.length; i++) {
      if (!mask[i]) continue;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += current[i + k * stride] ?? 0;
      out[i] = sum / (radius * 2 + 1);
    }
    current = out;
  }
  return current;
}

interface ReliefOptions {
  mask: Uint8Array; edge: Float32Array; size: number; half: number; maxEdge: number; radius: number; scale: number;
  near?: { base: Float32Array; cover: Float32Array };
}

function relief(p: Params, noise: Noise, o: ReliefOptions): { top: Int16Array; ground: number } {
  const wave = Math.max(5, o.radius * lerp(0.35, 1.7, p.hillScale / 100));
  const raw = new Float32Array(o.mask.length);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    if (!o.mask[i]) continue;
    const x = (i % o.size) - o.half, z = Math.floor(i / o.size) - o.half;
    raw[i] = noise.fbm2(x / wave + 101, z / wave - 57, 3);
    lo = Math.min(lo, raw[i]!);
    hi = Math.max(hi, raw[i]!);
  }
  const hill = p.hillHeight * o.scale;
  const drop = p.edgeDrop * Math.min(1, o.scale * 1.5);
  const ramp = Math.max(3, o.maxEdge * 0.65);
  const top = new Int16Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    if (!o.mask[i]) continue;
    const e = o.edge[i]! - 1;
    let h = hill * smoothstep(e / ramp) * clamp01((raw[i]! - lo) / (hi - lo || 1)) ** 1.25;
    if (p.terrace > 1) h = Math.round(h / p.terrace) * p.terrace;
    h -= drop * (1 - Math.min(1, e / (drop * 1.6 + 0.01))) ** 2;
    top[i] = Math.round(h);
  }
  const ground = o.near ? level(top, o.mask, o.near, 4 + hill * 1.2) : 0;
  for (let pass = 0; pass < (p.terrace > 1 ? 3 : 1); pass++) median(top, o.mask, o.size);
  despeckle(top, o.mask, o.size, 2);
  if (o.near) for (let i = 0; i < top.length; i++) if (o.mask[i] && o.near.cover[i]! <= 2) top[i] = ground;
  return { top, ground };
}

/** Flattens the land under the build at its average height, easing back into the hills around it. */
function level(top: Int16Array, mask: Uint8Array, near: { base: Float32Array; cover: Float32Array }, ease: number): number {
  let sum = 0, count = 0;
  for (let i = 0; i < top.length; i++) if (mask[i] && near.base[i] === 0) { sum += top[i]!; count++; }
  const ground = Math.round(sum / Math.max(1, count));
  for (let i = 0; i < top.length; i++) {
    if (mask[i]) top[i] = Math.round(lerp(ground, top[i]!, smoothstep((near.cover[i]! - 2) / ease)));
  }
  return ground;
}

interface UndersideOptions {
  mask: Uint8Array; inland: Float32Array; top: Int16Array; size: number; half: number; scale: number;
  /** Height the underside must reach below the build, easing off with distance. */
  support?: { distance: Float32Array; y: number };
}

function underside(p: Params, noise: Noise, o: UndersideOptions): Int16Array {
  const depth = p.depth * o.scale;
  const taper = p.taper / 100;
  const rough = p.roughness / 100;
  const bottom = new Int16Array(o.mask.length);
  for (let i = 0; i < bottom.length; i++) {
    if (!o.mask[i]) continue;
    const x = (i % o.size) - o.half, z = Math.floor(i / o.size) - o.half;
    const u = clamp01(o.inland[i]! * 1.08);
    const broad = noise.fbm2(x / 13 - 200, z / 13 + 90, 2);
    const fine = noise.fbm2(x / 5 + 300, z / 5 - 40, 2);
    const body = depth * u ** taper * (1 + 0.45 * rough * broad) + fine * rough * (1.5 + depth * 0.2) * smoothstep(u * 3);
    const lip = 2 + noise.noise2(x / 6 + 77, z / 6 + 77);
    bottom[i] = Math.min(-Math.round(Math.max(1, lip + body)), o.top[i]! - 1);
  }
  despeckle(bottom, o.mask, o.size, 1);
  if (o.support) {
    const { distance, y } = o.support;
    for (let i = 0; i < bottom.length; i++) if (o.mask[i]) bottom[i] = Math.min(bottom[i]!, y + Math.floor(distance[i]! * 1.3));
  }
  // Each column must share at least one layer with its neighbours, or steep hills would tear apart.
  const limit = bottom.slice();
  for (let i = 0; i < bottom.length; i++) {
    if (!o.mask[i]) continue;
    for (const n of [i - 1, i + 1, i - o.size, i + o.size]) if (o.mask[n]) limit[i] = Math.min(limit[i]!, o.top[n]!);
  }
  return limit;
}

/** 3×3 median: dissolves plateaus of a few blocks while keeping terrace edges crisp. */
function median(heights: Int16Array, mask: Uint8Array, size: number): void {
  const before = heights.slice();
  const around: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    if (!mask[i]) continue;
    around.length = 0;
    for (let dj = -size; dj <= size; dj += size) {
      for (let di = -1; di <= 1; di++) if (mask[i + dj + di]) around.push(before[i + dj + di]!);
    }
    // Shore cells have few neighbours: leave the rounded edge as designed.
    if (around.length < 8) continue;
    around.sort((a, b) => a - b);
    heights[i] = around[around.length >> 1]!;
  }
}

/** Levels isolated one-block bumps and pits. */
function despeckle(heights: Int16Array, mask: Uint8Array, size: number, passes: number): void {
  for (let pass = 0; pass < passes; pass++) {
    const before = heights.slice();
    for (let i = 0; i < heights.length; i++) {
      if (!mask[i]) continue;
      const around = [i - 1, i + 1, i - size, i + size].filter((n) => mask[n]).map((n) => before[n]!);
      if (around.length < 3) continue;
      const hi = Math.max(...around), lo = Math.min(...around);
      if (before[i]! > hi) heights[i] = hi;
      else if (before[i]! < lo) heights[i] = lo;
    }
  }
}

interface SpikeOptions {
  mask: Uint8Array; edge: Float32Array; inland: Float32Array; bottom: Int16Array;
  size: number; half: number; scale: number; maxEdge: number; area: number; heart: number;
}

function placeSpikes(p: Params, rng: Rng, o: SpikeOptions): Spike[] {
  const spikes: Spike[] = [];
  const add = (index: number, length: number, wanted: number, sharpness: number) => {
    const i = index % o.size, j = Math.floor(index / o.size);
    const radius = Math.max(0.6, Math.min(wanted, o.edge[index]! - 0.4));
    const reach = Math.ceil(radius);
    let yStart = o.bottom[index]!;
    for (let dj = -reach; dj <= reach; dj++) {
      for (let di = -reach; di <= reach; di++) {
        const n = (j + dj) * o.size + i + di;
        if (o.mask[n] && di * di + dj * dj <= radius * radius) yStart = Math.max(yStart, o.bottom[n]!);
      }
    }
    const angle = rng.range(0, Math.PI * 2);
    const lean = (p.lean / 100) * length * 0.35 * rng.range(0.3, 1);
    spikes.push({
      x: i - o.half + rng.range(-0.45, 0.45), z: j - o.half + rng.range(-0.45, 0.45), yStart, yBase: o.bottom[index]!,
      length, radius, sharpness, leanX: Math.cos(angle) * lean, leanZ: Math.sin(angle) * lean,
    });
  };

  const width = Math.max(1, p.spikeWidth * Math.min(1, 0.4 + 0.6 * o.scale));
  const longest = p.spikeLength * o.scale;

  const central = p.centralSpike / 100;
  if (central > 0) {
    const main = Math.max(2, (p.depth * 0.5 + p.spikeLength * 0.9) * o.scale * central);
    const girth = Math.max(width, o.maxEdge * 0.3);
    add(o.heart, main, girth, 1.3);
    const hx = o.heart % o.size, hz = Math.floor(o.heart / o.size);
    const companions = 7;
    const turn = rng.range(0, Math.PI * 2);
    for (let k = 0; k < companions; k++) {
      const angle = turn + (k / companions) * Math.PI * 2 + rng.range(-0.35, 0.35);
      const away = girth * rng.range(0.75, 1.7);
      const c = Math.round(hz + Math.sin(angle) * away) * o.size + Math.round(hx + Math.cos(angle) * away);
      if (o.mask[c]) add(c, main * rng.range(0.3, 0.78), girth * rng.range(0.36, 0.6), rng.range(0.95, 1.25));
    }
  }

  const density = p.spikeDensity / 100;
  if (density > 0 && longest >= 1) {
    const spacing = width * lerp(3.4, 1.15, density);
    const taken: { x: number; z: number }[] = [];
    const tries = Math.ceil((o.area / (spacing * spacing)) * 6);
    for (let t = 0; t < tries; t++) {
      const i = rng.int(0, o.size - 1), j = rng.int(0, o.size - 1);
      const c = j * o.size + i;
      const fate = rng.next();
      if (!o.mask[c] || o.edge[c]! < 1.6) continue;
      if (taken.some((s) => (s.x - i) ** 2 + (s.z - j) ** 2 < spacing * spacing)) continue;
      taken.push({ x: i, z: j });
      // Mostly short spikes with a few long ones reads better than a uniform comb.
      const length = longest * lerp(0.22, 1, clamp01(o.inland[c]!) ** 0.8) * lerp(0.35, 1.1, fate * fate);
      if (length >= 1) add(c, length, width * lerp(0.65, 1.2, length / (longest * 1.1)) * rng.range(0.85, 1.2), rng.range(0.8, 1.15));
    }
  }
  return spikes;
}
