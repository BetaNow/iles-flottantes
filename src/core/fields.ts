import { blocksForRole, blockState, type Role } from './blocks';
import { decodeLayer, DEFAULT_WEIGHT, encodeLayer, mergeRepeats, type Layer, type Pattern } from './layers';
import { DEFAULT_PARAMS, LAYER_KEYS, type LayerKey, type Params } from './params';
import { TREES, type TreeKind } from './trees';

type KeysOf<T> = { [K in keyof Params]: Params[K] extends T ? K : never }[keyof Params];

export interface Choice {
  key: string;
  label: string;
  tile: string;
  since: number;
}

export type Field =
  | { kind: 'range'; key: KeysOf<number>; label: string; min: number; max: number; step?: number; unit?: string }
  | { kind: 'choice'; key: Exclude<KeysOf<string>, 'seed'>; label: string; choices: readonly Choice[] }
  | { kind: 'toggle'; key: KeysOf<boolean>; label: string }
  | { kind: 'layer'; key: LayerKey; label: string; choices: readonly Choice[]; order: Record<Pattern, string> };

export interface FieldGroup {
  title: string;
  open?: boolean;
  fields: readonly Field[];
}

const materials = (role: Role): Choice[] =>
  blocksForRole(role).map((b) => ({ key: b.key, label: b.label, tile: role === 'surface' ? b.tiles.top : b.tiles.side, since: b.since }));

const trees: Choice[] = (Object.keys(TREES) as TreeKind[]).map((key) => ({
  key, label: TREES[key].label, tile: blockState(TREES[key].leaves).tiles.side, since: TREES[key].since,
}));

const range = (
  key: KeysOf<number>, label: string, min: number, max: number, unit?: string, step?: number,
): Field => ({ kind: 'range', key, label, min, max, unit, step });

/** What the order of a layer's blocks means, for each pattern. */
const ORDER = (gradient: string): Record<Pattern, string> => ({
  gradient,
  random: 'Blocks are scattered one by one, in proportion to their share.',
  patches: 'Blocks gather in patches, in proportion to their share.',
  sun: 'The first block takes the brightest light, the last the shade and hollows. Shares set how much light each one covers.',
});

/** Every setting, in display order. Also the reference for validating shared links. */
export const FIELD_GROUPS: readonly FieldGroup[] = [
  {
    title: 'Size and outline', open: true, fields: [
      range('radius', 'Radius', 6, 72, 'blocks'),
      range('stretch', 'Stretch', 0, 100, '%'),
      range('irregularity', 'Irregularity', 0, 100, '%'),
      range('coastDetail', 'Edge detail', 0, 100, '%'),
    ],
  },
  {
    title: 'Underside and spikes', open: true, fields: [
      range('depth', 'Base depth', 2, 80, 'blocks'),
      range('taper', 'Underside taper', 40, 250, '%'),
      range('centralSpike', 'Central spike', 0, 100, '%'),
      range('spikeDensity', 'Spike density', 0, 100, '%'),
      range('spikeLength', 'Spike length', 2, 80, 'blocks'),
      range('spikeWidth', 'Spike width', 1, 10, 'blocks', 0.5),
      range('lean', 'Spike lean', 0, 100, '%'),
      range('roughness', 'Roughness', 0, 100, '%'),
      { kind: 'toggle', key: 'dripstoneTips', label: 'Pointed dripstone tips' },
    ],
  },
  {
    title: 'Materials', open: true, fields: [
      { kind: 'layer', key: 'surface', label: 'Surface', choices: materials('surface'), order: ORDER('The first block covers the highest ground, the last the lowest.') },
      { kind: 'layer', key: 'soil', label: 'Subsoil', choices: materials('soil'), order: ORDER('The first block lies just under the surface, the last deepest.') },
      range('soilDepth', 'Subsoil depth', 0, 10, 'blocks'),
      { kind: 'layer', key: 'rock', label: 'Rock', choices: materials('rock'), order: ORDER('The first block sits at the top, the last at the spike tips.') },
      range('sunAzimuth', 'Sun direction', 0, 359, '°'),
      range('sunElevation', 'Sun height', 10, 90, '°'),
      { kind: 'choice', key: 'ore', label: 'Veins', choices: materials('ore') },
      range('oreDensity', 'Vein amount', 0, 100, '%'),
    ],
  },
  {
    title: 'Terrain', fields: [
      range('hillHeight', 'Hill height', 0, 40, 'blocks'),
      range('hillScale', 'Hill spread', 0, 100, '%'),
      range('terrace', 'Terrace height', 1, 6, 'blocks'),
      range('edgeDrop', 'Rounded edge', 0, 8, 'blocks'),
    ],
  },
  {
    title: 'Vegetation', fields: [
      { kind: 'choice', key: 'tree', label: 'Trees', choices: trees },
      range('treeDensity', 'Tree density', 0, 100, '%'),
      range('treeSize', 'Tree size', 0.6, 2.5, '×', 0.1),
      range('grassDensity', 'Grass', 0, 100, '%'),
      range('flowerDensity', 'Flowers', 0, 100, '%'),
      range('vineDensity', 'Vines', 0, 100, '%'),
      range('vineLength', 'Vine length', 1, 24, 'blocks'),
    ],
  },
  {
    title: 'Surrounding islets', fields: [
      range('satellites', 'Number of islets', 0, 12),
      range('satelliteSize', 'Islet size', 10, 50, '%'),
      range('satelliteSpread', 'Spread', 0, 100, '%'),
      range('satelliteHeight', 'Height variation', 0, 50, 'blocks'),
    ],
  },
];

const FIELDS = FIELD_GROUPS.flatMap((g) => g.fields);
const layerField = (key: LayerKey) => FIELDS.find((f) => f.key === key) as Extract<Field, { kind: 'layer' }>;
const allowed = (key: LayerKey) => new Set(layerField(key).choices.map((c) => c.key));

/** Short text holding only what differs from the defaults; the page keeps it in its address. */
export function serialize(p: Params): string {
  const q = new URLSearchParams();
  for (const key of Object.keys(DEFAULT_PARAMS) as (keyof Params)[]) {
    const value = p[key], fallback = DEFAULT_PARAMS[key];
    if (typeof value === 'object') {
      if (JSON.stringify(value) !== JSON.stringify(fallback)) q.set(key, encodeLayer(value));
    } else if (value !== fallback) {
      q.set(key, String(value));
    }
  }
  return q.toString();
}

/** Reads `serialize` output, and links from before layers had several blocks, ignoring anything invalid. */
export function deserialize(text: string): Params {
  const q = new URLSearchParams(text);
  const out: Record<string, unknown> = { ...DEFAULT_PARAMS };
  const seed = q.get('seed');
  if (seed) out.seed = seed.slice(0, 64);
  for (const f of FIELDS) {
    const raw = q.get(f.key);
    if (raw === null || f.kind === 'layer') continue;
    if (f.kind === 'toggle') out[f.key] = raw === 'true';
    else if (f.kind === 'choice') { if (f.choices.some((c) => c.key === raw)) out[f.key] = raw; }
    else if (raw.trim() !== '' && Number.isFinite(Number(raw))) out[f.key] = clampTo(f, Number(raw));
  }
  for (const key of LAYER_KEYS) {
    const raw = q.get(key);
    const decoded = raw?.includes('.') ? decodeLayer(raw, allowed(key)) : legacyLayer(key, q);
    if (decoded) out[key] = decoded;
  }
  return out as unknown as Params;
}

/** Older links named one block per setting; this rebuilds the layer that gives the same island. */
function legacyLayer(key: LayerKey, q: URLSearchParams): Layer | null {
  const ok = allowed(key);
  const get = (name: string) => { const v = q.get(name); return v && ok.has(v) ? v : null; };
  if (key === 'soil') {
    const soil = get('soil');
    return soil ? { ...DEFAULT_PARAMS.soil, blocks: [{ key: soil, weight: DEFAULT_WEIGHT }] } : null;
  }
  if (key === 'surface') {
    const base = get('surface'), alt = get('surfaceAlt');
    const amount = Math.min(100, Math.max(0, Number(q.get('surfaceAltAmount') ?? 0) || 0));
    if (!base && !alt && !amount) return null;
    const main = base ?? DEFAULT_PARAMS.surface.blocks[0]!.key;
    const blocks = amount > 0 ? [{ key: main, weight: 100 - amount }, { key: alt ?? 'moss_block', weight: amount }].filter((b) => b.weight > 0) : [{ key: main, weight: DEFAULT_WEIGHT }];
    return { ...DEFAULT_PARAMS.surface, blocks };
  }
  const names = ['rockTop', 'rockMid', 'rockLow'];
  if (![...names, 'rockBlend'].some((n) => q.has(n))) return null;
  const blend = Number(q.get('rockBlend'));
  return {
    pattern: 'gradient',
    blend: q.has('rockBlend') && Number.isFinite(blend) ? Math.min(100, Math.max(0, Math.round(blend))) : DEFAULT_PARAMS.rock.blend,
    blocks: mergeRepeats(names.map((n, i) => get(n) ?? ['stone', 'stone', 'andesite'][i]!)),
  };
}

/** Nearest value the setting accepts. */
export function clampParam(key: KeysOf<number>, value: number): number {
  return clampTo(FIELDS.find((f) => f.key === key) as Extract<Field, { kind: 'range' }>, value);
}

export function clampTo(f: { min: number; max: number; step?: number }, value: number): number {
  const step = f.step ?? 1;
  const snapped = f.min + Math.round((value - f.min) / step) * step;
  return Number(Math.min(f.max, Math.max(f.min, snapped)).toFixed(2));
}
