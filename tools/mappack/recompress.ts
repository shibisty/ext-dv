// Rewrites map pack files already built with the meshopt-coded, simplified level mesh (dvm.ts): reads every .dvm under
// maps/, keeps the meta and the sections, (re-)encodes the mesh, updates the sizes in index.json.
//   npx vite-node recompress.ts [PUB]
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { MESH_ERROR, decodeMesh, writeDvm, type Section } from './dvm';

const [PUB = '../../apps/extension/public'] = process.argv.slice(2);
const OUT = join(PUB, 'maps');
const CTOR: Record<string, new (b: ArrayBuffer) => Section['data']> = {
  f32: Float32Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array, u8: Uint8Array,
};
const SIZE: Record<string, number> = { f32: 4, i16: 2, u16: 2, u32: 4, i32: 4, u8: 1 };
const files: string[] = [];
const walk = (d: string): void => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.dvm')) files.push(p); } };
walk(OUT);
const index = JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')) as { maps: { file: string; bytes: number }[] };
const byFile = new Map(index.maps.map((m) => [m.file, m]));
let before = 0, after = 0, n = 0;
for (const file of files) {
  const gz = readFileSync(file);
  const raw = gunzipSync(gz);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jl))) as Record<string, unknown> & { sections: { name: string; type: string; length: number }[] };
  const coded = meta.mesh as { codec: string; v: number; i: number; error?: number } | undefined;
  // plain meshes are coded; coded ones are simplified when they were not yet
  if (!meta.sections.some((s) => s.name === 'meshV') && !(coded?.codec === 'meshopt' && (coded.error ?? 0) < MESH_ERROR)) continue;
  let p = 8 + jl;
  p += (4 - (p % 4)) % 4;
  const sections: Section[] = [];
  for (const s of meta.sections) {
    const bytes = s.length * SIZE[s.type]!;
    sections.push({ name: s.name, data: new CTOR[s.type]!(raw.buffer.slice(raw.byteOffset + p, raw.byteOffset + p + bytes)) });
    p += Math.ceil(bytes / 4) * 4;
  }
  if (coded?.codec === 'meshopt') {
    const ve = sections.find((x) => x.name === 'meshVE')!.data as Uint8Array, ie = sections.find((x) => x.name === 'meshIE')!.data as Uint8Array;
    const m = decodeMesh(ve, ie, coded.v, coded.i);
    sections.splice(0, sections.length, ...sections.filter((x) => x.name !== 'meshVE' && x.name !== 'meshIE'), { name: 'meshV', data: m.v }, { name: 'meshI', data: m.i });
    delete meta.mesh;
  }
  const { sections: _, ...rest } = meta;
  const out = gzipSync(writeDvm(rest, sections), { level: 9 });
  writeFileSync(file, out);
  const m = byFile.get(relative(OUT, file).replace(/\\/g, '/'));
  if (m) m.bytes = out.length;
  before += gz.length; after += out.length; n++;
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
console.log(`${n} maps: ${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB`);

// DROP_RADARS=quake,quake2,quakelive: the radar images of these games go (the viewer draws them from the mesh)
const drop = (process.env.DROP_RADARS ?? '').split(',').filter(Boolean);
if (drop.length) {
  let k = 0;
  for (const m of index.maps as { game: string; file: string; bytes: number; overviews?: { file: string }[] }[]) {
    if (!drop.includes(m.game) || !m.overviews?.length) continue;
    const file = join(OUT, m.file);
    const raw = gunzipSync(readFileSync(file));
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const jl = dv.getUint32(4, true);
    const meta = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jl))) as Record<string, unknown> & { sections: { name: string; type: string; length: number }[] };
    let p = 8 + jl;
    p += (4 - (p % 4)) % 4;
    const sections: Section[] = [];
    for (const s of meta.sections) {
      const bytes = s.length * SIZE[s.type]!;
      sections.push({ name: s.name, data: new CTOR[s.type]!(raw.buffer.slice(raw.byteOffset + p, raw.byteOffset + p + bytes)) });
      p += Math.ceil(bytes / 4) * 4;
    }
    const { sections: _, ...rest } = meta;
    const out = gzipSync(writeDvm({ ...rest, overviews: [] }, sections), { level: 9 });
    writeFileSync(file, out);
    for (const o of m.overviews) try { unlinkSync(join(OUT, o.file)); } catch { /* gone */ }
    m.overviews = [];
    m.bytes = out.length;
    k++;
  }
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
  console.log(`radar images dropped: ${k} maps`);
}
