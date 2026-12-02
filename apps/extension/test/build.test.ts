// Manifests for both browsers and the built extension (if it was built).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { buildManifest, merge } from '../scripts/manifest.mjs';

const root = resolve(__dirname, '..');

describe('manifests', () => {
  it('chrome: service worker, firefox: background scripts and gecko id', () => {
    const c = buildManifest(root, 'chrome'), f = buildManifest(root, 'firefox');
    expect(c.manifest_version).toBe(3);
    expect(c.background.service_worker).toBe('background.js');
    expect(f.background.scripts).toEqual(['background.js']);
    expect(f.browser_specific_settings.gecko.id).toMatch(/@/);
    expect(c.content_security_policy.extension_pages).not.toMatch(/(^|[^-])'unsafe-eval'/);
    // downloads: the HLTV button (the browser starts the download); hosts: HLTV only, others asked for when needed
    expect(c.permissions).toEqual(['contextMenus', 'downloads']);
    expect(c.host_permissions).toEqual(['https://www.hltv.org/*', 'https://*.hltv.org/*']);
    expect(c.content_scripts[0].matches).toEqual(['https://www.hltv.org/matches/*']);
    expect(merge({ a: { b: 1 } }, { a: { c: 2 } })).toEqual({ a: { b: 1, c: 2 } });
  });
  it.skipIf(!existsSync(resolve(root, 'dist/chrome/manifest.json')))('built files are complete and contain no eval', () => {
    for (const t of ['chrome', 'firefox']) {
      const dir = resolve(root, 'dist', t);
      const m = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
      for (const f of [m.action.default_popup, 'viewer.html', ...Object.values(m.icons as Record<string, string>)]) expect(existsSync(resolve(dir, f)), f).toBe(true);
      const js = readdirSync(resolve(dir, 'assets')).filter((f) => f.endsWith('.js'));
      expect(js.some((f) => f.startsWith('worker'))).toBe(true);
      expect(existsSync(resolve(dir, 'hltv.js'))).toBe(true);
      expect(readdirSync(resolve(dir, 'assets')).some((f) => /^unrar.*\.wasm$/.test(f))).toBe(true);
      for (const f of js) expect(readFileSync(resolve(dir, 'assets', f), 'utf8'), f).not.toMatch(/new Function\(|\beval\(/);
    }
  });
});
