// Navigation graph for paths between players: from the map pack (GoldSrc walk grid, CS2 nav areas) or, without one,
// from the players' own movement in the demo. A* by travel time; distances and times in 3D (stairs, drops, jumps, ladders).

import { PF, type Replay } from '@gdrjs/core';
import type { AreaNavData, GridNavData } from './mappack';

export enum Move { Walk = 0, Drop = 1, Jump = 2, Ladder = 3 }

export interface NavGraph {
  source: 'grid' | 'areas' | 'moves';
  n: number;
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** CSR adjacency: edges of node i are start[i] … start[i+1]−1 */
  start: Uint32Array; to: Uint32Array; kind: Uint8Array;
  /** optional crossing point of each edge (x, y, z); NaN = go straight to the target node */
  portal: Float32Array | null;
  /** nearest node to a point (−1 if none within reach) */
  locate(x: number, y: number, z: number): number;
  /** can a player walk straight from a to b (both on the floor)? used to shorten paths */
  straight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** footprint polygons for drawing (areas) or the grid cell size */
  cell?: number;
}

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
const STEP = 18, JUMP = 54;

class Builder {
  start: number[] = [0]; to: number[] = []; kind: number[] = []; portal: number[] = [];
  edge(t: number, k: Move, p?: [number, number, number]): void { this.to.push(t); this.kind.push(k); this.portal.push(p ? p[0] : NaN, p ? p[1] : NaN, p ? p[2] : NaN); }
  close(): void { this.start.push(this.to.length); }
}

// ---------- GoldSrc grid ----------
export function gridGraph(g: GridNavData): NavGraph {
  const n = g.z.length, cell = g.cell;
  const cols = new Map<number, number[]>();
  const key = (ix: number, iy: number) => ix * 65536 + iy;
  for (let i = 0; i < n; i++) { const k = key(g.ix[i]!, g.iy[i]!); (cols.get(k) ?? cols.set(k, []).get(k)!).push(i); }
  const col = (ix: number, iy: number) => cols.get(key(ix, iy));
  // the same rules as tools/mappack/nav16.ts
  const target = (i: number, d: number, kind: Move): number => {
    const c = col(g.ix[i]! + DIRS[d]![0], g.iy[i]! + DIRS[d]![1]);
    if (!c) return -1;
    const za = g.z[i]!;
    let best = -1, bz = 0;
    for (const j of c) {
      const dz = g.z[j]! - za;
      if (kind === Move.Walk) { if (Math.abs(dz) <= STEP && (best < 0 || Math.abs(dz) < Math.abs(bz))) { best = j; bz = dz; } }
      else if (kind === Move.Drop) { if (dz < -STEP && (best < 0 || dz > bz)) { best = j; bz = dz; } }
      else if (dz > STEP && dz <= JUMP && (best < 0 || dz < bz)) { best = j; bz = dz; }
    }
    return best;
  };
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = g.x0 + g.ix[i]! * cell; y[i] = g.y0 + g.iy[i]! * cell; z[i] = g.z[i]!; }
  const ladderOf = new Map<number, number[]>();
  for (const [a, b] of g.ladders) { (ladderOf.get(a) ?? ladderOf.set(a, []).get(a)!).push(b); (ladderOf.get(b) ?? ladderOf.set(b, []).get(b)!).push(a); }
  const B = new Builder();
  for (let i = 0; i < n; i++) {
    for (let d = 0; d < 8; d++) {
      if (g.walk[i]! >> d & 1) { const t = target(i, d, Move.Walk); if (t >= 0) B.edge(t, Move.Walk); }
      if (g.drop[i]! >> d & 1) { const t = target(i, d, Move.Drop); if (t >= 0) B.edge(t, Move.Drop); }
      if (g.jump[i]! >> d & 1) { const t = target(i, d, Move.Jump); if (t >= 0) B.edge(t, Move.Jump); }
    }
    for (const t of ladderOf.get(i) ?? []) B.edge(t, Move.Ladder);
    B.close();
  }
  const locate = (px: number, py: number, pz: number): number => {
    const cx = Math.round((px - g.x0) / cell), cy = Math.round((py - g.y0) / cell);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 4 && best < 0; r++) {
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        for (const j of col(cx + dx, cy + dy) ?? []) {
          // a player's origin is on the floor (z) or up to a jump above it; below the floor counts more
          const dz = pz - z[j]!;
          const d = Math.hypot(x[j]! - px, y[j]! - py) + (dz < -8 ? -dz * 4 : Math.max(0, dz - 40) * 2);
          if (d < bd) { bd = d; best = j; }
        }
      }
    }
    return best;
  };
  const floorAt = (px: number, py: number, pz: number): number | null => {
    const c = col(Math.round((px - g.x0) / cell), Math.round((py - g.y0) / cell));
    if (!c) return null;
    let best: number | null = null;
    for (const j of c) if (Math.abs(g.z[j]! - pz) <= STEP + 2 && (best === null || Math.abs(g.z[j]! - pz) < Math.abs(best - pz))) best = g.z[j]!;
    return best;
  };
  return {
    source: 'grid', n, x, y, z, cell,
    start: Uint32Array.from(B.start), to: Uint32Array.from(B.to), kind: Uint8Array.from(B.kind), portal: null,
    locate, straight: (ax, ay, az, bx, by, bz) => straightOnFloor(floorAt, ax, ay, az, bx, by, bz, cell / 2),
  };
}

/** walk along a segment in small steps; every step must stand on a floor that is a stair step from the previous */
function straightOnFloor(floorAt: (x: number, y: number, z: number) => number | null, ax: number, ay: number, az: number, bx: number, by: number, bz: number, step: number): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(len / step));
  let z = az;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const f = floorAt(ax + (bx - ax) * t, ay + (by - ay) * t, z);
    if (f === null) return false;
    z = f;
  }
  return Math.abs(z - bz) <= STEP + 2;
}

// ---------- CS2 nav areas ----------
export function areaGraph(a: AreaNavData): NavGraph {
  const n = a.polyStart.length - 1, C = a.corners;
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  const minX = new Float32Array(n), minY = new Float32Array(n), maxX = new Float32Array(n), maxY = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0, sz = 0, k = 0;
    minX[i] = minY[i] = Infinity; maxX[i] = maxY[i] = -Infinity;
    for (let p = a.polyStart[i]!; p < a.polyStart[i + 1]!; p++, k++) {
      const c = a.polyIdx[p]! * 3, cx = C[c]!, cy = C[c + 1]!;
      sx += cx; sy += cy; sz += C[c + 2]!;
      if (cx < minX[i]!) minX[i] = cx; if (cx > maxX[i]!) maxX[i] = cx; if (cy < minY[i]!) minY[i] = cy; if (cy > maxY[i]!) maxY[i] = cy;
    }
    x[i] = sx / k; y[i] = sy / k; z[i] = sz / k;
  }
  // spatial bins of 256 units for point location
  const BIN = 256, bins = new Map<number, number[]>();
  const bk = (bx: number, by: number) => (bx + 4096) * 8192 + (by + 4096);
  for (let i = 0; i < n; i++) for (let bx = Math.floor(minX[i]! / BIN); bx <= Math.floor(maxX[i]! / BIN); bx++) for (let by = Math.floor(minY[i]! / BIN); by <= Math.floor(maxY[i]! / BIN); by++) {
    const k = bk(bx, by);
    (bins.get(k) ?? bins.set(k, []).get(k)!).push(i);
  }
  /** height of area i's plane at (px, py) (polygon fan), null when outside */
  const inside = (i: number, px: number, py: number): number | null => {
    const s = a.polyStart[i]!, e = a.polyStart[i + 1]!;
    let ins = false;
    for (let p = s, q = e - 1; p < e; q = p++) {
      const ci = a.polyIdx[p]! * 3, cj = a.polyIdx[q]! * 3;
      const xi = C[ci]!, yi = C[ci + 1]!, xj = C[cj]!, yj = C[cj + 1]!;
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) ins = !ins;
    }
    if (!ins) return null;
    // plane through the first three corners
    const c0 = a.polyIdx[s]! * 3, c1 = a.polyIdx[s + 1]! * 3, c2 = a.polyIdx[s + 2]! * 3;
    const ux = C[c1]! - C[c0]!, uy = C[c1 + 1]! - C[c0 + 1]!, uz = C[c1 + 2]! - C[c0 + 2]!;
    const vx = C[c2]! - C[c0]!, vy = C[c2 + 1]! - C[c0 + 1]!, vz = C[c2 + 2]! - C[c0 + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(nz) < 1e-6) return z[i]!;
    return C[c0 + 2]! - (nx * (px - C[c0]!) + ny * (py - C[c0 + 1]!)) / nz;
  };
  const B = new Builder();
  const ladderOf = new Map<number, { t: number; p: [number, number, number] }[]>();
  for (const l of a.ladders) for (const b of l.bottomAreas) for (const t of l.topAreas) {
    (ladderOf.get(b) ?? ladderOf.set(b, []).get(b)!).push({ t, p: [l.bottom[0]!, l.bottom[1]!, l.bottom[2]!] });
    (ladderOf.get(t) ?? ladderOf.set(t, []).get(t)!).push({ t: b, p: [l.top[0]!, l.top[1]!, l.top[2]!] });
  }
  for (let i = 0; i < n; i++) {
    const s = a.polyStart[i]!, k = a.polyStart[i + 1]! - s;
    for (let side = 0; side < k; side++) {
      const c0 = a.polyIdx[s + side]! * 3, c1 = a.polyIdx[s + (side + 1) % k]! * 3;
      const px = (C[c0]! + C[c1]!) / 2, py = (C[c0 + 1]! + C[c1 + 1]!) / 2, pz = (C[c0 + 2]! + C[c1 + 2]!) / 2;
      for (let e = a.connStart[s + side]!; e < a.connStart[s + side + 1]!; e++) {
        const t = a.connTo[e]!;
        const zt = inside(t, px, py) ?? z[t]!;
        const dz = zt - pz;
        B.edge(t, dz > STEP + 2 ? Move.Jump : dz < -STEP - 2 ? Move.Drop : Move.Walk, [px, py, pz]);
      }
    }
    for (const l of ladderOf.get(i) ?? []) B.edge(l.t, Move.Ladder, l.p);
    B.close();
  }
  const candidates = (px: number, py: number) => bins.get(bk(Math.floor(px / BIN), Math.floor(py / BIN))) ?? [];
  const locate = (px: number, py: number, pz: number): number => {
    let best = -1, bd = Infinity;
    for (const i of candidates(px, py)) {
      const h = inside(i, px, py);
      if (h === null) continue;
      const dz = pz - h, d = dz < -8 ? -dz * 4 : Math.max(0, dz - 40) * 2 + Math.abs(dz) * 0.1;
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0 && bd < 200) return best;
    // off the mesh (a box, an edge): the nearest center
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(x[i]! - px, y[i]! - py) + Math.abs(z[i]! - pz) * 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const floorAt = (px: number, py: number, pz: number): number | null => {
    let best: number | null = null;
    for (const i of candidates(px, py)) {
      const h = inside(i, px, py);
      if (h !== null && Math.abs(h - pz) <= STEP + 2 && (best === null || Math.abs(h - pz) < Math.abs(best - pz))) best = h;
    }
    return best;
  };
  return {
    source: 'areas', n, x, y, z,
    start: Uint32Array.from(B.start), to: Uint32Array.from(B.to), kind: Uint8Array.from(B.kind), portal: Float32Array.from(B.portal),
    locate, straight: (ax, ay, az, bx, by, bz) => straightOnFloor(floorAt, ax, ay, az, bx, by, bz, 8),
  };
}

// ---------- fallback: where players went in this demo ----------
export function movesGraph(rep: Replay, cell = 32): NavGraph {
  const nodes = new Map<string, number>();
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], cnt: number[] = [];
  const edges = new Map<number, Map<number, Move>>();
  const node = (px: number, py: number, pz: number): number => {
    const k = `${Math.round(px / cell)},${Math.round(py / cell)},${Math.round(pz / 48)}`;
    let i = nodes.get(k);
    if (i === undefined) { i = xs.length; nodes.set(k, i); xs.push(0); ys.push(0); zs.push(0); cnt.push(0); }
    xs[i]! += px; ys[i]! += py; zs[i]! += pz; cnt[i]!++;
    return i;
  };
  for (const tr of rep.tracks) {
    let prev = -1, px = 0, py = 0, pz = 0;
    for (let f = 0; f < rep.frames.count; f++) {
      if ((tr.flags[f]! & (PF.Present | PF.Alive)) !== (PF.Present | PF.Alive)) { prev = -1; continue; }
      const x = tr.x[f]!, y = tr.y[f]!, z = tr.z[f]!;
      if (x === 0 && y === 0) { prev = -1; continue; }
      const i = node(x, y, z);
      if (prev >= 0 && i !== prev && Math.hypot(x - px, y - py) < cell * 4) {
        const dz = z - pz;
        const k: Move = dz < -STEP * 2 ? Move.Drop : dz > STEP * 2 && Math.hypot(x - px, y - py) < 24 ? Move.Ladder : dz > STEP * 2 ? Move.Jump : Move.Walk;
        (edges.get(prev) ?? edges.set(prev, new Map()).get(prev)!).set(i, k);
        // level moves work both ways
        if (k === Move.Walk) (edges.get(i) ?? edges.set(i, new Map()).get(i)!).set(prev, Move.Walk);
        if (k === Move.Ladder) (edges.get(i) ?? edges.set(i, new Map()).get(i)!).set(prev, Move.Ladder);
      }
      prev = i; px = x; py = y; pz = z;
    }
  }
  const n = xs.length;
  const x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = xs[i]! / cnt[i]!; y[i] = ys[i]! / cnt[i]!; z[i] = zs[i]! / cnt[i]!; }
  const B = new Builder();
  for (let i = 0; i < n; i++) { for (const [t, k] of edges.get(i) ?? []) B.edge(t, k); B.close(); }
  const bins = new Map<string, number[]>();
  for (let i = 0; i < n; i++) { const k = `${Math.floor(x[i]! / 128)},${Math.floor(y[i]! / 128)}`; (bins.get(k) ?? bins.set(k, []).get(k)!).push(i); }
  const near = (px: number, py: number, r: number, f: (i: number) => void) => {
    for (let bx = Math.floor((px - r) / 128); bx <= Math.floor((px + r) / 128); bx++) for (let by = Math.floor((py - r) / 128); by <= Math.floor((py + r) / 128); by++) for (const i of bins.get(`${bx},${by}`) ?? []) f(i);
  };
  return {
    source: 'moves', n, x, y, z, cell,
    start: Uint32Array.from(B.start), to: Uint32Array.from(B.to), kind: Uint8Array.from(B.kind), portal: null,
    locate: (px, py, pz) => {
      let best = -1, bd = Infinity;
      near(px, py, 256, (i) => { const d = Math.hypot(x[i]! - px, y[i]! - py) + Math.abs(z[i]! - pz) * 3; if (d < bd) { bd = d; best = i; } });
      return best;
    },
    straight: (ax, ay, az, bx, by, bz) => {
      // only along cells that players have stood on
      const len = Math.hypot(bx - ax, by - ay), steps = Math.max(1, Math.ceil(len / (cell / 2)));
      for (let k = 1; k < steps; k++) {
        const t = k / steps, px = ax + (bx - ax) * t, py = ay + (by - ay) * t, pz = az + (bz - az) * t;
        let ok = false;
        near(px, py, cell, (i) => { if (!ok && Math.hypot(x[i]! - px, y[i]! - py) < cell * 0.75 && Math.abs(z[i]! - pz) < 40) ok = true; });
        if (!ok) return false;
      }
      return Math.abs(az - bz) < 40;
    },
  };
}

// ---------- speeds ----------
/** max running speed with a weapon in hands (units/s): CS:GO / CS2 */
const SPEED_CS2: Record<string, number> = {
  knife: 250, c4: 250, hegrenade: 245, flashbang: 245, smokegrenade: 245, molotov: 245, incgrenade: 245, decoy: 245, zeus: 220,
  glock: 240, usp_s: 240, hkp2000: 240, p250: 240, fiveseven: 240, tec9: 240, cz75a: 240, elite: 240, deagle: 230, revolver: 220,
  mac10: 240, mp9: 240, mp7: 220, mp5sd: 235, ump45: 230, p90: 230, bizon: 240,
  nova: 220, xm1014: 215, mag7: 225, sawedoff: 210, m249: 195, negev: 150,
  famas: 220, galilar: 215, ak47: 215, m4a1: 225, m4a4: 225, m4a1_s: 225, sg556: 210, aug: 220, ssg08: 230, awp: 200, g3sg1: 215, scar20: 215,
};
/** CS 1.6 / CS:S */
const SPEED_CS16: Record<string, number> = {
  knife: 250, c4: 250, hegrenade: 250, flashbang: 250, smokegrenade: 250,
  glock: 250, usp: 250, p228: 250, deagle: 250, fiveseven: 250, elite: 250,
  mac10: 250, tmp: 250, mp5: 250, ump45: 250, p90: 245, m3: 230, xm1014: 240, m249: 220,
  galil: 240, famas: 240, ak47: 221, m4a1: 230, sg552: 235, aug: 240, scout: 260, awp: 210, g3sg1: 210, sg550: 210,
};
export const WALK_FACTOR = 0.52, LADDER_SPEED = 200, GRAVITY = 800;

export function runSpeed(game: string, weapon: string): number {
  const t = game === 'cs16' || game === 'czero' || game === 'css' ? SPEED_CS16 : SPEED_CS2;
  return t[weapon] ?? 250;
}

// ---------- search ----------
export interface PathResult {
  points: [number, number, number][];
  /** move kind of the segment that ends at points[i] (0 for the first) */
  kinds: Move[];
  /** 3D length along the path, horizontal length, height change */
  length: number; horizontal: number; climb: number; descent: number;
  /** seconds running and walking (shift) */
  run: number; walk: number;
  speed: number;
}

/** time of one move at speed v */
function moveTime(kind: Move, h: number, dz: number, v: number): number {
  switch (kind) {
    case Move.Ladder: return Math.abs(dz) / LADDER_SPEED + h / v;
    case Move.Drop: return h / v + Math.sqrt((2 * Math.max(0, -dz)) / GRAVITY);
    case Move.Jump: return h / v + 0.35;
    default: return h / v;
  }
}

class Heap {
  k: number[] = []; v: number[] = [];
  push(key: number, val: number): void {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p]! <= key) break; k[i] = k[p]!; v[i] = v[p]!; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const k = this.k, v = this.v, top = v[0]!, lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mk = lk;
        if (l < k.length && k[l]! < mk) { m = l; mk = k[l]!; }
        if (r < k.length && k[r]! < mk) { m = r; mk = k[r]!; }
        if (m === i) break;
        k[i] = k[m]!; v[i] = v[m]!; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
  get size(): number { return this.k.length; }
}

/** fastest path from point a to point b at running speed v; null when b cannot be reached */
export function findPath(g: NavGraph, a: [number, number, number], b: [number, number, number], v: number): PathResult | null {
  const s = g.locate(a[0], a[1], a[2]), t = g.locate(b[0], b[1], b[2]);
  if (s < 0 || t < 0) return null;
  const n = g.n;
  const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), prevEdge = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const H = (i: number) => Math.hypot(g.x[i]! - g.x[t]!, g.y[i]! - g.y[t]!) / 260;
  const heap = new Heap();
  cost[s] = 0;
  heap.push(H(s), s);
  while (heap.size) {
    const i = heap.pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (i === t) break;
    for (let e = g.start[i]!; e < g.start[i + 1]!; e++) {
      const j = g.to[e]!;
      if (closed[j]) continue;
      const P = g.portal;
      let h: number, dz = g.z[j]! - g.z[i]!;
      if (P && !Number.isNaN(P[e * 3]!)) h = Math.hypot(P[e * 3]! - g.x[i]!, P[e * 3 + 1]! - g.y[i]!) + Math.hypot(g.x[j]! - P[e * 3]!, g.y[j]! - P[e * 3 + 1]!);
      else h = Math.hypot(g.x[j]! - g.x[i]!, g.y[j]! - g.y[i]!);
      if (g.kind[e] === Move.Ladder) dz = dz || 1;
      const c = cost[i]! + moveTime(g.kind[e]! as Move, h, dz, v);
      if (c < cost[j]!) { cost[j] = c; prev[j] = i; prevEdge[j] = e; heap.push(c + H(j), j); }
    }
  }
  if (!Number.isFinite(cost[t]!)) return null;
  // nodes and crossing points from a to b
  const chain: number[] = [];
  for (let i = t; i >= 0; i = prev[i]!) chain.push(i);
  chain.reverse();
  let pts: [number, number, number][] = [[a[0], a[1], g.z[s]!]];
  let kinds: Move[] = [Move.Walk];
  for (let k = 1; k < chain.length; k++) {
    const j = chain[k]!, e = prevEdge[j]!, P = g.portal, kind = g.kind[e]! as Move;
    if (P && !Number.isNaN(P[e * 3]!)) { pts.push([P[e * 3]!, P[e * 3 + 1]!, P[e * 3 + 2]!]); kinds.push(kind === Move.Ladder ? Move.Walk : kind); }
    pts.push([g.x[j]!, g.y[j]!, g.z[j]!]); kinds.push(kind);
  }
  pts.push([b[0], b[1], g.z[t]!]); kinds.push(Move.Walk);
  // shorten: skip points while a straight walk is possible (not across drops, jumps and ladders)
  const outP: [number, number, number][] = [pts[0]!], outK: Move[] = [Move.Walk];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1;
    for (let k = pts.length - 1; k > i + 1; k--) {
      let plain = true;
      for (let q = i + 1; q <= k; q++) if (kinds[q] !== Move.Walk) { plain = false; break; }
      if (plain && g.straight(pts[i]![0], pts[i]![1], pts[i]![2], pts[k]![0], pts[k]![1], pts[k]![2])) { j = k; break; }
    }
    outP.push(pts[j]!); outK.push(kinds[j]!);
    i = j;
  }
  pts = outP; kinds = outK;
  let length = 0, horizontal = 0, climb = 0, descent = 0, run = 0, walk = 0;
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k - 1]!, q = pts[k]!;
    const h = Math.hypot(q[0] - p[0], q[1] - p[1]), dz = q[2] - p[2];
    length += Math.hypot(h, dz); horizontal += h;
    if (dz > 0) climb += dz; else descent -= dz;
    run += moveTime(kinds[k]!, h, dz, v);
    walk += moveTime(kinds[k]!, h, dz, v * WALK_FACTOR);
  }
  return { points: pts, kinds, length, horizontal, climb, descent, run, walk, speed: v };
}
