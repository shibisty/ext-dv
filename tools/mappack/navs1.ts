// Source 1 navigation mesh (.nav, CS:S / CS:GO, versions 9–16), after the Source SDK 2013 (nav_area.cpp, nav_mesh.cpp,
// cs_nav_area.cpp): u32 0xFEEDFACE, u32 version, [v≥10] u32 sub version, [v≥4] u32 BSP size, [v≥14] u8 analyzed;
// [v≥5] u16 place count + (u16 length, name); [v≥12] u8 unnamed areas; u32 area count + areas; u32 ladder count + ladders.
// Area: u32 id, attributes (u8 v≤8, u16 v≤12, u32), NW corner xyz, SE corner xyz, NE z, SW z, 4 × (u32 n, n × u32 id)
// (north −y, east +x, south +y, west −x), u8 hiding spots × (u32, xyz, u8), [v<15] u8 approach × 14 bytes,
// u32 encounter paths × (u32, u8, u32, u8, u8 n × (u32, u8)), u16 place, 2 × (u32 n, n × u32 ladder) (up, down),
// [v≥8] 2 × f32, [v≥11] 4 × f32, [v≥16] u32 n × (u32, u8) + u32; CS sub version ≥ 1 (v≥15): u8 approach × 14 bytes.
// Ladder: u32 id, f32 width, top xyz, bottom xyz, f32 length, u32 direction, [v=6] u8, 5 × u32 area (top forward, left,
// right, behind, bottom).
// The result has the shape of the CS2 reader's (navcs2.ts): every area is a 4-corner polygon NW, NE, SE, SW, side i = direction i.

import type { Cs2Nav } from './navcs2';

export function readSource1Nav(u8: Uint8Array): Cs2Nav {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 0;
  const u32 = () => { const v = dv.getUint32(p, true); p += 4; return v; };
  const u16 = () => { const v = dv.getUint16(p, true); p += 2; return v; };
  const u8r = () => u8[p++]!;
  const f32 = () => { const v = dv.getFloat32(p, true); p += 4; return v; };
  if (u32() !== 0xfeedface) throw new Error('nav: no 0xFEEDFACE');
  const version = u32();
  if (version < 9 || version > 16) throw new Error(`nav: version ${version} (9–16 supported)`);
  const sub = version >= 10 ? u32() : 0;
  if (version >= 4) u32();
  if (version >= 14) u8r();
  if (version >= 5) { const n = u16(); for (let i = 0; i < n; i++) { const l = u16(); p += l; } if (version >= 12) u8r(); }
  const nAreas = u32();
  const corners = new Float32Array(nAreas * 12), polys: Uint32Array[] = [], ids = new Uint32Array(nAreas);
  const conns: number[][][] = [], areaLadders: number[][] = [];
  for (let a = 0; a < nAreas; a++) {
    ids[a] = u32();
    if (version <= 8) u8r(); else if (version <= 12) u16(); else u32();
    const x1 = f32(), y1 = f32(), z1 = f32(), x2 = f32(), y2 = f32(), z2 = f32(), neZ = f32(), swZ = f32();
    corners.set([x1, y1, z1, x2, y1, neZ, x2, y2, z2, x1, y2, swZ], a * 12);
    polys.push(Uint32Array.of(a * 4, a * 4 + 1, a * 4 + 2, a * 4 + 3));
    const sides: number[][] = [];
    for (let d = 0; d < 4; d++) { const n = u32(); const l: number[] = []; for (let i = 0; i < n; i++) l.push(u32()); sides.push(l); }
    conns.push(sides);
    const hs = u8r(); p += hs * 17;
    if (version < 15) { const n = u8r(); p += n * 14; }
    const enc = u32();
    for (let i = 0; i < enc; i++) { p += 4 + 1 + 4 + 1; const s = u8r(); p += s * 5; }
    u16();
    const lad: number[] = [];
    for (let d = 0; d < 2; d++) { const n = u32(); for (let i = 0; i < n; i++) lad.push(u32()); }
    areaLadders.push(lad);
    if (version >= 8) p += 8;
    if (version >= 11) p += 16;
    if (version >= 16) { const n = u32(); p += n * 5 + 4; }
    if (version >= 15 && sub >= 1) { const n = u8r(); p += n * 14; }
    if (p > u8.length) throw new Error(`nav: area ${a} of ${nAreas} runs past the end`);
  }
  const nLadders = u32();
  if (nLadders > 10000) throw new Error(`nav: ${nLadders} ladders — the area records were misread`);
  const ladders: Cs2Nav['ladders'] = [];
  for (let i = 0; i < nLadders; i++) {
    const id = u32(); f32();
    const top = [f32(), f32(), f32()], bottom = [f32(), f32(), f32()];
    f32(); u32();
    if (version === 6) u8r();
    const areas = [u32(), u32(), u32(), u32(), u32()].filter((x) => x);
    ladders.push({ id, top, bottom, areas });
  }
  return { version, corners, polys, ids, conns, ladders, areaLadders };
}
