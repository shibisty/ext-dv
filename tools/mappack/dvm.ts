// DVM container (map pack file, before gzip): "DVM1", u32 JSON length, JSON (meta + section table), typed arrays aligned to 4.
// The viewer reads it with apps/extension/src/viewer/mappack.ts.

export interface Section { name: string; data: Float32Array | Int16Array | Uint16Array | Uint32Array | Int32Array | Uint8Array }

const TYPE = (a: Section['data']) => a instanceof Float32Array ? 'f32' : a instanceof Int16Array ? 'i16' : a instanceof Uint16Array ? 'u16' : a instanceof Uint32Array ? 'u32' : a instanceof Int32Array ? 'i32' : 'u8';

export function writeDvm(meta: Record<string, unknown>, sections: Section[]): Uint8Array {
  const table = sections.map((s) => ({ name: s.name, type: TYPE(s.data), length: s.data.length }));
  const json = new TextEncoder().encode(JSON.stringify({ ...meta, sections: table }));
  const head = 8 + json.length, pad = (4 - (head % 4)) % 4;
  let size = head + pad;
  for (const s of sections) size += Math.ceil(s.data.byteLength / 4) * 4;
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  out.set([0x44, 0x56, 0x4d, 0x31]);
  dv.setUint32(4, json.length, true);
  out.set(json, 8);
  let p = head + pad;
  for (const s of sections) {
    out.set(new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.byteLength), p);
    p += Math.ceil(s.data.byteLength / 4) * 4;
  }
  return out;
}
