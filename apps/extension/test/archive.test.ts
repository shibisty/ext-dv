// Archives: RAR (unrar in WebAssembly) and ZIP with several demos; map names from HLTV file names.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveEntries, extractEntry, isRar, setUnrarWasm } from '../src/viewer/archive';
import { mapOfEntry } from '../src/viewer/mapname';

const wasm = resolve(__dirname, '../../../node_modules/node-unrar-js/esm/js/unrar.wasm');
setUnrarWasm(async () => { const b = readFileSync(wasm); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; });
const sample = (n: string) => [process.env.GDR_SAMPLES ?? '', '/mnt/user-data/uploads/demo', resolve(__dirname, '../../../../../references/demo')].map((d) => resolve(d, n)).find((p) => existsSync(p));

/** a stored (uncompressed) zip with the given files */
function zip(files: Record<string, Uint8Array>): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], cd: Uint8Array[] = [];
  let off = 0;
  const crc32 = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  for (const [name, data] of Object.entries(files)) {
    const n = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, data); cd.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + data.length;
  }
  const cdLen = cd.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, Object.keys(files).length, true); e.setUint16(10, Object.keys(files).length, true); e.setUint32(12, cdLen, true); e.setUint32(16, off, true);
  const all = [...parts, ...cd, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

describe('archives', () => {
  it('map names from HLTV file names', () => {
    expect(mapOfEntry('100-thieves-vs-flyquest-m2-dust2.dem')).toBe('dust2');
    expect(mapOfEntry('x/navi-vs-g2-m1-de_inferno.dem')).toBe('inferno');
    expect(mapOfEntry('auto-20080818-1128-de_dust2.dem')).toBe('dust2');
  });
  it('a ZIP with two maps: both listed, each extracted', async () => {
    const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([4, 5, 6, 7]);
    const z = zip({ 'x-m1-mirage.dem': a, 'x-m2-nuke.dem': b, 'readme.txt': new Uint8Array([9]) });
    expect((await archiveEntries(z)).map((e) => e.name)).toEqual(['x-m1-mirage.dem', 'x-m2-nuke.dem']);
    expect([...(await extractEntry(z, 'x-m2-nuke.dem'))]).toEqual([4, 5, 6, 7]);
  });
  const rar = sample('PG-auto-20080818-1128-de_dust2.rar');
  it.skipIf(!rar)('a RAR from a real demo archive: listed and extracted (HL2DEMO inside)', async () => {
    const bytes = new Uint8Array(readFileSync(rar!));
    expect(isRar(bytes)).toBe(true);
    const list = await archiveEntries(bytes);
    expect(list.length).toBe(1);
    expect(list[0]!.name).toMatch(/de_dust2\.dem$/);
    const dem = await extractEntry(bytes, list[0]!.name);
    expect(dem.length).toBe(list[0]!.size);
    expect(new TextDecoder().decode(dem.subarray(0, 7))).toBe('HL2DEMO');
  }, 60000);
});
