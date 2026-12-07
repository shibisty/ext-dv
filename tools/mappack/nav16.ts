// Walkable grid of a GoldSrc map from its clip hulls: floors where a crouching player fits, moves between neighbour cells
// (walk ≤ 18 up/down, drop, jump ≤ 54), ladders from func_ladder. Only cells reachable from the spawns are kept.

import { hullContents, type Bsp30 } from './bsp30';

export const STEP = 18, JUMP = 54;
/** 8 directions: dx, dy */
export const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

export interface GridNav {
  cell: number;
  /** world x, y of cell (0, 0) center */
  x0: number; y0: number;
  /** per cell: ix, iy, floor z (rounded) */
  ix: Uint16Array; iy: Uint16Array; z: Int16Array;
  /** 1 = crouch only */
  flags: Uint8Array;
  /** 8-direction masks of possible moves: walk (|dz| ≤ 18), drop, jump */
  walk: Uint8Array; drop: Uint8Array; jump: Uint8Array;
  /** ladders: bottom cell, top cell */
  ladders: [number, number][];
}

/** the cell a move from (a, za) in direction d lands on, following the same rules as the viewer */
export function moveTarget(col: (ix: number, iy: number) => number[] | undefined, zOf: (i: number) => number, ix: number, iy: number, za: number, d: number, kind: 'walk' | 'drop' | 'jump'): number {
  const c = col(ix + DIRS[d]![0], iy + DIRS[d]![1]);
  if (!c) return -1;
  let best = -1, bz = 0;
  for (const j of c) {
    const dz = zOf(j) - za;
    if (kind === 'walk') { if (Math.abs(dz) <= STEP && (best < 0 || Math.abs(dz) < Math.abs(bz))) { best = j; bz = dz; } }
    else if (kind === 'drop') { if (dz < -STEP && (best < 0 || dz > bz)) { best = j; bz = dz; } }
    else if (dz > STEP && dz <= JUMP && (best < 0 || dz < bz)) { best = j; bz = dz; }
  }
  return best;
}

/** player hulls: GoldSrc has a crouch hull (3, origin 18 above the floor) and a standing one (1, 36); Quake only hull 1 (24) */
export interface Hulls { crouch: number; crouchH: number; stand: number; standH: number }
export const GOLDSRC_HULLS: Hulls = { crouch: 3, crouchH: 18, stand: 1, standH: 36 };
export const QUAKE_HULLS: Hulls = { crouch: 1, crouchH: 24, stand: 1, standH: 24 };

/** what the grid needs from a map: a solid test for the two player boxes, bounds, entities, brush models (ladders) */
export interface NavWorld {
  /** is the player box (crouching or standing) at this origin in solid? */
  solid(stand: boolean, x: number, y: number, z: number): boolean;
  mins: ArrayLike<number>; maxs: ArrayLike<number>;
  entities: Record<string, string>[];
  models?: { mins: ArrayLike<number>; maxs: ArrayLike<number> }[];
  /** origin height above the floor of each box */
  crouchH: number; standH: number;
}

export function buildGridNav(b: Bsp30, cell = 16, hulls: Hulls = GOLDSRC_HULLS): GridNav {
  const crouchHead = b.models[0]!.headnodes[hulls.crouch]!, standHead = b.models[0]!.headnodes[hulls.stand]!;
  return buildGridNavFrom({
    solid: (stand, x, y, z) => hullContents(b, stand ? standHead : crouchHead, x, y, z) === -2,
    mins: b.models[0]!.mins, maxs: b.models[0]!.maxs, entities: b.entities, models: b.models, crouchH: hulls.crouchH, standH: hulls.standH,
  }, cell);
}

export function buildGridNavFrom(w: NavWorld, cell = 16): GridNav {
  const crouch = false, stand = true;
  const solid = (h: boolean, x: number, y: number, z: number) => w.solid(h, x, y, z);
  const b = { entities: w.entities, models: w.models ?? [] };
  const hulls = { crouchH: w.crouchH, standH: w.standH };
  const mn = w.mins, mx = w.maxs;
  const x0 = Math.floor(mn[0]! / cell) * cell + cell / 2, y0 = Math.floor(mn[1]! / cell) * cell + cell / 2;
  const nx = Math.ceil((mx[0]! - x0) / cell) + 1, ny = Math.ceil((mx[1]! - y0) / cell) + 1;
  const zTop = mx[2]!, zBot = mn[2]!;
  const cells: { ix: number; iy: number; z: number; crouch: boolean }[] = [];
  const cols = new Map<number, number[]>();
  const key = (ix: number, iy: number) => ix * 65536 + iy;
  const H = hulls.crouchH; // crouch hull: origin above the floor
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      const x = x0 + ix * cell, y = y0 + iy * cell;
      // scan down: empty above solid = a floor under the origin
      let prevEmpty = !solid(crouch, x, y, zTop);
      for (let z = zTop - 8; z >= zBot; z -= 8) {
        const empty = !solid(crouch, x, y, z);
        if (prevEmpty && !empty) {
          // boundary between z (solid) and z+8 (empty): refine
          let lo = z, hi = z + 8;
          for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (solid(crouch, x, y, m)) lo = m; else hi = m; }
          const floor = Math.round(hi - H);
          const standOk = !solid(stand, x, y, floor + hulls.standH + 0.5);
          const list = cols.get(key(ix, iy)) ?? [];
          // floors closer than a crouch height are the same surface sampled twice
          if (!list.some((i) => Math.abs(cells[i]!.z - floor) < 8)) {
            list.push(cells.length);
            cols.set(key(ix, iy), list);
            cells.push({ ix, iy, z: floor, crouch: !standOk });
          }
        }
        prevEmpty = empty;
      }
    }
  }
  const col = (ix: number, iy: number) => cols.get(key(ix, iy));
  const zOf = (i: number) => cells[i]!.z;
  const n = cells.length;
  const walk = new Uint8Array(n), drop = new Uint8Array(n), jump = new Uint8Array(n);
  // clear path from a to b at origin height oz (crouch hull), sampled along the segment
  const clear = (ax: number, ay: number, bx: number, by: number, oz: number) => {
    for (const t of [0.25, 0.5, 0.75, 1]) if (solid(crouch, ax + (bx - ax) * t, ay + (by - ay) * t, oz)) return false;
    return true;
  };
  for (let i = 0; i < n; i++) {
    const c = cells[i]!, ax = x0 + c.ix * cell, ay = y0 + c.iy * cell;
    for (let d = 0; d < 8; d++) {
      const bx = ax + DIRS[d]![0] * cell, by = ay + DIRS[d]![1] * cell;
      const w = moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'walk');
      if (w >= 0 && clear(ax, ay, bx, by, Math.max(c.z, cells[w]!.z) + H + 2)) walk[i]! |= 1 << d;
      const dr = moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'drop');
      if (dr >= 0 && clear(ax, ay, bx, by, c.z + H + 2)) drop[i]! |= 1 << d;
      const j = moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'jump');
      if (j >= 0 && !solid(crouch, ax, ay, cells[j]!.z + H + 2) && clear(ax, ay, bx, by, cells[j]!.z + H + 2)) jump[i]! |= 1 << d;
    }
  }
  // ladders: lowest and highest floors around each func_ladder volume
  const ladders: [number, number][] = [];
  for (const e of b.entities) {
    if (e.classname !== 'func_ladder' || !/^\*\d+$/.test(e.model ?? '')) continue;
    const m = b.models[Number(e.model!.slice(1))];
    if (!m) continue;
    const near = (pad: number) => {
      const out: number[] = [];
      for (let ix = Math.floor((m.mins[0]! - pad - x0) / cell); ix <= Math.ceil((m.maxs[0]! + pad - x0) / cell); ix++)
        for (let iy = Math.floor((m.mins[1]! - pad - y0) / cell); iy <= Math.ceil((m.maxs[1]! + pad - y0) / cell); iy++)
          for (const j of col(ix, iy) ?? []) out.push(j);
      return out;
    };
    const around = near(40);
    let bot = -1, top = -1;
    for (const j of around) {
      const z = cells[j]!.z;
      if (z <= m.mins[2]! + 40 && (bot < 0 || z > cells[bot]!.z)) bot = j;
      if (z >= m.maxs[2]! - 80 && z <= m.maxs[2]! + 40 && (top < 0 || z > cells[top]!.z)) top = j;
    }
    if (bot >= 0 && top >= 0 && cells[top]!.z - cells[bot]!.z > STEP) ladders.push([bot, top]);
  }
  // keep cells reachable from the spawns (roofs, sky and the outside of the map are dropped)
  const adj = (i: number, f: (j: number) => void) => {
    const c = cells[i]!;
    for (let d = 0; d < 8; d++) {
      if (walk[i]! >> d & 1) f(moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'walk'));
      if (drop[i]! >> d & 1) f(moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'drop'));
      if (jump[i]! >> d & 1) f(moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'jump'));
    }
  };
  const ladderOf = new Map<number, number[]>();
  for (const [a, t] of ladders) { (ladderOf.get(a) ?? ladderOf.set(a, []).get(a)!).push(t); (ladderOf.get(t) ?? ladderOf.set(t, []).get(t)!).push(a); }
  const seen = new Uint8Array(n), queue: number[] = [];
  for (const e of b.entities) {
    if (!/^info_player_(start|deathmatch|coop|start2|intermission_never)$|^info_vip_start$|^hostage_entity$|^team_ctf_(red|blue)(player|spawn)$/i.test(e.classname ?? '')) continue;
    const [x, y, z] = (e.origin ?? '0 0 0').split(/\s+/).map(Number) as [number, number, number];
    const c = col(Math.round((x - x0) / cell), Math.round((y - y0) / cell));
    let best = -1;
    for (const j of c ?? []) if (cells[j]!.z <= z && (best < 0 || cells[j]!.z > cells[best]!.z)) best = j;
    if (best >= 0 && !seen[best]) { seen[best] = 1; queue.push(best); }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const visit = (j: number) => { if (j >= 0 && !seen[j]) { seen[j] = 1; queue.push(j); } };
    adj(i, visit);
    for (const t of ladderOf.get(i) ?? []) visit(t);
  }
  // without spawns (odd maps) keep everything
  const keep = queue.length ? seen : new Uint8Array(n).fill(1);
  const remap = new Int32Array(n).fill(-1);
  let m = 0;
  for (let i = 0; i < n; i++) if (keep[i]) remap[i] = m++;
  const out: GridNav = {
    cell, x0, y0, ix: new Uint16Array(m), iy: new Uint16Array(m), z: new Int16Array(m), flags: new Uint8Array(m),
    walk: new Uint8Array(m), drop: new Uint8Array(m), jump: new Uint8Array(m), ladders: [],
  };
  for (let i = 0; i < n; i++) {
    const k = remap[i]!;
    if (k < 0) continue;
    const c = cells[i]!;
    out.ix[k] = c.ix; out.iy[k] = c.iy; out.z[k] = Math.round(c.z); out.flags[k] = c.crouch ? 1 : 0;
    // moves into dropped cells are removed
    let w = 0, dr = 0, j = 0;
    for (let d = 0; d < 8; d++) {
      if (walk[i]! >> d & 1 && remap[moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'walk')]! >= 0) w |= 1 << d;
      if (drop[i]! >> d & 1 && remap[moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'drop')]! >= 0) dr |= 1 << d;
      if (jump[i]! >> d & 1 && remap[moveTarget(col, zOf, c.ix, c.iy, c.z, d, 'jump')]! >= 0) j |= 1 << d;
    }
    out.walk[k] = w; out.drop[k] = dr; out.jump[k] = j;
  }
  for (const [a, t] of ladders) if (remap[a]! >= 0 && remap[t]! >= 0) out.ladders.push([remap[a]!, remap[t]!]);
  return out;
}
