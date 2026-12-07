// Replay state at an arbitrary time: interpolated player positions, live scoreboard, round lookup, active effects.

import { PF, frameAt, grenadeAt, lerpAngle, type GrenadeKind, type Replay, type ReplayEvent, type ReplayGrenade, type Round, type TeamId, type Vec3 } from '@gdrjs/core';
import { teleportBetween } from './arena';

export interface PlayerNow {
  id: number;
  x: number; y: number; z: number;
  yaw: number;
  /** degrees, positive looking down */
  pitch: number;
  hp: number; armor: number; money: number;
  flags: number;
  team: TeamId;
  weapon: string;
}

/** state of a player at time t (positions and angles interpolated between samples) */
export function playerAt(rep: Replay, id: number, t: number, i0 = frameAt(rep.frames, t)): PlayerNow | null {
  const tr = rep.tracks[id];
  if (!tr || i0 < 0) return null;
  const f = tr.flags[i0]!;
  if (!(f & PF.Present)) return null;
  const i1 = Math.min(rep.frames.count - 1, i0 + 1);
  let k = 0;
  if (i1 !== i0 && tr.flags[i1]! & PF.Present && (tr.flags[i1]! & PF.Alive) === (f & PF.Alive)) {
    const t0 = rep.frames.time[i0]!, t1 = rep.frames.time[i1]!;
    k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
    // teleports (respawn, round restart): do not slide across the map; teleporters with a known moment are handled below
    const dx = tr.x[i1]! - tr.x[i0]!, dy = tr.y[i1]! - tr.y[i0]!;
    if (dx * dx + dy * dy > 400 * 400 && !teleportBetween(rep, id, rep.frames.time[i0]!, rep.frames.time[i1]!)) k = 0;
  }
  const L = (a: Float32Array) => a[i0]! + (a[i1]! - a[i0]!) * k;
  let x = L(tr.x), y = L(tr.y), z = L(tr.z);
  // a teleporter between the two samples: up to it the player moves to its entrance, then on from its exit
  if (i1 !== i0 && k > 0) {
    const t0 = rep.frames.time[i0]!, t1 = rep.frames.time[i1]!;
    const tp = teleportBetween(rep, id, t0, t1);
    if (tp) {
      if (t < tp.t) {
        const q = tp.t > t0 ? (t - t0) / (tp.t - t0) : 1;
        x = tr.x[i0]! + (tp.from[0] - tr.x[i0]!) * q; y = tr.y[i0]! + (tp.from[1] - tr.y[i0]!) * q; z = tr.z[i0]! + (tp.from[2] - tr.z[i0]!) * q;
      } else {
        const q = t1 > tp.t ? (t - tp.t) / (t1 - tp.t) : 1;
        x = tp.to[0] + (tr.x[i1]! - tp.to[0]) * q; y = tp.to[1] + (tr.y[i1]! - tp.to[1]) * q; z = tp.to[2] + (tr.z[i1]! - tp.to[2]) * q;
      }
    }
  }
  return {
    id, x, y, z,
    yaw: lerpAngle(tr.yaw[i0]!, tr.yaw[i1]!, k),
    pitch: L(tr.pitch),
    hp: tr.hp[i0]!, armor: tr.armor[i0]!, money: tr.money[i0]!,
    flags: f, team: tr.team[i0]! as TeamId,
    weapon: rep.strings[tr.weapon[i0]!] ?? '',
  };
}

export interface LiveStats { kills: number; deaths: number; assists: number; hs: number }

/** scoreboard values at time t (from kill events) */
const killCache = new WeakMap<Replay, Extract<ReplayEvent, { type: 'kill' }>[]>();
export function statsAt(rep: Replay, t: number): LiveStats[] {
  const out = rep.players.map(() => ({ kills: 0, deaths: 0, assists: 0, hs: 0 }));
  let kills = killCache.get(rep);
  if (!kills) { kills = rep.events.filter((e): e is Extract<ReplayEvent, { type: 'kill' }> => e.type === 'kill'); killCache.set(rep, kills); }
  for (const e of kills) {
    if (e.t > t) break;
    const v = out[e.victim];
    if (v) v.deaths++;
    if (e.killer !== undefined && e.killer !== e.victim) {
      const k = out[e.killer];
      const tk = rep.players[e.killer]?.team !== undefined && rep.players[e.killer]!.team === rep.players[e.victim]?.team && rep.players[e.victim]!.team >= 2;
      if (k) { k.kills += tk ? -1 : 1; if (e.headshot && !tk) k.hs++; }
    }
    if (e.assister !== undefined) { const a = out[e.assister]; if (a) a.assists++; }
  }
  return out;
}

/** the round that contains t (or the last one that started before t) */
export function roundAt(rep: Replay, t: number): Round | null {
  let r: Round | null = null;
  for (const x of rep.rounds) { if (x.start <= t + 1e-3) r = x; else break; }
  return r;
}

/** start of the round window used for "dead players", bombs and grenades */
export function roundWindowStart(rep: Replay, t: number): number {
  const r = roundAt(rep, t);
  if (!r) return 0;
  return r.end !== undefined && t > r.end + 8 ? r.end + 8 : r.start;
}

/** a grenade going off: from a game event, from the projectile, or both */
export interface Detonation { kind: GrenadeKind; pos: Vec3; t: number; end: number; thrower?: number }

export interface Flight { g: ReplayGrenade; pos: Vec3; /** 0..1 fade of the drawn path after landing */ fade: number; landed: boolean }

export interface Effects {
  /** smoke clouds with seconds left */
  smokes: { pos: Vec3; age: number; left: number; dur: number }[];
  fires: { pos: Vec3; age: number; left: number }[];
  flashes: { pos: Vec3; age: number }[];
  hes: { pos: Vec3; age: number }[];
  decoys: { pos: Vec3; age: number; left: number }[];
  flights: Flight[];
  items: { name: string; pos: Vec3; t0: number }[];
  bomb: { pos: Vec3; state: 'planted' | 'dropped' } | null;
  deaths: { pos: Vec3; victim: number; age: number }[];
  kills: (Extract<ReplayEvent, { type: 'kill' }> & { age: number })[];
}

/** default effect lengths (seconds) when the demo does not tell */
export const DUR: Record<GrenadeKind, number> = { smoke: 18, molotov: 7, flash: 0.6, he: 0.8, decoy: 15 };
const SMOKE_DUR: Record<string, number> = { cs16: 19, czero: 19, css: 27, csgo: 18, cs2: 21 };

/** smoke cloud radius in world units (approximate, per game) */
export function smokeRadius(rep: Replay): number {
  return ({ cs16: 115, czero: 115, css: 130, csgo: 144, cs2: 144 } as Record<string, number>)[rep.info.game] ?? 144;
}

function lastPoint(g: ReplayGrenade): Vec3 {
  const p = g.path, n = p.length;
  return [p[n - 3]!, p[n - 2]!, p[n - 1]!];
}

/** when the grenade went off by its projectile alone */
function projectileStart(g: ReplayGrenade): number {
  if (g.effectStart !== undefined) return g.effectStart;
  // HE, flash and molotov projectiles vanish when they go off; smokes and decoys stay where they landed
  return g.kind === 'smoke' || g.kind === 'decoy' ? g.t1 : g.tEnd;
}

function projectileEnd(g: ReplayGrenade, start: number, dflt: number): number {
  if (g.effectEnd !== undefined) return g.effectEnd;
  if ((g.kind === 'smoke' || g.kind === 'decoy') && g.tEnd - start > 3) return g.tEnd;
  return start + dflt;
}

const detCache = new WeakMap<Replay, Detonation[]>();

/** all detonations of the replay, sorted by time (events matched with projectiles when both exist) */
export function detonations(rep: Replay): Detonation[] {
  const hit = detCache.get(rep);
  if (hit) return hit;
  const smokeDur = SMOKE_DUR[rep.info.game] ?? DUR.smoke;
  const dflt = (k: GrenadeKind) => (k === 'smoke' ? smokeDur : DUR[k]);
  const out: Detonation[] = [];
  const used = new Set<ReplayGrenade>();
  const grenades = rep.grenades ?? [];
  for (const e of rep.events) {
    if (e.type !== 'grenade') continue;
    // the projectile of this event: same kind, landed close, around the same time
    let best: ReplayGrenade | undefined, bd = 250;
    for (const g of grenades) {
      if (g.kind !== e.kind || used.has(g) || g.t0 > e.t + 0.5 || g.tEnd < e.t - 3) continue;
      const lp = lastPoint(g);
      const d = Math.hypot(lp[0] - e.pos[0], lp[1] - e.pos[1]);
      if (d < bd) { bd = d; best = g; }
    }
    if (best) used.add(best);
    const end = best ? projectileEnd(best, e.t, dflt(e.kind)) : e.t + dflt(e.kind);
    out.push({ kind: e.kind, pos: e.pos, t: e.t, end: Math.max(end, e.t + 0.3), thrower: e.player ?? best?.thrower });
  }
  for (const g of grenades) {
    if (used.has(g)) continue;
    const t = projectileStart(g);
    out.push({ kind: g.kind, pos: lastPoint(g), t, end: Math.max(projectileEnd(g, t, dflt(g.kind)), t + 0.3), thrower: g.thrower });
  }
  out.sort((a, b) => a.t - b.t);
  detCache.set(rep, out);
  return out;
}

/** first index with key(x) >= v in a list sorted by key */
export function lowerBound<T>(a: readonly T[], v: number, key: (x: T) => number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (key(a[m]!) < v) lo = m + 1; else hi = m; }
  return lo;
}

interface TimeIndex { grenades: ReplayGrenade[]; items: Replay['items']; maxNadeLife: number }
const tIndex = new WeakMap<Replay, TimeIndex>();
/** grenades and ground items sorted by start, with their longest lifetimes (to search by time instead of scanning) */
function timeIndex(rep: Replay): TimeIndex {
  let x = tIndex.get(rep);
  if (!x) {
    const grenades = [...(rep.grenades ?? [])].sort((a, b) => a.t0 - b.t0);
    const items = [...(rep.items ?? [])].sort((a, b) => a.t0 - b.t0);
    let maxNadeLife = 0;
    for (const g of grenades) maxNadeLife = Math.max(maxNadeLife, Math.max(g.tEnd, g.t1) - g.t0 + 2);
    x = { grenades, items, maxNadeLife };
    tIndex.set(rep, x);
  }
  return x;
}

const itemWin = new WeakMap<Replay, Map<number, Replay['items']>>();
/** ground items that exist at some moment of the round window starting at `since` (cached per window) */
function itemsOfWindow(rep: Replay, ix: TimeIndex, since: number): Replay['items'] {
  let m = itemWin.get(rep);
  if (!m) itemWin.set(rep, (m = new Map()));
  let l = m.get(since);
  if (!l) {
    const next = rep.rounds.find((r) => r.start > since + 1)?.start ?? Infinity;
    l = ix.items.filter((it) => it.t1 > since && it.t0 < next + 10);
    m.set(since, l);
  }
  return l;
}

/** effects active at time t */
export function effectsAt(rep: Replay, t: number): Effects {
  const out: Effects = { smokes: [], fires: [], flashes: [], hes: [], decoys: [], flights: [], items: [], bomb: null, deaths: [], kills: [] };
  const since = roundWindowStart(rep, t);
  const dets = detonations(rep);
  for (let i = lowerBound(dets, since - 30, (d) => d.t); i < dets.length; i++) {
    const d = dets[i]!;
    if (d.t > t) break;
    if (d.end < t || d.t < since - 30) continue;
    const age = t - d.t, left = d.end - t;
    if (d.kind === 'smoke') out.smokes.push({ pos: d.pos, age, left, dur: d.end - d.t });
    else if (d.kind === 'molotov') out.fires.push({ pos: d.pos, age, left });
    else if (d.kind === 'flash') out.flashes.push({ pos: d.pos, age });
    else if (d.kind === 'he') out.hes.push({ pos: d.pos, age });
    else out.decoys.push({ pos: d.pos, age, left });
  }
  const ix = timeIndex(rep);
  for (let i = lowerBound(ix.grenades, t - ix.maxNadeLife, (g) => g.t0); i < ix.grenades.length; i++) {
    const g = ix.grenades[i]!;
    if (g.t0 > t) break;
    // the path stays visible for 2 s after the grenade went off (or landed, for smokes and decoys)
    const off = g.kind === 'smoke' || g.kind === 'decoy' ? g.t1 : g.tEnd;
    if (t > off + 2) continue;
    const pos = grenadeAt(g, Math.min(t, g.t1));
    if (!pos) continue;
    out.flights.push({ g, pos, landed: t > g.t1, fade: t <= off ? 1 : 1 - (t - off) / 2 });
  }
  for (const it of itemsOfWindow(rep, ix, since)) {
    if (it.t0 > t) break;
    if (t < it.t1) out.items.push({ name: it.name, pos: it.pos, t0: it.t0 });
  }
  let bomb: Effects['bomb'] = null;
  for (let i = lowerBound(rep.events, since, (e) => e.t); i < rep.events.length; i++) {
    const e = rep.events[i]!;
    if (e.t > t) break;
    const age = t - e.t;
    if (e.type === 'kill') {
      if (e.pos) out.deaths.push({ pos: e.pos, victim: e.victim, age });
      if (age < 6) out.kills.push({ ...e, age });
    } else if (e.type === 'bomb') {
      if (e.action === 'planted' && e.pos) bomb = { pos: e.pos, state: 'planted' };
      else if (e.action === 'dropped' && e.pos) bomb = { pos: e.pos, state: 'dropped' };
      else if (e.action === 'pickup' && bomb?.state === 'dropped') bomb = null;
      else if (e.action === 'defused' || e.action === 'exploded') bomb = null;
    } else if (e.type === 'round_start') {
      bomb = null;
    }
  }
  out.bomb = bomb;
  return out;
}

/** bounds of the play area: robust percentiles of alive positions inside rounds */
export function playBounds(rep: Replay): { minX: number; minY: number; maxX: number; maxY: number } {
  const xs: number[] = [], ys: number[] = [];
  const r0 = rep.rounds.find((r) => r.end !== undefined);
  const from = r0 ? r0.start : 0;
  const step = Math.max(1, Math.floor(rep.frames.count / 4000));
  for (let i = 0; i < rep.frames.count; i += step) {
    if (rep.frames.time[i]! < from) continue;
    for (const tr of rep.tracks) {
      if ((tr.flags[i]! & (PF.Present | PF.Alive)) !== (PF.Present | PF.Alive)) continue;
      const x = tr.x[i]!, y = tr.y[i]!;
      if (x === 0 && y === 0) continue;
      xs.push(x); ys.push(y);
    }
  }
  if (xs.length < 10) {
    const b = rep.bounds;
    return { minX: b.min[0], minY: b.min[1], maxX: b.max[0], maxY: b.max[1] };
  }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))]!;
  const minX = q(xs, 0.003), maxX = q(xs, 0.997), minY = q(ys, 0.003), maxY = q(ys, 0.997);
  const mx = Math.max(64, (maxX - minX) * 0.06), my = Math.max(64, (maxY - minY) * 0.06);
  return { minX: minX - mx, maxX: maxX + mx, minY: minY - my, maxY: maxY + my };
}

export interface Blind { t: number; dur: number; left: number; alpha?: number; attacker?: number }
const blindCache = new WeakMap<Replay, Extract<ReplayEvent, { type: 'blind' }>[][]>();

/** a player blinded by a flashbang at time t: how long for and how much is left (null when not blind) */
export function blindAt(rep: Replay, id: number, t: number): Blind | null {
  let per = blindCache.get(rep);
  if (!per) {
    per = rep.players.map(() => []);
    for (const e of rep.events) if (e.type === 'blind') per[e.player]?.push(e);
    blindCache.set(rep, per);
  }
  const list = per[id];
  if (!list) return null;
  let best: Blind | null = null;
  for (const e of list) {
    if (e.t > t) break;
    const left = e.t + e.duration - t;
    if (left > 0 && (!best || left > best.left)) best = { t: e.t, dur: e.duration, left, alpha: e.alpha, attacker: e.attacker };
  }
  return best;
}

/** C4 timer of the game (seconds from plant to explosion) when the demo does not show it */
const C4_TIMER: Record<string, number> = { cs16: 35, czero: 35, css: 45, csgo: 40, cs2: 40 };
/** defuse time without and with a kit */
export const DEFUSE = { noKit: 10, kit: 5 } as const;

export interface BombInfo { pos: Vec3; planted: number; explode: number; exact: boolean; site?: string; state: 'planted' | 'dropped' | 'carried'; carrier?: number }

/** the bomb at time t: planted (with explosion time), lying on the ground, or carried */
export function bombAt(rep: Replay, t: number): BombInfo | null {
  const r = roundAt(rep, t);
  if (!r) return null;
  const since = roundWindowStart(rep, t);
  let plant: Extract<ReplayEvent, { type: 'bomb' }> | null = null;
  let drop: Extract<ReplayEvent, { type: 'bomb' }> | null = null;
  for (let i = lowerBound(rep.events, since, (e) => e.t); i < rep.events.length; i++) {
    const e = rep.events[i]!;
    if (e.t > t) break;
    if (e.type === 'round_start') { plant = null; drop = null; }
    if (e.type !== 'bomb') continue;
    if (e.action === 'planted') { plant = e; drop = null; }
    else if (e.action === 'dropped') drop = e;
    else if (e.action === 'pickup') drop = null;
    else if (e.action === 'defused' || e.action === 'exploded') return null;
  }
  if (plant) {
    // the real timer when this round's bomb went off; otherwise the game's default
    let ex: ReplayEvent | undefined;
    for (let i = lowerBound(rep.events, plant.t, (e) => e.t); i < rep.events.length && rep.events[i]!.t - plant.t < 120; i++) {
      const e = rep.events[i]!;
      if (e.type === 'bomb' && e.action === 'exploded') { ex = e; break; }
    }
    const pos = plant.pos ?? [0, 0, 0];
    return { pos, planted: plant.t, explode: ex ? ex.t : plant.t + (C4_TIMER[rep.info.game] ?? 40), exact: !!ex, site: plant.site, state: 'planted' };
  }
  if (drop?.pos) return { pos: drop.pos, planted: NaN, explode: NaN, exact: false, state: 'dropped' };
  const i0 = frameAt(rep.frames, t);
  if (i0 >= 0) for (const p of rep.players) {
    const f = rep.tracks[p.id]!.flags[i0]!;
    if ((f & (PF.Bomb | PF.Alive)) === (PF.Bomb | PF.Alive)) {
      const s = playerAt(rep, p.id, t, i0);
      if (s) return { pos: [s.x, s.y, s.z], planted: NaN, explode: NaN, exact: false, state: 'carried', carrier: p.id };
    }
  }
  return null;
}

/** full statistics of a player up to time t (Tab overlay) */
export interface FullStats {
  kills: number; deaths: number; assists: number; hs: number;
  /** damage dealt to enemies (null when the demo has no damage events) */
  dmg: number | null;
  /** of it by HE grenades and fire */
  utilDmg: number | null;
  /** enemies blinded and their blind seconds; teammates blinded */
  flashed: number; flashSec: number; teamFlashed: number;
  /** grenades thrown */
  nades: number;
  /** this round */
  rKills: number; rDmg: number | null; rDead: boolean;
  /** rounds with a kill: 2+, 3+ kills */
  multi: number;
  /** first kill of a round, first death of a round */
  entry: number; entryDeaths: number;
}

/** full statistics of every player up to time t (index = player id) and the number of rounds started */
export function fullStatsAt(rep: Replay, t: number): { stats: FullStats[]; rounds: number } {
  const hasDmg = rep.events.some((e) => e.type === 'hurt');
  const teamOf = (id: number | undefined, tm: number): number => {
    if (id === undefined) return 0;
    const i = frameAt(rep.frames, tm);
    return i >= 0 ? rep.tracks[id]?.team[i] ?? 0 : rep.players[id]?.team ?? 0;
  };
  const out: FullStats[] = rep.players.map(() => ({
    kills: 0, deaths: 0, assists: 0, hs: 0, dmg: hasDmg ? 0 : null, utilDmg: hasDmg ? 0 : null, flashed: 0, flashSec: 0, teamFlashed: 0, nades: 0,
    rKills: 0, rDmg: hasDmg ? 0 : null, rDead: false, multi: 0, entry: 0, entryDeaths: 0,
  }));
  const cur = roundAt(rep, t);
  let rounds = 0, roundKills = new Map<number, number>(), firstDone = false;
  const closeRound = () => { for (const [id, n] of roundKills) if (n >= 2 && out[id]) out[id]!.multi++; roundKills = new Map(); firstDone = false; };
  for (const e of rep.events) {
    if (e.t > t) break;
    const inCur = !!cur && e.t >= cur.start;
    if (e.type === 'round_start') { closeRound(); rounds++; continue; }
    if (e.type === 'kill') {
      const v = out[e.victim];
      if (v) { v.deaths++; if (inCur) v.rDead = true; }
      if (e.killer !== undefined && e.killer !== e.victim) {
        const k = out[e.killer];
        const tk = teamOf(e.killer, e.t) === teamOf(e.victim, e.t - 0.01) && teamOf(e.victim, e.t - 0.01) >= 2;
        if (k) {
          k.kills += tk ? -1 : 1;
          if (e.headshot && !tk) k.hs++;
          if (!tk) { roundKills.set(e.killer, (roundKills.get(e.killer) ?? 0) + 1); if (inCur) k.rKills++; }
          if (!firstDone && !tk) { k.entry++; if (v) v.entryDeaths++; }
        }
      }
      firstDone = true;
      if (e.assister !== undefined) { const a = out[e.assister]; if (a) a.assists++; }
    } else if (e.type === 'hurt' && e.attacker !== undefined && e.attacker !== e.victim) {
      const a = out[e.attacker];
      if (!a || teamOf(e.attacker, e.t) === teamOf(e.victim, e.t)) continue;
      const d = Math.min(100, e.damage);
      a.dmg! += d;
      if (inCur) a.rDmg! += d;
      if (e.weapon === 'hegrenade' || e.weapon === 'molotov' || e.weapon === 'incgrenade' || e.weapon === 'inferno') a.utilDmg! += d;
    } else if (e.type === 'blind' && e.attacker !== undefined && e.attacker !== e.player) {
      const a = out[e.attacker];
      if (!a) continue;
      if (teamOf(e.attacker, e.t) === teamOf(e.player, e.t)) a.teamFlashed++;
      else if (e.duration >= 0.5) { a.flashed++; a.flashSec += e.duration; }
    }
  }
  closeRound();
  for (const d of detonations(rep)) { if (d.t > t) break; if (d.thrower !== undefined && out[d.thrower]) out[d.thrower]!.nades++; }
  return { stats: out, rounds: Math.max(1, rounds) };
}

// ---------- first person after death: the killer's eyes, like the spectator camera ----------

const deathIdx = new WeakMap<Replay, Map<number, { t: number; killer?: number }[]>>();
function deathsOf(rep: Replay, id: number): { t: number; killer?: number }[] {
  let m = deathIdx.get(rep);
  if (!m) {
    m = new Map();
    for (const e of rep.events) {
      if (e.type !== 'kill') continue;
      let a = m.get(e.victim);
      if (!a) m.set(e.victim, (a = []));
      a.push({ t: e.t, killer: e.killer });
    }
    deathIdx.set(rep, m);
  }
  return m.get(id) ?? [];
}

/** start of the round that is on at t (-Infinity without rounds) */
function roundStartAt(rep: Replay, t: number): number {
  let s = -Infinity;
  for (const r of rep.rounds) { if (r.start <= t) s = r.start; else break; }
  return s;
}

/**
 * Whose eyes the first person shows at t when following `id`: the player while alive; `delay` seconds after their death
 * (in this round) the killer, and if the killer has died too, their killer, and so on. Suicide, the world or a killer who
 * is gone: the dead player stays. Seeking back or a new round brings the player back by itself.
 */
export function spectateId(rep: Replay, id: number, t: number, delay = 1.5): number {
  const seen = new Set<number>();
  let cur = id;
  const rs = roundStartAt(rep, t);
  while (!seen.has(cur)) {
    seen.add(cur);
    const s = playerAt(rep, cur, t);
    if (!s || s.flags & PF.Alive) return cur;
    let d: { t: number; killer?: number } | undefined;
    for (const x of deathsOf(rep, cur)) { if (x.t > t) break; if (x.t >= rs) d = x; }
    if (!d || t - d.t < delay) return cur;
    const k = d.killer;
    if (k === undefined || k === cur || seen.has(k) || !playerAt(rep, k, t)) return cur;
    cur = k;
  }
  return cur;
}

/** the death that made the first person switch from `victim` (for the HUD line): who killed them and with what */
export function deathOf(rep: Replay, victim: number, t: number): { t: number; killer?: number } | undefined {
  let d: { t: number; killer?: number } | undefined;
  for (const x of deathsOf(rep, victim)) { if (x.t > t) break; d = x; }
  return d;
}
