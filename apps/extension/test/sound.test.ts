// Playback sounds: what plays between two moments, sound sets per game.
import { describe, expect, it } from 'vitest';
import { PF, ReplayBuilder, type DemoInfo } from '@gdrjs/core';
import { atPlayer, shotSound, soundSet, soundsBetween, spatial, STEP_RANGE } from '../src/viewer/sound';
import { detonations } from '../src/viewer/state';

const info: DemoInfo = { engine: 'source2', format: 'PBDEMS2', game: 'cs2', gameDir: 'csgo', map: 'de_mirage', server: '', client: '', demoProtocol: 0, netProtocol: 0, duration: 0, ticks: 0, frames: 0, tickRate: 64 };

describe('sounds', () => {
  const b = new ReplayBuilder({ ...info });
  const a = b.player('a', { name: 'A' }), v = b.player('v', { name: 'V' });
  b.time(0, 0);
  b.event({ type: 'shot', t: 1, tick: 64, player: a, weapon: 'ak47', pos: [0, 0, 0] });
  b.event({ type: 'shot', t: 1.1, tick: 70, player: a, weapon: 'usp_s', pos: [0, 0, 0] });
  b.event({ type: 'grenade', kind: 'he', t: 2, tick: 128, pos: [100, 0, 0] });
  b.time(3, 192);
  b.kill(v, a, 'ak47', { headshot: true });
  b.event({ type: 'bomb', action: 'planted', t: 3, tick: 192, pos: [5, 5, 0] });
  b.roundEnd(2, 'ter_win');
  const r = b.finish();
  it('collects shots, explosions, deaths, the bomb and round ends of a time span', () => {
    const ids = soundsBetween(r, detonations(r), 0.5, 3).map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['ak47', 'usp_s', 'he', 'headshot', 'c4_plant', 'bomb_planted', 't_win']));
    expect(soundsBetween(r, detonations(r), 1.05, 1.5).map((s) => s.id)).toEqual(['usp_s']);
    expect(soundsBetween(r, detonations(r), 3, 4)).toEqual([]);
    // each cue knows when, what and whose: shots are made where the shooter stands, grenades where they go off
    const cues = soundsBetween(r, detonations(r), 0.5, 3);
    const shot = cues.find((c) => c.id === 'ak47')!;
    expect(shot).toMatchObject({ t: 1, kind: 'shot', player: a, label: 'ak47' });
    expect(atPlayer(shot)).toBe(true);
    expect(atPlayer(cues.find((c) => c.id === 'he')!)).toBe(false);
    expect(cues.map((c) => c.t)).toEqual([...cues.map((c) => c.t)].sort((x, y) => x - y));
  });
  it('sets and names', () => {
    expect(soundSet('csgo')).toBe('cs2');
    expect(soundSet('css')).toBe('cs16');
    expect(shotSound('glock18')).toBe('glock');
    expect(shotSound('m4a1_s')).toBe('m4a1_s');
  });

  it('footsteps from the movement, heard within their range', () => {
    const b2 = new ReplayBuilder({ ...info });
    const p = b2.player('p', { name: 'P' });
    const s = b2.state(p);
    let tm = 0;
    for (let i = 0; i < 128; i++) { tm += 1 / 64; s.flags = PF.Present | PF.Alive; s.x += 250 / 64; b2.time(tm, i); }
    const r2 = b2.finish();
    const cues = soundsBetween(r2, detonations(r2), 0, 2);
    const steps = cues.filter((c) => c.id.startsWith('step'));
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(steps.every((c) => c.range === STEP_RANGE && c.player === p)).toBe(true);
  });
  it('heard as the followed player: own sounds close, direction around the head, other floors muffled', () => {
    const L = { x: 0, y: 0, z: 0, yaw: 0, id: 1 };
    expect(spatial([500, 0, 0], L, 2000, true)).toMatchObject({ dir: null, muffle: false });
    // in front: −Z in Web Audio
    const f = spatial([500, 0, 0], L, 2000)!;
    expect(f.dir![2]).toBeLessThan(-0.9);
    // to the left (+Y when looking along +X): −X
    expect(spatial([0, 500, 0], L, 2000)!.dir![0]).toBeLessThan(-0.9);
    expect(spatial([0, 300, 300], L, 2000)!.muffle).toBe(true);
    expect(spatial([5000, 0, 0], L, 2000)).toBeNull();
    // top view: stereo only
    expect(spatial([500, 0, 0], { x: 0, y: 0, z: 0, yaw: null }, 2000)!.dir).toBeNull();
  });
});
