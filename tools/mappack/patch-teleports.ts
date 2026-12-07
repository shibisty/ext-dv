// Adds the teleporters and jump pads (teleports.ts) to map pack files already built, without building them again:
// reads each id Tech pack map's .bsp from the sources, rewrites the DVM header JSON, keeps the sections.
//   npx vite-node patch-teleports.ts [SRC] [PUB]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { readTeleporters } from './teleports';

const [SRC = '/root/work/src', PUB = '../../apps/extension/public'] = process.argv.slice(2);
const OUT = join(PUB, 'maps');
const SUBS: Record<string, string[]> = {
  quake: ['id1', 'hipnotic', 'rogue', 'dopa', 'ctf', 'rr-id1'], quake2: ['baseq2', 'rogue', 'xatrix', 'ctf'], quakelive: ['baseq3'],
};
const index = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')) as { maps: { game: string; map: string; file: string; bytes: number; version?: string }[] };
let n = 0, tp = 0;
for (const m of index.maps) {
  const subs = SUBS[m.game];
  if (!subs) continue;
  const sub = /^\((.+)\)$/.exec(m.version ?? '')?.[1];
  const order = sub ? [sub, ...subs.filter((s) => s !== sub)] : subs;
  let bsp: string | undefined;
  for (const s of order) {
    const dir = join(SRC, m.game, s);
    if (!existsSync(dir)) continue;
    const f = readdirSync(dir).find((f) => f.toLowerCase() === m.map + '.bsp');
    if (f) { bsp = join(dir, f); break; }
  }
  if (!bsp) { console.log(m.game, m.map, 'no .bsp'); continue; }
  const tele = readTeleporters(new Uint8Array(readFileSync(bsp)));
  const file = join(OUT, m.file);
  const raw = gunzipSync(readFileSync(file));
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jl)));
  meta.teleporters = tele;
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const oldHead = 8 + jl, oldBody = oldHead + ((4 - (oldHead % 4)) % 4);
  const head = 8 + json.length, pad = (4 - (head % 4)) % 4;
  const body = raw.subarray(oldBody);
  const out = new Uint8Array(head + pad + body.length);
  out.set(raw.subarray(0, 4));
  new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  out.set(body, head + pad);
  const gz = gzipSync(out, { level: 9 });
  writeFileSync(file, gz);
  m.bytes = gz.length;
  n++; tp += tele.length;
  if (process.env.V) console.log(m.game, m.map, tele.length, JSON.stringify(tele).slice(0, 200));
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
console.log(`patched ${n} maps, ${tp} teleporters / jump pads`);
