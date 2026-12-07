// Demo archives in the extension: RAR (HLTV packs a whole series into one .rar) through the official unrar code built to
// WebAssembly (node-unrar-js), ZIP through the library. A series has several maps: the entries are listed first, one is
// extracted. The archive bytes stay in JavaScript memory; only the extracted map is copied out.

import { isZip, zipEntries } from '@gdrjs/core';
import { createExtractorFromData } from 'node-unrar-js/esm/index.esm.js';
import wasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';

export type { DemoEntry } from './mapname';
import type { DemoEntry } from './mapname';

export const isRar = (b: Uint8Array): boolean => b[0] === 0x52 && b[1] === 0x61 && b[2] === 0x72 && b[3] === 0x21 && b[4] === 0x1a && b[5] === 0x07;

let wasm: Promise<ArrayBuffer> | null = null;
/** where the unrar WebAssembly comes from (the extension's file; tests read it from disk) */
let wasmSource = (): Promise<ArrayBuffer> => fetch(wasmUrl).then((r) => {
  if (!r.ok) throw new Error(`unrar.wasm: HTTP ${r.status}`);
  return r.arrayBuffer();
});
export function setUnrarWasm(f: () => Promise<ArrayBuffer>): void { wasmSource = f; wasm = null; }
const wasmBinary = (): Promise<ArrayBuffer> => (wasm ??= wasmSource());

/** the bytes as an ArrayBuffer without a copy when they already fill one (archives are big) */
const ab = (b: Uint8Array): ArrayBuffer => (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer as ArrayBuffer : b.slice().buffer);

/** demos inside an archive (largest first when names do not tell the order) */
export async function archiveEntries(bytes: Uint8Array): Promise<DemoEntry[]> {
  if (isZip(bytes)) return zipEntries(bytes).filter((e) => /\.(dem|dm2|dm_\d+|mvd|qwd)$/i.test(e.name)).map((e) => ({ name: e.name, size: e.size }));
  if (isRar(bytes)) {
    const x = await createExtractorFromData({ wasmBinary: await wasmBinary(), data: ab(bytes) });
    const out: DemoEntry[] = [];
    for (const f of x.getFileList().fileHeaders) if (!f.flags.directory && /\.(dem|dm2|dm_\d+|mvd|qwd)$/i.test(f.name)) out.push({ name: f.name, size: f.unpSize });
    return out;
  }
  return [];
}

/** one demo out of the archive */
export async function extractEntry(bytes: Uint8Array, name: string): Promise<Uint8Array> {
  if (isZip(bytes)) {
    const e = zipEntries(bytes).find((x) => x.name === name);
    if (!e) throw new Error(`not in the archive: ${name}`);
    return e.read();
  }
  const x = await createExtractorFromData({ wasmBinary: await wasmBinary(), data: ab(bytes) });
  const { files } = x.extract({ files: [name] });
  for (const f of files) if (f.extraction) return f.extraction;
  throw new Error(`could not extract ${name}`);
}
