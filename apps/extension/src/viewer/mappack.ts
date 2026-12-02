// Map pack shipped with the extension (built by tools/mappack from CS 1.6 and CS2 installs):
// maps/index.json, maps/<game>/<map>.dvm (gzipped DVM container), overview images, sounds.

export interface OverviewMeta { file: string; posX: number; posY: number; scale: number; w: number; h: number; zMin?: number; zMax?: number }
export interface PackIndexMap { game: string; map: string; file: string; nav: 'grid' | 'areas'; overviews: OverviewMeta[]; bytes: number }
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
  return { game: meta.game, map: meta.map, nav, overviews: meta.overviews, mesh: s.meshV ? { v: s.meshV as Int16Array, i: s.meshI as Uint16Array | Uint32Array } : null };
}

export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const ds = new DecompressionStream('gzip');
  return new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
}

/** which pack serves a demo's game: CS 1.6 levels for GoldSrc and CS:S, CS2 levels for CS:GO and CS2 */
export function packGames(game: string): string[] {
  if (game === 'cs2' || game === 'csgo') return ['cs2', 'cs16'];
  if (game === 'cs16' || game === 'czero' || game === 'css') return ['cs16', 'cs2'];
  return [];
}

let indexPromise: Promise<PackIndex | null> | null = null;

/** the pack index (null when the extension was built without the pack) */
export function packIndex(base = ''): Promise<PackIndex | null> {
  indexPromise ??= fetch(base + 'maps/index.json').then((r) => (r.ok ? (r.json() as Promise<PackIndex>) : null)).catch(() => null);
  return indexPromise;
}

/** the map of a demo from the pack, or null */
export async function loadMapPack(game: string, map: string, base = ''): Promise<{ pack: MapPack; entry: PackIndexMap } | null> {
  const idx = await packIndex(base);
  if (!idx) return null;
  const name = map.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.(bsp|vpk)$/, '');
  for (const g of packGames(game)) {
    const entry = idx.maps.find((m) => m.game === g && m.map === name);
    if (!entry) continue;
    const r = await fetch(base + 'maps/' + entry.file);
    if (!r.ok) continue;
    return { pack: readDvm(await gunzip(await r.arrayBuffer())), entry };
  }
  return null;
}
