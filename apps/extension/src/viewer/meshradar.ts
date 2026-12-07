// A radar picture drawn from the level itself (the Quake games ship no overview images): the up-facing triangles of the
// mesh (floors, slopes, stairs) seen from above, only where the walk grid has a floor at that height (no roofs, no
// skybox), shaded by height with dark edges where the height jumps. The same as tools/mappack meshRadar, which made the
// webp files before; now the map pack carries only the mesh.

import type { GridNavData, MapPack } from './mappack';

export interface MeshRadar { rgba: Uint8ClampedArray<ArrayBuffer>; w: number; h: number; posX: number; posY: number; scale: number }

export function meshRadar(pack: MapPack): MeshRadar | null {
  const nav = pack.nav as GridNavData, mesh = pack.mesh;
  if (nav.kind !== 'grid' || !nav.z.length || !mesh) return null;
  const verts = mesh.v, tri = mesh.i;
  // the floors of the walk grid: a dense grid of cells with up to 4 heights each (several storeys)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, zMin = Infinity, zMax = -Infinity;
  let gx1 = 0, gy1 = 0;
  for (let i = 0; i < nav.z.length; i++) {
    if (nav.ix[i]! > gx1) gx1 = nav.ix[i]!; if (nav.iy[i]! > gy1) gy1 = nav.iy[i]!;
    const x = nav.x0 + nav.ix[i]! * nav.cell, y = nav.y0 + nav.iy[i]! * nav.cell;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (nav.z[i]! < zMin) zMin = nav.z[i]!; if (nav.z[i]! > zMax) zMax = nav.z[i]!;
  }
  const GW = gx1 + 3, GH = gy1 + 3, SLOTS = 4;
  const fz = new Int16Array(GW * GH * SLOTS), fn = new Uint8Array(GW * GH);
  for (let i = 0; i < nav.z.length; i++) {
    const c = (nav.iy[i]! + 1) * GW + nav.ix[i]! + 1;
    if (fn[c]! < SLOTS) fz[c * SLOTS + fn[c]!++] = nav.z[i]!;
  }
  const pad = 64;
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const scale = Math.max(2, Math.ceil(Math.max(maxX - minX, maxY - minY) / 2048));
  const w = Math.ceil((maxX - minX) / scale), h = Math.ceil((maxY - minY) / scale);
  const zb = new Float32Array(w * h).fill(-Infinity);
  const near = (x: number, y: number, z: number): boolean => {
    const ix = Math.round((x - nav.x0) / nav.cell) + 1, iy = Math.round((y - nav.y0) / nav.cell) + 1;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = iy + dy;
      if (yy < 0 || yy >= GH) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = ix + dx;
        if (xx < 0 || xx >= GW) continue;
        const c = yy * GW + xx, n = fn[c]!;
        for (let k = 0; k < n; k++) { const d = fz[c * SLOTS + k]! - z; if (d < 20 && d > -20) return true; }
      }
    }
    return false;
  };
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]! * 3, b = tri[t + 1]! * 3, c = tri[t + 2]! * 3;
    const ax = verts[a]!, ay = verts[a + 1]!, az = verts[a + 2]!, bx = verts[b]!, by = verts[b + 1]!, bz = verts[b + 2]!, cx = verts[c]!, cy = verts[c + 1]!, cz = verts[c + 2]!;
    // up-facing (floors, slopes, stairs), either winding
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!len || Math.abs(nz) / len < 0.5) continue;
    // pixel bounds; image y grows to the south (posY is the top edge)
    const pax = (ax - minX) / scale, pbx = (bx - minX) / scale, pcx = (cx - minX) / scale;
    const pay = (maxY - ay) / scale, pby = (maxY - by) / scale, pcy = (maxY - cy) / scale;
    const x0 = Math.max(0, Math.floor(Math.min(pax, pbx, pcx))), x1 = Math.min(w - 1, Math.ceil(Math.max(pax, pbx, pcx)));
    const y0 = Math.max(0, Math.floor(Math.min(pay, pby, pcy))), y1 = Math.min(h - 1, Math.ceil(Math.max(pay, pby, pcy)));
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (!d) continue;
    for (let yy = y0; yy <= y1; yy++) {
      const wy = maxY - (yy + 0.5) * scale;
      for (let xx = x0; xx <= x1; xx++) {
        const wx = minX + (xx + 0.5) * scale;
        const l1 = ((bx - wx) * (cy - wy) - (cx - wx) * (by - wy)) / d, l2 = ((cx - wx) * (ay - wy) - (ax - wx) * (cy - wy)) / d, l3 = 1 - l1 - l2;
        if (l1 < -0.01 || l2 < -0.01 || l3 < -0.01) continue;
        const z = l1 * az + l2 * bz + l3 * cz;
        const i = yy * w + xx;
        if (z > zb[i]! && near(wx, wy, z)) zb[i] = z;
      }
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  const span = Math.max(64, zMax - zMin);
  const NO = -Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, z = zb[i]!;
    if (z === NO) continue;
    // an edge: the height jumps (or nothing) next to it
    const r = x + 1 < w ? zb[i + 1]! : NO, l = x > 0 ? zb[i - 1]! : NO, dn = y + 1 < h ? zb[i + w]! : NO, up = y > 0 ? zb[i - w]! : NO;
    const edge = r === NO || l === NO || dn === NO || up === NO || Math.abs(r - z) > 12 || Math.abs(l - z) > 12 || Math.abs(dn - z) > 12 || Math.abs(up - z) > 12;
    const k = (z - zMin) / span, base = 70 + 120 * k;
    const o = i * 4;
    rgba[o] = edge ? 30 : base * 0.78; rgba[o + 1] = edge ? 38 : base * 0.9; rgba[o + 2] = edge ? 46 : base; rgba[o + 3] = 255;
  }
  return { rgba, w, h, posX: minX, posY: maxY, scale };
}
