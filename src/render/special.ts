/** Shapes for the blocks the game draws in code (chests, signs, beds…), which have no published model. */

type Point = readonly [number, number, number];

export interface ModelFace {
  texture: string;
  uv?: readonly [number, number, number, number];
  cullface?: string;
  rotation?: number;
  tintindex?: number;
}

export interface ModelElement {
  from: Point;
  to: Point;
  rotation?: { origin: Point; axis: 'x' | 'y' | 'z'; angle: number; rescale?: boolean };
  faces: Record<string, ModelFace>;
}

/** Elements for a block facing north, and the clockwise turn, in degrees, that points it the right way. */
export interface SpecialModel {
  elements: ModelElement[];
  turn: number;
}

const SIDES = ['north', 'south', 'east', 'west', 'up', 'down'] as const;
type Faces = Partial<Record<(typeof SIDES)[number], ModelFace>>;

/** A box with one texture, projected from its position, and optional exceptions. */
function box(from: Point, to: Point, texture: string, faces: Faces = {}): ModelElement {
  return { from, to, faces: Object.fromEntries(SIDES.map((side) => [side, faces[side] ?? { texture }])) };
}

const TURNS: Record<string, number> = { north: 0, east: 90, south: 180, west: 270 };
const INVISIBLE = new Set(['air', 'cave_air', 'void_air', 'structure_void', 'barrier', 'light', 'moving_piston', 'bubble_column']);

export function specialModel(name: string, props: Record<string, string>): SpecialModel | null {
  if (INVISIBLE.has(name)) return { elements: [], turn: 0 };
  const facing = TURNS[props.facing ?? 'north'] ?? 0;
  // Standing signs, banners and heads turn in sixteenths, starting from the south.
  const turned = Number(props.rotation ?? 8) * 22.5 + 180;

  if (/chest$/.test(name)) return { elements: chest(name, props.type ?? 'single'), turn: facing };
  if (name.endsWith('_bed')) return { elements: bed(`entity/bed/${name.slice(0, -4)}`, props.part === 'head'), turn: facing };
  if (name === 'decorated_pot') return { elements: pot(), turn: facing };

  if (name.endsWith('_wall_hanging_sign')) {
    const wood = name.slice(0, -18);
    return { elements: [...hangingBoard(wood), box([0, 14, 6], [16, 16, 10], strippedLog(wood))], turn: facing };
  }
  if (name.endsWith('_hanging_sign')) return { elements: hangingBoard(name.slice(0, -13)), turn: turned };
  if (name.endsWith('_wall_sign')) return { elements: [box([0, 4.3, 14.3], [16, 12.3, 15.7], planks(name.slice(0, -10)))], turn: facing };
  if (name.endsWith('_sign')) {
    const wood = planks(name.slice(0, -5));
    return { elements: [box([0, 9.3, 7.3], [16, 17.3, 8.7], wood), box([7.3, 0, 7.3], [8.7, 9.3, 8.7], wood)], turn: turned };
  }

  if (name.endsWith('_wall_banner')) {
    const cloth = `block/${name.slice(0, -12)}_wool`;
    return { elements: [banner([1.3, -13.3, 14.6], [14.7, 13.3, 15.3], cloth), box([0.7, 12.6, 14.2], [15.3, 14, 15.6], 'block/oak_planks')], turn: facing };
  }
  if (name.endsWith('_banner')) {
    const cloth = `block/${name.slice(0, -7)}_wool`;
    return {
      elements: [
        banner([1.3, 2, 6.3], [14.7, 28.6, 7], cloth), box([7.3, 0, 7.3], [8.7, 28, 8.7], 'block/oak_planks'),
        box([0.7, 28, 6.6], [15.3, 29.4, 8.7], 'block/oak_planks'),
      ],
      turn: turned,
    };
  }

  if (name.endsWith('shulker_box')) return { elements: [box([0, 0, 0], [16, 16, 16], `block/${name}`)], turn: 0 };
  const skull = /^(.*?)_(wall_)?(?:head|skull)$/.exec(name);
  if (skull) {
    const texture = HEADS[skull[1]!] ?? 'block/brown_terracotta';
    return skull[2] ? { elements: [box([4, 4, 8], [12, 12, 16], texture)], turn: facing } : { elements: [box([4, 0, 4], [12, 8, 12], texture)], turn: turned };
  }
  if (name.endsWith('copper_golem_statue')) return { elements: [box([4, 0, 4], [12, 14, 12], 'block/copper_block')], turn: facing };
  if (name === 'conduit') return { elements: [box([5, 5, 5], [11, 11, 11], 'block/conduit')], turn: 0 };
  if (name === 'end_portal') return { elements: [box([0, 6, 0], [16, 12, 16], 'block/black_concrete')], turn: 0 };
  if (name === 'end_gateway') return { elements: [box([0, 0, 0], [16, 16, 16], 'block/black_concrete')], turn: 0 };
  return null;
}

const HEADS: Record<string, string> = {
  skeleton: 'block/bone_block_side', wither_skeleton: 'block/coal_block', zombie: 'block/moss_block',
  creeper: 'block/lime_concrete_powder', piglin: 'block/pink_terracotta', dragon: 'block/obsidian',
};

const planks = (wood: string) => `block/${wood}_planks`;
const strippedLog = (wood: string) =>
  (wood === 'bamboo' ? 'block/stripped_bamboo_block' : `block/stripped_${wood}_${/crimson|warped/.test(wood) ? 'stem' : 'log'}`);

function hangingBoard(wood: string): ModelElement[] {
  const chain = 'block/gray_concrete';
  return [
    box([1, 0, 7], [15, 10, 9], strippedLog(wood)),
    box([3, 10, 7.7], [3.6, 16, 8.3], chain), box([12.4, 10, 7.7], [13, 16, 8.3], chain),
  ];
}

/** The cloth is longer than a texture, so it is stretched over it. */
function banner(from: Point, to: Point, texture: string): ModelElement {
  const face: ModelFace = { texture, uv: [1, 0, 15, 16] }, edge: ModelFace = { texture, uv: [0, 0, 1, 16] };
  return box(from, to, texture, { north: face, south: face, east: edge, west: edge });
}

/** Chest images are stored turned by 180°, which the reversed coordinates undo. */
function chest(name: string, type: string): ModelElement[] {
  const look = name === 'ender_chest' ? 'ender' : name === 'trapped_chest' ? 'trapped' : copperLook(name) ?? 'normal';
  const half = name === 'ender_chest' ? 'single' : type;
  const image = `entity/chest/${look}${half === 'single' ? '' : `_${half}`}`;
  const w = half === 'single' ? 14 : 15;
  // Facing north, a left half leans towards its twin in the east, a right half towards the west.
  const x0 = half === 'right' ? 0 : 1, x1 = x0 + w;
  const front = 28 + w, outer = half === 'left' ? 14 + w : 0;
  const strip = (x: number, y: number, width: number, height: number): ModelFace => ({ texture: `${image}@${x},${y},${width},${height}`, uv: [width, height, 0, 0] });
  const around = (y: number, height: number): Faces => ({
    north: strip(front, y, w, height), south: strip(14, y, w, height), east: strip(outer, y, 14, height), west: strip(outer, y, 14, height),
  });
  const lid: ModelFace = { texture: `${image}@${14 + w},0,${w},14`, uv: [0, 0, w, 14] };
  const under: ModelFace = { texture: `${image}@14,19,${w},14`, uv: [0, 0, w, 14] };
  const latch: ModelFace = { texture: `${image}@1,1,${half === 'single' ? 2 : 1},4`, uv: [0, 0, half === 'single' ? 2 : 1, 4] };
  const [l0, l1] = half === 'single' ? [7, 9] : half === 'left' ? [15, 16] : [0, 1];
  return [
    box([x0, 0, 1], [x1, 9, 15], '', { ...around(33, 9), up: under, down: under }),
    box([x0, 9, 1], [x1, 14, 15], '', { ...around(14, 5), up: lid, down: under }),
    box([l0!, 7, 0], [l1!, 11, 1], '', Object.fromEntries(SIDES.map((side) => [side, latch]))),
  ];
}

function copperLook(name: string): string | null {
  const copper = /^(?:waxed_)?(?:(exposed|weathered|oxidized)_)?copper_chest$/.exec(name);
  return copper && (copper[1] ? `copper_${copper[1]}` : 'copper');
}

function bed(image: string, head: boolean): ModelElement[] {
  const y = head ? 6 : 28;
  const side = (x: number, rotation: number): ModelFace => ({ texture: `${image}@${x},${y},6,16`, uv: [0, 0, 6, 16], rotation });
  const end: ModelFace = { texture: head ? `${image}@6,0,16,6` : `${image}@22,22,16,6`, uv: [16, 6, 0, 0] };
  const mattress = box([0, 3, 0], [16, 9, 16], '', {
    up: { texture: `${image}@6,${y},16,16`, uv: [0, 0, 16, 16] }, down: { texture: `${image}@28,${y},16,16`, uv: [0, 0, 16, 16] },
    west: side(0, 270), east: side(22, 90), north: end, south: end,
  });
  // The two halves touch: no face between them.
  delete mattress.faces[head ? 'south' : 'north'];
  const z = head ? 0 : 13;
  return [mattress, ...[0, 13].map((x) => box([x, 0, z], [x + 3, 3, z + 3], 'block/oak_planks'))];
}

function pot(): ModelElement[] {
  const base = 'entity/decorated_pot/decorated_pot_base';
  const side: ModelFace = { texture: 'entity/decorated_pot/decorated_pot_side', uv: [1, 0, 15, 16] };
  const cap: ModelFace = { texture: `${base}@0,13,14,14`, uv: [0, 0, 14, 14] };
  const rim: ModelFace = { texture: `${base}@0,8,8,3`, uv: [0, 0, 8, 3] };
  const mouth: ModelFace = { texture: `${base}@8,0,8,8`, uv: [0, 0, 8, 8] };
  return [
    box([1, 0, 1], [15, 16, 15], '', { north: side, south: side, east: side, west: side, up: cap, down: cap }),
    box([5, 16, 5], [11, 17, 11], 'block/terracotta'),
    box([4, 17, 4], [12, 20, 12], '', { north: rim, south: rim, east: rim, west: rim, up: mouth, down: mouth }),
  ];
}
