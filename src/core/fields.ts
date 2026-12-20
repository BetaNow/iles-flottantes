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
    title: 'Taille et contour', open: true, fields: [
      range('radius', 'Rayon', 6, 72, 'blocs'),
      range('stretch', 'Allongement', 0, 100, '%'),
      range('irregularity', 'Irrégularité', 0, 100, '%'),
      range('coastDetail', 'Découpe du bord', 0, 100, '%'),
    ],
  },
  {
    title: 'Dessous et pics', open: true, fields: [
      range('depth', 'Épaisseur de la base', 2, 80, 'blocs'),
      range('taper', 'Creusement du profil', 40, 250, '%'),
      range('centralSpike', 'Pic central', 0, 100, '%'),
      range('spikeDensity', 'Densité des pics', 0, 100, '%'),
      range('spikeLength', 'Longueur des pics', 2, 80, 'blocs'),
      range('spikeWidth', 'Largeur des pics', 1, 10, 'blocs', 0.5),
      range('lean', 'Inclinaison des pics', 0, 100, '%'),
      range('roughness', 'Rugosité', 0, 100, '%'),
      { kind: 'toggle', key: 'dripstoneTips', label: 'Pointes en spéléothème' },
    ],
  },
  {
    title: 'Matériaux', open: true, fields: [
      { kind: 'choice', key: 'surface', label: 'Surface', choices: materials('surface') },
      { kind: 'choice', key: 'surfaceAlt', label: 'Taches de surface', choices: materials('surface') },
      range('surfaceAltAmount', 'Quantité de taches', 0, 100, '%'),
      { kind: 'choice', key: 'soil', label: 'Sous-sol', choices: materials('soil') },
      range('soilDepth', 'Épaisseur du sous-sol', 0, 10, 'blocs'),
      { kind: 'choice', key: 'rockTop', label: 'Roche, haut', choices: materials('rock') },
      { kind: 'choice', key: 'rockMid', label: 'Roche, milieu', choices: materials('rock') },
      { kind: 'choice', key: 'rockLow', label: 'Roche, pointes', choices: materials('rock') },
      range('rockBlend', 'Fondu entre les roches', 0, 100, '%'),
      { kind: 'choice', key: 'ore', label: 'Filons', choices: materials('ore') },
      range('oreDensity', 'Quantité de filons', 0, 100, '%'),
    ],
  },
  {
    title: 'Relief', fields: [
      range('hillHeight', 'Hauteur des collines', 0, 40, 'blocs'),
      range('hillScale', 'Étendue des collines', 0, 100, '%'),
      range('terrace', 'Hauteur des terrasses', 1, 6, 'blocs'),
      range('edgeDrop', 'Bord arrondi', 0, 8, 'blocs'),
    ],
  },
  {
    title: 'Végétation', fields: [
      { kind: 'choice', key: 'tree', label: 'Arbres', choices: trees },
      range('treeDensity', "Densité d'arbres", 0, 100, '%'),
      range('treeSize', 'Taille des arbres', 0.6, 2.5, '×', 0.1),
      range('grassDensity', 'Herbes', 0, 100, '%'),
      range('flowerDensity', 'Fleurs', 0, 100, '%'),
      range('vineDensity', 'Lianes', 0, 100, '%'),
      range('vineLength', 'Longueur des lianes', 1, 24, 'blocs'),
    ],
  },
  {
    title: 'Îlots autour', fields: [
      range('satellites', "Nombre d'îlots", 0, 12),
      range('satelliteSize', 'Taille des îlots', 10, 50, '%'),
      range('satelliteSpread', 'Éloignement', 0, 100, '%'),
      range('satelliteHeight', 'Décalage en hauteur', 0, 50, 'blocs'),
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

export function clampTo(f: Extract<Field, { kind: 'range' }>, value: number): number {
  const step = f.step ?? 1;
  const snapped = f.min + Math.round((value - f.min) / step) * step;
  return Number(Math.min(f.max, Math.max(f.min, snapped)).toFixed(2));
}
