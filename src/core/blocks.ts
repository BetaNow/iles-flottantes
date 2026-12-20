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
cube('grass_block', 'Grass Block', ['surface'], {
  tiles: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'meadow',
});
cube('moss_block', 'Moss Block', ['surface', 'soil', 'rock'], { flora: 'meadow' });
cube('pale_moss_block', 'Pale Moss Block', ['surface', 'soil'], { since: SINCE.v1_21_4, flora: 'meadow' });
cube('podzol', 'Podzol', ['surface'], {
  tiles: { top: 'podzol_top', side: 'podzol_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'meadow',
});
cube('mycelium', 'Mycelium', ['surface'], {
  tiles: { top: 'mycelium_top', side: 'mycelium_side', bottom: 'dirt' }, props: { snowy: 'false' }, flora: 'mycelium',
});
cube('coarse_dirt', 'Coarse Dirt', ['surface', 'soil'], { flora: 'meadow' });
cube('dirt', 'Dirt', ['surface', 'soil'], { flora: 'meadow' });
cube('rooted_dirt', 'Rooted Dirt', ['surface', 'soil'], { flora: 'meadow' });
cube('mud', 'Mud', ['surface', 'soil'], { since: SINCE.v1_19, flora: 'meadow' });
cube('packed_mud', 'Packed Mud', ['soil', 'rock'], { since: SINCE.v1_19 });
cube('snow_block', 'Snow Block', ['surface', 'soil']);
cube('sand', 'Sand', ['surface', 'soil'], { flora: 'desert', supportedBy: 'sandstone' });
cube('red_sand', 'Red Sand', ['surface', 'soil'], { flora: 'desert', supportedBy: 'red_sandstone' });
cube('gravel', 'Gravel', ['surface', 'soil'], { supportedBy: 'stone' });
cube('clay', 'Clay', ['surface', 'soil']);
cube('crimson_nylium', 'Crimson Nylium', ['surface'], {
  tiles: { top: 'crimson_nylium_top', side: 'crimson_nylium_side', bottom: 'netherrack' }, flora: 'crimson',
});
cube('warped_nylium', 'Warped Nylium', ['surface'], {
  tiles: { top: 'warped_nylium_top', side: 'warped_nylium_side', bottom: 'netherrack' }, flora: 'warped',
});

// --- Rocks --------------------------------------------------------------------------------------
cube('stone', 'Stone', ['surface', 'soil', 'rock']);
cube('cobblestone', 'Cobblestone', ['rock']);
cube('mossy_cobblestone', 'Mossy Cobblestone', ['rock']);
cube('andesite', 'Andesite', ['surface', 'soil', 'rock']);
cube('diorite', 'Diorite', ['rock']);
cube('granite', 'Granite', ['rock']);
cube('tuff', 'Tuff', ['soil', 'rock']);
cube('calcite', 'Calcite', ['surface', 'soil', 'rock']);
cube('dripstone_block', 'Dripstone Block', ['soil', 'rock']);
cube('deepslate', 'Deepslate', ['rock'], {
  tiles: { top: 'deepslate_top', side: 'deepslate', bottom: 'deepslate_top' }, props: { axis: 'y' },
});
cube('cobbled_deepslate', 'Cobbled Deepslate', ['rock']);
cube('blackstone', 'Blackstone', ['surface', 'soil', 'rock']);
cube('basalt', 'Basalt', ['rock'], {
  tiles: { top: 'basalt_top', side: 'basalt', bottom: 'basalt_top' }, props: { axis: 'y' },
});
cube('smooth_basalt', 'Smooth Basalt', ['rock']);
cube('netherrack', 'Netherrack', ['surface', 'soil', 'rock']);
cube('soul_soil', 'Soul Soil', ['surface', 'soil', 'rock']);
cube('end_stone', 'End Stone', ['surface', 'soil', 'rock']);
cube('obsidian', 'Obsidian', ['rock']);
cube('magma_block', 'Magma Block', ['rock', 'ore']);
cube('sandstone', 'Sandstone', ['soil', 'rock'], {
  tiles: { top: 'sandstone_top', side: 'sandstone', bottom: 'sandstone_bottom' },
});
cube('red_sandstone', 'Red Sandstone', ['soil', 'rock'], {
  tiles: { top: 'red_sandstone_top', side: 'red_sandstone', bottom: 'red_sandstone_bottom' },
});
cube('terracotta', 'Terracotta', ['surface', 'soil', 'rock'], { flora: 'desert' });
cube('white_terracotta', 'White Terracotta', ['soil', 'rock']);
cube('orange_terracotta', 'Orange Terracotta', ['surface', 'soil', 'rock'], { flora: 'desert' });
cube('yellow_terracotta', 'Yellow Terracotta', ['soil', 'rock']);
cube('red_terracotta', 'Red Terracotta', ['soil', 'rock']);
cube('brown_terracotta', 'Brown Terracotta', ['soil', 'rock']);
cube('packed_ice', 'Packed Ice', ['soil', 'rock']);
cube('blue_ice', 'Blue Ice', ['rock']);
cube('prismarine', 'Prismarine', ['rock']);
cube('amethyst_block', 'Block of Amethyst', ['rock', 'ore']);

// --- Ores and lights ----------------------------------------------------------------------------
cube('coal_ore', 'Coal Ore', ['ore']);
cube('iron_ore', 'Iron Ore', ['ore']);
cube('copper_ore', 'Copper Ore', ['ore']);
cube('gold_ore', 'Gold Ore', ['ore']);
cube('redstone_ore', 'Redstone Ore', ['ore'], { props: { lit: 'false' } });
cube('lapis_ore', 'Lapis Lazuli Ore', ['ore']);
cube('emerald_ore', 'Emerald Ore', ['ore']);
cube('diamond_ore', 'Diamond Ore', ['ore']);
cube('glowstone', 'Glowstone', ['ore']);
cube('shroomlight', 'Shroomlight', ['ore']);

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
log('oak_log', 'Oak Log');
log('birch_log', 'Birch Log');
log('spruce_log', 'Spruce Log');
log('dark_oak_log', 'Dark Oak Log');
log('acacia_log', 'Acacia Log');
log('cherry_log', 'Cherry Log', SINCE.v1_20);
log('crimson_stem', 'Crimson Stem');
log('warped_stem', 'Warped Stem');
leaves('oak_leaves', 'Oak Leaves');
leaves('birch_leaves', 'Birch Leaves');
leaves('spruce_leaves', 'Spruce Leaves');
leaves('dark_oak_leaves', 'Dark Oak Leaves');
leaves('acacia_leaves', 'Acacia Leaves');
leaves('cherry_leaves', 'Cherry Leaves', SINCE.v1_20);
leaves('azalea_leaves', 'Azalea Leaves');
leaves('flowering_azalea_leaves', 'Flowering Azalea Leaves');
cube('nether_wart_block', 'Nether Wart Block', []);
cube('warped_wart_block', 'Warped Wart Block', []);

// --- Plants -------------------------------------------------------------------------------------
cross('short_grass', 'short_grass', 'Short Grass');
cross('fern', 'fern', 'Fern');
cross('tall_grass_lower', 'tall_grass', 'Tall Grass', { half: 'lower' });
cross('tall_grass_upper', 'tall_grass', 'Tall Grass', { half: 'upper' });
cross('dead_bush', 'dead_bush', 'Dead Bush');
cross('dandelion', 'dandelion', 'Dandelion');
cross('poppy', 'poppy', 'Poppy');
cross('cornflower', 'cornflower', 'Cornflower');
cross('oxeye_daisy', 'oxeye_daisy', 'Oxeye Daisy');
cross('azure_bluet', 'azure_bluet', 'Azure Bluet');
cross('allium', 'allium', 'Allium');
cross('red_mushroom', 'red_mushroom', 'Red Mushroom');
cross('brown_mushroom', 'brown_mushroom', 'Brown Mushroom');
cross('crimson_roots', 'crimson_roots', 'Crimson Roots');
cross('crimson_fungus', 'crimson_fungus', 'Crimson Fungus');
cross('warped_roots', 'warped_roots', 'Warped Roots');
cross('warped_fungus', 'warped_fungus', 'Warped Fungus');

for (const facing of ['north', 'south', 'east', 'west'] as const) {
  const props: Record<string, string> = { east: 'false', north: 'false', south: 'false', up: 'false', west: 'false' };
  props[facing] = 'true';
  states.push({
    key: `vine_${facing}`, name: 'vine', label: 'Vines', props, shape: 'vine', roles: [], since: SINCE.base,
    tiles: { top: 'vine', side: 'vine', bottom: 'vine' }, facing,
  });
}
for (const thickness of ['base', 'middle', 'frustum', 'tip'] as const) {
  cross(`dripstone_${thickness}`, 'pointed_dripstone', 'Pointed Dripstone', {
    thickness, vertical_direction: 'down', waterlogged: 'false',
  });
}

export const STATES: readonly BlockState[] = states;
export const AIR = 0;

const indexByKey = new Map(states.map((s, i) => [s.key, i]));

export function blockId(key: string): number {
  const id = indexByKey.get(key);
  if (id === undefined) throw new Error(`Unknown block: ${key}`);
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
