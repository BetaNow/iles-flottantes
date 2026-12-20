import { AIR, STATES } from './core/blocks';
import { exportIsland, type ExportFormat, type ExportOptions } from './core/export';
import { generate, type Island } from './core/generate';
import type { Params } from './core/params';
import { buildMesh, type IslandMesh } from './render/mesh';
import type { Bounds } from './render/scene';

export type Request =
  | { type: 'generate'; params: Params }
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
}

export type Response =
  | { type: 'island'; island: GeneratedIsland }
  | { type: 'file'; bytes: Uint8Array<ArrayBuffer> }
  | { type: 'error'; message: string };

/** The voxels stay here: exporting always matches the last island sent to the screen. */
let current: Island | null = null;

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const reply = (message: Response, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
  try {
    if (data.type === 'generate') {
      current = null;
      current = generate(data.params);
      const { grid, blocks } = current;
      const mesh = buildMesh(grid);
      const bounds: Bounds = { min: [grid.minX, grid.minY, grid.minZ], size: [grid.sizeX, grid.sizeY, grid.sizeZ] };
      const buffers = [mesh.cubes, mesh.plants].flatMap((m) => [m.position.buffer, m.normal.buffer, m.tile.buffer, m.index.buffer]);
      reply({ type: 'island', island: { mesh, bounds, blocks, inventory: inventory(current) } }, buffers);
    } else {
      if (!current) throw new Error("Aucune île à exporter pour l'instant.");
      const bytes = await exportIsland(current, data.format, data.options);
      reply({ type: 'file', bytes }, [bytes.buffer]);
    }
  } catch (error) {
    reply({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

/** Items to gather, grouping the states of one block and counting two-block plants once. */
function inventory(island: Island): InventoryLine[] {
  const lines = new Map<string, InventoryLine>();
  STATES.forEach((s, id) => {
    const count = island.counts[id]!;
    if (id === AIR || count === 0 || s.key === 'tall_grass_upper') return;
    const line = lines.get(s.name);
    if (line) line.count += count;
    else lines.set(s.name, { label: s.label, tile: s.tiles.side, count });
  });
  return [...lines.values()].sort((a, b) => b.count - a.count);
}
