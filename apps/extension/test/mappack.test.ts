import { describe, expect, it } from 'vitest';
import { pickPackEntry, type PackIndex, type PackIndexMap } from '../src/viewer/mappack';

const e = (game: string, map: string, extra: Partial<PackIndexMap> = {}): PackIndexMap => ({ game, map, file: `${game}/${map}.dvm`, nav: 'grid', overviews: [], bytes: 1, ...extra });
const idx: PackIndex = {
  version: 2,
  sounds: {},
  maps: [
    e('cs16', 'de_inferno', { crc: ['b1c0eedf'] }),
    e('cs16', 'de_nuke', { crc: ['97408a07'] }),
    e('czero', 'de_dust2_cz', { crc: ['aaaaaaaa'] }),
    e('cs16', 'de_dust2', { crc: ['451b6da9'] }),
    e('cs2', 'de_inferno'),
    e('csgo', 'de_dust', { nav: 'areas', crc: ['f1ab8178'], version: '(2011 beta 1.0.0.40)' }),
    e('cs2', 'de_dust'),
    e('cs2', 'de_mirage'),
  ],
};

describe('map pack: picking the version of a map', () => {
  it('takes the exact file by the GoldSrc CRC (scrambled in HLTV demos)', () => {
    // real HLTV 2008 de_inferno: svc_serverinfo CRC 20ae9814 is the Steam de_inferno.bsp
    const r = pickPackEntry(idx, { game: 'cs16', map: 'de_inferno', mapCrcMunged: 0x20ae9814 });
    expect(r?.entry.game).toBe('cs16');
    expect(r?.match).toBe('exact');
  });
  it('another version of the map: same game, marked as approximate', () => {
    const r = pickPackEntry(idx, { game: 'cs16', map: 'de_nuke', mapCrcMunged: 0x12345678 });
    expect(r?.match).toBe('approx');
  });
  it('a demo without a map id gets its own game as is', () => {
    expect(pickPackEntry(idx, { game: 'cs2', map: 'de_mirage' })?.match).toBe('game');
  });
  it('CS:GO uses CS2 files and says the version may differ', () => {
    const r = pickPackEntry(idx, { game: 'csgo', map: 'de_inferno', mapCrc: 0xc76f6913 });
    expect(r?.entry.game).toBe('cs2');
    expect(r?.match).toBe('approx');
  });
  it('Condition Zero: its own *_cz maps, 1.6 maps on CZ servers', () => {
    expect(pickPackEntry(idx, { game: 'czero', map: 'de_dust2_cz' })?.entry.game).toBe('czero');
    const r = pickPackEntry(idx, { game: 'czero', map: 'de_dust2' });
    expect(r?.entry.game).toBe('cs16');
    expect(r?.match).toBe('approx');
  });
  it('CS:GO maps first for CS:GO demos (any version), CS2 maps for CS2', () => {
    const r = pickPackEntry(idx, { game: 'csgo', map: 'de_dust', mapCrc: 0x12345678 });
    expect(r?.entry.game).toBe('csgo');
    expect(r?.match).toBe('approx');
    expect(pickPackEntry(idx, { game: 'csgo', map: 'de_dust', mapCrc: 0xf1ab8178 })?.match).toBe('exact');
    expect(pickPackEntry(idx, { game: 'cs2', map: 'de_dust' })?.entry.game).toBe('cs2');
  });
  it('a map not in the pack', () => {
    expect(pickPackEntry(idx, { game: 'cs16', map: 'de_cpl_mill' })).toBeNull();
  });
});

describe('map pack: real CS:GO CRCs', () => {
  it('Legacy 1.38.8.1 de_dust2 and the 2022 GOTV de_mirage name the files in the pack', async () => {
    const { readFileSync } = await import('node:fs');
    const real = JSON.parse(readFileSync(new URL('../public/maps/index.json', import.meta.url), 'utf8')) as PackIndex;
    // values read from real demos: a bot game recorded on Legacy 1.38.8.1 (Dec 2026) and test.dem of Python-demoparser
    expect(pickPackEntry(real, { game: 'csgo', map: 'de_dust2', mapCrc: 0x8894a0be })?.match).toBe('exact');
    expect(pickPackEntry(real, { game: 'csgo', map: 'de_mirage', mapCrc: 0xde80fcc4 })?.match).toBe('exact');
    expect(pickPackEntry(real, { game: 'csgo', map: 'de_inferno', mapCrc: 0xc76f6913 })?.match).toBe('approx'); // FACEIT 2018
    // CS:S: today's de_dust2 by MD5 (a bot demo, network protocol 24); the 2008 SourceTV one has an older file
    expect(pickPackEntry(real, { game: 'css', map: 'de_dust2', mapMd5: '5764d7bda143721dc004a33ea0efcf4f' })).toMatchObject({ match: 'exact', entry: { game: 'css' } });
    expect(pickPackEntry(real, { game: 'css', map: 'de_dust2', mapCrc: 0x54426650 })).toMatchObject({ match: 'approx', entry: { game: 'css' } });
    // CS2 has no map id: its own maps (with the build and the file date), community ones included
    for (const m of ['de_mirage', 'de_debris', 'de_eldorado', 'de_poseidon', 'de_ancient_night', 'ar_pool_day'])
      expect(pickPackEntry(real, { game: 'cs2', map: m })).toMatchObject({ match: 'game', entry: { game: 'cs2', version: expect.stringMatching(/^\(\d/) } });
  });
});
