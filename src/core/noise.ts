import { Rng } from './random';

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Gradient noise, scaled to roughly [-1, 1]. */
export class Noise {
  private readonly perm = new Uint8Array(512);

  constructor(seed: string) {
    const rng = new Rng(seed);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]!;
  }

  noise3(x: number, y: number, z: number): number {
    const p = this.perm;
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X]! + Y, AA = p[A]! + Z, AB = p[A + 1]! + Z;
    const B = p[X + 1]! + Y, BA = p[B]! + Z, BB = p[B + 1]! + Z;
    const value = lerp(
      lerp(
        lerp(grad(p[AA]!, x, y, z), grad(p[BA]!, x - 1, y, z), u),
        lerp(grad(p[AB]!, x, y - 1, z), grad(p[BB]!, x - 1, y - 1, z), u),
        v,
      ),
      lerp(
        lerp(grad(p[AA + 1]!, x, y, z - 1), grad(p[BA + 1]!, x - 1, y, z - 1), u),
        lerp(grad(p[AB + 1]!, x, y - 1, z - 1), grad(p[BB + 1]!, x - 1, y - 1, z - 1), u),
        v,
      ),
      w,
    );
    return Math.max(-1, Math.min(1, value * 1.35));
  }

  noise2(x: number, z: number): number {
    return this.noise3(x, 0.37, z);
  }

  fbm2(x: number, z: number, octaves: number): number {
    let sum = 0, amp = 1, total = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise3(x, i * 17.31 + 0.37, z);
      total += amp;
      amp *= 0.5;
      x *= 2.03;
      z *= 2.03;
    }
    return sum / total;
  }
}

function grad(hash: number, x: number, y: number, z: number): number {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
}
