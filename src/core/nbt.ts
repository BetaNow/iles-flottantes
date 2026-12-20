/** Minimal writer for Java Edition NBT (big-endian, named binary tags). */

export type Tag =
  | { type: 'byte' | 'short' | 'int'; value: number }
  | { type: 'long'; value: bigint }
  | { type: 'string'; value: string }
  | { type: 'byteArray'; value: Uint8Array }
  | { type: 'intArray'; value: readonly number[] }
  /** Already big-endian 64-bit words. */
  | { type: 'longArray'; value: Uint8Array }
  | { type: 'list'; value: readonly Tag[] }
  | { type: 'compound'; value: Record<string, Tag> };

const TYPE_ID: Record<Tag['type'], number> = {
  byte: 1, short: 2, int: 3, long: 4, byteArray: 7, string: 8, list: 9, compound: 10, intArray: 11, longArray: 12,
};

export const nbt = {
  short: (value: number): Tag => ({ type: 'short', value }),
  int: (value: number): Tag => ({ type: 'int', value }),
  long: (value: bigint): Tag => ({ type: 'long', value }),
  string: (value: string): Tag => ({ type: 'string', value }),
  byteArray: (value: Uint8Array): Tag => ({ type: 'byteArray', value }),
  intArray: (value: readonly number[]): Tag => ({ type: 'intArray', value }),
  longArray: (value: Uint8Array): Tag => ({ type: 'longArray', value }),
  list: (value: readonly Tag[]): Tag => ({ type: 'list', value }),
  compound: (value: Record<string, Tag>): Tag => ({ type: 'compound', value }),
};

class Writer {
  private bytes = new Uint8Array(1 << 16);
  private view = new DataView(this.bytes.buffer);
  private length = 0;

  private reserve(extra: number): number {
    const at = this.length;
    this.length += extra;
    if (this.length > this.bytes.length) {
      const bigger = new Uint8Array(Math.max(this.length, this.bytes.length * 2));
      bigger.set(this.bytes);
      this.bytes = bigger;
      this.view = new DataView(bigger.buffer);
    }
    return at;
  }

  u8(v: number): void { const at = this.reserve(1); this.view.setUint8(at, v & 255); }
  i16(v: number): void { const at = this.reserve(2); this.view.setInt16(at, v); }
  i32(v: number): void { const at = this.reserve(4); this.view.setInt32(at, v); }
  i64(v: bigint): void { const at = this.reserve(8); this.view.setBigInt64(at, v); }
  raw(v: Uint8Array): void { const at = this.reserve(v.length); this.bytes.set(v, at); }

  text(v: string): void {
    const encoded = modifiedUtf8(v);
    if (encoded.length > 65535) throw new Error('Texte trop long pour un fichier NBT.');
    const at = this.reserve(2);
    this.view.setUint16(at, encoded.length);
    this.raw(encoded);
  }

  payload(tag: Tag): void {
    switch (tag.type) {
      case 'byte': this.u8(tag.value); break;
      case 'short': this.i16(tag.value); break;
      case 'int': this.i32(tag.value); break;
      case 'long': this.i64(tag.value); break;
      case 'string': this.text(tag.value); break;
      case 'byteArray': this.i32(tag.value.length); this.raw(tag.value); break;
      case 'intArray': this.i32(tag.value.length); for (const v of tag.value) this.i32(v); break;
      case 'longArray': this.i32(tag.value.length / 8); this.raw(tag.value); break;
      case 'list':
        this.u8(tag.value.length ? TYPE_ID[tag.value[0]!.type] : 0);
        this.i32(tag.value.length);
        for (const item of tag.value) this.payload(item);
        break;
      case 'compound':
        for (const [name, child] of Object.entries(tag.value)) {
          this.u8(TYPE_ID[child.type]);
          this.text(name);
          this.payload(child);
        }
        this.u8(0);
        break;
    }
  }

  finish(): Uint8Array<ArrayBuffer> {
    return this.bytes.slice(0, this.length);
  }
}

/** Java's DataOutput.writeUTF: NUL takes two bytes and surrogates are encoded one by one. */
function modifiedUtf8(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 1 && c <= 0x7f) out.push(c);
    else if (c <= 0x7ff) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function encodeNbt(rootName: string, root: Record<string, Tag>): Uint8Array<ArrayBuffer> {
  const w = new Writer();
  w.u8(TYPE_ID.compound);
  w.text(rootName);
  w.payload(nbt.compound(root));
  return w.finish();
}

export async function gzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
