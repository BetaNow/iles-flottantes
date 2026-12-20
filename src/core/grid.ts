/**
 * Dense voxel box. Cells are stored y, then z, then x: the order used by both the
 * .litematic and .schem formats, so exporters can walk `data` linearly.
 */
export class Grid {
  readonly data: Uint8Array;
  readonly layer: number;

  constructor(
    readonly minX: number, readonly minY: number, readonly minZ: number,
    readonly sizeX: number, readonly sizeY: number, readonly sizeZ: number,
  ) {
    this.layer = sizeX * sizeZ;
    this.data = new Uint8Array(this.layer * sizeY);
  }

  index(x: number, y: number, z: number): number {
    const ix = x - this.minX, iy = y - this.minY, iz = z - this.minZ;
    if (ix < 0 || iy < 0 || iz < 0 || ix >= this.sizeX || iy >= this.sizeY || iz >= this.sizeZ) return -1;
    return iy * this.layer + iz * this.sizeX + ix;
  }

  get(x: number, y: number, z: number): number {
    const i = this.index(x, y, z);
    return i < 0 ? 0 : this.data[i]!;
  }

  set(x: number, y: number, z: number, id: number): void {
    const i = this.index(x, y, z);
    if (i >= 0) this.data[i] = id;
  }
}
