// End-to-end: the built extension (dist/chrome) in Chromium with --load-extension; real demos from $GDR_SAMPLES or ../demo.
// Browser: $CHROME_PATH (e.g. Chrome for Testing) or Playwright's Chromium (npm run test:e2e:install).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ext = resolve(__dirname, '../dist/chrome');
const sampleDirs = [process.env.GDR_SAMPLES, resolve(__dirname, '../../../../../references/demo'), resolve(__dirname, '../../../samples')].filter((d): d is string => !!d && existsSync(d));
function find(re: RegExp): string | null {
  const walk = (d: string, depth: number): string | null => {
    if (depth > 5) return null;
    for (const n of readdirSync(d)) {
      if (n === '.git' || n === 'node_modules') continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) { const r = walk(p, depth + 1); if (r) return r; } else if (re.test(p)) return p;
    }
    return null;
  };
  for (const d of sampleDirs) { const r = walk(d, 0); if (r) return r; }
  return null;
}

let ctx: BrowserContext;
let id = '';

beforeAll(async () => {
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'dv-e2e-')), {
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
    viewport: { width: 1400, height: 850 },
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  id = new URL(sw.url()).host;
});
afterAll(async () => { await ctx?.close(); });

async function viewer(): Promise<Page> {
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto(`chrome-extension://${id}/viewer.html`);
  return page;
}

async function open(page: Page, file: string): Promise<void> {
  await page.setInputFiles('#file', file);
  await page.waitForSelector('#start', { state: 'hidden', timeout: 150000 });
}

/** number of distinct colors in a sample of the radar canvas */
async function radarColors(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.getElementById('radar') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const set = new Set<number>();
    for (let i = 0; i < d.length; i += 4 * 97) set.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
    return set.size;
  });
}

/** a zip without compression (enough for tests) */
function storedZip(files: Record<string, Uint8Array>): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], cd: Uint8Array[] = [];
  let off = 0;
  const crc32 = (b: Uint8Array) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  for (const [name, data] of Object.entries(files)) {
    const n = enc.encode(name), crc = crc32(data);
    const hd = new DataView(new ArrayBuffer(30));
    hd.setUint32(0, 0x04034b50, true); hd.setUint16(4, 20, true); hd.setUint32(14, crc, true); hd.setUint32(18, data.length, true); hd.setUint32(22, data.length, true); hd.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(hd.buffer), n, data); cd.push(new Uint8Array(c.buffer), n);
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

describe('Demo Viewer extension', () => {
  it('pages load, language and theme switch', async () => {
    const page = await viewer();
    await expect.poll(() => page.locator('#btnOpen').textContent()).toBeTruthy();
    // a language is loaded on demand: the labels change a moment later
    await page.selectOption('#lang', 'ru');
    await expect.poll(() => page.locator('#btnOpen').textContent()).toBe('Открыть демку…');
    await page.selectOption('#lang', 'de');
    await expect.poll(() => page.locator('#btnOpen').textContent()).toBe('Demo öffnen…');
    await page.selectOption('#lang', 'ar');
    await expect.poll(() => page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await page.selectOption('#lang', 'en');
    await expect.poll(() => page.locator('#btnOpen').textContent()).toBe('Open demo…');
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr');
    const before = await page.evaluate(() => document.documentElement.dataset.theme);
    await page.click('#btnTheme');
    const after = await page.evaluate(() => document.documentElement.dataset.theme);
    expect(after).not.toBe(before);
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    expect(await popup.locator('#btnOpen').isVisible()).toBe(true);
    await popup.close();
    expect((page as Page & { errors?: string[] }).errors).toEqual([]);
    await page.close();
  });

  const cs2 = find(/test_demo\.dem$/);
  it.skipIf(!cs2)('CS2 demo: rounds, events, radar drawn, seek and play', async () => {
    const page = await viewer();
    await open(page, cs2!);
    expect(await page.locator('#infoMap').textContent()).toBe('de_mirage');
    expect(await page.locator('#events .ev').count()).toBeGreaterThan(60);
    // "next round" moves exactly one round forward
    const roundNo = async () => Number(/Round (\d+)\//.exec((await page.locator('#hudRound').textContent()) ?? '')?.[1] ?? 0);
    await page.click('#btnNext');
    await expect.poll(roundNo).toBeGreaterThan(0);
    const r1 = await roundNo();
    await page.click('#btnNext');
    await expect.poll(roundNo).toBe(r1 + 1);
    expect(await page.locator('#board tr.pl').count()).toBe(10);
    // the map pack gives the radar image; 3D view and a path between two players (Ctrl+click)
    await expect.poll(() => page.locator('#packNote').textContent()).toMatch(/CS2/);
    const rows = page.locator('#board tr.pl:not(.dead)');
    await rows.first().click({ modifiers: ['Control'] });
    await rows.last().click({ modifiers: ['Control'] });
    await expect.poll(() => page.locator('#pathPanel').isVisible()).toBe(true);
    await expect.poll(() => page.locator('#pathBody td.big').count()).toBe(2);
    await page.click('#btn3d');
    expect(await page.locator('#gl3d').isVisible()).toBe(true);
    // X-ray (key X) and the follow mode with capsules render without errors
    await page.locator('#board tr.pl:not(.dead)').first().click();
    // what the followed player hears
    await expect.poll(() => page.locator('#soundLog').isVisible()).toBe(true);
    expect(await page.locator('#soundLog .sl-head').textContent()).toMatch(/Heard by/);
    await page.keyboard.press('x');
    await expect.poll(() => page.locator('#btnXray').getAttribute('class')).toMatch(/on/);
    await page.keyboard.press('x');
    // first person of the followed player (key C), Esc leaves it
    await page.keyboard.press('c');
    await expect.poll(() => page.locator('#btnFp').getAttribute('class')).toMatch(/on/);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('#btnFp').getAttribute('class')).not.toMatch(/on/);
    // eyes without a chosen player: the nearest alive player is taken
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __dv: { radar: { follow: number | null; fp: boolean } } }).__dv.radar.fp)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __dv: { radar: { follow: number | null } } }).__dv.radar.follow)).not.toBeNull();
    await page.keyboard.press('Escape');
    // free camera (key G): W flies forward, Esc goes back to the orbit camera
    await page.keyboard.press('g');
    await expect.poll(() => page.locator('#btnFree').getAttribute('class')).toMatch(/on/);
    const cam0 = await page.evaluate(() => JSON.stringify((window as unknown as { __dv: { radar: { fcam: unknown } } }).__dv.radar.fcam));
    await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('KeyW');
    expect(await page.evaluate(() => JSON.stringify((window as unknown as { __dv: { radar: { fcam: unknown } } }).__dv.radar.fcam))).not.toBe(cam0);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('#btnFree').getAttribute('class')).not.toMatch(/on/);
    // split screen: two more windows in two columns, one switched to 3D from its own menu, then closed
    await page.click('#btnPanes');
    await page.click('#btnAddPane');
    await page.click('#btnAddPane');
    await page.click('#panesMenu [data-cols="2"]');
    await page.click('#btnPanes');
    await expect.poll(() => page.locator('#views .pane').count()).toBe(3);
    expect(await page.locator('#views .pane-col').count()).toBe(2);
    await page.locator('#views .pane').nth(2).locator('.pane-badge').click();
    await page.locator('.pane-menu select').first().selectOption('3d');
    await expect.poll(() => page.locator('#views .pane').nth(2).locator('canvas.pgl').isVisible()).toBe(true);
    await page.locator('.pane-menu .pm-close').click();
    await expect.poll(() => page.locator('#views .pane').count()).toBe(2);
    await page.click('#btnPanes');
    await page.click('#btnOnePane');
    await page.click('#btnPanes');
    await expect.poll(() => page.locator('#views .pane').count()).toBe(1);
    await page.click('#btnTop');
    expect(await page.locator('#gl3d').isVisible()).toBe(false);
    expect(await radarColors(page)).toBeGreaterThan(8);
    // Tab: the statistics window over the view, while the key is held
    await page.keyboard.down('Tab');
    await expect.poll(() => page.locator('#statsOverlay').isVisible()).toBe(true);
    expect(await page.locator('#statsOverlay .st-rounds .rb').count()).toBeGreaterThan(5);
    expect(await page.locator('#statsOverlay .st-team tbody tr').count()).toBe(10);
    expect(await page.locator('#statsOverlay .st-rounds .rb i').count()).toBeGreaterThan(0);
    await page.waitForTimeout(400);
    await page.keyboard.up('Tab');
    await expect.poll(() => page.locator('#statsOverlay').isVisible()).toBe(false);
    // a short press keeps it open: another round (ahead) and a player's information, then a jump to a moment
    await page.keyboard.press('Tab');
    await expect.poll(() => page.locator('#statsOverlay').isVisible()).toBe(true);
    await page.locator('#statsOverlay .rb').last().click();
    await expect.poll(() => page.locator('#statsOverlay .rb.sel').count()).toBe(1);
    await page.locator('#statsOverlay .rb.cur').click();
    await page.locator('#statsOverlay .st-team tbody tr:not(.dead)').first().click();
    await expect.poll(() => page.locator('#statsOverlay .st-info .k-row').count(), { timeout: 15000 }).toBeGreaterThan(3);
    await page.locator('#statsOverlay .st-info .k-go').first().click();
    await expect.poll(() => page.locator('#statsOverlay').isVisible()).toBe(false);
    expect(await page.evaluate(() => !!(window as unknown as { __dv: { radar: { infoFocus: unknown } } }).__dv.radar.infoFocus)).toBe(true);
    // a route from a CT to the planted bomb: time to the explosion and the defuse verdict
    const plantAt = await page.evaluate(() => {
      const d = (window as unknown as { __dv: { bombAt: (t: number) => { state: string } | null } }).__dv;
      for (let t = 0; t < 4000; t += 2) if (d.bombAt(t)?.state === 'planted') return t + 3;
      return -1;
    });
    expect(plantAt).toBeGreaterThan(0);
    {
      const dur = await page.evaluate(() => { const s = document.getElementById('clock')!.textContent!.split('/')[1]!.trim().split(':').map(Number); return s[0]! * 60 + s[1]!; });
      const tb = (await page.locator('#timeline').boundingBox())!;
      await page.mouse.click(tb.x + (tb.width * plantAt) / dur, tb.y + tb.height / 2);
      await page.click('#pathClose');
      const ct = page.locator('#board .team').nth(1).locator('tr.pl:not(.dead)').first();
      expect(await ct.count()).toBe(1);
      {
        await ct.click({ modifiers: ['Control'] });
        await page.evaluate(() => (window as unknown as { __dv: { toggleTarget: (t: unknown) => void } }).__dv.toggleTarget({ k: 'bomb' }));
        await expect.poll(() => page.locator('#pathBody .bombcalc').textContent(), { timeout: 5000 }).toMatch(/explosion/);
        expect(await page.locator('#pathBody .bombcalc .ok, #pathBody .bombcalc .bad').count()).toBe(2);
        await page.click('#pathClose');
      }
    }
    const t0 = await page.locator('#clock').textContent();
    await page.click('#btnPlay');
    await page.waitForTimeout(1200);
    await page.click('#btnPlay');
    expect(await page.locator('#clock').textContent()).not.toBe(t0);
    expect((page as Page & { errors?: string[] }).errors).toEqual([]);
    await page.close();
  });

  const gs = find(/de_nuke\.dem\.zip$/) ?? find(/bootcamp_test_short\.dem$/);
  it.skipIf(!gs)('GoldSrc demo (zipped CS 1.6 or HL)', async () => {
    const page = await viewer();
    await open(page, gs!);
    expect(await page.locator('#infoGame').textContent()).toMatch(/Counter-Strike 1\.6|Half-Life/);
    expect(await radarColors(page)).toBeGreaterThan(4);
    expect((page as Page & { errors?: string[] }).errors).toEqual([]);
    await page.close();
  });

  const css = find(/auto-20080818-1128-de_dust2\.dem$/);
  it.skipIf(!css)('CS:S 2008 demo: game layer, scoreboard, radar', async () => {
    const page = await viewer();
    await open(page, css!);
    expect(await page.locator('#infoGame').textContent()).toBe('Counter-Strike: Source');
    expect(await page.locator('#events .ev').count()).toBeGreaterThan(400);
    expect(await radarColors(page)).toBeGreaterThan(4);
    // full inventories on the scoreboard in the middle of a round
    const box = (await page.locator('#timeline').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.42, box.y + box.height / 2);
    await expect.poll(() => page.locator('#board .inv .it').count()).toBeGreaterThan(3);
    // high contrast map preset moves the sliders
    await page.click('#btnView');
    await page.click('#btnContrast');
    expect(await page.locator('[data-range="mapSat"]').inputValue()).toBe('0');
    await page.click('#btnResetView');
    expect(await page.locator('[data-range="mapSat"]').inputValue()).toBe('100');
    await page.click('#btnView');
    expect((page as Page & { errors?: string[] }).errors).toEqual([]);
    await page.close();
  });

  const rar = find(/PG-auto-20080818-1128-de_dust2\.rar$/), small = find(/bootcamp_test_short\.dem$/);
  it.skipIf(!rar || !small)('archives: a RAR (unrar in WebAssembly under the extension CSP) and a ZIP with two maps to choose from', async () => {
    const page = await viewer();
    await open(page, rar!);
    expect(await page.locator('#infoGame').textContent()).toBe('Counter-Strike: Source');
    // two maps in one archive: the dialog asks which
    const dem = (await import('node:fs')).readFileSync(small!);
    const z = join(mkdtempSync(join(tmpdir(), 'dv-zip-')), 'series.zip');
    (await import('node:fs')).writeFileSync(z, storedZip({ 'team-a-vs-team-b-m1-bootcamp.dem': dem, 'team-a-vs-team-b-m2-bootcamp.dem': dem }));
    await page.setInputFiles('#file', z);
    await page.waitForSelector('#dlgMaps[open]', { timeout: 20000 });
    expect(await page.locator('#mapsList .map-pick').count()).toBe(2);
    await page.locator('#mapsList .map-pick').nth(1).click();
    await expect.poll(() => page.locator('#demoTitle').textContent(), { timeout: 30000 }).toMatch(/m2-bootcamp/);
    expect((page as Page & { errors?: string[] }).errors).toEqual([]);
    await page.close();
  });

  it.skipIf(!rar)('HLTV match page: the button opens the viewer, which downloads the archive and opens the demo (site mocked)', async () => {
    const archive = (await import('node:fs')).readFileSync(rar!);
    await ctx.route('https://www.hltv.org/**', (route) => {
      const u = route.request().url();
      if (u.includes('/download/demo/')) return route.fulfill({ status: 200, contentType: 'application/x-rar-compressed', headers: { 'content-disposition': 'attachment; filename="team-a-vs-team-b-bo1.rar"' }, body: archive });
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>A vs B</title></head><body><div class="teamsBox"><div class="teamName">A</div><div class="teamName">B</div></div><div class="stream-box" data-demo-link="/download/demo/12345"><span>GOTV Demo</span></div></body></html>' });
    });
    const site = await ctx.newPage();
    await site.goto('https://www.hltv.org/matches/1/a-vs-b-test');
    const btn = site.locator('[data-dv-button] + button');
    await btn.waitFor({ timeout: 10000 });
    const [viewerTab] = await Promise.all([ctx.waitForEvent('page'), btn.click()]);
    await viewerTab.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
    expect(await viewerTab.locator('#infoGame').textContent()).toBe('Counter-Strike: Source');
    expect(await viewerTab.locator('#demoTitle').textContent()).toMatch(/de_dust2\.dem/);
    await ctx.unroute('https://www.hltv.org/**');
    await viewerTab.close();
    await site.close();
  });

  it('a file that is not a demo shows an error that can be closed', async () => {
    const page = await viewer();
    const p = join(mkdtempSync(join(tmpdir(), 'dv-bad-')), 'bad.dem');
    await (await import('node:fs/promises')).writeFile(p, 'not a demo at all');
    await page.setInputFiles('#file', p);
    await page.waitForSelector('#error', { state: 'visible', timeout: 20000 });
    expect(await page.locator('#errorText').textContent()).toMatch(/not a known demo format/);
    await page.click('#errorClose');
    await expect.poll(() => page.locator('#error').isVisible()).toBe(false);
    await page.close();
  });
});
