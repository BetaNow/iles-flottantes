import { AIR, STATES } from './core/blocks';
import { exportIsland, type ExportFormat, type ExportOptions } from './core/export';
import { generate, type Island } from './core/generate';
import type { Params } from './core/params';
import { readLitematic, type Build } from './core/schematic';
import { buildSite, guessBuried } from './core/site';
import { meshBuild, type BuildMesh } from './render/buildmesh';
import { buildMesh, type IslandMesh, type MeshData } from './render/mesh';
import type { Bounds } from './render/scene';
import { Shapes } from './render/shapes';

/** How the island holds the loaded build. */
export interface BuildSettings {
  buried: number;
  margin: number;
  /** Write the build into the exported file, next to the island. */
  include: boolean;
}

export type Request =
  | { type: 'generate'; params: Params; build: BuildSettings | null }
  | { type: 'load'; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'export'; format: ExportFormat; options: ExportOptions };

export interface InventoryLine {
  label: string;
  tile: string;
  count: number;
}

export interface GeneratedIsland {
  mesh: IslandMesh;
  bounds: Bounds;
  blocks: number;
  inventory: InventoryLine[];
  buildAt: { x: number; y: number; z: number } | null;
}

export interface LoadedBuild {
  name: string;
  size: [number, number, number];
  blocks: number;
  dataVersion: number;
  /** Suggested number of layers below ground. */
  buried: number;
  /** Radius of a disc as large as the build's base. */
  baseRadius: number;
  /** Blocks without a known shape. */
  unknown: string[];
  mesh: BuildMesh;
}

export type Response =
  | { type: 'island'; island: GeneratedIsland }
  | { type: 'build'; build: LoadedBuild }
  | { type: 'file'; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'error'; message: string };

/** The voxels stay here: exporting always matches the last island sent to the screen. */
let island: Island | null = null;
let exported: Build | null = null;

let shapes: Shapes | null = null;
let build: Build | null = null;
let buildItems: InventoryEntry[] = [];

const handlers: { [K in Request['type']]: (request: Extract<Request, { type: K }>) => Promise<[Response, Transferable[]]> } = {
  async generate({ params, build: settings }) {
    island = exported = null;
    const site = build && settings ? buildSite(build, settings.buried, settings.margin) : undefined;
    const made = generate(params, site);
    const { grid, blocks, buildAt } = made;
    const mesh = buildMesh(grid);
    let min = [grid.minX, grid.minY, grid.minZ] as Bounds['min'], size = [grid.sizeX, grid.sizeY, grid.sizeZ] as Bounds['size'];
    if (build && buildAt) ({ min, size } = enclose({ min, size }, { min: [buildAt.x, buildAt.y, buildAt.z], size: [build.sizeX, build.sizeY, build.sizeZ] }));
    island = made;
    exported = build && settings?.include ? build : null;
    return [{
      type: 'island',
      island: {
        mesh, bounds: { min, size }, buildAt, blocks: blocks + (exported?.blocks ?? 0),
        inventory: inventory([...islandItems(made), ...(exported ? buildItems : [])]),
      },
    }, [mesh.cubes, mesh.plants].flatMap(buffers)];
  },

  async load({ bytes }) {
    const read = await readLitematic(bytes);
    shapes ??= await Shapes.load();
    const { mesh, looks } = meshBuild(read, shapes);
    const buried = guessBuried(read);
    const base = buildSite(read, buried, 0).base.reduce((a, b) => a + b, 0);
    const counts = new Uint32Array(read.palette.length);
    for (const cell of read.cells) counts[cell]!++;
    buildItems = read.palette.flatMap((state, i): InventoryEntry[] => {
      if (i === 0 || state.props.half === 'upper' || state.props.part === 'head') return [];
      const tile = looks[i]!.quads.find((q) => q.texture.startsWith('block/'))?.texture ?? 'block/oak_planks';
      return [{ item: itemOf(state.id), tile, count: counts[i]! * (state.props.type === 'double' ? 2 : 1) }];
    });
    build = read;
    return [{
      type: 'build',
      build: {
        name: read.name, size: [read.sizeX, read.sizeY, read.sizeZ], blocks: read.blocks, dataVersion: read.dataVersion,
        buried, baseRadius: Math.sqrt(base / Math.PI), mesh,
        unknown: [...new Set(read.palette.filter((_, i) => !looks[i]!.known).map((s) => s.id))],
      },
    }, [mesh.solid, mesh.glass].flatMap(buffers)];
  },

  async export({ format, options }) {
    if (!island) throw new Error('There is no island to export yet.');
    const bytes = await exportIsland(island, format, options, exported);
    return [{ type: 'file', bytes }, [bytes.buffer]];
  },
};

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const [reply, transfer] = await (handlers[data.type] as (request: Request) => Promise<[Response, Transferable[]]>)(data);
    self.postMessage(reply, { transfer });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) } satisfies Response);
  }
};

const buffers = (m: MeshData) => [m.position.buffer, m.normal.buffer, m.tile.buffer, m.index.buffer];

function enclose(a: Bounds, b: Bounds): Bounds {
  const min = a.min.map((v, i) => Math.min(v, b.min[i]!)) as Bounds['min'];
  return { min, size: a.min.map((v, i) => Math.max(v + a.size[i]!, b.min[i]! + b.size[i]!) - min[i]!) as Bounds['size'] };
}

interface InventoryEntry {
  /** Item identifier without namespace. */
  item: string;
  tile: string;
  count: number;
}

/** Items to gather: one line per block, with two-block plants, doors and beds counted once. */
function inventory(entries: InventoryEntry[]): InventoryLine[] {
  const lines = new Map<string, InventoryLine>();
  for (const { item, tile, count } of entries) {
    const line = lines.get(item);
    if (line) line.count += count;
    else lines.set(item, { label: labels.get(item) ?? item.split('_').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' '), tile, count });
  }
  return [...lines.values()].sort((a, b) => b.count - a.count);
}

const labels = new Map(STATES.map((s) => [s.name, s.label]));

const islandItems = (made: Island): InventoryEntry[] => STATES.flatMap((s, id) =>
  (id === AIR || made.counts[id] === 0 || s.key === 'tall_grass_upper' ? [] : [{ item: s.name, tile: s.tiles.side, count: made.counts[id]! }]));

/** Wall torches and signs are placed from the same item as standing ones. */
const itemOf = (id: string) => id.replace(/^minecraft:/, '').replace(/(^|_)wall_(?=(torch|sign|hanging_sign|banner|head|skull|fan)$)/, '$1');
