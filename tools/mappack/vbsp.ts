// Source 1 BSP (VBSP v19–21: CS:S, CS:GO) → the level mesh for the 3D view and line of sight: brush faces of the world
// and of solid brush entities, without sky, nodraw, tool, trigger, hint and skip faces; displacements as their grids.
// Static props are not included. After gmv's Source BSP loader (packages/source1/src/bsp.ts), geometry only.

const SURF_SKY2D = 0x2, SURF_SKY = 0x4, SURF_TRIGGER = 0x40, SURF_NODRAW = 0x80, SURF_HINT = 0x100, SURF_SKIP = 0x200;

export interface VbspMesh { version: number; tris: Float32Array; faces: number; disps: number }

export function readVbsp(u8: Uint8Array): VbspMesh {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== 0x50534256) throw new Error('not a VBSP');
  const version = dv.getInt32(4, true);
  if (version < 19 || version > 21) throw new Error(`VBSP v${version} (19–21 supported)`);
  const lump = (i: number): [number, number] => {
    const o = 8 + i * 16;
    // some v21 builds (L4D2) put the lump version first
    const [ofs, len] = version === 21 && dv.getInt32(o, true) < 0x100 && dv.getInt32(o + 4, true) >= 1036 ? [dv.getInt32(o + 4, true), dv.getInt32(o + 8, true)] : [dv.getInt32(o, true), dv.getInt32(o + 4, true)];
    return ofs > 0 && len > 0 && ofs + len <= u8.length ? [ofs, len] : [0, 0];
  };
  const F = (o: number) => dv.getFloat32(o, true), I = (o: number) => dv.getInt32(o, true);
  const [vO] = lump(3), [pO] = lump(1), [eO] = lump(12), [seO] = lump(13);
  const [tiO, tiL] = lump(6), nTexinfo = tiL / 72;
  const [tdO, tdL] = lump(2), nTexdata = tdL / 32;
  const [tsO, tsL] = lump(44), [sdO, sdL] = lump(43);
  const [fO, fL] = lump(7), nFaces = Math.floor(fL / 56);
  const [mO, mL] = lump(14), nModels = mL / 48;
  const [diO, diL] = lump(26), [dvO] = lump(33);
  const [enO, enL] = lump(0);
  const edgeVert = (se: number) => { const e = I(seO + se * 4), a = Math.abs(e); return dv.getUint16(eO + a * 4 + (e < 0 ? 2 : 0), true); };
  // tool textures by name (the .vmt files are not at hand): tools/…
  const tool: boolean[] = [];
  for (let t = 0; t < nTexdata; t++) {
    const id = I(tdO + t * 32 + 12), so = id >= 0 && id * 4 < tsL ? I(tsO + id * 4) : -1;
    let s = '';
    if (so >= 0) for (let q = sdO + so; q < sdO + sdL && u8[q]; q++) s += String.fromCharCode(u8[q]!);
    tool.push(/^tools[\\/]/i.test(s));
  }
  // models: the world (0) and solid brush entities with their origins
  let ent = '';
  for (let q = enO; q < enO + enL && u8[q]; q++) ent += String.fromCharCode(u8[q]!);
  const models = new Map<number, number[]>([[0, [0, 0, 0]]]);
  for (const block of ent.match(/\{[^{}]*\}/g) ?? []) {
    const kv = new Map<string, string>();
    for (const m of block.matchAll(/"([^"]*)"\s+"([^"]*)"/g)) kv.set(m[1]!.toLowerCase(), m[2]!);
    const m = /^\*(\d+)$/.exec(kv.get('model') ?? '');
    if (!m) continue;
    const cls = kv.get('classname') ?? '';
    if (!/^(func_brush|func_wall|func_detail|func_door|func_door_rotating|func_breakable|func_breakable_surf|func_movelinear|prop_dynamic)$/.test(cls)) continue;
    const o = (kv.get('origin') ?? '0 0 0').split(/\s+/).map(Number);
    models.set(+m[1]!, [o[0] || 0, o[1] || 0, o[2] || 0]);
  }
  const tris: number[] = [];
  let faces = 0, disps = 0;
  for (const [mi, off] of models) {
    if (mi >= nModels) continue;
    const first = I(mO + mi * 48 + 40), num = I(mO + mi * 48 + 44);
    for (let fi = first; fi < first + num && fi < nFaces; fi++) {
      const o = fO + fi * 56, plane = dv.getUint16(o, true), side = u8[o + 2]!, firstEdge = I(o + 4), numEdges = dv.getInt16(o + 8, true);
      const texinfo = dv.getInt16(o + 10, true), disp = dv.getInt16(o + 12, true);
      if (texinfo < 0 || texinfo >= nTexinfo || numEdges < 3) continue;
      const ti = tiO + texinfo * 72, flags = I(ti + 64), td = I(ti + 68);
      if (flags & (SURF_SKY | SURF_SKY2D | SURF_NODRAW | SURF_HINT | SURF_SKIP | SURF_TRIGGER) || tool[td]) continue;
      const c: number[][] = [];
      for (let k = 0; k < numEdges; k++) { const v = edgeVert(firstEdge + k); c.push([F(vO + v * 12) + off[0]!, F(vO + v * 12 + 4) + off[1]!, F(vO + v * 12 + 8) + off[2]!]); }
      if (disp >= 0 && diL && (disp + 1) * 176 <= diL && c.length === 4) {
        const di = diO + disp * 176, st = [F(di) + off[0]!, F(di + 4) + off[1]!, F(di + 8) + off[2]!], dvStart = I(di + 12), power = I(di + 20), n = (1 << power) + 1;
        let s0 = 0, best = Infinity;
        c.forEach((q, k) => { const d = Math.hypot(q[0]! - st[0]!, q[1]! - st[1]!, q[2]! - st[2]!); if (d < best) { best = d; s0 = k; } });
        const q = [0, 1, 2, 3].map((k) => c[(s0 + k) % 4]!);
        const g: number[][] = [];
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const ty = y / (n - 1), tx = x / (n - 1);
          const L = [0, 1, 2].map((k) => q[0]![k]! + (q[1]![k]! - q[0]![k]!) * ty), R = [0, 1, 2].map((k) => q[3]![k]! + (q[2]![k]! - q[3]![k]!) * ty);
          const v = dvO + (dvStart + y * n + x) * 20, dist = F(v + 12);
          g.push([0, 1, 2].map((k) => L[k]! + (R[k]! - L[k]!) * tx + F(v + k * 4) * dist));
        }
        for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
          const a = g[y * n + x]!, b = g[y * n + x + 1]!, r = g[(y + 1) * n + x]!, s = g[(y + 1) * n + x + 1]!;
          tris.push(...a, ...r, ...b, ...b, ...r, ...s);
        }
        disps++;
        continue;
      }
      void plane; void side; void pO;
      for (let k = 1; k + 1 < c.length; k++) tris.push(...c[0]!, ...c[k + 1]!, ...c[k]!);
      faces++;
    }
  }
  return { version, tris: Float32Array.from(tris), faces, disps };
}
