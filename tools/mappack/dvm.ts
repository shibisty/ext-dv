// DVM container (map pack file, before gzip): "DVM1", u32 JSON length, JSON (meta + section table), typed arrays aligned to 4.
// The viewer reads it with apps/extension/src/viewer/mappack.ts.
// The level mesh (sections meshV: x, y, z as i16; meshI: triangle indices) is stored with the meshoptimizer codecs
// (meta.mesh = { codec: 'meshopt', v, i }, sections meshVE / meshIE): reordered for the vertex cache, vertices padded to
// 4 × i16; lossless except that a triangle may start at another of its corners (the winding is kept). After gzip this is
// about 4 times smaller than the plain arrays.

import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;

/**
 * the mesh is simplified first (meshopt simplify) as long as no surface moves more than this many units: half the
 * triangles go away (flat areas, Quake III patches), a player is 32 units wide
 */
export const MESH_ERROR = 1;

/** the coded mesh back to x, y, z per vertex and the indices (recompress.ts) */
export function decodeMesh(ve: Uint8Array, ie: Uint8Array, nv: number, ni: number): { v: Int16Array; i: Uint32Array } {
  const v4 = new Int16Array(nv * 4);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(v4.buffer), nv, 8, ve);
  const v = new Int16Array(nv * 3);
  for (let k = 0; k < nv; k++) { v[k * 3] = v4[k * 4]!; v[k * 3 + 1] = v4[k * 4 + 1]!; v[k * 3 + 2] = v4[k * 4 + 2]!; }
  const i = new Uint32Array(ni);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(i.buffer), ni, 4, ie);
  return { v, i };
}

/** meshV / meshI → the meshopt-coded sections and their counts */
export function encodeMesh(v: Int16Array, tri: Uint16Array | Uint32Array, error = MESH_ERROR): { sections: Section[]; mesh: { codec: 'meshopt'; v: number; i: number; error?: number } } {
  let idx = Uint32Array.from(tri);
  if (error > 0 && idx.length) {
    const [out] = MeshoptSimplifier.simplify(idx, Float32Array.from(v), 3, 0, error, ['ErrorAbsolute']);
    idx = Uint32Array.from(out);
  }
  const [remap, unique] = MeshoptEncoder.reorderMesh(idx, true, false);
  const nv = v.length / 3;
  const v4 = new Int16Array(unique * 4);
  for (let k = 0; k < nv; k++) {
    const r = remap[k]!;
    if (r === 0xffffffff) continue;
    v4[r * 4] = v[k * 3]!; v4[r * 4 + 1] = v[k * 3 + 1]!; v4[r * 4 + 2] = v[k * 3 + 2]!;
  }
  const ve = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(v4.buffer), unique, 8);
  const ie = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idx.buffer), idx.length, 4);
  return { sections: [{ name: 'meshVE', data: ve }, { name: 'meshIE', data: ie }], mesh: { codec: 'meshopt', v: unique, i: idx.length, ...(error > 0 ? { error } : {}) } };
}

export interface Section { name: string; data: Float32Array | Int16Array | Uint16Array | Uint32Array | Int32Array | Uint8Array }

const TYPE = (a: Section['data']) => a instanceof Float32Array ? 'f32' : a instanceof Int16Array ? 'i16' : a instanceof Uint16Array ? 'u16' : a instanceof Uint32Array ? 'u32' : a instanceof Int32Array ? 'i32' : 'u8';

export function writeDvm(meta: Record<string, unknown>, input: Section[]): Uint8Array {
  let sections = input;
  const mv = input.find((x) => x.name === 'meshV'), mi = input.find((x) => x.name === 'meshI');
  if (mv && mi && mv.data instanceof Int16Array && (mi.data instanceof Uint16Array || mi.data instanceof Uint32Array)) {
    const m = encodeMesh(mv.data, mi.data);
    sections = [...input.filter((x) => x !== mv && x !== mi), ...m.sections];
    meta = { ...meta, mesh: m.mesh };
  }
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
