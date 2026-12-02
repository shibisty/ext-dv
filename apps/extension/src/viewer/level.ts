// Level geometry for the 3D view, as flat-shaded triangles (x, y, z per vertex, 3 per triangle) with face normals:
// GoldSrc maps from their BSP mesh in the pack, CS2 maps from nav areas (floors) with walls on the open edges,
// other demos from the cells players walked on.

import type { AreaNavData, MapPack } from './mappack';
import type { NavGraph } from './nav';

export interface LevelMesh { pos: Float32Array; nrm: Float32Array; min: [number, number, number]; max: [number, number, number]; kind: 'mesh' | 'nav' | 'moves' }

class TriList {
  p: number[] = []; n: number[] = [];
  tri(a: number[], b: number[], c: number[]): void {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    nx /= l; ny /= l; nz /= l;
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.n.push(nx, ny, nz);
  }
  quad(a: number[], b: number[], c: number[], d: number[]): void { this.tri(a, b, c); this.tri(a, c, d); }
  done(kind: LevelMesh['kind']): LevelMesh {
    const pos = Float32Array.from(this.p);
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
    return { pos, nrm: Float32Array.from(this.n), min, max, kind };
  }
}

export function levelFromPack(pack: MapPack): LevelMesh {
  const T = new TriList();
  if (pack.mesh) {
    const v = pack.mesh.v, ix = pack.mesh.i;
    const P = (i: number) => [v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!];
    // BSP faces wind clockwise seen from the front: swap to get outward normals
    for (let i = 0; i < ix.length; i += 3) T.tri(P(ix[i]!), P(ix[i + 2]!), P(ix[i + 1]!));
    return T.done('mesh');
  }
  const a = pack.nav as AreaNavData;
  const C = a.corners, n = a.polyStart.length - 1;
  const corner = (k: number) => [C[k * 3]!, C[k * 3 + 1]!, C[k * 3 + 2]!];
  const WALL = 72;
  for (let i = 0; i < n; i++) {
    const s = a.polyStart[i]!, e = a.polyStart[i + 1]!, k = e - s;
    const c0 = corner(a.polyIdx[s]!);
    // nav polygons are counter-clockwise seen from above
    for (let j = 1; j + 1 < k; j++) {
      const p = corner(a.polyIdx[s + j]!), q = corner(a.polyIdx[s + j + 1]!);
      const nz = (p[0]! - c0[0]!) * (q[1]! - c0[1]!) - (p[1]! - c0[1]!) * (q[0]! - c0[0]!);
      if (nz >= 0) T.tri(c0, p, q); else T.tri(c0, q, p);
    }
    // a side with no neighbour is a wall or a ledge: a low wall shows the shape of the level
    for (let side = 0; side < k; side++) {
      if (a.connStart[s + side + 1]! > a.connStart[s + side]!) continue;
      const p = corner(a.polyIdx[s + side]!), q = corner(a.polyIdx[s + (side + 1) % k]!);
      T.quad(p, q, [q[0]!, q[1]!, q[2]! + WALL], [p[0]!, p[1]!, p[2]! + WALL]);
      T.quad(q, p, [p[0]!, p[1]!, p[2]! + WALL], [q[0]!, q[1]!, q[2]! + WALL]);
    }
  }
  return T.done('nav');
}

/** without a pack: a tile under every place a player stood on */
export function levelFromGraph(g: NavGraph): LevelMesh {
  const T = new TriList(), h = (g.cell ?? 32) / 2;
  for (let i = 0; i < g.n; i++) {
    const x = g.x[i]!, y = g.y[i]!, z = g.z[i]!;
    T.quad([x - h, y - h, z], [x + h, y - h, z], [x + h, y + h, z], [x - h, y + h, z]);
  }
  return T.done('moves');
}
