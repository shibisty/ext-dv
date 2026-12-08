// What a player could know during a round, with average game settings: whom they saw (view cone, line of sight on the
// level mesh, not through smoke, not while blinded), whom their radar showed (enemies seen by teammates), what they heard
// (sounds within hearing range, direction and floor), what hit them, items and the bomb they saw, the kill feed.
// It is an estimate: field of view, resolution, sound settings and attention of the real player are unknown.

import { PF, type Replay, type Round, type Vec3 } from '@gdrjs/core';
import type { Raycaster } from './raycast';
import { atPlayer, cueRange, dirKey, spatial, type DirKey, type SoundCue } from './sound';
import { detonations, smokeRadius } from './state';

export type KnowKind = 'see' | 'radar' | 'smoke' | 'hear' | 'blind' | 'hurt' | 'item' | 'feed' | 'death';

export interface Know {
  kind: KnowKind;
  /** when it was learned; t1: until when (spans) */
  t: number; t1?: number;
  /** the other player (seen, heard, attacker, killer…) */
  other?: number;
  /** for "radar": the teammate who saw the enemy */
  via?: number;
  /** where the thing was when learned */
  pos?: Vec3;
  /** distance when learned (and the nearest during the span) */
  dist?: number; distMin?: number;
  dir?: DirKey;
  /** another floor */
  floor?: 'above' | 'below';
  muffled?: boolean;
  /** sound kind, weapon, item name, grenade kind */
  what?: string;
  count?: number;
  damage?: number;
  duration?: number;
  victim?: number;
  headshot?: boolean;
}

export interface KnowOptions {
  /** horizontal field of view, degrees */
  fov: number;
  /** farthest distance a player is noticed */
  sight: number;
  /** player origins above the feet; crouched feet; GoldSrc vs Source eye heights */
  zOffset: number; duckZ: number; goldsrc: boolean;
  ray: Raycaster | null;
  cues: (from: number, to: number) => SoundCue[];
  /** the game shows teammates' sightings on a radar (CS); not in Quake */
  radar?: boolean;
  /** free for all: everyone without a team is an enemy */
  ffa?: boolean;
}

/** whether b is an enemy of a (teams 2 / 3; everyone in a free-for-all) */
function enemies(ta: number, tb: number, o: KnowOptions): boolean {
  if (o.ffa) return ta !== 1 && tb !== 1;
  return ta !== tb && (ta === 2 || ta === 3) && (tb === 2 || tb === 3);
}

/** average settings per game: 4:3 at 90° for the old games, 16:9 (106°) for CS:GO and CS2 */
export function defaultFov(game: string): number { return game === 'csgo' || game === 'cs2' ? 106 : 90; }

interface Body { x: number; y: number; z: number; yaw: number; flags: number; team: number }
const ALIVE = PF.Present | PF.Alive;

/** frames of a round (indices) */
function roundFrames(rep: Replay, r: Round): [number, number] {
  const tEnd = r.end !== undefined ? r.end + 0.5 : (rep.rounds[r.num]?.start ?? rep.info.duration);
  const T = rep.frames.time;
  let a = 0, b = rep.frames.count - 1;
  while (a < rep.frames.count && T[a]! < r.start) a++;
  while (b > a && T[b]! > tEnd) b--;
  return [a, b];
}

function body(rep: Replay, id: number, i: number): Body | null {
  const tr = rep.tracks[id];
  if (!tr) return null;
  const f = tr.flags[i]!;
  if ((f & ALIVE) !== ALIVE) return null;
  return { x: tr.x[i]!, y: tr.y[i]!, z: tr.z[i]!, yaw: tr.yaw[i]!, flags: f, team: tr.team[i]! };
}

const feet = (b: Body, o: KnowOptions) => b.z + (b.flags & PF.Ducking ? o.duckZ : o.zOffset);
function eye(b: Body, o: KnowOptions): number[] {
  const f = feet(b, o);
  return [b.x, b.y, f + (b.flags & PF.Ducking ? (o.goldsrc ? 30 : 46) : 64)];
}
/** points of the body that can be seen: head and chest */
function marks(b: Body, o: KnowOptions): number[][] {
  const f = feet(b, o), d = (b.flags & PF.Ducking) !== 0;
  return [[b.x, b.y, f + (d ? (o.goldsrc ? 30 : 46) : 62)], [b.x, b.y, f + (d ? 24 : 40)]];
}

interface Smoke { x: number; y: number; z: number; t0: number; t1: number }

/** the segment passes through a smoke cloud */
function throughSmoke(a: number[], b: number[], smokes: Smoke[], t: number, R: number): boolean {
  for (const s of smokes) {
    if (t < s.t0 + 0.6 || t > s.t1 - 1.5) continue;
    const dx = b[0]! - a[0]!, dy = b[1]! - a[1]!;
    const l2 = dx * dx + dy * dy;
    const k = l2 > 0 ? Math.max(0, Math.min(1, ((s.x - a[0]!) * dx + (s.y - a[1]!) * dy) / l2)) : 0;
    const px = a[0]! + dx * k, py = a[1]! + dy * k, pz = a[2]! + (b[2]! - a[2]!) * k;
    if (Math.hypot(px - s.x, py - s.y) < R * 0.85 && pz > s.z - 40 && pz < s.z + 170) return true;
  }
  return false;
}

/** blinded at time t (enough to see nothing) */
function blindAtT(list: { t: number; d: number }[], t: number): boolean {
  for (const b of list) if (t >= b.t && t < b.t + Math.max(0, b.d - 0.6)) return true;
  return false;
}

export interface Sight { obs: number; tgt: number; t0: number; t1: number; dist: number; distMin: number; pos: Vec3; smoke: boolean }

/**
 * who saw whom during the round: spans of visibility for every pair of enemies (and spans where only smoke hid the enemy
 * inside the view cone). Cached per round by the caller. `only`: just this observer (no radar: nobody else's sight matters)
 */
export function sightsOfRound(rep: Replay, r: Round, o: KnowOptions, only?: number): Sight[] {
  const [a, b] = roundFrames(rep, r);
  const R = smokeRadius(rep);
  const smokes: Smoke[] = detonations(rep).filter((d) => d.kind === 'smoke' && d.end > r.start && d.t < (r.end ?? Infinity) + 1)
    .map((d) => ({ x: d.pos[0], y: d.pos[1], z: d.pos[2], t0: d.t, t1: d.end }));
  const blinds: { t: number; d: number }[][] = rep.players.map(() => []);
  for (const e of rep.events) if (e.type === 'blind' && e.t >= r.start - 5 && e.t <= (r.end ?? Infinity)) blinds[e.player]?.push({ t: e.t, d: e.duration });
  const half = (o.fov / 2) * (Math.PI / 180);
  const out: Sight[] = [];
  const open = new Map<string, Sight & { last: number }>();
  const close = (k: string, s: Sight & { last: number }) => { s.t1 = s.last; out.push(s); open.delete(k); };
  const ids = rep.players.map((p) => p.id);
  for (let i = a; i <= b; i++) {
    const t = rep.frames.time[i]!;
    const bodies = ids.map((id) => body(rep, id, i));
    for (const oi of ids) {
      if (only !== undefined && oi !== only) continue;
      const ob = bodies[oi];
      if (!ob || (!o.ffa && ob.team !== 2 && ob.team !== 3) || ob.team === 1) continue;
      const blind = blindAtT(blinds[oi]!, t);
      const e = eye(ob, o), yaw = (ob.yaw * Math.PI) / 180;
      for (const ti of ids) {
        const tb = bodies[ti];
        if (!tb || ti === oi || !enemies(ob.team, tb.team, o)) continue;
        const dx = tb.x - ob.x, dy = tb.y - ob.y;
        const dist = Math.hypot(dx, dy, feet(tb, o) - feet(ob, o));
        let vis = false, smoked = false;
        if (dist < o.sight && !blind) {
          let ang = Math.atan2(dy, dx) - yaw;
          ang = Math.atan2(Math.sin(ang), Math.cos(ang));
          if (Math.abs(ang) <= half || dist < 48) {
            for (const m of marks(tb, o)) {
              if (o.ray && o.ray.blocked(e, m)) continue;
              if (throughSmoke(e, m, smokes, t, R)) { smoked = true; continue; }
              vis = true; break;
            }
          }
        }
        for (const [kind, on] of [['v', vis], ['s', smoked && !vis]] as const) {
          const k = `${kind}${oi}:${ti}`;
          const s = open.get(k);
          if (on) {
            if (s) { s.last = t; s.distMin = Math.min(s.distMin, dist); }
            else open.set(k, { obs: oi, tgt: ti, t0: t, t1: t, last: t, dist, distMin: dist, pos: [tb.x, tb.y, feet(tb, o)], smoke: kind === 's' });
          } else if (s && t - s.last > 0.45) close(k, s);
        }
      }
    }
  }
  for (const [k, s] of [...open]) close(k, s);
  out.sort((x, y) => x.t0 - y.t0);
  return out;
}

/** everything the player could know during the round, in time order */
export function knowledge(rep: Replay, r: Round, id: number, sights: Sight[], o: KnowOptions): Know[] {
  const [a, b] = roundFrames(rep, r);
  const out: Know[] = [];
  const tEnd = rep.frames.time[b] ?? r.start;
  const tr = rep.tracks[id];
  if (!tr) return out;
  const frameOf = (t: number) => {
    let lo = a, hi = b;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (rep.frames.time[m]! <= t) lo = m; else hi = m - 1; }
    return lo;
  };
  // death: nothing new is learned after it (kills and the bomb still show in the feed)
  let death = Infinity;
  for (const e of rep.events) if (e.type === 'kill' && e.victim === id && e.t >= r.start && e.t <= tEnd) { death = e.t; break; }
  const team = (pid: number, t: number) => rep.tracks[pid]?.team[frameOf(t)] ?? rep.players[pid]?.team ?? 0;
  const myTeam = (t: number) => tr.team[frameOf(t)] ?? 0;

  // seen enemies; hidden by smoke inside the view
  const mine = sights.filter((s) => s.obs === id && s.t0 <= death);
  const lastSpan = new Map<string, Know>();
  for (const s of mine) {
    // glimpses of the same enemy less than 2 s apart are one sighting
    const key = `${s.smoke ? 's' : 'v'}${s.tgt}`;
    const prev = lastSpan.get(key);
    if (prev && s.t0 - (prev.t1 ?? prev.t) < 2) { prev.t1 = Math.min(s.t1, death); prev.distMin = Math.min(prev.distMin ?? s.distMin, s.distMin); continue; }
    const fb = body(rep, id, frameOf(s.t0));
    const kn: Know = { kind: s.smoke ? 'smoke' : 'see', t: s.t0, t1: Math.min(s.t1, death), other: s.tgt, pos: s.pos, dist: s.dist, distMin: s.distMin, dir: fb ? dirKey(fb, s.pos) : undefined };
    lastSpan.set(key, kn);
    out.push(kn);
  }
  // the radar: enemies seen by teammates while this player did not see them
  const seenBy = (tgt: number, t: number) => mine.some((s) => !s.smoke && s.tgt === tgt && s.t0 <= t + 0.3 && s.t1 >= t - 0.3);
  const radarOpen = new Map<number, Know>();
  const mates = o.radar === false ? [] : sights.filter((s) => !s.smoke && s.obs !== id && team(s.obs, s.t0) === myTeam(s.t0) && s.t0 <= death);
  for (const s of mates) {
    if (seenBy(s.tgt, s.t0)) continue;
    const k = radarOpen.get(s.tgt);
    if (k && s.t0 - (k.t1 ?? k.t) < 1.5) { k.t1 = Math.max(k.t1 ?? k.t, Math.min(s.t1, death)); continue; }
    const n: Know = { kind: 'radar', t: s.t0, t1: Math.min(s.t1, death), other: s.tgt, via: s.obs, pos: s.pos };
    radarOpen.set(s.tgt, n);
    out.push(n);
  }

  // heard: sounds of enemies (shots, steps, jumps), grenades, the bomb; merged into runs per source
  const runs = new Map<string, Know>();
  for (const c of o.cues(r.start, Math.min(tEnd, death))) {
    if (!c.pos || c.kind === 'radio' || c.kind === 'death') continue;
    // other game sounds (Quake): only item pickups tell something (who took the armour, the quad)
    if (c.kind === 'misc' && !c.label) continue;
    const mine2 = atPlayer(c) && c.player === id;
    if (mine2) continue;
    // teammates' steps, shots and grenades are not information about the enemy
    if (c.player !== undefined && c.kind !== 'bomb' && !enemies(myTeam(c.t), team(c.player, c.t), o)) continue;
    const me = body(rep, id, frameOf(c.t));
    if (!me) continue;
    const L = { x: me.x, y: me.y, z: me.z, yaw: me.yaw };
    const sp = spatial(c.pos, L, cueRange(c));
    if (!sp) continue;
    const dist = Math.hypot(c.pos[0] - me.x, c.pos[1] - me.y, c.pos[2] - me.z);
    const dz = c.pos[2] - me.z;
    const floor = sp.muffle ? (dz > 0 ? 'above' : 'below') : undefined;
    const what = c.kind === 'shot' ? c.label ?? '' : c.kind === 'nade' ? `nade:${c.label}` : c.kind === 'bomb' ? `c4:${c.id}` : c.kind === 'misc' ? `item:${c.label}` : c.kind;
    if (c.id === 'c4_beep') continue;
    const key = `${c.kind}:${c.player ?? -1}:${what}`;
    const run = runs.get(key);
    const gap = c.kind === 'shot' ? 2 : 1.6;
    if (run && c.kind !== 'nade' && c.t - (run.t1 ?? run.t) < gap) {
      run.t1 = c.t; run.count = (run.count ?? 1) + 1; run.distMin = Math.min(run.distMin ?? dist, dist); run.pos = c.pos; run.dir = dirKey(me, c.pos);
      continue;
    }
    const k: Know = { kind: 'hear', t: c.t, t1: c.t, other: c.player, pos: c.pos, dist, distMin: dist, dir: dirKey(me, c.pos), floor, muffled: sp.muffle, what, count: 1 };
    runs.set(key, k);
    out.push(k);
  }

  // flashes that blinded the player; damage taken; the kill feed; own death
  const hurt = new Map<number, Know>();
  for (const e of rep.events) {
    if (e.t < r.start) continue;
    if (e.t > tEnd) break;
    if (e.type === 'blind' && e.player === id && e.t <= death && e.duration >= 0.3) {
      const by = e.attacker !== undefined ? body(rep, e.attacker, frameOf(e.t)) : null;
      out.push({ kind: 'blind', t: e.t, t1: e.t + e.duration, other: e.attacker, duration: e.duration, pos: by ? [by.x, by.y, by.z] : undefined });
    } else if (e.type === 'hurt' && e.victim === id && e.t <= death) {
      const h0 = e.attacker !== undefined ? hurt.get(e.attacker) : undefined;
      if (h0 && e.t - (h0.t1 ?? h0.t) < 1.5) { h0.t1 = e.t; h0.damage! += e.damage; h0.count!++; continue; }
      const me = body(rep, id, frameOf(e.t));
      const at = e.attacker !== undefined ? body(rep, e.attacker, frameOf(e.t)) : null;
      const pos: Vec3 | undefined = at ? [at.x, at.y, at.z] : undefined;
      const k: Know = { kind: 'hurt', t: e.t, t1: e.t, other: e.attacker, damage: e.damage, count: 1, what: e.weapon, pos,
        dist: me && at ? Math.hypot(at.x - me.x, at.y - me.y, at.z - me.z) : undefined, dir: me && pos ? dirKey(me, pos) : undefined };
      if (e.attacker !== undefined) hurt.set(e.attacker, k);
      out.push(k);
    } else if (e.type === 'kill') {
      if (e.victim === id) out.push({ kind: 'death', t: e.t, other: e.killer, what: e.weapon, headshot: e.headshot, pos: e.killerPos });
      else out.push({ kind: 'feed', t: e.t, other: e.killer, victim: e.victim, what: e.weapon, headshot: e.headshot, pos: e.pos });
    } else if (e.type === 'bomb' && (e.action === 'planted' || e.action === 'defused' || e.action === 'exploded')) {
      out.push({ kind: 'feed', t: e.t, other: e.player, what: `bomb:${e.action}`, pos: e.pos });
    }
  }

  // weapons on the ground and the bomb, the first time they were in view
  const half = (o.fov / 2) * (Math.PI / 180);
  const things: { key: string; name: string; pos: Vec3; t0: number; t1: number }[] = [];
  for (const it of rep.items ?? []) if (it.t1 > r.start && it.t0 < tEnd) things.push({ key: `i${it.t0}:${it.name}`, name: it.name, pos: it.pos, t0: it.t0, t1: it.t1 });
  let planted: { pos: Vec3; t: number } | null = null, dropped: { pos: Vec3; t0: number; t1: number } | null = null;
  for (const e of rep.events) {
    if (e.t < r.start) continue;
    if (e.t > tEnd) break;
    if (e.type !== 'bomb' || !e.pos) continue;
    if (e.action === 'planted') planted = { pos: e.pos, t: e.t };
    if (e.action === 'dropped') { dropped = { pos: e.pos, t0: e.t, t1: Infinity }; things.push({ key: `c4d${e.t}`, name: 'c4', pos: e.pos, t0: e.t, t1: Infinity }); }
    if (e.action === 'pickup' && dropped) { const th = things.find((x) => x.key === `c4d${dropped!.t0}`); if (th) th.t1 = e.t; }
  }
  if (planted) things.push({ key: 'c4p', name: 'c4_planted', pos: planted.pos, t0: planted.t, t1: Infinity });
  const seen = new Set<string>();
  for (let i = a; i <= b && things.length; i++) {
    const t = rep.frames.time[i]!;
    if (t > death) break;
    const me = body(rep, id, i);
    if (!me) continue;
    const e = eye(me, o), yaw = (me.yaw * Math.PI) / 180;
    for (const th of things) {
      if (seen.has(th.key) || t < th.t0 || t >= th.t1) continue;
      const dx = th.pos[0] - me.x, dy = th.pos[1] - me.y;
      const dist = Math.hypot(dx, dy);
      if (dist > Math.min(o.sight, 2200)) continue;
      let ang = Math.atan2(dy, dx) - yaw;
      ang = Math.atan2(Math.sin(ang), Math.cos(ang));
      if (Math.abs(ang) > half && dist > 48) continue;
      const p = [th.pos[0], th.pos[1], th.pos[2] + 6];
      if (o.ray && o.ray.blocked(e, p)) continue;
      seen.add(th.key);
      out.push({ kind: 'item', t, what: th.name, pos: th.pos, dist, dir: dirKey(me, th.pos) });
    }
  }
  out.sort((x, y) => x.t - y.t);
  return out;
}
