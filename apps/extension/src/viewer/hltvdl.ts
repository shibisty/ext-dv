// Downloading an HLTV demo archive for the viewer. HLTV has no public API: /download/demo/<id> redirects to the archive
// file and is guarded by Cloudflare, which lets real browser navigations through. So:
//   1. a direct request with the browser's cookies (works when the site lets the extension through);
//   2. otherwise the browser itself downloads the link (it passes the check), the extension learns the archive's final
//      address, takes the file from there with progress and cancels the browser's copy;
//   3. if even that is refused, the browser's download is left to finish and the user drops the file into the viewer.
// One match at a time, started by the user's click — no crawling of the site.

export type DlStage = 'request' | 'browser' | 'download';
export interface DlProgress { stage: DlStage; done: number; total: number | null }
export type DlResult =
  | { kind: 'data'; data: ArrayBuffer; name: string }
  /** the archive lives on another host: the extension needs the user's permission for it (a click) */
  | { kind: 'permission'; origin: string; finalUrl: string; downloadId: number }
  /** the browser keeps downloading the file itself; the user opens it from the downloads */
  | { kind: 'browser'; downloadId: number; reason: string };

const nameOf = (r: Response, url: string): string => {
  const cd = r.headers.get('content-disposition') ?? '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  if (m) { try { return decodeURIComponent(m[1]!); } catch { return m[1]!; } }
  try { return decodeURIComponent(new URL(r.url || url).pathname.split('/').pop() || 'demo.rar'); } catch { return 'demo.rar'; }
};

/** a response that is the archive itself (not an HTML challenge page) */
const isFile = (r: Response): boolean => r.ok && !/text\/html/i.test(r.headers.get('content-type') ?? '');

/** the body with progress; preallocated when the size is known (archives are big) */
export async function readBody(r: Response, onProgress: (p: DlProgress) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const total = Number(r.headers.get('content-length')) || null;
  const reader = r.body!.getReader();
  let done = 0;
  const parts: Uint8Array[] = [];
  let buf = total ? new Uint8Array(total) : null;
  for (;;) {
    if (signal?.aborted) { void reader.cancel(); throw new DOMException('aborted', 'AbortError'); }
    const { value, done: end } = await reader.read();
    if (end) break;
    if (buf && done + value.length <= buf.length) buf.set(value, done); else { if (buf) { parts.push(buf.subarray(0, done)); buf = null; } parts.push(value); }
    done += value.length;
    onProgress({ stage: 'download', done, total });
  }
  if (buf) return done === buf.length ? buf.buffer : buf.slice(0, done).buffer;
  const out = new Uint8Array(done);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}

async function tryFetch(url: string, onProgress: (p: DlProgress) => void, signal?: AbortSignal): Promise<DlResult | null> {
  let r: Response;
  try { r = await fetch(url, { credentials: 'include', redirect: 'follow', signal }); } catch { return null; }
  if (!isFile(r)) { void r.body?.cancel(); return null; }
  return { kind: 'data', data: await readBody(r, onProgress, signal), name: nameOf(r, url) };
}

/** the browser's download item until its final address is known (Chrome) or it ends */
async function waitFinal(id: number, url: string, signal?: AbortSignal): Promise<chrome.downloads.DownloadItem | null> {
  for (let i = 0; i < 100; i++) {
    if (signal?.aborted) return null;
    const [it] = await chrome.downloads.search({ id });
    if (!it) return null;
    if ((it.finalUrl && it.finalUrl !== url) || it.state !== 'in_progress' || it.error) return it;
    await new Promise((r) => setTimeout(r, 200));
  }
  const [it] = await chrome.downloads.search({ id });
  return it ?? null;
}

export async function downloadHltv(url: string, onProgress: (p: DlProgress) => void, signal?: AbortSignal): Promise<DlResult> {
  onProgress({ stage: 'request', done: 0, total: null });
  const direct = await tryFetch(url, onProgress, signal);
  if (direct) return direct;
  if (!chrome.downloads?.download) throw new Error('HLTV refused the request and the downloads API is not available');
  onProgress({ stage: 'browser', done: 0, total: null });
  const id = await chrome.downloads.download({ url, conflictAction: 'uniquify' });
  const it = await waitFinal(id, url, signal);
  if (!it) throw new Error('the browser did not start the download');
  if (it.error) throw new Error(`browser download: ${it.error}`);
  const final = it.finalUrl && it.finalUrl !== url ? it.finalUrl : null;
  if (!final) return { kind: 'browser', downloadId: id, reason: 'no final address' };
  const origin = new URL(final).origin;
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return { kind: 'permission', origin, finalUrl: final, downloadId: id };
  return takeOver(id, final, onProgress, signal);
}

/** fetch the archive from its final address and cancel the browser's own copy; else leave the browser's download */
export async function takeOver(id: number, finalUrl: string, onProgress: (p: DlProgress) => void, signal?: AbortSignal): Promise<DlResult> {
  let r: Response | null = null;
  try { r = await fetch(finalUrl, { credentials: 'include', signal }); } catch { r = null; }
  if (!r || !isFile(r)) { void r?.body?.cancel(); return { kind: 'browser', downloadId: id, reason: r ? `HTTP ${r.status}` : 'network' }; }
  try { await chrome.downloads.cancel(id); await chrome.downloads.erase({ id }); } catch { /* already gone */ }
  return { kind: 'data', data: await readBody(r, onProgress, signal), name: nameOf(r, finalUrl) };
}
