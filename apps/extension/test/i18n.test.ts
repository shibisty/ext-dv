// Interface languages: every locale has the keys and {placeholders} of English and no empty strings, every key used in
// the markup and code exists, no Russian text in code, the browser language is matched, the store texts exist for every
// Chrome Web Store locale and fit its limits.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTS, LANG_CODES, LANG_NAMES, loadLang, matchBrowserLang, setLang, t, type Lang } from '../src/viewer/i18n';

const root = resolve(__dirname, '..');
const CODE = ['src/viewer/main.ts', 'src/viewer/radar.ts', 'src/viewer/timeline.ts', 'src/viewer/state.ts', 'src/viewer/format.ts', 'src/viewer/overview.ts', 'src/viewer/worker.ts', 'src/popup/main.ts', 'src/background.ts'];
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('interface languages', () => {
  it('54 languages, each with a file and a name', () => {
    expect(LANG_CODES.length).toBe(54);
    const files = readdirSync(resolve(root, 'src/viewer/locales')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual(LANG_CODES.filter((l) => l !== 'en').sort());
    for (const l of LANG_CODES) expect(LANG_NAMES[l]).toBeTruthy();
  });

  it('every locale has the keys and placeholders of English, no empty strings', async () => {
    const en = DICTS.en;
    for (const l of LANG_CODES) {
      const d = await loadLang(l);
      expect(Object.keys(d).sort(), l).toEqual(Object.keys(en).sort());
      for (const [k, v] of Object.entries(en)) {
        expect(d[k]!.trim(), `${l} ${k}`).not.toBe('');
        expect(vars(d[k]!), `${l} ${k}`).toEqual(vars(v));
      }
    }
  });

  it('all keys of the markup and of t() calls exist', () => {
    const html = ['viewer.html', 'popup.html'].map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
    const keys = [...html.matchAll(/data-i(?:-title|-ph|-aria)?="([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(40);
    const code = CODE.map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
    keys.push(...[...code.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]!));
    for (const k of new Set(keys)) expect(DICTS.en[k], k).toBeDefined();
  });

  it('no Russian text in code outside the dictionaries', () => {
    for (const f of CODE) {
      const lines = readFileSync(resolve(root, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$|\/\*.*?\*\//g, ''));
      expect(lines.filter((l) => /['"`][^'"`]*[А-Яа-яЁё]/.test(l)), f).toEqual([]);
    }
  });

  it('browser language', () => {
    const cases: [string[], Lang][] = [
      [['uk-UA', 'en'], 'uk'], [['be-BY'], 'ru'], [['de-DE'], 'de'], [['de-AT'], 'de'], [['pt-BR'], 'pt_BR'], [['pt'], 'pt_PT'],
      [['es-MX'], 'es_419'], [['es-419'], 'es_419'], [['es-ES'], 'es'], [['es'], 'es'], [['zh-TW'], 'zh_TW'], [['zh-Hant-HK'], 'zh_TW'],
      [['zh-Hans-CN'], 'zh_CN'], [['zh'], 'zh_CN'], [['en-US'], 'en_US'], [['en-GB'], 'en_GB'], [['en-AU'], 'en_GB'], [['en-CA'], 'en'],
      [['en'], 'en'], [['iw'], 'he'], [['in-ID'], 'id'], [['tl'], 'fil'], [['nb-NO'], 'no'], [['nn'], 'no'], [['fil-PH'], 'fil'],
      [['xx', 'fr-CA'], 'fr'], [['xx'], 'en'], [[], 'en'],
    ];
    for (const [list, want] of cases) expect(matchBrowserLang(list), list.join(',')).toBe(want);
  });

  it('substitution', async () => {
    await setLang('ru', false);
    expect(t('play.round', { n: 3, total: 30 })).toBe('Раунд 3/30');
    await setLang('de', false);
    expect(t('play.round', { n: 3, total: 30 })).toContain('3');
    await setLang('en', false);
    expect(t('play.round', { n: 3, total: 30 })).toBe('Round 3/30');
  });

  it('extension store texts for every Chrome Web Store locale', () => {
    const dir = resolve(root, 'public/_locales');
    const en = JSON.parse(readFileSync(resolve(dir, 'en/messages.json'), 'utf8'));
    for (const l of LANG_CODES) {
      const f = resolve(dir, l, 'messages.json');
      expect(existsSync(f), l).toBe(true);
      const m = JSON.parse(readFileSync(f, 'utf8'));
      expect(Object.keys(m).sort(), l).toEqual(Object.keys(en).sort());
      expect(m.appName.message.length, l).toBeLessThanOrEqual(75);
      expect(m.appDesc.message.length, l).toBeLessThanOrEqual(132);
      for (const v of Object.values(m) as { message: string }[]) expect(v.message.trim(), l).not.toBe('');
    }
  });
});
