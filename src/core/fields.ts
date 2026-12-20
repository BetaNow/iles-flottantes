import { blocksForRole, blockState, type Role } from './blocks';
import { DEFAULT_PARAMS, type Params } from './params';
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
  | { kind: 'toggle'; key: KeysOf<boolean>; label: string };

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
      { kind: 'choice', key: 'surface', label: 'Surface', choices: materials('surface') },
      { kind: 'choice', key: 'surfaceAlt', label: 'Surface patches', choices: materials('surface') },
      range('surfaceAltAmount', 'Patch amount', 0, 100, '%'),
      { kind: 'choice', key: 'soil', label: 'Subsoil', choices: materials('soil') },
      range('soilDepth', 'Subsoil depth', 0, 10, 'blocks'),
      { kind: 'choice', key: 'rockTop', label: 'Upper rock', choices: materials('rock') },
      { kind: 'choice', key: 'rockMid', label: 'Middle rock', choices: materials('rock') },
      { kind: 'choice', key: 'rockLow', label: 'Lower rock', choices: materials('rock') },
      range('rockBlend', 'Rock blending', 0, 100, '%'),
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

/** Short text holding only what differs from the defaults; the page keeps it in its address. */
export function serialize(p: Params): string {
  const q = new URLSearchParams();
  for (const key of Object.keys(DEFAULT_PARAMS) as (keyof Params)[]) {
    if (p[key] !== DEFAULT_PARAMS[key]) q.set(key, String(p[key]));
  }
  return q.toString();
}

/** Reads `serialize` output, ignoring anything unknown or out of range. */
export function deserialize(text: string): Params {
  const q = new URLSearchParams(text);
  const out: Record<string, string | number | boolean> = { ...DEFAULT_PARAMS };
  const seed = q.get('seed');
  if (seed) out.seed = seed.slice(0, 64);
  for (const f of FIELDS) {
    const raw = q.get(f.key);
    if (raw === null) continue;
    if (f.kind === 'toggle') out[f.key] = raw === 'true';
    else if (f.kind === 'choice') { if (f.choices.some((c) => c.key === raw)) out[f.key] = raw; }
    else if (raw.trim() !== '' && Number.isFinite(Number(raw))) out[f.key] = clampTo(f, Number(raw));
  }
  return out as unknown as Params;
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
