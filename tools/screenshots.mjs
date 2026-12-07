// README screenshots: the built extension (dist/chrome) in Chromium, English UI, sample demos from $GDR_SAMPLES or ../../references/demo.
// Usage: npm run build && node tools/screenshots.mjs [radar,3d,...]   (Chromium: $CHROME_PATH or Playwright's, see test:e2e:install)
// Writes docs/screenshots/<name>.webp (cwebp when installed, otherwise .png is kept).
import { mkdtempSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'apps/extension/package.json'));
const { chromium } = require('playwright-core');
const ext = join(root, 'apps/extension/dist/chrome');
const D = process.env.GDR_SAMPLES || resolve(root, '../../references/demo');
const outDir = join(root, 'docs/screenshots');
const demos = {
  cs2: `${D}/demoparser/src/parser/test_demo.dem`,
  csgo: `${D}/Python-demoparser/tests/test.dem`,
  nuke: `${D}/2006-06-30_20h31_JasWebone_Team3D-0606301930-de_nuke.dem.zip`,
  dust2: `${D}/PG-auto-20080818-1128-de_dust2.rar`,
  dm3: `${D}/quakeworld/20260220-0409_4on4_pex_vs_red[dm3].mvd`,
  ql: `${D}/quake/ql-qzpractice1hall3.dm_73`,
};
async function launch(w = 1600, h = 900) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'dv-shot-')), {
    executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    viewport: { width: w, height: h }, deviceScaleFactor: 1,
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  const id = new URL(sw.url()).host;
  return { ctx, id };
}
async function viewer(ctx, id, theme = 'dark') {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`chrome-extension://${id}/viewer.html`);
  await page.evaluate((th) => { localStorage.setItem('dv.lang', 'en'); localStorage.setItem('dv.theme', th); }, theme);
  await page.reload();
  return page;
}
async function open(page, file) {
  await page.setInputFiles('#file', file);
  await page.waitForSelector('#start', { state: 'hidden', timeout: 200000 });
  await page.waitForTimeout(1500);
}
const dv = (page, fn, arg) => page.evaluate(fn, arg);

function toWebp(png) {
  const webp = png.replace(/\.png$/, '.webp');
  try { execFileSync('cwebp', ['-q', '86', '-quiet', png, '-o', webp]); unlinkSync(png); return; } catch { /* no cwebp */ }
  try { execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', png, '-c:v', 'libwebp', '-quality', '86', webp]); unlinkSync(png); } catch { /* neither: keep the png */ }
}
const only = process.argv[2]?.split(',');
const { ctx, id } = await launch();
const cache = {};
async function page(demo, theme = 'dark', a11y = null) {
  const key = demo + theme;
  if (cache[key]) await cache[key].close();
  const p = await viewer(ctx, id, theme);
  if (a11y) { await p.evaluate((a) => localStorage.setItem('dv.a11y', JSON.stringify(a)), a11y); await p.reload(); }
  await open(p, demos[demo]);
  cache[key] = p;
  return p;
}
const ev = (p, fn, a) => p.evaluate(fn, a);
const idOf = (p, name) => ev(p, (n) => window.__dv.rep.players.find((x) => x.name === n)?.id ?? 0, name);
async function at(p, t, wait = 900) { await ev(p, (t) => { window.__dv.setPlaying(false); window.__dv.seek(t); }, t); await p.waitForTimeout(wait); }
async function view(p, m, fp = false, free = false) { await ev(p, ([m, fp, free]) => { const d = window.__dv; d.setView(d.panes().active, m, fp, free); }, [m, fp, free]); }
async function follow(p, id) { await ev(p, (id) => window.__dv.follow(id), id); }
async function shot(p, name) { await p.waitForTimeout(700); const png = join(outDir, `${name}.png`); await p.screenshot({ path: png }); toWebp(png); console.log('ok', name); }

const S = {
  async radar() {
    const p = await page('cs2');
    await at(p, 284);
    await shot(p, 'radar');
  },
  async '3d'() {
    const p = await page('cs2');
    await follow(p, await idOf(p, 'NIGHTSOUL'));
    await view(p, '3d');
    await at(p, 300, 800);
    await ev(p, () => { const d = window.__dv, c = d.radar.cam; c.dist = 2200; c.pitch = 48; d.seek(d.time()); });
    await p.waitForTimeout(1200);
    await shot(p, '3d');
  },
  async xray() {
    const p = await page('nuke');
    const r = await ev(p, () => window.__dv.rep.rounds.map((x) => x.start));
    await view(p, '3d');
    await ev(p, () => window.__dv.setXray(true));
    await at(p, r[4] + 35, 1500);
    await shot(p, 'xray');
    await ev(p, () => window.__dv.setXray(false));
  },
  async eyes() {
    const p = await page('nuke');
    const kills = await ev(p, () => { const r = window.__dv.rep; return r.events.filter((e) => e.type === 'kill' && e.killer !== undefined && e.killer !== e.victim && e.pos && e.killerPos && Math.hypot(e.pos[0] - e.killerPos[0], e.pos[1] - e.killerPos[1]) > 400 && Math.hypot(e.pos[0] - e.killerPos[0], e.pos[1] - e.killerPos[1]) < 1200).map((e) => [e.t, e.killer, e.victim]); });
    const k = kills[21], d = kills[15];
    await follow(p, k[1]); await view(p, '3d', true); await at(p, k[0] - 0.3, 1200); await shot(p, 'eyes');
    const q = await page('nuke');
    await follow(q, d[2]); await view(q, '3d', true); await at(q, d[0] + 2.5, 1200); await shot(q, 'deathcam');
  },
  async split() {
    const p = await page('cs2');
    await ev(p, () => {
      const d = window.__dv, P = d.panes(), rep = d.rep;
      P.setCols(2);
      const a = P.add(), b = P.add(), c = P.add();
      d.setView(P.list[0], '2d', false);
      a.radar.follow = 1; a.radar.highlight = 1; d.setView(a, '3d', false);
      b.radar.follow = 6; b.radar.highlight = 6; d.setView(b, '3d', true);
      c.radar.follow = 8; c.radar.highlight = 8; d.setView(c, '3d', true);
    });
    await at(p, 303, 2000);
    await shot(p, 'split');
    await ev(p, () => { const P = window.__dv.panes(); while (P.list.length > 1) P.remove(P.list[P.list.length - 1]); P.setCols(1); });
  },
  async stats() {
    const p = await page('cs2');
    await at(p, 330);
    await p.keyboard.down('Tab'); await p.waitForTimeout(60); await p.keyboard.up('Tab');
    await p.waitForTimeout(500);
    const rows = await p.$$('#statsOverlay tr');
    console.log('rows', rows.length);
    for (const r of rows) { if (await r.evaluate((e) => e.textContent?.includes('NIGHTSOUL'))) { await r.click(); break; } }
    await shot(p, 'stats');
    await p.keyboard.press('Escape');
  },
  async route() {
    const p = await page('cs2');
    await view(p, '2d');
    await at(p, 214);
    const ct = await idOf(p, 'Dog');
    await ev(p, (ct) => { const d = window.__dv; d.follow(null); d.toggleTarget({ k: 'p', id: ct }); d.toggleTarget({ k: 'bomb' }); }, ct);
    await shot(p, 'route');
    await ev(p, (ct) => { const d = window.__dv; d.toggleTarget({ k: 'bomb' }); d.toggleTarget({ k: 'p', id: ct }); }, ct);
  },
  async sound() {
    const p = await page('cs2');
    await follow(p, await idOf(p, '123'));
    await at(p, 314);
    await ev(p, () => window.__dv.setPlaying(true));
    await p.waitForTimeout(3400);
    await ev(p, () => window.__dv.setPlaying(false));
    await shot(p, 'sound');
    await follow(p, null);
  },
  async light() {
    const p = await page('nuke', 'light');
    const r = await ev(p, () => window.__dv.rep.rounds.map((x) => x.start));
    await at(p, r[6] + 25);
    await shot(p, 'light');
  },
  async free() {
    const p = await page('nuke');
    const r = await ev(p, () => window.__dv.rep.rounds.map((x) => x.start));
    await view(p, '3d');
    await at(p, r[2] + 30, 800);
    await ev(p, () => window.__dv.setFree(true));
    await ev(p, (t) => {
      const d = window.__dv, rep = d.rep, r = d.radar;
      const ps = rep.players.map((pl) => pl.id).map((id) => { const tr = rep.tracks[id]; let i = 0; while (i < rep.frames.count - 1 && rep.frames.time[i + 1] <= t) i++; return { x: tr.x[i], y: tr.y[i], z: tr.z[i], f: tr.flags[i] }; }).filter((q) => q.f & 2);
      const c = ps.reduce((a, q) => ({ x: a.x + q.x / ps.length, y: a.y + q.y / ps.length, z: a.z + q.z / ps.length }), { x: 0, y: 0, z: 0 });
      r.fcam = { x: c.x - 700, y: c.y - 700, z: c.z + 450, yaw: 45, pitch: 25 }; d.seek(d.time());
    }, r[2] + 30);
    await p.waitForTimeout(1200);
    await shot(p, 'free');
    await ev(p, () => window.__dv.setFree(false));
  },
  // QuakeWorld 4on4 on dm3: a player just out of a teleporter, shotgun tracers, rockets and nails, teleporters on the map
  async quake() {
    const p = await page('dm3');
    const tp = await ev(p, () => { const r = window.__dv.rep; const l = r.events.filter((e) => e.type === 'teleport'); const e = l[Math.floor(l.length / 3)]; return { t: e.t + 0.25, f: e.player }; });
    await follow(p, tp.f);
    await at(p, tp.t);
    await ev(p, (t) => { window.__dv.radar.zoom = 0.55; window.__dv.seek(t); }, tp.t);
    await shot(p, 'quake');
  },
  async quakestats() {
    const p = await page('dm3');
    await at(p, 0);
    await ev(p, () => { window.__dv.seek(window.__dv.rep.info.duration * 0.6); window.__dv.showStats(true); });
    await shot(p, 'quake-stats');
    await ev(p, () => window.__dv.showStats(false));
  },
  async quake3d() {
    const p = await page('ql');
    await view(p, '3d');
    await at(p, 22, 2500);
    await shot(p, 'quake-3d');
  },
  // the first start: the accessibility settings, then the tour
  async a11y() {
    const p = await viewer(ctx, id);
    await p.evaluate(() => localStorage.removeItem('dv.onboarded'));
    await p.goto(`chrome-extension://${id}/viewer.html?welcome`);
    await p.waitForSelector('#dlgA11y[open]');
    await shot(p, 'a11y');
    await p.click('#a11yTour');
    for (let i = 0; i < 7; i++) await p.keyboard.press('ArrowRight');
    await shot(p, 'tour');
    await p.keyboard.press('Escape');
    await p.close();
  },
  // high contrast, a readable font and 150 % text
  async contrast() {
    const p = await page('nuke', 'dark', { textScale: 1.5, contrast: true, readableFont: true });
    const r = await ev(p, () => window.__dv.rep.rounds.map((x) => x.start));
    await at(p, r[3] + 25, 1200);
    await shot(p, 'contrast');
    await p.evaluate(() => localStorage.removeItem('dv.a11y'));
    await p.close();
    delete cache['nukedark'];
  },
};
for (const [k, f] of Object.entries(S)) {
  if (only && !only.includes(k)) continue;
  try { await f(); } catch (e) { console.log('FAIL', k, e.message.split('\n')[0]); }
}
await ctx.close();
