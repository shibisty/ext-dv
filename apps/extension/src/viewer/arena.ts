// Arena shooters (Quake games): teleporters and jump pads of the map, players going through them, shot tracers
// (shotgun pellets, lightning, rails) and flying projectiles (rockets, grenades, nails, plasma).

import { grenadeAt, type Replay, type ReplayEvent, type ReplayMissile, type Vec3 } from '@gdrjs/core';

/** a teleporter or a jump pad from the map pack (tools/mappack/teleports.ts) */
export interface Teleporter {
  kind: 'teleport' | 'push';
  min: [number, number, number];
  max: [number, number, number];
  dest: [number, number, number] | null;
  yaw?: number;
}

type Tele = Extract<ReplayEvent, { type: 'teleport' }>;
type Tracer = Extract<ReplayEvent, { type: 'tracer' }>;

interface ArenaIndex {
  teleports: Tele[];
  tracers: Tracer[];
  missiles: ReplayMissile[];
  /** the longest flight (to search missiles by start time) */
  maxLife: number;
  /** teleports of each player, in time order */
  byPlayer: Map<number, Tele[]>;
}

const cache = new WeakMap<Replay, ArenaIndex>();
function index(rep: Replay): ArenaIndex {
  let x = cache.get(rep);
  if (!x) {
    const teleports: Tele[] = [], tracers: Tracer[] = [];
    for (const e of rep.events) { if (e.type === 'teleport') teleports.push(e); else if (e.type === 'tracer') tracers.push(e); }
    const missiles = [...(rep.missiles ?? [])].sort((a, b) => a.t0 - b.t0);
    let maxLife = 0;
    for (const m of missiles) maxLife = Math.max(maxLife, m.t1 - m.t0);
    const byPlayer = new Map<number, Tele[]>();
    for (const e of teleports) { let l = byPlayer.get(e.player); if (!l) byPlayer.set(e.player, (l = [])); l.push(e); }
    x = { teleports, tracers, missiles, maxLife: maxLife + 0.1, byPlayer };
    cache.set(rep, x);
  }
  return x;
}

function lower<T>(a: T[], t: number, key: (x: T) => number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]!) < t) lo = m + 1; else hi = m; }
  return lo;
}

/** whether the replay has anything for the arena layer */
export function hasArena(rep: Replay): boolean {
  const x = index(rep);
  return x.teleports.length > 0 || x.tracers.length > 0 || x.missiles.length > 0;
}

/** the teleport of a player between two moments (t0, t1], if any: the samples around it must not be blended */
export function teleportBetween(rep: Replay, id: number, t0: number, t1: number): Tele | null {
  const l = index(rep).byPlayer.get(id);
  if (!l) return null;
  const i = lower(l, t0 + 1e-6, (e) => e.t);
  const e = l[i];
  return e && e.t <= t1 ? e : null;
}

/** how long things stay on the map */
export const TRACER_LIFE = 0.5, BEAM_LIFE = 0.12, TELEPORT_LIFE = 1.2;

export interface MissileNow { m: ReplayMissile; pos: Vec3; tail: Vec3[] }

/** what flies and flashes at time t */
export function arenaAt(rep: Replay, t: number): { missiles: MissileNow[]; tracers: { e: Tracer; age: number }[]; teleports: { e: Tele; age: number }[] } {
  const x = index(rep);
  const missiles: MissileNow[] = [];
  for (let i = lower(x.missiles, t - x.maxLife, (m) => m.t0); i < x.missiles.length; i++) {
    const m = x.missiles[i]!;
    if (m.t0 > t) break;
    if (t > m.t1 + 0.05) continue;
    const pos = grenadeAt(m, t);
    if (!pos) continue;
    // the tail: the last 0.12 s of the path
    const tail: Vec3[] = [];
    for (let k = 1; k <= 3; k++) { const q = grenadeAt(m, Math.max(m.t0, t - k * 0.04)); if (q) tail.push(q); }
    missiles.push({ m, pos, tail });
  }
  const tracers: { e: Tracer; age: number }[] = [];
  for (let i = lower(x.tracers, t - TRACER_LIFE, (e) => e.t); i < x.tracers.length; i++) {
    const e = x.tracers[i]!;
    if (e.t > t) break;
    const age = t - e.t;
    if (e.weapon === 'lightning' && age > BEAM_LIFE) continue;
    tracers.push({ e, age });
  }
  const teleports: { e: Tele; age: number }[] = [];
  for (let i = lower(x.teleports, t - TELEPORT_LIFE, (e) => e.t); i < x.teleports.length; i++) {
    const e = x.teleports[i]!;
    if (e.t > t) break;
    teleports.push({ e, age: t - e.t });
  }
  return { missiles, tracers, teleports };
}

/** colours of the weapons' shots and projectiles (the game's own effects) */
export function weaponColor(w: string): string {
  if (/rocket|bfg/.test(w)) return '#ff8a3d';
  if (/grenade|prox/.test(w)) return '#9be15d';
  if (/nail|etf|chaingun|machinegun|vulcan/.test(w)) return '#e8d27a';
  if (/lightning|plasma_beam|heatbeam/.test(w)) return '#8ad8ff';
  if (/rail/.test(w)) return '#5bd2ff';
  if (/plasma|hyperblaster|blaster|laser/.test(w)) return '#7aa8ff';
  if (/shotgun/.test(w)) return '#ffe3a3';
  return '#ffffff';
}

/** a teleporter's trigger centre (at the floor of the volume) */
export function teleCenter(tp: Teleporter): Vec3 {
  return [(tp.min[0] + tp.max[0]) / 2, (tp.min[1] + tp.max[1]) / 2, tp.min[2]];
}
