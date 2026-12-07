// Builds the map pack of the Demo Viewer from files collected by collect.sh (CS 1.6, Condition Zero and CS2 installs):
//   public/maps/index.json             — maps, their overviews, sound sets
//   public/maps/<game>/<map>.dvm       — gzipped: navigation (grid or areas) and, for GoldSrc, the level mesh
//   public/maps/<game>/<map>[_lower].webp — overview (radar) images, north up, background transparent
//   public/sounds/<set>/<id>.ogg       — playback sounds (Opus), needs ffmpeg
// usage: npm run build -- <collected dir> <extension public dir>   (ONLY=czero … — rebuild only some games)

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { readResource } from './node_modules/@gmvjs/source2/src/resource';
import { readKV3 } from './node_modules/@gmvjs/source2/src/kv3';
import { decodeVtex } from './node_modules/@gmvjs/source2/src/texture';
import { decodeBmp } from './bmp';
import { readBsp30 } from './bsp30';
import { QUAKE_HULLS, buildGridNav, buildGridNavFrom } from './nav16';
import { brushWorld, readIbsp } from './ibsp';
import { q2MapChecksum } from './md4';
import { readCs2Nav, type Cs2Nav } from './navcs2';
import { readSource1Nav } from './navs1';
import { readVbsp } from './vbsp';
import { decodeDDS } from './node_modules/@gmvjs/core/src/images/dds';
import { decodeVTF } from './node_modules/@gmvjs/source1/src/vtf';
import { writeDvm, type Section } from './dvm';
import { readTeleporters } from './teleports';
// the map file's CRC as demos carry it (picks the exact map version for a demo)
import { bspMapCrc, bspMapCrcs } from '@gdrjs/core';

const [SRC = '/root/work/src', PUB = '../../apps/extension/public'] = process.argv.slice(2);
const OUT = join(PUB, 'maps');
mkdirSync(OUT, { recursive: true });

export interface OverviewMeta { file: string; posX: number; posY: number; scale: number; w: number; h: number; zMin?: number; zMax?: number }
interface MapEntry { game: string; map: string; file: string; nav: string; overviews: OverviewMeta[]; bytes: number; version?: string; crc?: string[]; md5?: string[]; /** the map file's date (CS2: no id in demos, versions go by date) */ date?: string }
const index: { version: number; maps: MapEntry[]; sounds: Record<string, Record<string, string>> } = { version: 2, maps: [], sounds: {} };

async function webp(rgba: Uint8Array, w: number, h: number, file: string): Promise<void> {
  await sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 82, alphaQuality: 90 }).toFile(file);
}

// ---------- GoldSrc: CS 1.6 (cstrike) and Condition Zero (czero, maps *_cz) ----------
/** Quake (BSP29 / BSP2): the same lumps as GoldSrc; maps of every game folder go into one 'quake' set (names are unique) */
async function quake(): Promise<void> {
  const root = join(SRC, 'quake');
  if (!existsSync(root)) return;
  mkdirSync(join(OUT, 'quake'), { recursive: true });
  const seen = new Set<string>();
  // the original game folders first; the re-release copies only add maps they do not have
  for (const sub of ['id1', 'hipnotic', 'rogue', 'dopa', 'ctf', 'rr-id1']) {
    const dir = join(root, sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.bsp') && !/^(test_|b_)/.test(f)).sort()) {
      const map = f.replace(/\.bsp$/, '').toLowerCase();
      if (seen.has(map)) continue;
      const t0 = performance.now();
      let b;
      try { b = readBsp30(new Uint8Array(readFileSync(join(dir, f)))); } catch (e) { console.log(map, 'skip:', (e as Error).message); continue; }
      seen.add(map);
      const nav = buildGridNav(b, 16, QUAKE_HULLS);
      const { verts, tri } = weldMesh(b.tris);
      const sections: Section[] = [
        { name: 'ix', data: nav.ix }, { name: 'iy', data: nav.iy }, { name: 'z', data: nav.z }, { name: 'flags', data: nav.flags },
        { name: 'walk', data: nav.walk }, { name: 'drop', data: nav.drop }, { name: 'jump', data: nav.jump },
        { name: 'meshV', data: Int16Array.from(verts) }, { name: 'meshI', data: verts.length / 3 < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri) },
      ];
      // no radar image: the viewer draws it from the mesh (meshradar.ts)
      const overviews: OverviewMeta[] = [];
      const raw = new Uint8Array(readFileSync(join(dir, f)));
      const meta = { game: 'quake', map, nav: { kind: 'grid', cell: nav.cell, x0: nav.x0, y0: nav.y0, ladders: nav.ladders }, overviews, teleporters: readTeleporters(raw) };
      const bin = gzipSync(writeDvm(meta, sections), { level: 9 });
      writeFileSync(join(OUT, 'quake', map + '.dvm'), bin);
      index.maps.push({ game: 'quake', map, file: `quake/${map}.dvm`, nav: 'grid', overviews, bytes: bin.length, version: `(${sub})` });
      console.log(`quake ${sub}/${map}: ${nav.z.length} cells, ${tri.length / 3} tris, ${(bin.length / 1024).toFixed(0)} KB, ${(performance.now() - t0).toFixed(0)} ms`);
    }
  }
}


/** Quake II and Quake Live maps (IBSP 38 / 46–47): mesh from faces and patches, walk grid from brushes, radar from the mesh */
async function idtechIbsp(game: 'quake2' | 'quakelive', subs: string[]): Promise<void> {
  const root = join(SRC, game);
  if (!existsSync(root)) return;
  mkdirSync(join(OUT, game), { recursive: true });
  const seen = new Set<string>();
  for (const sub of subs) {
    const dir = join(root, sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.bsp')).sort()) {
      const map = f.replace(/\.bsp$/, '').toLowerCase();
      if (seen.has(map)) continue;
      const t0 = performance.now();
      let m;
      const raw = new Uint8Array(readFileSync(join(dir, f)));
      // Quake II demos carry the map checksum (CS_MAPCHECKSUM): the exact file is picked by it
      const crc = game === 'quake2' ? [q2MapChecksum(raw).toString(16).padStart(8, '0')] : undefined;
      try { m = readIbsp(raw); } catch (e) { console.log(map, 'skip:', (e as Error).message); continue; }
      seen.add(map);
      const nav = buildGridNavFrom(brushWorld(m), 16);
      const { verts, tri } = weldMesh(m.tris);
      if (verts.some((v) => v < -32768 || v > 32767)) { console.log(map, 'skip: coordinates out of 16-bit range'); continue; }
      // no radar image: the viewer draws it from the mesh (meshradar.ts)
      const overviews: OverviewMeta[] = [];
      const sections: Section[] = [
        { name: 'ix', data: nav.ix }, { name: 'iy', data: nav.iy }, { name: 'z', data: nav.z }, { name: 'flags', data: nav.flags },
        { name: 'walk', data: nav.walk }, { name: 'drop', data: nav.drop }, { name: 'jump', data: nav.jump },
        { name: 'meshV', data: Int16Array.from(verts) }, { name: 'meshI', data: verts.length / 3 < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri) },
      ];
      const meta = { game, map, nav: { kind: 'grid', cell: nav.cell, x0: nav.x0, y0: nav.y0, ladders: nav.ladders }, overviews, teleporters: readTeleporters(raw) };
      const bin = gzipSync(writeDvm(meta, sections), { level: 9 });
      writeFileSync(join(OUT, game, map + '.dvm'), bin);
      index.maps.push({ game, map, file: `${game}/${map}.dvm`, nav: 'grid', overviews, bytes: bin.length, version: `(${sub})`, ...(crc ? { crc } : {}) });
      console.log(`${game} ${sub}/${map}: IBSP ${m.version}, ${m.brushes.length} brushes, ${nav.z.length} cells, ${tri.length / 3} tris, ${(bin.length / 1024).toFixed(0)} KB, ${(performance.now() - t0).toFixed(0)} ms`);
    }
  }
}

/** level mesh: shared vertices on a 1-unit grid, degenerate triangles dropped */
function weldMesh(tris: Float32Array): { verts: number[]; tri: number[] } {
  const vmap = new Map<string, number>(), verts: number[] = [], idx: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const x = Math.round(tris[i]!), y = Math.round(tris[i + 1]!), z = Math.round(tris[i + 2]!);
    const k = `${x},${y},${z}`;
    let v = vmap.get(k);
    if (v === undefined) { v = verts.length / 3; vmap.set(k, v); verts.push(x, y, z); }
    idx.push(v);
  }
  const tri: number[] = [];
  for (let i = 0; i < idx.length; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) tri.push(idx[i]!, idx[i + 1]!, idx[i + 2]!);
  return { verts, tri };
}

async function goldsrc(game: 'cs16' | 'czero'): Promise<void> {
  const dir = join(SRC, game);
  if (!existsSync(dir)) return;
  mkdirSync(join(OUT, game), { recursive: true });
  for (const f of readdirSync(join(dir, 'maps')).filter((f) => /^(de|cs|as)_\w+\.bsp$/.test(f)).sort()) {
    const map = f.replace(/\.bsp$/, '');
    const t0 = performance.now();
    let b;
    const raw = new Uint8Array(readFileSync(join(dir, 'maps', f)));
    const crc = bspMapCrc(raw).toString(16).padStart(8, '0');
    try { b = readBsp30(raw); } catch (e) { console.log(map, 'skip:', (e as Error).message); continue; }
    const nav = buildGridNav(b);
    // level mesh: shared vertices on a 1-unit grid
    const vmap = new Map<string, number>(), verts: number[] = [], idx: number[] = [];
    for (let i = 0; i < b.tris.length; i += 3) {
      const x = Math.round(b.tris[i]!), y = Math.round(b.tris[i + 1]!), z = Math.round(b.tris[i + 2]!);
      const k = `${x},${y},${z}`;
      let v = vmap.get(k);
      if (v === undefined) { v = verts.length / 3; vmap.set(k, v); verts.push(x, y, z); }
      idx.push(v);
    }
    // drop degenerate triangles left by rounding
    const tri: number[] = [];
    for (let i = 0; i < idx.length; i += 3) if (idx[i] !== idx[i + 1] && idx[i + 1] !== idx[i + 2] && idx[i] !== idx[i + 2]) tri.push(idx[i]!, idx[i + 1]!, idx[i + 2]!);
    const overviews: OverviewMeta[] = [];
    const ovTxt = join(dir, 'overviews', map + '.txt'), ovBmp = join(dir, 'overviews', map + '.bmp');
    if (existsSync(ovTxt) && existsSync(ovBmp)) {
      const txt = readFileSync(ovTxt, 'latin1');
      const zoom = Number(/ZOOM\s+([-\d.]+)/i.exec(txt)?.[1] ?? 1);
      const o = /ORIGIN\s+([-\d.]+)\s+([-\d.]+)/i.exec(txt);
      const rot = Number(/ROTATED\s+(\d)/i.exec(txt)?.[1] ?? 1);
      const ox = Number(o?.[1] ?? 0), oy = Number(o?.[2] ?? 0);
      const img = decodeBmp(new Uint8Array(readFileSync(ovBmp)));
      // the most common border color is the background: transparent
      const counts = new Map<number, number>();
      for (let x = 0; x < img.width; x++) for (const y of [0, img.height - 1]) { const q = (y * img.width + x) * 4; const k = img.rgba[q]! << 16 | img.rgba[q + 1]! << 8 | img.rgba[q + 2]!; counts.set(k, (counts.get(k) ?? 0) + 1); }
      const bg = [...counts].sort((a, c) => c[1] - a[1])[0]![0];
      for (let q = 0; q < img.rgba.length; q += 4) if ((img.rgba[q]! << 16 | img.rgba[q + 1]! << 8 | img.rgba[q + 2]!) === bg) img.rgba[q + 3] = 0;
      // HLTV overviews: the 1024 side covers 8192 / zoom units; ROTATED 0 images are turned by 90° (checked against demos)
      const s = 8192 / zoom / img.width, W = 4096 / zoom, H = W * img.height / img.width;
      let rgba = img.rgba, w = img.width, h = img.height, posX = ox - W, posY = oy + H;
      if (!rot) {
        w = img.height; h = img.width; rgba = new Uint8Array(w * h * 4);
        for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
          const sx = v, sy = img.height - 1 - u, so = (sy * img.width + sx) * 4, d = (v * w + u) * 4;
          rgba[d] = img.rgba[so]!; rgba[d + 1] = img.rgba[so + 1]!; rgba[d + 2] = img.rgba[so + 2]!; rgba[d + 3] = img.rgba[so + 3]!;
        }
        posX = ox - H; posY = oy + W;
      }
      await webp(rgba, w, h, join(OUT, game, map + '.webp'));
      overviews.push({ file: `${game}/${map}.webp`, posX, posY, scale: s, w, h });
    }
    const sections: Section[] = [
      { name: 'ix', data: nav.ix }, { name: 'iy', data: nav.iy }, { name: 'z', data: nav.z }, { name: 'flags', data: nav.flags },
      { name: 'walk', data: nav.walk }, { name: 'drop', data: nav.drop }, { name: 'jump', data: nav.jump },
      { name: 'meshV', data: Int16Array.from(verts) }, { name: 'meshI', data: verts.length / 3 < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri) },
    ];
    const meta = { game, map, nav: { kind: 'grid', cell: nav.cell, x0: nav.x0, y0: nav.y0, ladders: nav.ladders }, overviews };
    const bin = gzipSync(writeDvm(meta, sections), { level: 9 });
    writeFileSync(join(OUT, game, map + '.dvm'), bin);
    index.maps.push({ game, map, file: `${game}/${map}.dvm`, nav: 'grid', overviews, bytes: bin.length, version: '(Steam)', crc: [crc] });
    console.log(`${game} ${map}: ${nav.z.length} cells, ${nav.ladders.length} ladders, ${tri.length / 3} tris, ${(bin.length / 1024).toFixed(0)} KB, ${(performance.now() - t0).toFixed(0)} ms`);
  }
}

// ---------- CS2 ----------
function kvText(s: string): Record<string, unknown> {
  // KeyValues text (overview files): nested blocks, quoted keys and values, // comments
  const tok = [...s.replace(/\/\/[^\n]*/g, '').matchAll(/"([^"]*)"|([{}])|([^\s{}"]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
  let i = 0;
  const block = (): Record<string, unknown> => {
    const o: Record<string, unknown> = {};
    while (i < tok.length && tok[i] !== '}') {
      const k = tok[i++]!.toLowerCase();
      if (tok[i] === '{') { i++; o[k] = block(); i++; } else o[k] = tok[i++];
    }
    return o;
  };
  return block();
}

/** navigation areas (CS2 or Source 1 .nav) → the 'areas' sections of a DVM and its ladders */
function areaNav(nav: Cs2Nav): { sections: Section[]; ladders: unknown[]; links: number } {
  const idIndex = new Map<number, number>();
  nav.ids.forEach((id, i) => idIndex.set(id, i));
  const polyStart = new Uint32Array(nav.polys.length + 1);
  nav.polys.forEach((p, i) => { polyStart[i + 1] = polyStart[i]! + p.length; });
  const polyIdx = new Uint32Array(polyStart[nav.polys.length]!);
  nav.polys.forEach((p, i) => polyIdx.set(p, polyStart[i]!));
  // connections per side (sides of area i are polyStart[i] … polyStart[i+1]−1)
  const connStart = new Uint32Array(polyIdx.length + 1), connTo: number[] = [];
  let side = 0;
  for (const sides of nav.conns) for (const list of sides) {
    for (const id of list) { const t = idIndex.get(id); if (t !== undefined) connTo.push(t); }
    connStart[++side] = connTo.length;
  }
  // ladders: the areas near the top and near the bottom
  const areaZ = (a: number) => { const p = nav.polys[a]!; let z = 0; for (const c of p) z += nav.corners[c * 3 + 2]!; return z / p.length; };
  const ladders = nav.ladders.map((l) => {
    const areas = [...new Set(l.areas.map((id) => idIndex.get(id)).filter((a): a is number => a !== undefined))];
    const top = areas.filter((a) => Math.abs(areaZ(a) - l.top[2]!) < Math.abs(areaZ(a) - l.bottom[2]!));
    const bottom = areas.filter((a) => !top.includes(a));
    return { top: l.top.map((v) => Math.round(v)), bottom: l.bottom.map((v) => Math.round(v)), topAreas: top, bottomAreas: bottom };
  }).filter((l) => l.topAreas.length && l.bottomAreas.length);
  const sections: Section[] = [
    { name: 'corners', data: nav.corners }, { name: 'polyStart', data: polyStart }, { name: 'polyIdx', data: polyIdx },
    { name: 'connStart', data: connStart }, { name: 'connTo', data: Uint32Array.from(connTo) },
  ];
  return { sections, ladders, links: connTo.length };
}

/** the CS2 build the maps were taken from (steam.inf PatchVersion) — the label of every CS2 entry */
const CS2_VERSION = process.env.CS2_VERSION ? `(${process.env.CS2_VERSION})` : '(2023+)';

async function cs2(): Promise<void> {
  const dir = join(SRC, 'cs2');
  if (!existsSync(dir)) return;
  mkdirSync(join(OUT, 'cs2'), { recursive: true });
  for (const f of readdirSync(join(dir, 'maps')).filter((f) => f.endsWith('.nav')).sort()) {
    const map = f.replace(/\.nav$/, '');
    const nav = readCs2Nav(new Uint8Array(readFileSync(join(dir, 'maps', f))));
    const an = areaNav(nav), ladders = an.ladders;
    // overviews
    const overviews: OverviewMeta[] = [];
    const ovTxt = join(dir, 'resource/overviews', map + '.txt');
    if (existsSync(ovTxt)) {
      const kv = kvText(readFileSync(ovTxt, 'utf8'));
      const o = (Object.values(kv)[0] ?? {}) as Record<string, unknown>;
      const posX = Number(o.pos_x), posY = Number(o.pos_y), scale = Number(o.scale);
      const vs = (o.verticalsections ?? {}) as Record<string, Record<string, string>>;
      // RadGen radars (community maps, "autogenerated_tga"): <map>_radar_tga, their scale is per pixel of the full
      // texture (4096); Valve's own: <map>_radar_psd, scale per pixel of a 1024 image
      const gen = o.autogenerated_tga === '1';
      for (const [suffix, sec] of [['', vs.default], ['_lower', vs.lower]] as const) {
        const names = gen ? ['_radar_tga', '_radar_psd'] : ['_radar_psd', '_radar_tga'];
        const vt = names.map((n) => join(dir, 'panorama/images/overheadmaps', `${map}${suffix}${n}.vtex_c`)).find((p) => existsSync(p));
        if (!vt) continue;
        const img = decodeVtex(new Uint8Array(readFileSync(vt)), 1024);
        await webp(img.rgba, img.width, img.height, join(OUT, 'cs2', `${map}${suffix}.webp`));
        const k = (gen ? img.info.width : 1024) / img.width; // a smaller mip covers the same area
        const ov: OverviewMeta = { file: `cs2/${map}${suffix}.webp`, posX, posY, scale: scale * k, w: img.width, h: img.height };
        if (sec) { ov.zMin = Number(sec.altitudemin ?? -1e5); ov.zMax = Number(sec.altitudemax ?? 1e5); }
        overviews.push(ov);
      }
    }
    const sections = an.sections;
    const meta = { game: 'cs2', map, nav: { kind: 'areas', ladders }, overviews };
    const bin = gzipSync(writeDvm(meta, sections), { level: 9 });
    writeFileSync(join(OUT, 'cs2', map + '.dvm'), bin);
    const dateFile = join(dir, 'maps', map + '.date'), date = existsSync(dateFile) ? readFileSync(dateFile, 'utf8').trim() : undefined;
    index.maps.push({ game: 'cs2', map, file: `cs2/${map}.dvm`, nav: 'areas', overviews, bytes: bin.length, version: CS2_VERSION, ...(date ? { date } : {}) });
    console.log(`cs2 ${map}: ${nav.polys.length} areas, ${an.links} links, ${ladders.length} ladders, ${overviews.length} overviews, ${(bin.length / 1024).toFixed(0)} KB`);
  }
}


// ---------- Source 1: CS:GO and CS:S builds (VBSP + .nav + HLTV overviews) ----------
/** collected builds: <src>/<dir>/maps/*.bsp + *.nav, resource/overviews/<map>.txt + <map>_radar.dds */
const SOURCE1: { dir: string; game: string; version: string }[] = [
  { dir: 'csgo2011', game: 'csgo', version: '(2011 beta 1.0.0.40)' },
  { dir: 'csgo', game: 'csgo', version: '(Legacy 1.38.8.1)' },
  { dir: 'css', game: 'css', version: '(Steam)' },
];

/** MD5_MapFile (Source 2013): MD5 over every VBSP lump except the entity lump, in lump order (checked on a CS:S demo) */
function md5Lumps(bsp: Uint8Array): string {
  const dv = new DataView(bsp.buffer, bsp.byteOffset, bsp.byteLength), h = createHash('md5');
  for (let l = 1; l < 64; l++) {
    const o = dv.getInt32(8 + l * 16, true), n = dv.getInt32(12 + l * 16, true);
    if (n > 0 && o >= 0 && o + n <= bsp.length) h.update(bsp.subarray(o, o + n));
  }
  return h.digest('hex');
}

async function source1(set: { dir: string; game: string; version: string }): Promise<void> {
  const dir = join(SRC, set.dir);
  if (!existsSync(join(dir, 'maps'))) return;
  const outDir = join(OUT, set.game, set.dir);
  mkdirSync(outDir, { recursive: true });
  // Danger Zone (dz_) maps are left out: ~3.7 MB each
  for (const f of readdirSync(join(dir, 'maps')).filter((f) => /^(de|cs|ar|gd)_\w+\.bsp$/.test(f)).sort()) {
    const map = f.replace(/\.bsp$/, ''), navFile = join(dir, 'maps', map + '.nav');
    if (!existsSync(navFile)) { console.log(`${set.dir} ${map}: no .nav, skipped`); continue; }
    const t0 = performance.now();
    const raw = new Uint8Array(readFileSync(join(dir, 'maps', f)));
    // collect.sh may strip big BSPs down to the lumps needed here and leave the CRC of the full file next to them
    const crcFile = join(dir, 'maps', map + '.crc');
    // (several values: the lumps in file order — CS:GO — and in lump order, for older branches)
    const crc = existsSync(crcFile) ? readFileSync(crcFile, 'utf8').trim().split(/\s+/) : bspMapCrcs(raw).map((c) => c.toString(16).padStart(8, '0'));
    // MD5 of the map file as Source 2013 demos carry it (lumps without the entity lump, in lump order), from collect.sh
    const md5File = join(dir, 'maps', map + '.md5');
    const md5 = existsSync(md5File) ? readFileSync(md5File, 'utf8').trim().split(/\s+/) : [md5Lumps(raw)];
    let nav, bsp;
    try { nav = readSource1Nav(new Uint8Array(readFileSync(navFile))); bsp = readVbsp(raw); } catch (e) { console.log(`${set.dir} ${map}: skip: ${(e as Error).message}`); continue; }
    const an = areaNav(nav);
    // level mesh: only what lies near the playable space (drops the 3D skybox), shared vertices on a 1-unit grid
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nav.corners.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, nav.corners[i + k]!); hi[k] = Math.max(hi[k]!, nav.corners[i + k]!); }
    const M = 768, near = (x: number, y: number, z: number) => x > lo[0]! - M && x < hi[0]! + M && y > lo[1]! - M && y < hi[1]! + M && z > lo[2]! - M && z < hi[2]! + M * 2;
    const vmap = new Map<string, number>(), verts: number[] = [], tri: number[] = [];
    const T = bsp.tris;
    for (let i = 0; i < T.length; i += 9) {
      if (!near(T[i]!, T[i + 1]!, T[i + 2]!) && !near(T[i + 3]!, T[i + 4]!, T[i + 5]!) && !near(T[i + 6]!, T[i + 7]!, T[i + 8]!)) continue;
      const ix: number[] = [];
      for (let k = 0; k < 9; k += 3) {
        const x = Math.round(T[i + k]!), y = Math.round(T[i + k + 1]!), z = Math.round(T[i + k + 2]!), key = `${x},${y},${z}`;
        let v = vmap.get(key);
        if (v === undefined) { v = verts.length / 3; vmap.set(key, v); verts.push(x, y, z); }
        ix.push(v);
      }
      if (ix[0] !== ix[1] && ix[1] !== ix[2] && ix[0] !== ix[2]) tri.push(...ix);
    }
    // overview: HLTV file + DDS radar (CS:GO 2011 / CS:S) or VTF (later CS:GO, materials/overviews)
    const overviews: OverviewMeta[] = [];
    const ovTxt = join(dir, 'resource/overviews', map + '.txt');
    if (existsSync(ovTxt)) {
      const kv = kvText(readFileSync(ovTxt, 'latin1'));
      const o = (Object.values(kv)[0] ?? {}) as Record<string, unknown>;
      const posX = Number(o.pos_x), posY = Number(o.pos_y), scale = Number(o.scale);
      const vs = (o.verticalsections ?? {}) as Record<string, Record<string, string>>;
      // vertical sections: "default" is <map>_radar.dds, any other (lower, higher…) is <map>_<name>_radar.dds
      const secs: [string, Record<string, string> | undefined][] = Object.keys(vs).length ? Object.entries(vs).map(([k, v]) => [k === 'default' ? '' : `_${k}`, v]) : [['', undefined]];
      for (const [suffix, sec] of secs) {
        // the image: <map>_radar.dds (CS:GO), the overview material (CS:S: materials/overviews/<map>.vtf) or <map>_radar.vtf
        const mat = typeof o.material === 'string' && !suffix ? join(dir, 'materials', `${o.material}.vtf`) : '';
        const file = [join(dir, 'resource/overviews', `${map}${suffix}_radar.dds`), mat, join(dir, 'materials/overviews', `${map}${suffix}_radar.vtf`)].find((p) => p && existsSync(p));
        if (!file) continue;
        const b = readFileSync(file), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        const img = file.endsWith('.vtf') ? decodeVTF(ab) : decodeDDS(ab);
        if (!img.rgba) continue;
        await webp(img.rgba, img.width, img.height, join(outDir, `${map}${suffix}.webp`));
        const ov: OverviewMeta = { file: `${set.game}/${set.dir}/${map}${suffix}.webp`, posX, posY, scale: scale * (1024 / img.width), w: img.width, h: img.height };
        if (sec) { ov.zMin = Number(sec.altitudemin ?? -1e5); ov.zMax = Number(sec.altitudemax ?? 1e5); }
        overviews.push(ov);
      }
    }
    const sections: Section[] = [...an.sections,
      { name: 'meshV', data: Int16Array.from(verts) }, { name: 'meshI', data: verts.length / 3 < 65536 ? Uint16Array.from(tri) : Uint32Array.from(tri) }];
    const meta = { game: set.game, map, nav: { kind: 'areas', ladders: an.ladders }, overviews };
    const bin = gzipSync(writeDvm(meta, sections), { level: 9 });
    writeFileSync(join(outDir, map + '.dvm'), bin);
    index.maps.push({ game: set.game, map, file: `${set.game}/${set.dir}/${map}.dvm`, nav: 'areas', overviews, bytes: bin.length, version: set.version, crc, md5 });
    console.log(`${set.dir} ${map}: VBSP v${bsp.version}, ${bsp.faces} faces + ${bsp.disps} displacements → ${tri.length / 3} tris, nav v${nav.version} ${nav.polys.length} areas, ${an.ladders.length} ladders, ${overviews.length} overviews, ${(bin.length / 1024).toFixed(0)} KB, ${(performance.now() - t0).toFixed(0)} ms`);
  }
}

// ---------- sounds ----------
/** logical sound → file in CS 1.6 (sound/…) and CS2 (sounds/….vsnd_c) */
const SOUNDS: Record<string, [string, string]> = {
  glock: ['weapons/glock18-2.wav', 'weapons/glock18/glock_01'], usp: ['weapons/usp1.wav', 'weapons/usp/usp_01'],
  usp_s: ['weapons/usp1.wav', 'weapons/usp/usp_01'], hkp2000: ['weapons/usp_unsil-1.wav', 'weapons/hkp2000/hkp2000_01'],
  p228: ['weapons/p228-1.wav', 'weapons/p250/p250_01'], p250: ['weapons/p228-1.wav', 'weapons/p250/p250_01'],
  deagle: ['weapons/deagle-2.wav', 'weapons/deagle/deagle_01'], revolver: ['weapons/deagle-1.wav', 'weapons/deagle/deagle_01'],
  elite: ['weapons/elite_fire.wav', 'weapons/elite/elites_01'], fiveseven: ['weapons/fiveseven-1.wav', 'weapons/fiveseven/fiveseven_01'],
  cz75a: ['weapons/fiveseven-1.wav', 'weapons/cz75a/cz75_01'], tec9: ['weapons/glock18-2.wav', 'weapons/tec9/tec9_01'],
  mac10: ['weapons/mac10-1.wav', 'weapons/mac10/mac10_01'], tmp: ['weapons/tmp-1.wav', 'weapons/mp9/mp9_01'], mp9: ['weapons/tmp-1.wav', 'weapons/mp9/mp9_01'],
  mp5: ['weapons/mp5-1.wav', 'weapons/mp5/mp5_01'], mp5sd: ['weapons/mp5-1.wav', 'weapons/mp5/mp5_01'], mp7: ['weapons/mp5-2.wav', 'weapons/mp7/mp7_01'],
  ump45: ['weapons/ump45-1.wav', 'weapons/ump45/ump45_01'], p90: ['weapons/p90-1.wav', 'weapons/p90/p90_01'], bizon: ['weapons/mp5-2.wav', 'weapons/bizon/bizon_01'],
  m3: ['weapons/m3-1.wav', 'weapons/nova/nova-1'], nova: ['weapons/m3-1.wav', 'weapons/nova/nova-1'], xm1014: ['weapons/xm1014-1.wav', 'weapons/xm1014/xm1014-1'],
  mag7: ['weapons/m3-1.wav', 'weapons/mag7/mag7_01'], sawedoff: ['weapons/m3-1.wav', 'weapons/sawedoff/sawedoff-1'],
  galil: ['weapons/galil-1.wav', 'weapons/galilar/galil_01'], galilar: ['weapons/galil-1.wav', 'weapons/galilar/galil_01'],
  famas: ['weapons/famas-1.wav', 'weapons/famas/famas_01'], ak47: ['weapons/ak47-1.wav', 'weapons/ak47/ak47_01'],
  m4a1: ['weapons/m4a1_unsil-1.wav', 'weapons/m4a1/m4a1_01'], m4a4: ['weapons/m4a1_unsil-1.wav', 'weapons/m4a1/m4a1_01'],
  m4a1_s: ['weapons/m4a1-1.wav', 'weapons/m4a1/m4a1_silencer_01'], sg552: ['weapons/sg552-1.wav', 'weapons/sg556/sg556_01'],
  sg556: ['weapons/sg552-1.wav', 'weapons/sg556/sg556_01'], aug: ['weapons/aug-1.wav', 'weapons/aug/aug_01'],
  scout: ['weapons/scout_fire-1.wav', 'weapons/ssg08/ssg08_01'], ssg08: ['weapons/scout_fire-1.wav', 'weapons/ssg08/ssg08_01'],
  awp: ['weapons/awp1.wav', 'weapons/awp/awp_01'], g3sg1: ['weapons/g3sg1-1.wav', 'weapons/g3sg1/g3sg1_01'],
  sg550: ['weapons/sg550-1.wav', 'weapons/scar20/scar20_01'], scar20: ['weapons/sg550-1.wav', 'weapons/scar20/scar20_01'],
  m249: ['weapons/m249-1.wav', 'weapons/m249/m249_01'], negev: ['weapons/m249-2.wav', 'weapons/negev/negev_01'],
  knife: ['weapons/knife_slash1.wav', 'weapons/knife/knife_swish_light_01'],
  he: ['weapons/hegrenade-1.wav', 'weapons/hegrenade/hegrenade_detonate_02'], flash: ['weapons/flashbang-1.wav', 'weapons/flashbang/flashbang_explode1'],
  smoke: ['weapons/sg_explode.wav', 'weapons/smokegrenade/smoke_emit'], molotov: ['weapons/hegrenade-2.wav', 'weapons/molotov/molotov_detonate_1'],
  c4_plant: ['weapons/c4_plant.wav', 'weapons/c4/c4_plant'], c4_beep: ['weapons/c4_beep1.wav', 'weapons/c4/c4_beep2'],
  c4_defused: ['weapons/c4_disarmed.wav', 'weapons/c4/c4_disarmfinish'], c4_explode: ['weapons/c4_explode1.wav', 'weapons/c4/c4_explode1'],
  death: ['player/die1.wav', 'player/death1'], headshot: ['player/headshot1.wav', 'player/headshot_noarmor_01'],
  hit: ['player/bhit_kevlar-1.wav', 'player/kevlar1'],
  step1: ['player/pl_step1.wav', 'player/footsteps/concrete_ct_01'], step2: ['player/pl_step2.wav', 'player/footsteps/concrete_ct_02'],
  step3: ['player/pl_step3.wav', 'player/footsteps/concrete_ct_03'], step4: ['player/pl_step4.wav', 'player/footsteps/concrete_ct_04'],
  land: ['player/pl_jump1.wav', 'player/footsteps/land_concrete_01'], jump: ['player/pl_jump2.wav', 'player/footsteps/jump_launch_01'], t_win: ['radio/terwin.wav', ''], ct_win: ['radio/ctwin.wav', ''],
  bomb_planted: ['radio/bombpl.wav', ''], bomb_defused: ['radio/bombdef.wav', ''],
};

/** PCM of a CS2 vsnd_c: (rate, channels, samples) from CTRL (KV3) or the 48-byte DATA header; samples follow the blocks */
function vsndToWav(u8: Uint8Array): { data: Uint8Array; ext: string } {
  const r = readResource(u8);
  const end = r.blocks.reduce((a, b) => Math.max(a, b.offset + b.size), 0);
  let rate = 44100, ch = 1, bits = 16, size = u8.length - end;
  const ctrl = r.blocks.find((b) => b.type === 'CTRL');
  const data = r.blocks.find((b) => b.type === 'DATA');
  if (ctrl) {
    const s = (readKV3(u8, ctrl.offset, ctrl.offset + ctrl.size) as Record<string, Record<string, unknown>>).m_vSound ?? {};
    rate = Number(s.m_nRate ?? rate); ch = Number(s.m_nChannels ?? 1);
    size = Math.min(size, Number(s.m_nStreamingSize ?? size));
    // MP3 streams are stored as they are
    if (s.m_nFormat === 'MP3') return { data: u8.slice(end, end + size), ext: 'mp3' };
    if (s.m_nFormat !== 'PCM16') throw new Error('vsnd format ' + String(s.m_nFormat));
  } else if (data && data.size >= 48) {
    const dv = new DataView(u8.buffer, u8.byteOffset + data.offset, 48);
    rate = dv.getUint16(0, true);
    const fmt = u8[data.offset + 2]!; ch = u8[data.offset + 3]! || 1;
    size = Math.min(size, dv.getUint32(24, true) || size);
    if (fmt === 2) return { data: u8.slice(end, end + size), ext: 'mp3' };
    if (fmt !== 0) throw new Error('vsnd format ' + fmt);
  }
  const wav = new Uint8Array(44 + size), dv = new DataView(wav.buffer);
  const w4 = (o: number, s: string) => { for (let i = 0; i < 4; i++) wav[o + i] = s.charCodeAt(i); };
  w4(0, 'RIFF'); dv.setUint32(4, 36 + size, true); w4(8, 'WAVE'); w4(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, ch, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * (bits / 8), true); dv.setUint16(32, ch * (bits / 8), true);
  dv.setUint16(34, bits, true); w4(36, 'data'); dv.setUint32(40, size, true);
  wav.set(u8.subarray(end, end + size), 44);
  return { data: wav, ext: 'wav' };
}

function sounds(): void {
  let ff = true;
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ff = false; console.log('ffmpeg not found: sounds are skipped'); }
  if (!ff) return;
  const tmp = join(SRC, '.snd');
  mkdirSync(tmp, { recursive: true });
  for (const [set, gi] of [['cs16', 0], ['cs2', 1]] as const) {
    const outDir = join(PUB, 'sounds', set);
    mkdirSync(outDir, { recursive: true });
    const list: Record<string, string> = {};
    for (const [id, files] of Object.entries(SOUNDS)) {
      let src = files[gi];
      // the other game's sound when this one has none (radio)
      let fromCs16 = gi === 0;
      if (!src) { src = files[0]; fromCs16 = true; }
      let path = fromCs16 ? join(SRC, 'cs16/sound', src) : join(SRC, 'cs2/sounds', src + '.vsnd_c');
      if (!existsSync(path) && !fromCs16) { console.log(`sound ${set}/${id}: no ${src}, CS 1.6 sound instead`); fromCs16 = true; path = join(SRC, 'cs16/sound', files[0]); }
      if (!existsSync(path)) { console.log(`sound ${set}/${id}: no ${src}`); continue; }
      let input = path;
      if (!fromCs16) {
        const a = vsndToWav(new Uint8Array(readFileSync(path)));
        input = join(tmp, `${set}_${id}.${a.ext}`);
        writeFileSync(input, a.data);
      }
      const out = join(outDir, id + '.ogg');
      // mono Opus, at most 2.5 s (4 s for long effects) with a short fade out
      const long = /^(smoke|c4_explode|molotov|t_win|ct_win|bomb_planted|bomb_defused|c4_defused)$/.test(id);
      const dur = long ? 4 : 2.5;
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', input, '-t', String(dur), '-af', `afade=t=out:st=${dur - 0.3}:d=0.3`, '-ac', '1', '-c:a', 'libopus', '-b:a', '40k', out]);
      list[id] = `sounds/${set}/${id}.ogg`;
    }
    index.sounds[set] = list;
    console.log(`sounds ${set}: ${Object.keys(list).length}`);
  }
}

/**
 * Quake sounds: every sample of the games' sound/ folders (from the PAK / PK3 files, unpacked to SRC/idsnd/<set>/<folder>/sound),
 * the first folder that has a name wins; mono Opus, at most 3 s. The ids are the sample paths without "sound/" and the
 * extension (weapons/rocket1i): the parsers report sounds by these names.
 */
function idSounds(): void {
  const sets: [string, string[]][] = [['quake', ['id1', 'hipnotic', 'rogue', 'ctf']], ['quake2', ['baseq2', 'rogue', 'xatrix']], ['quakelive', ['baseq3']]];
  for (const [set, subs] of sets) {
    const list: Record<string, string> = {};
    const outDir = join(PUB, 'sounds', set);
    for (const sub of subs) {
      const root = join(SRC, 'idsnd', set, sub, 'sound');
      if (!existsSync(root)) continue;
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
      for (const file of walk(root)) {
        if (!/\.(wav|ogg)$/i.test(file)) continue;
        const id = file.slice(root.length + 1).replace(/\\/g, '/').replace(/\.(wav|ogg)$/i, '').toLowerCase();
        if (list[id]) continue;
        const out = join(outDir, id + '.ogg');
        mkdirSync(dirname(out), { recursive: true });
        try {
          if (!existsSync(out)) execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-t', '3', '-af', 'afade=t=out:st=2.7:d=0.3', '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', out]);
          list[id] = `sounds/${set}/${id}.ogg`;
        } catch { console.log(`sound ${set}/${id}: ffmpeg failed`); }
      }
    }
    if (Object.keys(list).length) index.sounds[set] = list;
    console.log(`sounds ${set}: ${Object.keys(list).length}`);
  }
}

// ONLY=czero,cs16 … rebuilds just these games and keeps the rest of the existing index (and its sounds)
const ONLY = process.env.ONLY?.split(',').map((x) => x.trim()).filter(Boolean);
if (ONLY) {
  const old = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')) as typeof index;
  index.maps = old.maps.filter((m) => !ONLY.includes(m.game) && !ONLY.some((o) => m.file.startsWith(`${m.game}/${o}/`)));
  index.sounds = old.sounds;
}
const want = (g: string): boolean => !ONLY || ONLY.includes(g);
if (want('cs16')) await goldsrc('cs16');
if (want('czero')) await goldsrc('czero');
if (want('quake')) await quake();
if (want('quake2')) await idtechIbsp('quake2', ['baseq2', 'rogue', 'xatrix', 'ctf']);
if (want('quakelive')) await idtechIbsp('quakelive', ['baseq3']);
if (want('cs2')) await cs2();
for (const set of SOURCE1) if (want(set.game) || want(set.dir)) await source1(set);
if (!ONLY || ONLY.includes('sounds')) sounds();
if (!ONLY || ONLY.includes('idsounds')) idSounds();
index.maps.sort((a, b) => a.game.localeCompare(b.game) || a.map.localeCompare(b.map));
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
const total = index.maps.reduce((a, m) => a + m.bytes, 0);
console.log(`index: ${index.maps.length} maps, ${(total / 1048576).toFixed(1)} MB of map data`);
