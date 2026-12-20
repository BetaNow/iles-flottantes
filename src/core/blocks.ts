/** Every block state the generator can place, with what the preview and the exporters need. */

/** Minecraft data versions in which some of our blocks first appeared. */
export const SINCE = { base: 0, v1_19: 3105, v1_20: 3463, v1_21_4: 4189 } as const;

export type Shape = 'cube' | 'cross' | 'vine';
export type Role = 'surface' | 'soil' | 'rock' | 'ore';
export type Flora = 'meadow' | 'desert' | 'mycelium' | 'crimson' | 'warped';
export type Facing = 'north' | 'south' | 'east' | 'west';

export interface BlockState {
  key: string;
  /** Identifier without the `minecraft:` namespace. */
  name: string;
  props: Record<string, string>;
  label: string;
  tiles: { top: string; side: string; bottom: string };
  shape: Shape;
  roles: readonly Role[];
  since: number;
  flora?: Flora;
  /** Gravity blocks become this block when nothing holds them up. */
  supportedBy?: string;
  facing?: Facing;
}

interface CubeOptions {
  tiles?: string | { top: string; side: string; bottom: string };
  props?: Record<string, string>;
  since?: number;
  flora?: Flora;
  supportedBy?: string;
}

const states: BlockState[] = [
  {
    key: 'air', name: 'air', props: {}, label: 'Air', shape: 'cube', roles: [], since: 0,
    tiles: { top: '', side: '', bottom: '' },
  },
];

function cube(name: string, label: string, roles: readonly Role[], options: CubeOptions = {}): void {
  const t = options.tiles ?? name;
  states.push({
    key: name, name, label, roles, shape: 'cube',
    props: options.props ?? {},
    tiles: typeof t === 'string' ? { top: t, side: t, bottom: t } : t,
    since: options.since ?? SINCE.base,
    flora: options.flora,
    supportedBy: options.supportedBy,
  });
}

function cross(key: string, name: string, label: string, props: Record<string, string> = {}): void {
  states.push({
    key, name, label, props, shape: 'cross', roles: [], since: SINCE.base,
    tiles: { top: key, side: key, bottom: key },
  });
}

// --- Surfaces and soils -------------------------------------------------------------------------
cube('grass_block', "Bloc d'herbe", ['surface'], {
  tiles: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'meadow',
});
cube('moss_block', 'Bloc de mousse', ['surface', 'soil', 'rock'], { flora: 'meadow' });
cube('pale_moss_block', 'Bloc de mousse pâle', ['surface', 'soil'], { since: SINCE.v1_21_4, flora: 'meadow' });
cube('podzol', 'Podzol', ['surface'], {
  tiles: { top: 'podzol_top', side: 'podzol_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'meadow',
});
cube('mycelium', 'Mycélium', ['surface'], {
  tiles: { top: 'mycelium_top', side: 'mycelium_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'mycelium',
});
cube('coarse_dirt', 'Terre stérile', ['surface', 'soil'], { flora: 'meadow' });
cube('dirt', 'Terre', ['surface', 'soil'], { flora: 'meadow' });
cube('rooted_dirt', 'Terre racineuse', ['surface', 'soil'], { flora: 'meadow' });
cube('mud', 'Boue', ['surface', 'soil'], { since: SINCE.v1_19, flora: 'meadow' });
cube('packed_mud', 'Terre crue', ['soil', 'rock'], { since: SINCE.v1_19 });
cube('snow_block', 'Bloc de neige', ['surface', 'soil']);
cube('sand', 'Sable', ['surface', 'soil'], { flora: 'desert', supportedBy: 'sandstone' });
cube('red_sand', 'Sable rouge', ['surface', 'soil'], { flora: 'desert', supportedBy: 'red_sandstone' });
cube('gravel', 'Gravier', ['surface', 'soil'], { supportedBy: 'stone' });
cube('clay', 'Argile', ['surface', 'soil']);
cube('crimson_nylium', 'Nylium carmin', ['surface'], {
  tiles: { top: 'crimson_nylium_top', side: 'crimson_nylium_side', bottom: 'netherrack' }, flora: 'crimson',
});
cube('warped_nylium', 'Nylium biscornu', ['surface'], {
  tiles: { top: 'warped_nylium_top', side: 'warped_nylium_side', bottom: 'netherrack' }, flora: 'warped',
});

// --- Rocks --------------------------------------------------------------------------------------
cube('stone', 'Roche', ['surface', 'soil', 'rock']);
cube('cobblestone', 'Pierres', ['rock']);
cube('mossy_cobblestone', 'Pierres moussues', ['rock']);
cube('andesite', 'Andésite', ['surface', 'soil', 'rock']);
cube('diorite', 'Diorite', ['rock']);
cube('granite', 'Granite', ['rock']);
cube('tuff', 'Tuf', ['soil', 'rock']);
cube('calcite', 'Calcite', ['surface', 'soil', 'rock']);
cube('dripstone_block', 'Bloc de spéléothème', ['soil', 'rock']);
cube('deepslate', 'Ardoise des abîmes', ['rock'], {
  tiles: { top: 'deepslate_top', side: 'deepslate', bottom: 'deepslate_top' }, props: { axis: 'y' },
});
cube('cobbled_deepslate', 'Pierres des abîmes', ['rock']);
cube('blackstone', 'Roche noire', ['surface', 'soil', 'rock']);
cube('basalt', 'Basalte', ['rock'], {
  tiles: { top: 'basalt_top', side: 'basalt', bottom: 'basalt_top' }, props: { axis: 'y' },
});
cube('smooth_basalt', 'Basalte lisse', ['rock']);
cube('netherrack', 'Netherrack', ['surface', 'soil', 'rock']);
cube('soul_soil', 'Terre des âmes', ['surface', 'soil', 'rock']);
cube('end_stone', "Pierre de l'End", ['surface', 'soil', 'rock']);
cube('obsidian', 'Obsidienne', ['rock']);
cube('magma_block', 'Bloc de magma', ['rock', 'ore']);
cube('sandstone', 'Grès', ['soil', 'rock'], {
  tiles: { top: 'sandstone_top', side: 'sandstone', bottom: 'sandstone_top' },
});
cube('red_sandstone', 'Grès rouge', ['soil', 'rock'], {
  tiles: { top: 'red_sandstone_top', side: 'red_sandstone', bottom: 'red_sandstone_top' },
});
cube('terracotta', 'Terre cuite', ['surface', 'soil', 'rock'], { flora: 'desert' });
cube('white_terracotta', 'Terre cuite blanche', ['soil', 'rock']);
cube('orange_terracotta', 'Terre cuite orange', ['surface', 'soil', 'rock'], { flora: 'desert' });
cube('yellow_terracotta', 'Terre cuite jaune', ['soil', 'rock']);
cube('red_terracotta', 'Terre cuite rouge', ['soil', 'rock']);
cube('brown_terracotta', 'Terre cuite marron', ['soil', 'rock']);
cube('packed_ice', 'Glace compactée', ['soil', 'rock']);
cube('blue_ice', 'Glace bleue', ['rock']);
cube('prismarine', 'Prismarine', ['rock']);
cube('amethyst_block', "Bloc d'améthyste", ['rock', 'ore']);

// --- Ores and lights ----------------------------------------------------------------------------
cube('coal_ore', 'Minerai de charbon', ['ore']);
cube('iron_ore', 'Minerai de fer', ['ore']);
cube('copper_ore', 'Minerai de cuivre', ['ore']);
cube('gold_ore', "Minerai d'or", ['ore']);
cube('redstone_ore', 'Minerai de redstone', ['ore'], { props: { lit: 'false' } });
cube('lapis_ore', 'Minerai de lapis-lazuli', ['ore']);
cube('emerald_ore', "Minerai d'émeraude", ['ore']);
cube('diamond_ore', 'Minerai de diamant', ['ore']);
cube('glowstone', 'Pierre lumineuse', ['ore']);
cube('shroomlight', 'Champilampe', ['ore']);

// --- Trees --------------------------------------------------------------------------------------
function log(name: string, label: string, since: number = SINCE.base): void {
  cube(name, label, [], {
    tiles: { top: `${name}_top`, side: name, bottom: `${name}_top` }, props: { axis: 'y' }, since,
  });
}
function leaves(name: string, label: string, since: number = SINCE.base): void {
  // persistent=true keeps the foliage from decaying once the schematic is placed.
  cube(name, label, [], { props: { distance: '1', persistent: 'true', waterlogged: 'false' }, since });
}
log('oak_log', 'Bûche de chêne');
log('birch_log', 'Bûche de bouleau');
log('spruce_log', 'Bûche de sapin');
log('dark_oak_log', 'Bûche de chêne noir');
log('acacia_log', "Bûche d'acacia");
log('cherry_log', 'Bûche de cerisier', SINCE.v1_20);
log('crimson_stem', 'Tige carmin');
log('warped_stem', 'Tige biscornue');
leaves('oak_leaves', 'Feuilles de chêne');
leaves('birch_leaves', 'Feuilles de bouleau');
leaves('spruce_leaves', 'Feuilles de sapin');
leaves('dark_oak_leaves', 'Feuilles de chêne noir');
leaves('acacia_leaves', "Feuilles d'acacia");
leaves('cherry_leaves', 'Feuilles de cerisier', SINCE.v1_20);
leaves('azalea_leaves', "Feuilles d'azalée");
leaves('flowering_azalea_leaves', "Feuilles d'azalée fleurie");
cube('nether_wart_block', 'Bloc de verrues du Nether', []);
cube('warped_wart_block', 'Bloc de verrues biscornues', []);

// --- Plants -------------------------------------------------------------------------------------
cross('short_grass', 'short_grass', 'Herbes courtes');
cross('fern', 'fern', 'Fougère');
cross('tall_grass_lower', 'tall_grass', 'Hautes herbes', { half: 'lower' });
cross('tall_grass_upper', 'tall_grass', 'Hautes herbes', { half: 'upper' });
cross('dead_bush', 'dead_bush', 'Buisson mort');
cross('dandelion', 'dandelion', 'Pissenlit');
cross('poppy', 'poppy', 'Coquelicot');
cross('cornflower', 'cornflower', 'Bleuet');
cross('oxeye_daisy', 'oxeye_daisy', 'Marguerite');
cross('azure_bluet', 'azure_bluet', 'Houstonie bleue');
cross('allium', 'allium', 'Allium');
cross('red_mushroom', 'red_mushroom', 'Champignon rouge');
cross('brown_mushroom', 'brown_mushroom', 'Champignon brun');
cross('crimson_roots', 'crimson_roots', 'Racines carmin');
cross('crimson_fungus', 'crimson_fungus', 'Champignon carmin');
cross('warped_roots', 'warped_roots', 'Racines biscornues');
cross('warped_fungus', 'warped_fungus', 'Champignon biscornu');

for (const facing of ['north', 'south', 'east', 'west'] as const) {
  const props: Record<string, string> = { east: 'false', north: 'false', south: 'false', up: 'false', west: 'false' };
  props[facing] = 'true';
  states.push({
    key: `vine_${facing}`, name: 'vine', label: 'Lianes', props, shape: 'vine', roles: [], since: SINCE.base,
    tiles: { top: 'vine', side: 'vine', bottom: 'vine' }, facing,
  });
}
for (const thickness of ['base', 'middle', 'frustum', 'tip'] as const) {
  cross(`dripstone_${thickness}`, 'pointed_dripstone', 'Spéléothème pointu', {
    thickness, vertical_direction: 'down', waterlogged: 'false',
  });
}

export const STATES: readonly BlockState[] = states;
export const AIR = 0;

const indexByKey = new Map(states.map((s, i) => [s.key, i]));

export function blockId(key: string): number {
  const id = indexByKey.get(key);
  if (id === undefined) throw new Error(`Bloc inconnu : ${key}`);
  return id;
}

export function blockState(key: string): BlockState {
  return STATES[blockId(key)]!;
}

/** 1 for full cubes, which hide the faces next to them and can carry plants and spikes. */
export const IS_CUBE = Uint8Array.from(states, (s, i) => (i !== AIR && s.shape === 'cube' ? 1 : 0));

export function blocksForRole(role: Role): BlockState[] {
  return states.filter((s) => s.roles.includes(role));
}
