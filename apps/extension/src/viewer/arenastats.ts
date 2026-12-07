// Statistics of the Quake games (no rounds, no money): frags from the scoreboard, kills by weapon, deaths, suicides,
// team kills, items picked up (armours, mega health, powerups), teleports and telefrags, team scores over time, and
// the lives of a player (spawn to death) as the windows for "what they could know".

import { PF, frameAt, type Replay, type ReplayEvent, type Round } from '@gdrjs/core';

/** the id Tech games (Quake, QuakeWorld, Quake II, Quake III / Live) */
export const isArena = (rep: Replay): boolean => {
  const e = rep.info.engine;
  return e === 'quake' || e === 'quakeworld' || e === 'quake2' || e === 'idtech3' || e === 'idtech4';
};

export interface ArenaStats {
  /** the scoreboard value (kills minus suicides and team kills when the demo has no scoreboard) */
  frags: number;
  kills: number;
  deaths: number;
  suicides: number;
  teamKills: number;
  /** kills / (kills + deaths), % */
  eff: number;
  /** kills by weapon */
  weapons: Record<string, number>;
  /** items picked up by name */
  items: Record<string, number>;
  teleports: number;
  telefrags: number;
}

/** the items worth counting (armours, health, powerups), in the order of the table */
export const KEY_ITEMS = ['red_armor', 'yellow_armor', 'green_armor', 'armor', 'mega_health', 'quad', 'pentagram', 'ring', 'invulnerability', 'battle_suit', 'haste', 'regeneration', 'invisibility'] as const;

const cache = new WeakMap<Replay, { kills: Extract<ReplayEvent, { type: 'kill' }>[]; picks: Extract<ReplayEvent, { type: 'pickup' }>[]; teles: Extract<ReplayEvent, { type: 'teleport' }>[] }>();
function lists(rep: Replay) {
  let x = cache.get(rep);
  if (!x) {
    x = { kills: [], picks: [], teles: [] };
    for (const e of rep.events) {
      if (e.type === 'kill') x.kills.push(e);
      else if (e.type === 'pickup') x.picks.push(e);
      else if (e.type === 'teleport') x.teles.push(e);
    }
    cache.set(rep, x);
  }
  return x;
}

/** scoreboard frags of each player at time t (undefined: the demo has no scoreboard value for the player) */
export function fragsAt(rep: Replay, t: number): (number | undefined)[] {
  const out: (number | undefined)[] = rep.players.map(() => undefined);
  for (const f of rep.frags ?? []) { if (f.t > t) break; out[f.player] = f.frags; }
  return out;
}

/** statistics of every player from the start to time t */
export function arenaStatsAt(rep: Replay, t: number): ArenaStats[] {
  const out: ArenaStats[] = rep.players.map(() => ({ frags: 0, kills: 0, deaths: 0, suicides: 0, teamKills: 0, eff: 0, weapons: {}, items: {}, teleports: 0, telefrags: 0 }));
  const L = lists(rep);
  for (const e of L.kills) {
    if (e.t > t) break;
    const v = out[e.victim];
    if (v) v.deaths++;
    if (e.killer === undefined || e.killer === e.victim) { if (v) v.suicides++; continue; }
    const k = out[e.killer];
    if (!k) continue;
    const kt = rep.players[e.killer]?.team ?? 0, vt = rep.players[e.victim]?.team ?? 0;
    if (kt >= 2 && kt === vt) { k.teamKills++; continue; }
    k.kills++;
    k.weapons[e.weapon] = (k.weapons[e.weapon] ?? 0) + 1;
    if (/telefrag/.test(e.weapon)) k.telefrags++;
  }
  for (const e of L.picks) { if (e.t > t) break; const s = e.player !== undefined ? out[e.player] : undefined; if (s) s.items[e.item] = (s.items[e.item] ?? 0) + 1; }
  for (const e of L.teles) { if (e.t > t) break; const s = out[e.player]; if (s) s.teleports++; }
  const fr = fragsAt(rep, t);
  out.forEach((s, id) => {
    s.frags = fr[id] ?? s.kills - s.suicides - s.teamKills;
    s.eff = s.kills + s.deaths > 0 ? Math.round((100 * s.kills) / (s.kills + s.deaths)) : 0;
  });
  return out;
}

/** team scores at time t from the demo's score changes (null: none) */
export function teamScoresAt(rep: Replay, t: number): [number, number] | null {
  const sc = rep.scores ?? [];
  if (!sc.length) return null;
  const s: [number, number] = [0, 0];
  for (const x of sc) { if (x.t > t) break; s[x.team === 2 ? 0 : 1] = x.score; }
  return s;
}

/** the players' lives as round-like windows: from the spawn (alive again) to the death, for "what they could know" */
export function lifeAt(rep: Replay, id: number, t: number): Round | null {
  const tr = rep.tracks[id];
  if (!tr) return null;
  const n = rep.frames.count;
  let i = Math.max(0, Math.min(n - 1, frameAt(rep.frames, t)));
  const alive = (k: number) => (tr.flags[k]! & (PF.Present | PF.Alive)) === (PF.Present | PF.Alive);
  // dead now: the life that just ended
  while (i > 0 && !alive(i)) i--;
  if (!alive(i)) return null;
  let a = i, b = i;
  while (a > 0 && alive(a - 1)) a--;
  while (b < n - 1 && alive(b + 1)) b++;
  const start = rep.frames.time[a]!, end = rep.frames.time[b]!;
  return { num: -(a + 1), start, end, scoreT: 0, scoreCT: 0 };
}

/** short labels of the items for the table */
export const ITEM_SHORT: Record<string, string> = {
  red_armor: 'RA', yellow_armor: 'YA', green_armor: 'GA', armor: 'A', mega_health: 'MH', quad: 'Q', pentagram: 'P', ring: 'R',
  invulnerability: 'Inv', battle_suit: 'BS', biosuit: 'Bio', haste: 'H', regeneration: 'Rg', invisibility: 'Iv',
};

/** short weapon names of the Quake games for narrow columns */
export function weaponShort(w: string): string {
  const m: Record<string, string> = {
    axe: 'Axe', shotgun: 'SG', super_shotgun: 'SSG', nailgun: 'NG', super_nailgun: 'SNG', grenade_launcher: 'GL', rocket_launcher: 'RL',
    lightning: 'LG', railgun: 'RG', plasmagun: 'PG', plasma_gun: 'PG', machinegun: 'MG', chaingun: 'CG', heavy_machinegun: 'HMG', bfg: 'BFG',
    gauntlet: 'G', blaster: 'BL', hyperblaster: 'HB', hand_grenade: 'HG', telefrag: 'TF', discharge: 'DIS', lightning_discharge: 'DIS',
    nail_gun: 'NG', prox_launcher: 'PL', grappling_hook: 'HK', mjolnir: 'MJ', laser_cannon: 'LC', proximity_gun: 'PX',
  };
  return m[w] ?? w.replace(/_/g, ' ').slice(0, 6).toUpperCase();
}
