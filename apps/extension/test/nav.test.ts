// Map pack and paths: real pack files from public/maps (built by tools/mappack), skipped when the pack is absent.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dvmReady, readDvm } from '../src/viewer/mappack';

await dvmReady;
import { areaGraph, findPath, gridGraph, Move, runSpeed } from '../src/viewer/nav';

const pub = resolve(__dirname, '../public/maps');
const load = (f: string) => { const b = gunzipSync(readFileSync(resolve(pub, f))); return readDvm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
const has = (f: string) => existsSync(resolve(pub, f));

describe('map pack paths', () => {
  it.skipIf(!has('cs16/de_dust2.dvm'))('CS 1.6 de_dust2 grid: T spawn → CT spawn', () => {
    const p = load('cs16/de_dust2.dvm');
    expect(p.nav.kind).toBe('grid');
    expect(p.mesh!.i.length).toBeGreaterThan(10000); // simplified (1 unit): ~6000 triangles
    const g = gridGraph(p.nav as never);
    // T spawn ~(-500, -800), CT spawn ~(300, 2400) on de_dust2
    const r = findPath(g, [-450, -800, -125], [300, 2400, -120], runSpeed('cs16', 'knife'))!;
    expect(r).not.toBeNull();
    console.log('dust2 1.6', r.points.length, 'pts', r.length.toFixed(0), 'u', r.run.toFixed(1), 's run', r.walk.toFixed(1), 's walk');
    expect(r.length).toBeGreaterThan(3300);
    expect(r.length).toBeLessThan(6000);
    // walking takes ~1/0.52 of the time (falls do not slow down)
    expect(r.walk / r.run).toBeGreaterThan(1.7);
    expect(r.walk / r.run).toBeLessThan(1 / 0.52 + 0.01);
  });
  it.skipIf(!has('cs2/de_nuke.dvm'))('CS2 de_nuke areas: outside to the lower bombsite goes down', () => {
    const p = load('cs2/de_nuke.dvm');
    const g = areaGraph(p.nav as never);
    expect(g.n).toBeGreaterThan(2000);
    // from the T spawn area (outside, z ≈ −416) to the lowest area of the map (the lower level)
    let low = 0;
    for (let i = 0; i < g.n; i++) if (g.z[i]! < g.z[low]!) low = i;
    const r = findPath(g, [-1830, -760, -415], [g.x[low]!, g.y[low]!, g.z[low]!], runSpeed('cs2', 'ak47'))!;
    expect(r).not.toBeNull();
    console.log('nuke cs2', r.points.length, 'pts', r.length.toFixed(0), 'u', r.run.toFixed(1), 's', 'descent', r.descent.toFixed(0), r.kinds.filter((k) => k !== Move.Walk).length, 'special moves');
    expect(r.descent).toBeGreaterThan(300);
  });
});
