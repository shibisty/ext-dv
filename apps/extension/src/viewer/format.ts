// Formatting helpers shared by the viewer parts.

import type { DemoInfo, TeamId } from '@gdrjs/core';

export function clock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export const GAME_TITLES: Record<string, string> = {
  cs16: 'Counter-Strike 1.6', czero: 'CS: Condition Zero', hl1: 'Half-Life', dod: 'Day of Defeat', tfc: 'Team Fortress Classic',
  css: 'Counter-Strike: Source', csgo: 'Counter-Strike: Global Offensive', cs2: 'Counter-Strike 2', tf2: 'Team Fortress 2',
  hl2: 'Half-Life 2', portal: 'Portal', portal2: 'Portal 2', l4d: 'Left 4 Dead', l4d2: 'Left 4 Dead 2', hl2dm: 'Half-Life 2: Deathmatch', dods: 'Day of Defeat: Source',
};

export function gameTitle(info: DemoInfo): string {
  return GAME_TITLES[info.game] ?? info.gameDir ?? info.game;
}

export function teamClass(team: TeamId | number): string {
  return team === 2 ? 't' : team === 3 ? 'ct' : 'spec';
}

/** short weapon label for the kill feed */
export function weaponLabel(w: string): string {
  const m: Record<string, string> = {
    hegrenade: 'HE', flashbang: 'Flash', smokegrenade: 'Smoke', molotov: 'Molotov', incgrenade: 'Incendiary', decoy: 'Decoy', world: '☠',
    usp_s: 'USP-S', m4a1_s: 'M4A1-S', hkp2000: 'P2000', glock: 'Glock', glock18: 'Glock', deagle: 'Deagle', ak47: 'AK-47', awp: 'AWP',
    m4a1: 'M4A1', m4a4: 'M4A4', galilar: 'Galil', sg556: 'SG 553', ssg08: 'SSG 08', scout: 'Scout', elite: 'Dualies', fiveseven: 'Five-SeveN',
    cz75a: 'CZ75', p250: 'P250', tec9: 'Tec-9', mac10: 'MAC-10', mp9: 'MP9', mp7: 'MP7', mp5sd: 'MP5-SD', ump45: 'UMP-45', p90: 'P90',
    bizon: 'PP-Bizon', nova: 'Nova', xm1014: 'XM1014', mag7: 'MAG-7', sawedoff: 'Sawed-Off', m249: 'M249', negev: 'Negev', zeus: 'Zeus',
    knife: 'Knife', revolver: 'R8', famas: 'FAMAS', aug: 'AUG', g3sg1: 'G3SG1', scar20: 'SCAR-20', c4: 'C4', inferno: 'Molotov',
  };
  return m[w] ?? w.toUpperCase();
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
