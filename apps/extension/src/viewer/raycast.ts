// Line of sight on the level mesh: triangles binned in a 2D grid (XY), segments walked cell by cell (DDA),
// each triangle tested once (Möller–Trumbore, both sides).

import type { LevelMesh } from './level';

const CELL = 128;

export class Raycaster {
  private readonly p: Float32Array;
  private readonly x0: number; private readonly y0: number;
  private readonly nx: number; private readonly ny: number;
  /** cell → triangle ids: start offsets and the flat list */
  private readonly start: Uint32Array;
  private readonly list: Uint32Array;
  private readonly stamp: Uint32Array;
  private gen = 0;
  /** triangles tested by the last calls (for tests and tuning) */
  tested = 0;

  constructor(mesh: LevelMesh) {
    const p = (this.p = mesh.pos);
    const nt = p.length / 9;
    this.x0 = mesh.min[0] - 1; this.y0 = mesh.min[1] - 1;
    this.nx = Math.max(1, Math.ceil((mesh.max[0] - this.x0 + 2) / CELL));
    this.ny = Math.max(1, Math.ceil((mesh.max[1] - this.y0 + 2) / CELL));
    const cells = this.nx * this.ny;
    const count = new Uint32Array(cells + 1);
    const range = (tri: number, f: (c: number) => void) => {
      const o = tri * 9;
      const ax = Math.min(p[o]!, p[o + 3]!, p[o + 6]!), bx = Math.max(p[o]!, p[o + 3]!, p[o + 6]!);
      const ay = Math.min(p[o + 1]!, p[o + 4]!, p[o + 7]!), by = Math.max(p[o + 1]!, p[o + 4]!, p[o + 7]!);
      const cx0 = this.cx(ax), cx1 = this.cx(bx), cy0 = this.cy(ay), cy1 = this.cy(by);
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) f(y * this.nx + x);
    };
    for (let i = 0; i < nt; i++) range(i, (c) => { count[c + 1]!++; });
    for (let c = 0; c < cells; c++) count[c + 1]! += count[c]!;
    this.start = count;
    const fill = count.slice(0, cells);
    this.list = new Uint32Array(count[cells]!);
    for (let i = 0; i < nt; i++) range(i, (c) => { this.list[fill[c]!++] = i; });
    this.stamp = new Uint32Array(nt);
  }

  private cx(x: number): number { return Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.x0) / CELL))); }
  private cy(y: number): number { return Math.max(0, Math.min(this.ny - 1, Math.floor((y - this.y0) / CELL))); }

  /** is something of the level between a and b (the end points themselves excluded) */
  blocked(a: readonly number[], b: readonly number[]): boolean {
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!, dz = b[2]! - a[2]!;
    if (++this.gen === 0xffffffff) { this.stamp.fill(0); this.gen = 1; }
    const g = this.gen;
    // walk the cells crossed by the segment's XY projection
    let x = this.cx(a[0]!), y = this.cy(a[1]!);
    const xe = this.cx(b[0]!), ye = this.cy(b[1]!);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(CELL / dx) : Infinity, tdy = dy !== 0 ? Math.abs(CELL / dy) : Infinity;
    const fx = (a[0]! - this.x0) / CELL - x, fy = (a[1]! - this.y0) / CELL - y;
    let tmx = dx !== 0 ? (dx > 0 ? 1 - fx : fx) * tdx : Infinity;
    let tmy = dy !== 0 ? (dy > 0 ? 1 - fy : fy) * tdy : Infinity;
    for (let guard = 0; guard < 4096; guard++) {
      const c = y * this.nx + x;
      for (let k = this.start[c]!, e = this.start[c + 1]!; k < e; k++) {
        const tri = this.list[k]!;
        if (this.stamp[tri] === g) continue;
        this.stamp[tri] = g;
        if (this.hit(tri, a, dx, dy, dz)) return true;
      }
      if (x === xe && y === ye) break;
      if (tmx < tmy) { if (x === xe) break; x += sx; tmx += tdx; } else { if (y === ye) break; y += sy; tmy += tdy; }
    }
    return false;
  }

  private hit(tri: number, o: readonly number[], dx: number, dy: number, dz: number): boolean {
    this.tested++;
    const p = this.p, i = tri * 9;
    const e1x = p[i + 3]! - p[i]!, e1y = p[i + 4]! - p[i + 1]!, e1z = p[i + 5]! - p[i + 2]!;
    const e2x = p[i + 6]! - p[i]!, e2y = p[i + 7]! - p[i + 1]!, e2z = p[i + 8]! - p[i + 2]!;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) return false;
    const inv = 1 / det;
    const tx = o[0]! - p[i]!, ty = o[1]! - p[i + 1]!, tz = o[2]! - p[i + 2]!;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return false;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) return false;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return t > 1e-3 && t < 0.999;
  }
}
