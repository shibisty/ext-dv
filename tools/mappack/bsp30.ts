// GoldSrc BSP v30: world triangles (model 0 and solid brush entities), clip hulls for player collision, entities.

export interface Bsp30 {
  /** x, y, z per vertex; 3 vertices per triangle */
  tris: Float32Array;
  entities: Record<string, string>[];
  models: { mins: number[]; maxs: number[]; origin: number[]; headnodes: number[] }[];
  planes: Float32Array; // nx, ny, nz, dist
  clipnodes: Int32Array; // planenum, child0, child1
}

const SKIP_TEX = /^(sky|aaatrigger|clip|origin|null|hint|skip|bevel|{invisible|translucent)/i;
/** brush entities drawn as solid parts of the level */
const SOLID_ENTS = /^(func_wall|func_wall_toggle|func_illusionary|func_door|func_door_rotating|func_breakable|func_pushable|func_rotating|func_train|func_tracktrain|func_vehicle|func_plat|func_button|func_episodegate|func_bossgate|func_train)$/;

export function readBsp30(buf: Uint8Array): Bsp30 {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const ver = dv.getInt32(0, true);
  // 30 GoldSrc, 29 Quake, "BSP2" Quake with 32-bit faces / edges / clipnodes (the re-release, big community maps)
  const bsp2 = ver === 0x32505342;
  if (ver !== 30 && ver !== 29 && !bsp2) throw new Error(`BSP version ${ver}, expected 29, 30 or BSP2`);
  const lump = (i: number) => ({ o: dv.getInt32(4 + i * 8, true), n: dv.getInt32(8 + i * 8, true) });
  // entities
  const le = lump(0);
  const etext = new TextDecoder('latin1').decode(buf.subarray(le.o, le.o + le.n));
  const entities: Record<string, string>[] = [];
  for (const m of etext.matchAll(/\{([^}]*)\}/g)) {
    const e: Record<string, string> = {};
    for (const kv of m[1]!.matchAll(/"([^"]*)"\s*"([^"]*)"/g)) e[kv[1]!] = kv[2]!;
    entities.push(e);
  }
  // planes
  const lp = lump(1), np = lp.n / 20;
  const planes = new Float32Array(np * 4);
  for (let i = 0; i < np; i++) for (let k = 0; k < 4; k++) planes[i * 4 + k] = dv.getFloat32(lp.o + i * 20 + k * 4, true);
  // textures (names)
  const lt = lump(2);
  const ntex = dv.getInt32(lt.o, true);
  const texNames: string[] = [];
  for (let i = 0; i < ntex; i++) {
    const off = dv.getInt32(lt.o + 4 + i * 4, true);
    if (off < 0) { texNames.push(''); continue; }
    let s = '';
    for (let k = 0; k < 16; k++) { const c = buf[lt.o + off + k]!; if (!c) break; s += String.fromCharCode(c); }
    texNames.push(s);
  }
  const lv = lump(3), lf = lump(7), lti = lump(6), le2 = lump(12), lse = lump(13), lm = lump(14), lc = lump(9);
  const vert = (i: number): [number, number, number] => [dv.getFloat32(lv.o + i * 12, true), dv.getFloat32(lv.o + i * 12 + 4, true), dv.getFloat32(lv.o + i * 12 + 8, true)];
  const edgeV = (se: number): number => {
    const e = dv.getInt32(lse.o + se * 4, true);
    if (bsp2) return e >= 0 ? dv.getUint32(le2.o + e * 8, true) : dv.getUint32(le2.o + -e * 8 + 4, true);
    return e >= 0 ? dv.getUint16(le2.o + e * 4, true) : dv.getUint16(le2.o + -e * 4 + 2, true);
  };
  // models
  const models: Bsp30['models'] = [];
  for (let i = 0; i < lm.n / 64; i++) {
    const o = lm.o + i * 64;
    const f = (k: number) => dv.getFloat32(o + k * 4, true);
    models.push({ mins: [f(0), f(1), f(2)], maxs: [f(3), f(4), f(5)], origin: [f(6), f(7), f(8)], headnodes: [0, 1, 2, 3].map((k) => dv.getInt32(o + 36 + k * 4, true)) });
  }
  // faces of a model → triangles
  const out: number[] = [];
  const faceTris = (first: number, count: number, off: number[]) => {
    for (let fi = first; fi < first + count; fi++) {
      const o = lf.o + fi * (bsp2 ? 28 : 20);
      const firstEdge = dv.getInt32(o + (bsp2 ? 8 : 4), true), numEdges = bsp2 ? dv.getInt32(o + 12, true) : dv.getInt16(o + 8, true);
      const ti = bsp2 ? dv.getInt32(o + 16, true) : dv.getInt16(o + 10, true);
      const miptex = dv.getInt32(lti.o + ti * 40 + 32, true);
      const flags = dv.getInt32(lti.o + ti * 40 + 36, true);
      const name = texNames[miptex] ?? '';
      if (SKIP_TEX.test(name) || flags & 1 /* TEX_SPECIAL: sky, water animations */ && /^(sky|!)/i.test(name)) continue;
      if (name.startsWith('!') || name.startsWith('*')) continue; // water, slime, lava (GoldSrc '!', Quake '*')
      const vs = [] as [number, number, number][];
      for (let k = 0; k < numEdges; k++) vs.push(vert(edgeV(firstEdge + k)));
      for (let k = 1; k + 1 < vs.length; k++) for (const v of [vs[0]!, vs[k]!, vs[k + 1]!]) out.push(v[0] + off[0]!, v[1] + off[1]!, v[2] + off[2]!);
    }
  };
  const modelFaces = (mi: number, off: number[]) => {
    const o = lm.o + mi * 64;
    faceTris(dv.getInt32(o + 56, true), dv.getInt32(o + 60, true), off);
  };
  modelFaces(0, [0, 0, 0]);
  for (const e of entities) {
    if (!SOLID_ENTS.test(e.classname ?? '') || !/^\*\d+$/.test(e.model ?? '')) continue;
    if (e.rendermode && e.rendermode !== '0' && Number(e.renderamt ?? 255) < 30) continue;
    const off = (e.origin ?? '0 0 0').split(/\s+/).map(Number);
    modelFaces(Number(e.model!.slice(1)), off);
  }
  const cs = bsp2 ? 12 : 8;
  const clipnodes = new Int32Array((lc.n / cs) * 3);
  for (let i = 0; i < lc.n / cs; i++) {
    const o = lc.o + i * cs;
    clipnodes[i * 3] = dv.getInt32(o, true);
    clipnodes[i * 3 + 1] = bsp2 ? dv.getInt32(o + 4, true) : dv.getInt16(o + 4, true);
    clipnodes[i * 3 + 2] = bsp2 ? dv.getInt32(o + 8, true) : dv.getInt16(o + 6, true);
  }
  return { tris: Float32Array.from(out), entities, models, planes, clipnodes };
}

/** contents of a hull at a point: -1 empty, -2 solid, other negatives = water etc. */
export function hullContents(b: Bsp30, head: number, x: number, y: number, z: number): number {
  let n = head;
  const P = b.planes, C = b.clipnodes;
  while (n >= 0) {
    const pi = C[n * 3]!;
    const d = P[pi * 4]! * x + P[pi * 4 + 1]! * y + P[pi * 4 + 2]! * z - P[pi * 4 + 3]!;
    n = d >= 0 ? C[n * 3 + 1]! : C[n * 3 + 2]!;
  }
  return n;
}
