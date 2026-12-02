// Interface languages: the same keys in both dictionaries, every key used in the markup and code exists, no Russian text in code.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTS, matchBrowserLang, t, setLang } from '../src/viewer/i18n';

const root = resolve(__dirname, '..');
const CODE = ['src/viewer/main.ts', 'src/viewer/radar.ts', 'src/viewer/timeline.ts', 'src/viewer/state.ts', 'src/viewer/format.ts', 'src/viewer/overview.ts', 'src/viewer/worker.ts', 'src/popup/main.ts', 'src/background.ts'];

describe('interface languages', () => {
  it('English and Russian have the same keys and no empty strings', () => {
    expect(Object.keys(DICTS.ru).sort()).toEqual(Object.keys(DICTS.en).sort());
    for (const d of Object.values(DICTS)) for (const v of Object.values(d)) expect(v.trim()).not.toBe('');
  });

  it('all keys of the markup and of t() calls exist', () => {
    const html = ['viewer.html', 'popup.html'].map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
    const keys = [...html.matchAll(/data-i(?:-title|-ph|-aria)?="([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(40);
    const code = CODE.map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n');
    keys.push(...[...code.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]!));
    for (const k of new Set(keys)) expect(DICTS.en[k], k).toBeDefined();
  });

  it('placeholders are the same in both languages', () => {
    for (const [k, v] of Object.entries(DICTS.en)) {
      const a = [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      const b = [...DICTS.ru[k]!.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(b, k).toEqual(a);
    }
  });

  it('no Russian text in code outside the dictionary', () => {
    for (const f of CODE) {
      const lines = readFileSync(resolve(root, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$|\/\*.*?\*\//g, ''));
      expect(lines.filter((l) => /['"`][^'"`]*[А-Яа-яЁё]/.test(l)), f).toEqual([]);
    }
  });

  it('browser language and substitution', () => {
    expect(matchBrowserLang(['uk-UA', 'en'])).toBe('ru');
    expect(matchBrowserLang(['de-DE'])).toBe('en');
    setLang('ru', false);
    expect(t('play.round', { n: 3, total: 30 })).toBe('Раунд 3/30');
    setLang('en', false);
    expect(t('play.round', { n: 3, total: 30 })).toBe('Round 3/30');
  });

  it('extension store texts exist in both locales', () => {
    const en = JSON.parse(readFileSync(resolve(root, 'public/_locales/en/messages.json'), 'utf8'));
    const ru = JSON.parse(readFileSync(resolve(root, 'public/_locales/ru/messages.json'), 'utf8'));
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    expect(en.appName.message.length).toBeLessThanOrEqual(75);
    expect(ru.appName.message.length).toBeLessThanOrEqual(75);
    expect(en.appDesc.message.length).toBeLessThanOrEqual(132);
    expect(ru.appDesc.message.length).toBeLessThanOrEqual(132);
  });
});
