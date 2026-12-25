import { IS_CUBE } from '../src/core/blocks';
import type { Island } from '../src/core/generate';
import { layer } from '../src/core/layers';
import { DEFAULT_PARAMS, type Params } from '../src/core/params';

/** A layer with one block, or a top-to-bottom gradient of several. */
export const blocks = (...keys: string[]) => layer('gradient', 45, ...keys);

export const params = (changes: Partial<Params> = {}): Params => ({ ...DEFAULT_PARAMS, ...changes });

/** Number of separate face-connected groups of full blocks. */
export function solidGroups({ grid }: Island): number {
  const { data, sizeX, sizeY, sizeZ, layer } = grid;
  const seen = new Uint8Array(data.length);
  let groups = 0;
  for (let start = 0; start < data.length; start++) {
    if (seen[start] || !IS_CUBE[data[start]!]) continue;
    groups++;
    seen[start] = 1;
    const stack = [start];
    while (stack.length) {
      const c = stack.pop()!;
      const y = Math.floor(c / layer), z = Math.floor((c % layer) / sizeX), x = (c % layer) % sizeX;
      const visit = (ok: boolean, n: number) => {
        if (ok && !seen[n] && IS_CUBE[data[n]!]) { seen[n] = 1; stack.push(n); }
      };
      visit(x > 0, c - 1); visit(x < sizeX - 1, c + 1);
      visit(z > 0, c - sizeX); visit(z < sizeZ - 1, c + sizeX);
      visit(y > 0, c - layer); visit(y < sizeY - 1, c + layer);
    }
  }
  return groups;
}

/** Independent NBT reader, so that the writer is not checked against itself. */
export function readNbt(bytes: Uint8Array): { name: string; value: any } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const text = () => {
    const n = view.getUint16(at);
    at += 2;
    const s = new TextDecoder().decode(bytes.subarray(at, at + n));
    at += n;
    return s;
  };
  const array = <T>(width: number, get: (o: number) => T): T[] => {
    const n = view.getInt32(at);
    at += 4;
    return Array.from({ length: n }, () => { const v = get(at); at += width; return v; });
  };
  const payload = (type: number): any => {
    switch (type) {
      case 1: at += 1; return view.getInt8(at - 1);
      case 2: at += 2; return view.getInt16(at - 2);
      case 3: at += 4; return view.getInt32(at - 4);
      case 4: at += 8; return view.getBigInt64(at - 8);
      case 7: return array(1, (o) => view.getUint8(o));
      case 8: return text();
      case 9: {
        const inner = view.getUint8(at);
        const n = view.getInt32(at + 1);
        at += 5;
        return Array.from({ length: n }, () => payload(inner));
      }
      case 10: {
        const out: Record<string, any> = {};
        for (;;) {
          const t = view.getUint8(at++);
          if (t === 0) return out;
          const key = text();
          out[key] = payload(t);
        }
      }
      case 11: return array(4, (o) => view.getInt32(o));
      case 12: return array(8, (o) => view.getBigUint64(o));
      default: throw new Error(`Unexpected tag ${type} at ${at}`);
    }
  };
  if (view.getUint8(at++) !== 10) throw new Error('Root is not a compound');
  const name = text();
  const value = payload(10);
  if (at !== bytes.length) throw new Error(`${bytes.length - at} trailing bytes`);
  return { name, value };
}
