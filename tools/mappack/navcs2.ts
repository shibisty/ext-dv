// Counter-Strike 2 navigation mesh (.nav, versions 35–36), worked out from the files:
// u32 0xFEEDFACE, version, sub version, u32 flags; [v36: KV3 block]; u32 corner count + xyz floats; u32 polygon count +
// (u8 n, n × u32 corner, u32 −1); u32, u32; [v36: KV3 block at the next multiple of 8]; u32 area count + areas; u32 ladder count + ladders; the rest is not needed.
// Area: u32 id, u64 attributes, u8 hull, u32 polygon, f32, per polygon side (u32 n, n × (u32 area id, u32 edge)),
// u8 (hiding spots, 0 in all maps), u32, then 2 × (u32 n, n × u32 ladder id) — ladders up and down.
// Ladder: u32 id, f32 width, top xyz, bottom xyz, f32 length, u32 direction, 7 × u32 area ids (0 = none).

export interface Cs2Nav {
  version: number;
  corners: Float32Array;
  /** per area: corner indices of its polygon */
  polys: Uint32Array[];
  ids: Uint32Array;
  /** per area, per side: connected area ids */
  conns: number[][][];
  ladders: { id: number; top: number[]; bottom: number[]; areas: number[] }[];
  /** per area: ids of ladders reachable from it */
  areaLadders: number[][];
}

function kv3End(dv: DataView, o: number): number {
  // binary KV3 v4/v5 header: sizes of the two (possibly compressed) buffers; nav blocks carry no blobs
  const magic = dv.getUint32(o, true);
  if ((magic & 0xffffff00) !== 0x4b563300) throw new Error(`nav: KV3 expected at ${o}`);
  const ver = magic & 0xff;
  let p = o + 20;
  const method = dv.getInt32(p, true); p += 4;
  p += 4 + 16 + 4; // u16 u16, c1 c4 c8 types, u16 u16
  p += 16; // sizeTotal compTotal blocks blobBytes
  if (ver >= 4) p += 8;
  if (ver < 5) throw new Error('nav: KV3 version ' + ver);
  const un1 = dv.getInt32(p, true), cm1 = dv.getInt32(p + 4, true), un2 = dv.getInt32(p + 8, true), cm2 = dv.getInt32(p + 12, true);
  p += 16 + 16 + 16;
  return p + (method ? cm1 : un1) + (method ? cm2 : un2);
}

export function readCs2Nav(u8: Uint8Array): Cs2Nav {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0xfeedface) throw new Error('nav: bad magic');
  const version = dv.getUint32(4, true);
  if (version < 35 || version > 37) throw new Error('nav: version ' + version);
  // version 36 adds two KV3 blocks (the second one aligned to 8 bytes)
  let p = version >= 36 ? kv3End(dv, 16) : 16;
  const u32 = () => { const v = dv.getUint32(p, true); p += 4; return v; };
  const nc = u32();
  const corners = new Float32Array(nc * 3);
  for (let i = 0; i < nc * 3; i++) { corners[i] = dv.getFloat32(p, true); p += 4; }
  const np = u32();
  const polyList: Uint32Array[] = [];
  for (let i = 0; i < np; i++) {
    const k = u8[p++]!;
    const a = new Uint32Array(k);
    for (let j = 0; j < k; j++) a[j] = u32();
    u32();
    polyList.push(a);
  }
  u32(); u32();
  if (version >= 36) p = kv3End(dv, (p + 7) & ~7);
  const na = u32();
  const ids = new Uint32Array(na), polys: Uint32Array[] = [], conns: number[][][] = [], areaLadders: number[][] = [];
  for (let i = 0; i < na; i++) {
    ids[i] = u32();
    p += 8 + 1; // attributes, hull
    const poly = polyList[u32()];
    if (!poly) throw new Error(`nav: area ${i}: bad polygon`);
    p += 4;
    polys.push(poly);
    const sides: number[][] = [];
    for (let s = 0; s < poly.length; s++) {
      const n = u32();
      if (n > 256) throw new Error(`nav: area ${i}: ${n} connections`);
      const list: number[] = [];
      for (let k = 0; k < n; k++) { list.push(u32()); u32(); }
      sides.push(list);
    }
    conns.push(sides);
    const hiding = u8[p++]!;
    if (hiding) throw new Error(`nav: area ${i}: hiding spots are not supported`);
    u32();
    const lad: number[] = [];
    for (let k = 0; k < 2; k++) { const n = u32(); for (let j = 0; j < n; j++) lad.push(u32()); }
    areaLadders.push(lad);
  }
  const nl = u32();
  const ladders: Cs2Nav['ladders'] = [];
  for (let i = 0; i < nl; i++) {
    const id = u32();
    p += 4;
    const f = () => { const v = dv.getFloat32(p, true); p += 4; return v; };
    const top = [f(), f(), f()], bottom = [f(), f(), f()];
    p += 8;
    const areas: number[] = [];
    for (let k = 0; k < 7; k++) { const a = u32(); if (a) areas.push(a); }
    ladders.push({ id, top, bottom, areas });
  }
  return { version, corners, polys, ids, conns, ladders, areaLadders };
}
