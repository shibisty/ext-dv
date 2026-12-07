import { hasMapId, mapCrcMatches } from '@gdrjs/core';
import { MeshoptDecoder } from 'meshoptimizer';
import type { Teleporter } from './arena';

/** the mesh decoder (WebAssembly) is ready: wait for it once before reading map packs */
export const dvmReady: Promise<void> = MeshoptDecoder.ready;
// Map pack shipped with the extension (built by tools/mappack from CS 1.6 and CS2 installs):
// maps/index.json, maps/<game>/<map>.dvm (gzipped DVM container), overview images, sounds.

export interface OverviewMeta { file: string; posX: number; posY: number; scale: number; w: number; h: number; zMin?: number; zMax?: number }
export interface PackIndexMap {
  game: string; map: string; file: string; nav: 'grid' | 'areas'; overviews: OverviewMeta[]; bytes: number;
  /** which version of the map this is (several entries of one game and map can exist), e.g. "Steam 2003+" */
  version?: string;
  /** the map file's CRC_MapFile values (hex) this entry was built from or matches */
  crc?: string[];
  /** the map file's MD5 (hex), as Source 2013 demos carry it */
  md5?: string[];
}
export interface PackIndex { version: number; maps: PackIndexMap[]; sounds: Record<string, Record<string, string>> }

export interface GridNavData {
  kind: 'grid'; cell: number; x0: number; y0: number; ladders: [number, number][];
  ix: Uint16Array; iy: Uint16Array; z: Int16Array; flags: Uint8Array; walk: Uint8Array; drop: Uint8Array; jump: Uint8Array;
}
export interface AreaNavData {
  kind: 'areas';
  ladders: { top: number[]; bottom: number[]; topAreas: number[]; bottomAreas: number[] }[];
  corners: Float32Array; polyStart: Uint32Array; polyIdx: Uint32Array; connStart: Uint32Array; connTo: Uint32Array;
}
export interface MapPack {
  game: string;
  map: string;
  nav: GridNavData | AreaNavData;
  overviews: OverviewMeta[];
  /** level mesh (GoldSrc): vertices (x, y, z) and triangle indices */
  mesh: { v: Int16Array; i: Uint16Array | Uint32Array } | null;
  /** teleporters and jump pads (Quake games) */
  teleporters: Teleporter[];
}

type Arr = Float32Array | Int16Array | Uint16Array | Uint32Array | Int32Array | Uint8Array;
const CTOR: Record<string, new (b: ArrayBuffer, o: number, n: number) => Arr> = {
  f32: Float32Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array, u8: Uint8Array,
};
const SIZE: Record<string, number> = { f32: 4, i16: 2, u16: 2, u32: 4, i32: 4, u8: 1 };

/** parse an ungzipped DVM container */
export function readDvm(buf: ArrayBuffer): MapPack {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  if (u8[0] !== 0x44 || u8[1] !== 0x56 || u8[2] !== 0x4d || u8[3] !== 0x31) throw new Error('not a map pack file');
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + jl))) as {
    game: string; map: string; nav: Record<string, unknown>; overviews: OverviewMeta[]; sections: { name: string; type: string; length: number }[];
    teleporters?: Teleporter[];
    /** the level mesh coded with meshoptimizer (sections meshVE / meshIE) */
    mesh?: { codec: 'meshopt'; v: number; i: number };
  };
  let p = 8 + jl;
  p += (4 - (p % 4)) % 4;
  const s: Record<string, Arr> = {};
  for (const sec of meta.sections) {
    const C = CTOR[sec.type];
    if (!C) throw new Error('map pack: section type ' + sec.type);
    // copy: sections must be aligned to their element size
    const bytes = sec.length * SIZE[sec.type]!;
    s[sec.name] = new C(buf.slice(p, p + bytes), 0, sec.length);
    p += Math.ceil(bytes / 4) * 4;
  }
  const nav = meta.nav.kind === 'grid'
    ? { ...(meta.nav as Omit<GridNavData, 'ix'>), ix: s.ix as Uint16Array, iy: s.iy as Uint16Array, z: s.z as Int16Array, flags: s.flags as Uint8Array, walk: s.walk as Uint8Array, drop: s.drop as Uint8Array, jump: s.jump as Uint8Array } as GridNavData
    : { ...(meta.nav as Omit<AreaNavData, 'corners'>), corners: s.corners as Float32Array, polyStart: s.polyStart as Uint32Array, polyIdx: s.polyIdx as Uint32Array, connStart: s.connStart as Uint32Array, connTo: s.connTo as Uint32Array } as AreaNavData;
  let mesh: MapPack['mesh'] = s.meshV ? { v: s.meshV as Int16Array, i: s.meshI as Uint16Array | Uint32Array } : null;
  if (meta.mesh?.codec === 'meshopt' && s.meshVE && s.meshIE) mesh = decodeMesh(s.meshVE as Uint8Array, s.meshIE as Uint8Array, meta.mesh.v, meta.mesh.i);
  return { game: meta.game, map: meta.map, nav, overviews: meta.overviews, mesh, teleporters: meta.teleporters ?? [] };
}

/** meshopt-coded vertices (4 × i16, the 4th unused) and triangle indices → x, y, z per vertex and the indices */
function decodeMesh(ve: Uint8Array, ie: Uint8Array, nv: number, ni: number): { v: Int16Array; i: Uint16Array | Uint32Array } {
  const v4 = new Int16Array(nv * 4);
  MeshoptDecoder.decodeVertexBuffer(new Uint8Array(v4.buffer), nv, 8, ve);
  const v = new Int16Array(nv * 3);
  for (let k = 0; k < nv; k++) { v[k * 3] = v4[k * 4]!; v[k * 3 + 1] = v4[k * 4 + 1]!; v[k * 3 + 2] = v4[k * 4 + 2]!; }
  const small = nv < 65536;
  const i = small ? new Uint16Array(ni) : new Uint32Array(ni);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(i.buffer), ni, small ? 2 : 4, ie);
  return { v, i };
}

export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream('gzip');
  return new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
}

/**
 * which packs can serve a demo's game, best first: its own game's maps (every version of them), then the nearest other game:
 * Condition Zero falls back to 1.6 maps (CZ servers run them too), CS:S to 1.6 levels, CS:GO to CS2 ones
 */
export function packGames(game: string): string[] {
  if (game === 'cs2') return ['cs2', 'csgo', 'cs16'];
  if (game === 'csgo') return ['csgo', 'cs2', 'cs16'];
  if (game === 'czero') return ['czero', 'cs16', 'cs2'];
  if (game === 'css') return ['css', 'cs16', 'czero', 'cs2'];
  if (game === 'cs16') return ['cs16', 'czero', 'cs2'];
  if (game === 'quake' || game === 'quakeworld') return ['quake'];
  if (game === 'quake2') return ['quake2'];
  if (game === 'quakelive') return ['quakelive'];
  if (game === 'quake3' || game === 'quake3ta') return ['quake3', 'quakelive'];
  return [];
}

/** the name of a pack's game for the status line */
export function packGameTitle(game: string): string {
  return ({ cs16: 'CS 1.6', czero: 'CS: Condition Zero', css: 'CS:S', csgo: 'CS:GO', cs2: 'CS2', quake: 'Quake', quakeworld: 'QuakeWorld', quake2: 'Quake II', quake3: 'Quake III', quakelive: 'Quake Live' } as Record<string, string>)[game] ?? game;
}

let indexPromise: Promise<PackIndex | null> | null = null;

/** the pack index (null when the extension was built without the pack) */
export function packIndex(base = ''): Promise<PackIndex | null> {
  indexPromise ??= fetch(base + 'maps/index.json').then((r) => (r.ok ? (r.json() as Promise<PackIndex>) : null)).catch(() => null);
  return indexPromise;
}

/** how well the pack map fits the demo: the same file (by CRC/MD5), the same game, or another game / unknown version */
export type PackMatch = 'exact' | 'game' | 'approx';

export interface DemoMapId { game: string; map: string; mapCrc?: number; mapCrcMunged?: number; mapMd5?: string }

/** pick the pack entry for a demo: the exact map file first (CRC / MD5), then the demo's own game, then the other games */
export function pickPackEntry(idx: PackIndex, info: DemoMapId): { entry: PackIndexMap; match: PackMatch } | null {
  const name = info.map.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.(bsp|vpk)$/, '');
  const order = packGames(info.game);
  const cands = idx.maps.filter((m) => m.map === name && order.includes(m.game))
    .sort((a, b) => order.indexOf(a.game) - order.indexOf(b.game));
  if (!cands.length) return null;
  const exact = cands.find((m) => m.crc?.some((c) => mapCrcMatches(info, parseInt(c, 16))) || (!!info.mapMd5 && !!m.md5?.includes(info.mapMd5)));
  if (exact) return { entry: exact, match: 'exact' };
  const first = cands[0]!;
  // the demo names its map file, the pack has the same game but another file: the version differs
  const own = first.game === info.game && !hasMapId(info);
  return { entry: first, match: own ? 'game' : 'approx' };
}

/** the map of a demo from the pack, or null */
export async function loadMapPack(info: DemoMapId, base = ''): Promise<{ pack: MapPack; entry: PackIndexMap; match: PackMatch } | null> {
  const idx = await packIndex(base);
  if (!idx) return null;
  const pick = pickPackEntry(idx, info);
  if (!pick) return null;
  const r = await fetch(base + 'maps/' + pick.entry.file);
  if (!r.ok) return null;
  const buf = await gunzip(await r.arrayBuffer());
  await dvmReady;
  return { pack: readDvm(buf), ...pick };
}
