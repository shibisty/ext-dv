// Radar (overview) images of maps: parameters, parsing of overview .txt files and storage in IndexedDB.

export interface OverviewParams { posX: number; posY: number; scale: number }

/**
 * Known radar parameters of CS:GO / CS2 maps (resource/overviews/<map>.txt): image pixel = (x − pos_x) / scale, (pos_y − y) / scale.
 * Only the numbers are built in, the images come from the user's game files.
 */
export const KNOWN: Record<string, OverviewParams> = {
  de_dust2: { posX: -2476, posY: 3239, scale: 4.4 },
  de_mirage: { posX: -3230, posY: 1713, scale: 5.0 },
  de_inferno: { posX: -2087, posY: 3870, scale: 4.9 },
  de_nuke: { posX: -3453, posY: 2887, scale: 7.0 },
  de_overpass: { posX: -4831, posY: 1781, scale: 5.2 },
  de_vertigo: { posX: -3168, posY: 1762, scale: 4.0 },
  de_ancient: { posX: -2953, posY: 2164, scale: 5.0 },
  de_anubis: { posX: -2796, posY: 3328, scale: 5.22 },
  de_train: { posX: -2308, posY: 2078, scale: 4.082 },
  de_cache: { posX: -2000, posY: 3250, scale: 5.5 },
  cs_office: { posX: -1838, posY: 1858, scale: 4.1 },
  cs_italy: { posX: -2647, posY: 2592, scale: 4.6 },
};

/** "pos_x" "-3230" style KeyValues of CS:GO/CS2 overview files */
export function parseOverviewTxt(text: string): Partial<OverviewParams> {
  const out: Partial<OverviewParams> = {};
  const num = (k: string) => {
    const m = new RegExp(`"?${k}"?\\s+"?(-?[\\d.]+)"?`, 'i').exec(text);
    return m ? Number(m[1]) : undefined;
  };
  const x = num('pos_x'), y = num('pos_y'), s = num('scale');
  if (x !== undefined) out.posX = x;
  if (y !== undefined) out.posY = y;
  if (s !== undefined) out.scale = s;
  return out;
}

/** map name without workshop path and version suffix: "workshop/123/de_dust2_v2" → "de_dust2_v2" */
export function mapKey(map: string): string {
  return (map.split(/[\\/]/).pop() ?? map).toLowerCase();
}

export function knownParams(map: string): OverviewParams | null {
  const k = mapKey(map);
  return KNOWN[k] ?? KNOWN[k.replace(/_(v\d+|se|ce|night|old)$/, '')] ?? null;
}

// ---- IndexedDB: image blob + params per map ----

export interface StoredOverview { map: string; params: OverviewParams; image: Blob; opacity: number }

const DB = 'demo-viewer', STORE = 'overviews';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'map' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function loadOverview(map: string): Promise<StoredOverview | null> {
  try {
    const db = await open();
    return await new Promise((res) => {
      const q = db.transaction(STORE).objectStore(STORE).get(mapKey(map));
      q.onsuccess = () => res((q.result as StoredOverview | undefined) ?? null);
      q.onerror = () => res(null);
    });
  } catch { return null; }
}

export async function saveOverview(o: StoredOverview): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...o, map: mapKey(o.map) });
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  } catch { /* private mode etc. */ }
}

export async function deleteOverview(map: string): Promise<void> {
  try {
    const db = await open();
    db.transaction(STORE, 'readwrite').objectStore(STORE).delete(mapKey(map));
  } catch { /* ignore */ }
}
