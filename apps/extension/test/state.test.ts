// Replay state helpers: interpolation, live scoreboard, effects, bounds; overview files; formatting.
import { describe, expect, it } from 'vitest';
import { PF, ReplayBuilder, type DemoInfo } from '@gdrjs/core';
import { blindAt, bombAt, detonations, effectsAt, fullStatsAt, playBounds, playerAt, roundAt, spectateId, statsAt } from '../src/viewer/state';
import { winKind } from '../src/viewer/timeline';
import { knownParams, mapKey, parseOverviewTxt } from '../src/viewer/overview';
import { clock, weaponLabel } from '../src/viewer/format';

const info: DemoInfo = { engine: 'source2', format: 'PBDEMS2', game: 'cs2', gameDir: 'csgo', map: 'de_mirage', server: '', client: '', demoProtocol: 0, netProtocol: 0, duration: 0, ticks: 0, frames: 0, tickRate: 64 };

function replay() {
  const b = new ReplayBuilder({ ...info }, { sampleRate: 10 });
  const a = b.player('a', { name: 'A' }), v = b.player('v', { name: 'V' });
  b.state(a).team = 2; b.state(v).team = 3;
  b.time(0, 0);
  b.roundStart();
  for (let i = 0; i <= 100; i++) {
    const tm = i * 0.1;
    for (const id of [a, v]) {
      const s = b.state(id);
      if (!(tm > 5 && id === v)) { s.flags = PF.Present | PF.Alive; s.hp = 100; }
      s.x = id === a ? tm * 100 : -500; s.y = 0; s.yaw = tm * 10;
    }
    if (Math.abs(tm - 5) < 1e-6) {
      b.kill(v, a, 'ak47', { headshot: true });
      b.event({ type: 'grenade', kind: 'smoke', t: tm, tick: i, pos: [100, 100, 0] });
      b.event({ type: 'bomb', action: 'planted', t: tm, tick: i, pos: [10, 20, 0] });
    }
    b.time(tm, i);
  }
  b.roundEnd(2, 'ter_win');
  b.score(2, 1);
  return b.finish();
}

describe('grenades', () => {
  // an HE with an event, a flash and a smoke known only by their projectiles
  const b = new ReplayBuilder({ ...info, game: 'css' }, { sampleRate: 10 });
  const a = b.player('a', { name: 'A' });
  b.time(0, 0);
  for (let i = 0; i <= 400; i++) {
    const t = i / 64;
    b.time(t, i);
    if (t <= 1.5) b.projectile('he', 'he', a, t * 400, 0, 0);
    if (t > 1.5 && t < 1.6) b.projectileGone('he');
    if (t >= 2 && t <= 3) b.projectile('fl', 'flash', a, 0, (t - 2) * 300, 0);
    if (t > 3.2 && t < 3.3) b.projectileGone('fl');
    if (t >= 1 && t <= 6) b.projectile('sm', 'smoke', a, -200, t < 2 ? -(t - 1) * 300 : -300, 0);
  }
  b.event({ type: 'grenade', kind: 'he', t: 1.5, tick: 96, pos: [600, 0, 0], player: a });
  const r = b.finish();
  it('matches events with projectiles and derives the rest from the projectiles', () => {
    const d = detonations(r);
    expect(d.map((x) => x.kind)).toEqual(['he', 'smoke', 'flash']);
    const sm = d.find((x) => x.kind === 'smoke')!;
    // the smoke landed at t = 2 and its projectile lives on (CS:S default length when it outlives the demo)
    expect(sm.t).toBeCloseTo(2, 1);
    expect(sm.pos[1]).toBeCloseTo(-300, 0);
    const fl = d.find((x) => x.kind === 'flash')!;
    expect(fl.t).toBeGreaterThan(3.1);
  });
  it('shows flights with their paths and smoke time left', () => {
    const fx = effectsAt(r, 0.75);
    expect(fx.flights.map((f) => f.g.kind).sort()).toEqual(['he']);
    expect(fx.flights[0]!.pos[0]).toBeCloseTo(300, -1);
    const fx2 = effectsAt(r, 4);
    expect(fx2.smokes.length).toBe(1);
    expect(fx2.smokes[0]!.left).toBeGreaterThan(1);
  });
});

describe('state', () => {
  const r = replay();
  it('interpolates positions between samples', () => {
    const p = playerAt(r, 0, 2.05)!;
    expect(p.x).toBeCloseTo(205, 0);
    expect(p.flags & PF.Alive).toBeTruthy();
  });
  it('live scoreboard counts only kills before t', () => {
    expect(statsAt(r, 4)[0]!.kills).toBe(0);
    expect(statsAt(r, 6)[0]).toMatchObject({ kills: 1, hs: 1 });
    expect(statsAt(r, 6)[1]!.deaths).toBe(1);
  });
  it('effects: smoke, bomb, deaths', () => {
    const fx = effectsAt(r, 7);
    expect(fx.smokes.length).toBe(1);
    expect(fx.bomb?.state).toBe('planted');
    expect(fx.deaths.map((d) => d.victim)).toEqual([1]);
    expect(effectsAt(r, 4).bomb).toBeNull();
  });
  it('rounds and bounds', () => {
    expect(roundAt(r, 3)?.num).toBe(1);
    const b = playBounds(r);
    expect(b.minX).toBeLessThan(-500);
    expect(b.maxX).toBeGreaterThan(900);
  });
});

describe('overview and format', () => {
  it('parses CS:GO overview files', () => {
    const txt = '"de_mirage"\n{\n "material" "overviews/de_mirage"\n "pos_x" "-3230"\n "pos_y" "1713"\n "scale" "5.00"\n}';
    expect(parseOverviewTxt(txt)).toEqual({ posX: -3230, posY: 1713, scale: 5 });
    expect(mapKey('workshop/123/de_dust2')).toBe('de_dust2');
    expect(knownParams('de_mirage')?.scale).toBe(5);
  });
  it('formats time and weapons', () => {
    expect(clock(65)).toBe('1:05');
    expect(clock(3725)).toBe('1:02:05');
    expect(weaponLabel('usp_s')).toBe('USP-S');
  });
});

describe('blindness, bomb, full statistics, round marks', () => {
  const r = replay();
  it('blind events: time left, intensity and who threw', () => {
    const b = new ReplayBuilder({ ...info }, { sampleRate: 10 });
    const a = b.player('a', { name: 'A' }), v = b.player('v', { name: 'V' });
    b.state(a).team = 2; b.state(v).team = 3;
    b.time(0, 0); b.roundStart();
    b.time(1, 64);
    b.event({ type: 'blind', t: 1, tick: 64, player: v, attacker: a, duration: 3 });
    b.event({ type: 'blind', t: 1, tick: 64, player: a, attacker: a, duration: 0.4 });
    b.time(5, 320);
    const rr = b.finish();
    expect(blindAt(rr, v, 0.5)).toBeNull();
    expect(blindAt(rr, v, 2)).toMatchObject({ dur: 3, attacker: a });
    expect(blindAt(rr, v, 2)!.left).toBeCloseTo(2);
    expect(blindAt(rr, v, 4.1)).toBeNull();
    const fs = fullStatsAt(rr, 5).stats;
    expect(fs[a]).toMatchObject({ flashed: 1, flashSec: 3 });
  });
  it('the planted bomb: explosion time from the game timer', () => {
    const b = bombAt(r, 6)!;
    expect(b.state).toBe('planted');
    expect(b.explode - b.planted).toBe(40);
    expect(b.exact).toBe(false);
    expect(bombAt(r, 4)?.state).not.toBe('planted');
  });
  it('full statistics: kills, headshots, first kills, rounds', () => {
    const { stats, rounds } = fullStatsAt(r, 10);
    expect(rounds).toBe(1);
    expect(stats[0]).toMatchObject({ kills: 1, hs: 1, entry: 1, rKills: 1 });
    expect(stats[1]).toMatchObject({ deaths: 1, entryDeaths: 1, rDead: true });
  });
  it('round end reasons as marks', () => {
    expect(winKind('ter_win')).toBe('elim');
    expect(winKind('bomb_exploded')).toBe('bomb');
    expect(winKind('bomb_defused')).toBe('defuse');
    expect(winKind('target_saved')).toBe('time');
    expect(winKind('ct_surrender')).toBe('surrender');
    expect(winKind(undefined)).toBeNull();
  });
});

describe('first person after death', () => {
  // v is killed by a at 3 s, a by w at 6 s; a new round at 10 s brings everyone back
  const b = new ReplayBuilder({ ...info }, { sampleRate: 10 });
  const a = b.player('a', { name: 'A' }), v = b.player('v', { name: 'V' }), w = b.player('w', { name: 'W' });
  b.state(a).team = 2; b.state(v).team = 3; b.state(w).team = 3;
  b.time(0, 0);
  b.roundStart();
  for (let i = 0; i <= 140; i++) {
    const tm = i * 0.1;
    if (Math.abs(tm - 10) < 1e-6) { b.roundEnd(3, 'ct_win'); b.time(tm, i); b.roundStart(); }
    for (const id of [a, v, w]) {
      const dead = tm < 10 && ((id === v && tm >= 3) || (id === a && tm >= 6));
      b.state(id).flags = PF.Present | (dead ? 0 : PF.Alive);
    }
    if (Math.abs(tm - 3) < 1e-6) b.kill(v, a, 'ak47');
    if (Math.abs(tm - 6) < 1e-6) b.kill(a, w, 'm4a1');
    b.time(tm, i);
  }
  const r = b.finish();
  it('stays on the player while alive and for a moment after the death', () => {
    expect(spectateId(r, v, 2)).toBe(v);
    expect(spectateId(r, v, 3.8)).toBe(v);
  });
  it('then looks through the killer, and through the killer\'s killer', () => {
    expect(spectateId(r, v, 5)).toBe(a);
    expect(spectateId(r, v, 6.8)).toBe(a);
    expect(spectateId(r, v, 8)).toBe(w);
  });
  it('comes back to the player in the next round', () => {
    expect(spectateId(r, v, 11)).toBe(v);
  });
});
