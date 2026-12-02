// Names of demos inside archives (no unrar code here: the page imports this, the worker does the unpacking).

export interface DemoEntry { name: string; size: number }

/** the map name in an HLTV file name ("…-vs-…-m2-mirage.dem" → "mirage") */
export function mapOfEntry(name: string): string {
  const base = name.split(/[\\/]/).pop()!.replace(/\.dem$/i, '');
  const m = /(?:^|[-_])((?:de|cs|ar|aim|fy|gd)_[a-z0-9_]+|mirage|inferno|nuke|dust2|dust_?2|ancient|anubis|vertigo|overpass|train|cache|cobblestone|tuscany|season|mill)$/i.exec(base);
  return m ? m[1]!.replace(/^de_/i, '') : '';
}

