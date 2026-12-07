// End-to-end: the accessibility settings shown first after installing, the tour of the window, the settings applied
// and kept, the keyboard. The built extension (dist/chrome) in Chromium, as in viewer.e2e.ts.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ext = resolve(__dirname, '../dist/chrome');
let ctx: BrowserContext;
let id = '';

beforeAll(async () => {
  ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'dv-a11y-')), {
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

async function page(path: string): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`chrome-extension://${id}/${path}`);
  await p.evaluate(() => localStorage.setItem('dv.lang', 'en'));
  await p.reload();
  return p;
}

describe('accessibility and the tour', () => {
  it('the install opens the viewer with the welcome settings', async () => {
    const deadline = Date.now() + 10000;
    let tab: Page | undefined;
    while (!tab && Date.now() < deadline) {
      tab = ctx.pages().find((p) => p.url().includes('viewer.html'));
      if (!tab) await new Promise((r) => setTimeout(r, 200));
    }
    expect(tab).toBeTruthy();
    await tab!.waitForSelector('#dlgA11y[open]');
    // the welcome title, the tour offered, the parameter gone from the address
    expect(await tab!.$eval('#a11yDone', (b) => b.textContent)).not.toBe('');
    expect(tab!.url()).not.toContain('welcome');
    await tab!.click('#a11yDone');
    expect(await tab!.evaluate(() => localStorage.getItem('dv.onboarded'))).toBe('1');
    await tab!.close();
  });

  it('settings apply at once and are kept', async () => {
    const p = await page('viewer.html');
    await p.click('#btnA11y');
    await p.waitForSelector('#dlgA11y[open]');
    await p.$eval('#a11yText', (el) => { const i = el as HTMLInputElement; i.value = '150'; i.dispatchEvent(new Event('input')); });
    await p.check('input[data-a11y="contrast"]');
    await p.check('input[data-a11y="reduceMotion"]');
    const st = await p.evaluate(() => ({ fs: getComputedStyle(document.documentElement).getPropertyValue('--fs').trim(), cls: document.documentElement.className, font: getComputedStyle(document.body).fontSize }));
    expect(st.fs).toBe('1.5');
    expect(st.cls).toContain('hc');
    expect(st.cls).toContain('rm');
    expect(parseFloat(st.font)).toBeCloseTo(19.5, 0);
    await p.reload();
    const after = await p.evaluate(() => document.documentElement.className);
    expect(after).toContain('hc');
    await p.click('#btnA11y');
    await p.click('#a11yReset');
    expect(await p.evaluate(() => document.documentElement.classList.contains('hc'))).toBe(false);
    await p.close();
  });

  it('the tour walks through the window with the keyboard', async () => {
    const p = await page('viewer.html');
    await p.click('#btnTour');
    await p.waitForSelector('#tour .tour-card');
    const total = Number((await p.$eval('#tour .tour-step', (e) => e.textContent ?? '')).split(' ').pop());
    expect(total).toBeGreaterThanOrEqual(10);
    const titles: string[] = [];
    for (let i = 0; i < total; i++) {
      titles.push(await p.$eval('#tourTitle', (e) => e.textContent ?? ''));
      // the highlighted part is on the screen
      const hole = await p.$eval('#tour .tour-hole', (e) => e.getBoundingClientRect().width);
      expect(hole).toBeGreaterThan(10);
      await p.keyboard.press('ArrowRight');
    }
    expect(new Set(titles).size).toBe(total);
    expect(await p.$('#tour')).toBeNull();
    // the view buttons shown for their step are hidden again
    expect(await p.$eval('#viewBar', (e) => (e as HTMLElement).hidden)).toBe(true);
    // Esc leaves
    await p.click('#btnTour');
    await p.keyboard.press('Escape');
    expect(await p.$('#tour')).toBeNull();
    await p.close();
  });

  it('the welcome is shown once', async () => {
    const p = await page('viewer.html?welcome');
    await p.waitForTimeout(300);
    expect(await p.$('#dlgA11y[open]')).toBeNull();
    await p.close();
  });
});
