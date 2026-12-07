// Teleporters and jump pads of id Tech maps (Quake BSP29/BSP2, Quake II IBSP 38, Quake III / Quake Live IBSP 46/47),
// from the entity lump and the brush model bounds:
//   Quake       trigger_teleport (brush "*N", target) → info_teleport_destination (origin, angle / mangle)
//   Quake II    misc_teleporter (a pad at origin, target) → misc_teleporter_dest; trigger_teleport (mission packs)
//   Quake III   trigger_teleport (brush, target) → misc_teleporter_dest / target_position / info_notnull;
//               trigger_push (jump pad, target) → target_position (the top of the jump)
// The viewer draws them on the map and ties the players' teleports to them.

export interface Teleporter {
  kind: 'teleport' | 'push';
  /** the trigger volume */
  min: [number, number, number];
  max: [number, number, number];
  /** where it sends the player (null: no destination found) */
  dest: [number, number, number] | null;
  /** the direction the player faces after the teleport (degrees) */
  yaw?: number;
}

type Ent = Record<string, string>;
type V3 = [number, number, number];

function entities(text: string): Ent[] {
  const out: Ent[] = [];
  for (const m of text.matchAll(/\{([^}]*)\}/g)) {
    const e: Ent = {};
    for (const kv of m[1]!.matchAll(/"([^"]*)"\s*"([^"]*)"/g)) e[kv[1]!.toLowerCase()] = kv[2]!;
    out.push(e);
  }
  return out;
}

const vec = (s: string | undefined): V3 | null => {
  if (!s) return null;
  const v = s.trim().split(/\s+/).map(Number);
  return v.length >= 3 && v.every(Number.isFinite) ? [v[0]!, v[1]!, v[2]!] : null;
};
const round = (v: V3): V3 => [Math.round(v[0]), Math.round(v[1]), Math.round(v[2])];

/** teleporters and jump pads of a .bsp file (empty for other formats) */
export function readTeleporters(buf: Uint8Array): Teleporter[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = String.fromCharCode(buf[0]!, buf[1]!, buf[2]!, buf[3]!);
  let ents: Ent[], models: { min: V3; max: V3 }[] = [];
  const text = (o: number, n: number) => new TextDecoder('latin1').decode(buf.subarray(o, o + n)).replace(/\0.*$/s, '');
  const readModels = (o: number, n: number, size: number) => {
    const out: { min: V3; max: V3 }[] = [];
    for (let p = o; p + size <= o + n; p += size) {
      const f = (i: number) => dv.getFloat32(p + i * 4, true);
      out.push({ min: [f(0), f(1), f(2)], max: [f(3), f(4), f(5)] });
    }
    return out;
  };
  if (magic === 'IBSP') {
    const version = dv.getInt32(4, true);
    const lump = (i: number) => ({ o: dv.getInt32(8 + i * 8, true), n: dv.getInt32(12 + i * 8, true) });
    const le = lump(0);
    ents = entities(text(le.o, le.n));
    if (version === 38) { const lm = lump(13); models = readModels(lm.o, lm.n, 48); }
    else { const lm = lump(7); models = readModels(lm.o, lm.n, 40); }
  } else {
    // BSP29 (version 29) or BSP2 ("BSP2" / "2PSB"): 15 lumps after the version
    const lump = (i: number) => ({ o: dv.getInt32(4 + i * 8, true), n: dv.getInt32(8 + i * 8, true) });
    const le = lump(0), lm = lump(14);
    ents = entities(text(le.o, le.n));
    models = readModels(lm.o, lm.n, 64);
  }
  const byName = new Map<string, Ent>();
  for (const e of ents) if (e.targetname && !byName.has(e.targetname)) byName.set(e.targetname, e);
  const bounds = (e: Ent): { min: V3; max: V3 } | null => {
    const m = /^\*(\d+)$/.exec(e.model ?? '');
    const b = m ? models[Number(m[1])] : undefined;
    if (!b) return null;
    // brush entities may be moved by an origin key (Quake III)
    const o = vec(e.origin) ?? [0, 0, 0];
    return { min: [b.min[0] + o[0], b.min[1] + o[1], b.min[2] + o[2]], max: [b.max[0] + o[0], b.max[1] + o[1], b.max[2] + o[2]] };
  };
  const dest = (e: Ent): { at: V3 | null; yaw?: number } => {
    const d = e.target ? byName.get(e.target) : undefined;
    if (!d) return { at: null };
    const at = vec(d.origin);
    const ang = vec(d.mangle) ?? vec(d.angles);
    const yaw = ang ? ang[1] : d.angle !== undefined ? Number(d.angle) : undefined;
    return { at: at ? round(at) : null, yaw: yaw !== undefined && Number.isFinite(yaw) ? yaw : undefined };
  };
  const out: Teleporter[] = [];
  for (const e of ents) {
    const cls = (e.classname ?? '').toLowerCase();
    if (cls === 'trigger_teleport' || cls === 'trigger_push') {
      const b = bounds(e);
      if (!b) continue;
      const d = dest(e);
      // a trigger_push without a target is a wind tunnel (Quake): not a jump pad
      if (cls === 'trigger_push' && !d.at) continue;
      out.push({ kind: cls === 'trigger_push' ? 'push' : 'teleport', min: round(b.min), max: round(b.max), dest: d.at, ...(d.yaw !== undefined ? { yaw: d.yaw } : {}) });
    } else if (cls === 'misc_teleporter') {
      // Quake II: the pad is drawn around the origin, the trigger is a small box above it
      const o = vec(e.origin);
      if (!o) continue;
      const d = dest(e);
      out.push({ kind: 'teleport', min: round([o[0] - 32, o[1] - 32, o[2] - 16]), max: round([o[0] + 32, o[1] + 32, o[2] + 24]), dest: d.at, ...(d.yaw !== undefined ? { yaw: d.yaw } : {}) });
    }
  }
  return out;
}
