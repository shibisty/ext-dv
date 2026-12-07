// What a player could know: line of sight on a mesh, sightings, radar, sounds; real demos when present.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDemo, unpackDemo } from '@gdrjs/core';
import { allEngines } from '@gdrjs/all';
import { dvmReady, readDvm } from '../src/viewer/mappack';

await dvmReady;
import { levelFromPack, type LevelMesh } from '../src/viewer/level';
import { Raycaster } from '../src/viewer/raycast';
import { defaultFov, knowledge, sightsOfRound } from '../src/viewer/knowledge';
import { dirKey, soundsBetween } from '../src/viewer/sound';
import { detonations } from '../src/viewer/state';

describe('line of sight', () => {
  // one wall: x = 0, y −100..100, z 0..100
  const wall: LevelMesh = { pos: Float32Array.from([0, -100, 0, 0, 100, 0, 0, 100, 100, 0, -100, 0, 0, 100, 100, 0, -100, 100]), nrm: new Float32Array(18), min: [0, -100, 0], max: [0, 100, 100], kind: 'mesh' };
  const r = new Raycaster(wall);
  it('a wall blocks, going around or over it does not', () => {
    expect(r.blocked([-50, 0, 50], [50, 0, 50])).toBe(true);
    expect(r.blocked([-50, 0, 150], [50, 0, 150])).toBe(false);
    expect(r.blocked([-50, 200, 50], [50, 200, 50])).toBe(false);
    expect(r.blocked([-50, 0, 50], [-10, 0, 50])).toBe(false);
  });
  it('directions relative to the view', () => {
    const me = { x: 0, y: 0, yaw: 0 };
    expect(dirKey(me, [100, 0, 0])).toBe('front');
    expect(dirKey(me, [-100, 0, 0])).toBe('back');
    expect(dirKey(me, [0, 100, 0])).toBe('left');
    expect(dirKey(me, [0, -100, 0])).toBe('right');
    expect(dirKey(me, [100, 100, 0])).toBe('frontleft');
  });
});

const dem = (n: string) => [process.env.GDR_SAMPLES ?? '', '/root/dem', resolve(__dirname, '../../../../../references/demo')].map((d) => resolve(d, n)).find((p) => existsSync(p));
const pub = resolve(__dirname, '../public/maps');
describe('knowledge on real demos', () => {
  const csgo = dem('csgo_test.dem');
  it.skipIf(!csgo || !existsSync(resolve(pub, 'cs2/de_mirage.dvm')))('CS:GO mirage: sightings, radar, sounds, feed', async () => {
    const { data } = await unpackDemo(new Uint8Array(readFileSync(csgo!)), 'x.dem');
    const rep = parseDemo(data, allEngines);
    const b = gunzipSync(readFileSync(resolve(pub, 'cs2/de_mirage.dvm')));
    const mesh = levelFromPack(readDvm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
    const o = { fov: defaultFov('csgo'), sight: 3000, zOffset: 0, duckZ: 0, goldsrc: false, ray: new Raycaster(mesh), cues: (f: number, t: number) => soundsBetween(rep, detonations(rep), f, t) };
    const r = rep.rounds[4]!;
    const sights = sightsOfRound(rep, r, o);
    expect(sights.length).toBeGreaterThan(20);
    expect(sights.every((s) => s.t1 >= s.t0 && s.t0 >= r.start)).toBe(true);
    const id = sights.find((s) => !s.smoke)!.obs;
    const k = knowledge(rep, r, id, sights, o);
    const kinds = new Set(k.map((x) => x.kind));
    for (const x of ['see', 'radar', 'hear', 'feed'] as const) expect(kinds).toContain(x);
    expect(k.map((x) => x.t)).toEqual([...k.map((x) => x.t)].sort((a, c) => a - c));
    // radar entries name the teammate who saw the enemy, and are never about teammates
    for (const x of k.filter((y) => y.kind === 'radar')) expect(x.via).not.toBe(id);
  }, 60000);
});
