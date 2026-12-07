// Quake II (IBSP 38) and Quake III / Quake Live (IBSP 46, 47) maps for the pack: the level mesh (faces / surfaces,
// Bézier patches tessellated) and the player collision from brushes, for the walk grid. These games have no clip hulls
// like Quake / GoldSrc: the player box is tested against the brushes (planes moved out by the box).

import type { NavWorld } from './nav16';

export interface Ibsp {
  game: 'q2' | 'q3';
  version: number;
  /** x, y, z per vertex; 3 vertices per triangle */
  tris: Float32Array;
  entities: Record<string, string>[];
  /** world bounds (model 0) */
  mins: [number, number, number]; maxs: [number, number, number];
  /** solid brushes of the world: planes as nx, ny, nz, d (inside: n·p < d for every plane) */
  brushes: Float32Array[];
}

/** brush entities drawn as part of the level */
const SOLID_ENTS = /^(func_wall|func_door|func_door_rotating|func_plat|func_button|func_static|func_bobbing|func_pendulum|func_rotating|func_train|func_explosive|func_object|func_water_never)$/;
const SKIP_NAME = /(^|\/)(sky|clip|trigger|nodraw|caulk|hint|skip|origin|areaportal|fog|lavahell|botclip|weapclip|playerclip|full_?clip|invisible)/i;

function entitiesOf(text: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const m of text.matchAll(/\{([^}]*)\}/g)) {
    const e: Record<string, string> = {};
    for (const kv of m[1]!.matchAll(/"([^"]*)"\s*"([^"]*)"/g)) e[kv[1]!] = kv[2]!;
    out.push(e);
  }
  return out;
}

/** world bounds from the drawn geometry: some maps store ±99999 in model 0 */
function meshBounds(tris: Float32Array, mins: [number, number, number], maxs: [number, number, number]): void {
  if (maxs[0] - mins[0] < 65536 && maxs[1] - mins[1] < 65536 && maxs[2] - mins[2] < 65536) return;
  mins.fill(Infinity); maxs.fill(-Infinity);
  for (let i = 0; i < tris.length; i += 3) for (let a = 0; a < 3; a++) { mins[a] = Math.min(mins[a]!, tris[i + a]!); maxs[a] = Math.max(maxs[a]!, tris[i + a]!); }
}

export function readIbsp(buf: Uint8Array): Ibsp {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = String.fromCharCode(buf[0]!, buf[1]!, buf[2]!, buf[3]!);
  const version = dv.getInt32(4, true);
  if (magic !== 'IBSP' || ![38, 46, 47].includes(version)) throw new Error(`not an IBSP 38/46/47 map (${magic} ${version})`);
  const lump = (i: number) => ({ o: dv.getInt32(8 + i * 8, true), n: dv.getInt32(12 + i * 8, true) });
  const text = (l: { o: number; n: number }) => new TextDecoder('latin1').decode(buf.subarray(l.o, l.o + l.n)).replace(/\0.*$/s, '');
  return version === 38 ? readQ2(buf, dv, lump, text, version) : readQ3(buf, dv, lump, text, version);
}

type Lump = (i: number) => { o: number; n: number };

function readQ2(buf: Uint8Array, dv: DataView, lump: Lump, text: (l: { o: number; n: number }) => string, version: number): Ibsp {
  const entities = entitiesOf(text(lump(0)));
  const lp = lump(1), lv = lump(2), ln = lump(4), lti = lump(5), lf = lump(6), ll = lump(8), llb = lump(10), le = lump(11), lse = lump(12), lm = lump(13), lb = lump(14), lbs = lump(15);
  const plane = (i: number): [number, number, number, number] => [dv.getFloat32(lp.o + i * 20, true), dv.getFloat32(lp.o + i * 20 + 4, true), dv.getFloat32(lp.o + i * 20 + 8, true), dv.getFloat32(lp.o + i * 20 + 12, true)];
  const vert = (i: number): [number, number, number] => [dv.getFloat32(lv.o + i * 12, true), dv.getFloat32(lv.o + i * 12 + 4, true), dv.getFloat32(lv.o + i * 12 + 8, true)];
  const edgeV = (se: number): number => {
    const e = dv.getInt32(lse.o + se * 4, true);
    return e >= 0 ? dv.getUint16(le.o + e * 4, true) : dv.getUint16(le.o + -e * 4 + 2, true);
  };
  const texName = (ti: number) => { let s = ''; for (let k = 0; k < 32; k++) { const c = buf[lti.o + ti * 76 + 40 + k]!; if (!c) break; s += String.fromCharCode(c); } return s; };
  // SURF_SKY 4, WARP 8 (water), NODRAW 0x80, HINT 0x100, SKIP 0x200; TRANS33/66 (glass) stays
  const out: number[] = [];
  const faces = (first: number, count: number, off: number[]) => {
    for (let fi = first; fi < first + count; fi++) {
      const o = lf.o + fi * 20;
      const firstEdge = dv.getInt32(o + 4, true), numEdges = dv.getInt16(o + 8, true), ti = dv.getInt16(o + 10, true);
      const flags = dv.getInt32(lti.o + ti * 76 + 32, true);
      if (flags & (4 | 8 | 0x80 | 0x100 | 0x200) || SKIP_NAME.test(texName(ti))) continue;
      const vs: [number, number, number][] = [];
      for (let k = 0; k < numEdges; k++) vs.push(vert(edgeV(firstEdge + k)));
      for (let k = 1; k + 1 < vs.length; k++) for (const v of [vs[0]!, vs[k]!, vs[k + 1]!]) out.push(v[0] + off[0]!, v[1] + off[1]!, v[2] + off[2]!);
    }
  };
  const model = (i: number) => {
    const o = lm.o + i * 48, f = (k: number) => dv.getFloat32(o + k * 4, true);
    return { mins: [f(0), f(1), f(2)] as [number, number, number], maxs: [f(3), f(4), f(5)] as [number, number, number], head: dv.getInt32(o + 36, true), first: dv.getInt32(o + 40, true), count: dv.getInt32(o + 44, true) };
  };
  const m0 = model(0);
  faces(m0.first, m0.count, [0, 0, 0]);
  for (const e of entities) {
    if (!SOLID_ENTS.test(e.classname ?? '') || !/^\*\d+$/.test(e.model ?? '')) continue;
    const m = model(Number(e.model!.slice(1)));
    faces(m.first, m.count, (e.origin ?? '0 0 0').split(/\s+/).map(Number));
  }
  // world brushes: the leafs under model 0's head node → their brushes
  const seen = new Set<number>(), stack = [m0.head];
  while (stack.length) {
    const n = stack.pop()!;
    if (n < 0) {
      const o = ll.o + (-1 - n) * 28;
      const first = dv.getUint16(o + 24, true), num = dv.getUint16(o + 26, true);
      for (let k = 0; k < num; k++) seen.add(dv.getUint16(llb.o + (first + k) * 2, true));
    } else {
      stack.push(dv.getInt32(ln.o + n * 28 + 4, true), dv.getInt32(ln.o + n * 28 + 8, true));
    }
  }
  const brushes: Float32Array[] = [];
  for (const bi of seen) {
    const o = lb.o + bi * 12;
    const first = dv.getInt32(o, true), num = dv.getInt32(o + 4, true), contents = dv.getInt32(o + 8, true);
    if (!(contents & (1 | 2 | 0x10000))) continue; // SOLID, WINDOW, PLAYERCLIP
    const pl = new Float32Array(num * 4);
    for (let k = 0; k < num; k++) pl.set(plane(dv.getUint16(lbs.o + (first + k) * 4, true)), k * 4);
    brushes.push(pl);
  }
  const tris = Float32Array.from(out);
  meshBounds(tris, m0.mins, m0.maxs);
  return { game: 'q2', version, tris, entities, mins: m0.mins, maxs: m0.maxs, brushes };
}

function readQ3(buf: Uint8Array, dv: DataView, lump: Lump, text: (l: { o: number; n: number }) => string, version: number): Ibsp {
  const entities = entitiesOf(text(lump(0)));
  const ls = lump(1), lp = lump(2), lm = lump(7), lb = lump(8), lbs = lump(9), lv = lump(10), li = lump(11), lsf = lump(13);
  const shaders = Array.from({ length: ls.n / 72 }, (_, i) => {
    let name = '';
    for (let k = 0; k < 64; k++) { const c = buf[ls.o + i * 72 + k]!; if (!c) break; name += String.fromCharCode(c); }
    return { name, surf: dv.getInt32(ls.o + i * 72 + 64, true), contents: dv.getInt32(ls.o + i * 72 + 68, true) };
  });
  const plane = (i: number): [number, number, number, number] => [dv.getFloat32(lp.o + i * 16, true), dv.getFloat32(lp.o + i * 16 + 4, true), dv.getFloat32(lp.o + i * 16 + 8, true), dv.getFloat32(lp.o + i * 16 + 12, true)];
  const V = (i: number): [number, number, number] => [dv.getFloat32(lv.o + i * 44, true), dv.getFloat32(lv.o + i * 44 + 4, true), dv.getFloat32(lv.o + i * 44 + 8, true)];
  const model = (i: number) => {
    const o = lm.o + i * 40, f = (k: number) => dv.getFloat32(o + k * 4, true);
    return { mins: [f(0), f(1), f(2)] as [number, number, number], maxs: [f(3), f(4), f(5)] as [number, number, number], firstSurf: dv.getInt32(o + 24, true), numSurf: dv.getInt32(o + 28, true), firstBrush: dv.getInt32(o + 32, true), numBrush: dv.getInt32(o + 36, true) };
  };
  const out: number[] = [];
  const surfaces = (first: number, count: number) => {
    for (let si = first; si < first + count; si++) {
      const o = lsf.o + si * 104;
      const sh = shaders[dv.getInt32(o, true)];
      const type = dv.getInt32(o + 8, true), fv = dv.getInt32(o + 12, true), nv = dv.getInt32(o + 16, true), fi = dv.getInt32(o + 20, true), ni = dv.getInt32(o + 24, true);
      // SURF_SKY 4, NODRAW 0x80, HINT 0x100, SKIP 0x200; water / slime / lava / fog volumes (contents 8|16|32|0x40)
      if (!sh || sh.surf & (4 | 0x80 | 0x100 | 0x200) || sh.contents & (8 | 16 | 32 | 0x40) || SKIP_NAME.test(sh.name)) continue;
      if (type === 1 || type === 3) {
        for (let k = 0; k < ni; k++) { const v = V(fv + dv.getInt32(li.o + (fi + k) * 4, true)); out.push(v[0], v[1], v[2]); }
      } else if (type === 2) {
        const pw = dv.getInt32(o + 96, true), ph = dv.getInt32(o + 100, true);
        patch(Array.from({ length: nv }, (_, k) => V(fv + k)), pw, ph, out);
      }
    }
  };
  const m0 = model(0);
  surfaces(m0.firstSurf, m0.numSurf);
  for (const e of entities) {
    if (!SOLID_ENTS.test(e.classname ?? '') || !/^\*\d+$/.test(e.model ?? '')) continue;
    const m = model(Number(e.model!.slice(1)));
    surfaces(m.firstSurf, m.numSurf);
  }
  // brush sides are 8 bytes (plane, shader) in Quake III and Quake Live, 12 in RTCW / ET (+ surface)
  const nb = lb.n / 12;
  let sides = 0;
  for (let i = 0; i < nb; i++) sides = Math.max(sides, dv.getInt32(lb.o + i * 12, true) + dv.getInt32(lb.o + i * 12 + 4, true));
  const sideSize = sides ? Math.round(lbs.n / sides) : 8;
  const brushes: Float32Array[] = [];
  for (let i = m0.firstBrush; i < m0.firstBrush + m0.numBrush; i++) {
    const o = lb.o + i * 12;
    const first = dv.getInt32(o, true), num = dv.getInt32(o + 4, true), sh = shaders[dv.getInt32(o + 8, true)];
    if (!sh || !(sh.contents & (1 | 0x10000))) continue; // SOLID, PLAYERCLIP
    const pl = new Float32Array(num * 4);
    for (let k = 0; k < num; k++) pl.set(plane(dv.getInt32(lbs.o + (first + k) * sideSize, true)), k * 4);
    brushes.push(pl);
  }
  const tris = Float32Array.from(out);
  meshBounds(tris, m0.mins, m0.maxs);
  return { game: 'q3', version, tris, entities, mins: m0.mins, maxs: m0.maxs, brushes };
}

/** a Bézier patch (3×3 control points per piece, width × height grid) as triangles, 4 steps per piece */
function patch(cp: [number, number, number][], w: number, h: number, out: number[]): void {
  const L = 4;
  const q = (a: number, b: number, c: number, t: number) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
  for (let py = 0; py + 2 < h; py += 2) for (let px = 0; px + 2 < w; px += 2) {
    const g: [number, number, number][] = [];
    for (let j = 0; j <= L; j++) for (let i = 0; i <= L; i++) {
      const u = i / L, v = j / L;
      const row = (r: number) => [0, 1, 2].map((k) => q(cp[(py + r) * w + px]![k]!, cp[(py + r) * w + px + 1]![k]!, cp[(py + r) * w + px + 2]![k]!, u));
      const r0 = row(0), r1 = row(1), r2 = row(2);
      g.push([q(r0[0]!, r1[0]!, r2[0]!, v), q(r0[1]!, r1[1]!, r2[1]!, v), q(r0[2]!, r1[2]!, r2[2]!, v)]);
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < L; i++) {
      const a = g[j * (L + 1) + i]!, b = g[j * (L + 1) + i + 1]!, c = g[(j + 1) * (L + 1) + i]!, d = g[(j + 1) * (L + 1) + i + 1]!;
      out.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
  }
}

/**
 * The walk grid's view of the map: the player box (−16…16, −16…16, −24…32 standing, …4 crouching) against the solid
 * brushes. For a vertical line at (x, y) every brush is solid on one z interval: the intervals are cached per column.
 */
export function brushWorld(m: Ibsp): NavWorld {
  const BOX = { mins: [-16, -16, -24], maxsStand: [16, 16, 32], maxsCrouch: [16, 16, 4] };
  // brush bounds from the planes' axial limits; buckets of 128 units
  const B = 128;
  const buckets = new Map<number, number[]>();
  const bounds = m.brushes.map((pl) => {
    const lo = [-1e9, -1e9, -1e9], hi = [1e9, 1e9, 1e9];
    for (let k = 0; k < pl.length; k += 4) for (let a = 0; a < 3; a++) {
      if (pl[k + a] === 1 && Math.abs(pl[k + (a + 1) % 3]!) < 1e-6 && Math.abs(pl[k + (a + 2) % 3]!) < 1e-6) hi[a] = Math.min(hi[a]!, pl[k + 3]!);
      if (pl[k + a] === -1 && Math.abs(pl[k + (a + 1) % 3]!) < 1e-6 && Math.abs(pl[k + (a + 2) % 3]!) < 1e-6) lo[a] = Math.max(lo[a]!, -pl[k + 3]!);
    }
    return { lo, hi };
  });
  bounds.forEach((b, i) => {
    if (b.lo[0]! < -1e8 || b.hi[0]! > 1e8 || b.lo[1]! < -1e8 || b.hi[1]! > 1e8) return;
    for (let bx = Math.floor((b.lo[0]! - 16) / B); bx <= Math.floor((b.hi[0]! + 16) / B); bx++)
      for (let by = Math.floor((b.lo[1]! - 16) / B); by <= Math.floor((b.hi[1]! + 16) / B); by++) {
        const k = bx * 65536 + by;
        (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(i);
      }
  });
  const cache = [new Map<string, Float64Array>(), new Map<string, Float64Array>()];
  const column = (stand: boolean, x: number, y: number): Float64Array => {
    const c = cache[stand ? 1 : 0]!;
    const key = `${x},${y}`;
    let iv = c.get(key);
    if (iv) return iv;
    const maxs = stand ? BOX.maxsStand : BOX.maxsCrouch;
    const list: number[] = [];
    for (const bi of buckets.get(Math.floor(x / B) * 65536 + Math.floor(y / B)) ?? []) {
      const b = bounds[bi]!;
      if (x < b.lo[0]! - 16 || x > b.hi[0]! + 16 || y < b.lo[1]! - 16 || y > b.hi[1]! + 16) continue;
      const pl = m.brushes[bi]!;
      let zlo = -Infinity, zhi = Infinity;
      for (let k = 0; k < pl.length && zlo < zhi; k += 4) {
        const nx = pl[k]!, ny = pl[k + 1]!, nz = pl[k + 2]!, d = pl[k + 3]!;
        // the box touches the plane's inside when n·p + min over the box corners of n·c < d
        const minc = (nx > 0 ? nx * BOX.mins[0]! : nx * maxs[0]!) + (ny > 0 ? ny * BOX.mins[1]! : ny * maxs[1]!) + (nz > 0 ? nz * BOX.mins[2]! : nz * maxs[2]!);
        const r = d - minc - nx * x - ny * y; // need nz * z < r
        if (Math.abs(nz) < 1e-6) { if (r <= 0) zlo = Infinity; }
        else if (nz > 0) zhi = Math.min(zhi, r / nz);
        else zlo = Math.max(zlo, r / nz);
      }
      if (zlo < zhi) list.push(zlo, zhi);
    }
    iv = Float64Array.from(list);
    if (c.size > 400000) c.clear();
    c.set(key, iv);
    return iv;
  };
  return {
    solid(stand, x, y, z) {
      const iv = column(stand, x, y);
      for (let i = 0; i < iv.length; i += 2) if (z > iv[i]! && z < iv[i + 1]!) return true;
      return false;
    },
    mins: m.mins, maxs: m.maxs, entities: m.entities, crouchH: 24, standH: 24,
  };
}
