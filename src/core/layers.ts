import { blockId } from './blocks';

/** How the blocks of a layer are spread, after Axiom's painters and its Autoshade. */
export type Pattern = 'gradient' | 'random' | 'patches' | 'sun';
export const PATTERNS: readonly Pattern[] = ['gradient', 'random', 'patches', 'sun'];
export const MAX_LAYER_BLOCKS = 8;
export const MAX_WEIGHT = 100;
/** Weight of a block added without one; mid-way, so a slider can move either way. */
export const DEFAULT_WEIGHT = 50;

export interface LayerBlock {
  key: string;
  /** Share of the layer, relative to the other blocks. */
  weight: number;
}

/** A material layer of the island: several blocks and the pattern that mixes them. */
export interface Layer {
  pattern: Pattern;
  /** 0–100: blending for gradients, dithering for sunlight, patch size for patches. */
  blend: number;
  /** In order: top to bottom, sunlit to shaded. */
  blocks: LayerBlock[];
}

export const layer = (pattern: Pattern, blend: number, ...blocks: (string | [string, number])[]): Layer => ({
  pattern, blend, blocks: blocks.map((b) => (typeof b === 'string' ? { key: b, weight: DEFAULT_WEIGHT } : { key: b[0], weight: b[1] })),
});

export interface CompiledLayer {
  pattern: Pattern;
  /** `blend` as 0–1. */
  mix: number;
  /** Wavelength of patches, in blocks. */
  wave: number;
  /** Block ids, and where each one's share ends on 0–1. */
  ids: number[];
  ends: number[];
  /** True when there is nothing to mix. */
  single: boolean;
  /** Block for a position on 0–1 along the list. */
  pick(v: number): number;
}

export function compileLayer(l: Layer): CompiledLayer {
  const total = l.blocks.reduce((sum, b) => sum + b.weight, 0);
  let run = 0;
  const ends = l.blocks.map((b) => (run += b.weight) / total);
  const ids = l.blocks.map((b) => blockId(b.key));
  return {
    pattern: l.pattern, mix: l.blend / 100, wave: 2 + l.blend / 5, ids, ends, single: new Set(ids).size === 1,
    pick(v) {
      for (let i = 0; i < ends.length - 1; i++) if (v < ends[i]!) return ids[i]!;
      return ids[ids.length - 1]!;
    },
  };
}

/** Puts a noise value of about −1 to 1 on 0–1, the way surface patches always have. */
export const patchValue = (noise: number) => (noise * 1.5 + 1) / 2;

/** Compact form for the page address: `gradient.45.stone~2.andesite`. */
export function encodeLayer(l: Layer): string {
  return [l.pattern, l.blend, ...l.blocks.map((b) => (b.weight === DEFAULT_WEIGHT ? b.key : `${b.key}~${b.weight}`))].join('.');
}

/** Reads `encodeLayer` output, keeping only allowed blocks; null if nothing usable is left. */
export function decodeLayer(text: string, allowed: ReadonlySet<string>): Layer | null {
  const [pattern, blend, ...items] = text.split('.');
  if (!PATTERNS.includes(pattern as Pattern) || !/^\d+$/.test(blend ?? '')) return null;
  const blocks = items.flatMap((item) => {
    const [key = '', weight = String(DEFAULT_WEIGHT)] = item.split('~');
    if (!allowed.has(key) || !/^\d+$/.test(weight)) return [];
    return [{ key, weight: Math.min(MAX_WEIGHT, Math.max(1, Number(weight))) }];
  }).slice(0, MAX_LAYER_BLOCKS);
  return blocks.length ? { pattern: pattern as Pattern, blend: Math.min(100, Number(blend)), blocks } : null;
}

/** Joins neighbours that repeat a block, which picks exactly the same blocks. */
export function mergeRepeats(keys: string[]): LayerBlock[] {
  const out: LayerBlock[] = [];
  for (const key of keys) {
    const last = out[out.length - 1];
    if (last?.key === key) last.weight += DEFAULT_WEIGHT;
    else out.push({ key, weight: DEFAULT_WEIGHT });
  }
  return out;
}
