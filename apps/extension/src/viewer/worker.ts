// Parsing in a worker: the page stays responsive, progress is reported. Archives with several demos (an HLTV series)
// are kept here while the page asks which map to open.

import { DemoError, detectEngine, parseDemo, unpackDemo, type Replay } from '@gdrjs/core';
import { allEngines } from '@gdrjs/all';
import { archiveEntries, extractEntry, isRar, type DemoEntry } from './archive';

export type WorkerIn =
  | { type: 'parse'; data: ArrayBuffer; name: string; sampleRate: number }
  /** the map chosen from an archive with several demos */
  | { type: 'pick'; entry: string; sampleRate: number };
export type WorkerOut =
  | { type: 'progress'; stage: 'unpack' | 'parse' | 'build'; done?: number; total?: number }
  | { type: 'choose'; entries: DemoEntry[]; name: string }
  | { type: 'done'; replay: Replay; name: string; size: number; ms: number }
  | { type: 'error'; code: string; message: string };

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** the archive waiting for the choice of a map */
let held: { bytes: Uint8Array; name: string } | null = null;

async function parseBytes(bytes: Uint8Array, name: string, sampleRate: number, t0: number): Promise<void> {
  const replay = parseDemo(bytes, allEngines, {
    sampleRate,
    onProgress: (done, total) => post({ type: 'progress', stage: 'parse', done, total }),
  });
  post({ type: 'progress', stage: 'build' });
  const transfer: Transferable[] = [replay.frames.time.buffer, replay.frames.tick.buffer];
  for (const tr of replay.tracks) for (const a of Object.values(tr)) transfer.push((a as ArrayBufferView).buffer as ArrayBuffer);
  post({ type: 'done', replay, name, size: bytes.length, ms: performance.now() - t0 }, transfer);
}

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data;
  try {
    const t0 = performance.now();
    if (m.type === 'pick') {
      if (!held) throw new DemoError('the archive is gone, open it again', 'data');
      post({ type: 'progress', stage: 'unpack' });
      const bytes = await extractEntry(held.bytes, m.entry);
      held = null;
      await parseBytes(bytes, m.entry.split(/[\\/]/).pop()!, m.sampleRate, t0);
      return;
    }
    if (m.type !== 'parse') return;
    let bytes: Uint8Array = new Uint8Array(m.data);
    let name = m.name;
    held = null;
    if (!detectEngine(bytes.subarray(0, 16), allEngines)) { // not a demo signature: maybe packed
      post({ type: 'progress', stage: 'unpack' });
      const list = isRar(bytes) || bytes[0] === 0x50 ? await archiveEntries(bytes) : [];
      if (list.length > 1) {
        // a series: the page asks which map
        held = { bytes, name };
        post({ type: 'choose', entries: list, name });
        return;
      }
      if (list.length === 1) { bytes = await extractEntry(bytes, list[0]!.name); name = list[0]!.name.split(/[\\/]/).pop()!; }
      else if (isRar(bytes)) throw new DemoError('no .dem inside the RAR archive', 'format');
      else { const u = await unpackDemo(bytes, name); bytes = u.data; name = u.name || name; }
    }
    await parseBytes(bytes, name, m.sampleRate, t0);
  } catch (e) {
    const err = e as Error;
    post({ type: 'error', code: e instanceof DemoError ? e.code : 'data', message: err?.message ?? String(e) });
  }
};
