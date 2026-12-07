// Playback sounds: shots, grenades, the bomb, deaths and round ends from the replay, with the game's own sounds
// (sounds/<set>/<id>.ogg in the extension, made by tools/mappack from CS 1.6 and CS2). Volume falls with distance from
// the listener (the followed player, else the view center); left/right by position.
// Following a player, the sounds are heard as that player hears them: direction around the head (HRTF, front and back),
// their own steps and shots close, and sounds from another floor muffled.

import { STEP, frameAt, stepIndex, type Replay, type ReplayEvent } from '@gdrjs/core';
import { playerAt, type Detonation } from './state';

export interface Listener {
  x: number; y: number; z: number;
  /** degrees; null: the screen's left/right (top view) */
  yaw: number | null;
  /** the followed player: hears their own sounds up close */
  id?: number;
}

/** what made a sound (for its color and label on the map) */
export type SoundKind = 'shot' | 'step' | 'jump' | 'land' | 'nade' | 'bomb' | 'death' | 'radio' | 'misc';

/** a sound to play: when, where, how loud, how far it carries, whose, what */
export interface SoundCue {
  id: string; t: number; pos: [number, number, number] | null; gain: number; range?: number; player?: number;
  kind: SoundKind;
  /** weapon or grenade name for the label */
  label?: string;
}

/** audible distance of other sounds (world units) */
export const SOUND_RANGE = 2600;
export const cueRange = (c: SoundCue): number => c.range ?? SOUND_RANGE;
/** the sound is made where its player stands (shots, steps): for that player it is their own sound */
export const atPlayer = (c: SoundCue): boolean => c.kind === 'shot' || c.kind === 'step' || c.kind === 'jump' || c.kind === 'land';

/** audible distance of footsteps, landings and jumps (world units) */
export const STEP_RANGE = 1100;
/** height difference that counts as another floor: the sound comes muffled */
export const FLOOR_DZ = 110;

/**
 * which sound set fits the demo: CS2 sounds for CS:GO and CS2, CS 1.6 sounds for GoldSrc and CS:S; the Quake games have
 * their own samples (the demos tell which one played)
 */
export function soundSet(game: string): string {
  if (game === 'quake' || game === 'quakeworld') return 'quake';
  if (game === 'quake2') return 'quake2';
  if (game === 'quake3' || game === 'quake3ta' || game === 'quakelive') return 'quakelive';
  return game === 'cs2' || game === 'csgo' ? 'cs2' : 'cs16';
}

/** audible distance of the Quake games' sounds (sound_nominal_clip_dist 1000, plus a margin) */
export const QUAKE_RANGE = 1500;

export class SoundPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private files: Record<string, string> = {};
  private set = '';
  volume = 0.6;
  muted = false;
  /** sounds started in the last 100 ms (no pile-ups when skipping ahead) */
  private recent: number[] = [];
  /** playing voices: a busy moment (a retake: many shots, steps, the bomb) is limited to the loudest ones */
  private voices: { src: AudioBufferSourceNode; gain: number; hrtf: boolean }[] = [];
  static readonly MAX_VOICES = 24;
  /** HRTF panning costs much more than plain stereo: only for the loudest few */
  static readonly MAX_HRTF = 6;

  /** the files of a set (from maps/index.json) */
  useSet(set: string, files: Record<string, string> | undefined): void {
    if (set === this.set) return;
    this.set = set;
    this.files = files ?? {};
    this.buffers.clear();
    this.resolved.clear();
  }

  private audio(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
      } catch { return null; }
    }
    this.master!.gain.value = this.muted ? 0 : this.volume;
    return this.ctx;
  }

  /** browsers start audio only after a click: call from the play button */
  resume(): void { void this.audio()?.resume(); }

  setVolume(v: number, muted: boolean): void {
    this.volume = v;
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : v;
  }

  private buffer(id: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(id);
    if (!p) {
      const file = this.files[id];
      const ctx = this.audio();
      p = file && ctx ? fetch(file).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).catch(() => null) : Promise.resolve(null);
      this.buffers.set(id, p);
    }
    return p;
  }

  /** load the sounds of the set in advance (shots must not lag) */
  preload(ids: string[]): void { for (const id of ids) void this.buffer(id); }

  has(id: string): boolean { return this.resolve(id) !== ''; }

  /**
   * the file id for a sound id: the sound itself, or the nearest one the set has (a player model without its own sounds
   * uses the default model's; Quake Live calls the plain footsteps "boot")
   */
  private resolved = new Map<string, string>();
  private resolve(id: string): string {
    if (id in this.files) return id;
    let r = this.resolved.get(id);
    if (r !== undefined) return r;
    r = '';
    const m = /^player\/[^/]+\/(.+)$/.exec(id);
    if (m && m[1] !== undefined && !id.startsWith('player/footsteps/')) for (const d of ['sarge', 'male']) if (`player/${d}/${m[1]}` in this.files) { r = `player/${d}/${m[1]}`; break; }
    const f = /^player\/footsteps\/step(\d)$/.exec(id);
    if (!r && f && `player/footsteps/boot${f[1]}` in this.files) r = `player/footsteps/boot${f[1]}`;
    this.resolved.set(id, r);
    return r;
  }

  /** play a sound at a world point (or everywhere when pos is null) */
  play(sid: string, pos: [number, number, number] | null | undefined, L: Listener, gain = 1, range = SOUND_RANGE, player?: number): void {
    const id = this.resolve(sid);
    if (this.muted || !id) return;
    const ctx = this.audio();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.recent = this.recent.filter((t) => now - t < 0.1);
    if (this.recent.length > 10) return;
    const own = L.id !== undefined && player === L.id;
    const sp = spatial(pos ?? null, L, range, own);
    if (!sp) return;
    const g = gain * sp.gain;
    if (g < 0.02) return;
    if (this.voices.length >= SoundPlayer.MAX_VOICES) {
      // replace the quietest voice, or skip this sound if it is quieter still
      let qi = 0;
      for (let i = 1; i < this.voices.length; i++) if (this.voices[i]!.gain < this.voices[qi]!.gain) qi = i;
      if (this.voices[qi]!.gain >= g) return;
      try { this.voices[qi]!.src.stop(); } catch { /* already stopped */ }
      this.voices.splice(qi, 1);
    }
    this.recent.push(now);
    void this.buffer(id).then((buf) => {
      if (!buf || !this.ctx) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gn = ctx.createGain();
      gn.gain.value = g;
      let node: AudioNode = src.connect(gn);
      if (sp.muffle) {
        // through a floor or ceiling: the high end is lost
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700;
        node = node.connect(lp);
      }
      const hrtf = !!sp.dir && g >= 0.2 && this.voices.filter((v) => v.hrtf).length < SoundPlayer.MAX_HRTF;
      const voice = { src, gain: g, hrtf };
      this.voices.push(voice);
      src.onended = () => {
        const i = this.voices.indexOf(voice);
        if (i >= 0) this.voices.splice(i, 1);
        src.disconnect();
      };
      if (sp.dir) {
        // around the head: the listener looks along −Z, the source is placed on a unit sphere (no distance roll-off here);
        // quiet sounds use the cheap equal-power panning (left/right only)
        const pn = ctx.createPanner();
        pn.panningModel = hrtf ? 'HRTF' : 'equalpower';
        pn.distanceModel = 'linear';
        pn.rolloffFactor = 0;
        setPannerPos(pn, sp.dir[0], sp.dir[1], sp.dir[2]);
        node.connect(pn).connect(this.master!);
      } else {
        const pn = ctx.createStereoPanner();
        pn.pan.value = sp.pan;
        node.connect(pn).connect(this.master!);
      }
      src.start();
    });
  }
}

function setPannerPos(p: PannerNode, x: number, y: number, z: number): void {
  if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
}

/**
 * how a sound at pos reaches the listener: gain from distance, stereo pan (top view) or a direction relative to the
 * listener's head (Web Audio axes: right +X, up +Y, forward −Z), and muffling when it comes from another floor
 */
export function spatial(pos: [number, number, number] | null, L: Listener, range: number, own = false):
  { gain: number; pan: number; dir: [number, number, number] | null; muffle: boolean } | null {
  if (!pos || own) return { gain: own ? 0.75 : 1, pan: 0, dir: null, muffle: false };
  const dx = pos[0] - L.x, dy = pos[1] - L.y, dz = pos[2] - L.z;
  const d = Math.hypot(dx, dy, dz * 1.5);
  const k = Math.max(0, 1 - d / range);
  if (k <= 0) return null;
  const muffle = L.yaw !== null && Math.abs(dz) > FLOOR_DZ;
  const gain = (0.08 + 0.92 * k * k) * (muffle ? 0.55 : 1);
  if (L.yaw === null) return { gain, pan: Math.max(-1, Math.min(1, dx / 900)) * 0.8, dir: null, muffle };
  const a = (L.yaw * Math.PI) / 180;
  const fwd = dx * Math.cos(a) + dy * Math.sin(a), right = dx * Math.sin(a) - dy * Math.cos(a);
  const l = Math.hypot(fwd, right, dz) || 1;
  return { gain, pan: Math.max(-1, Math.min(1, right / 900)) * 0.8, dir: [right / l, dz / l, -fwd / l], muffle };
}

export type DirKey = 'front' | 'back' | 'left' | 'right' | 'frontleft' | 'frontright' | 'backleft' | 'backright';
/** where a point is relative to where someone looks (yaw in degrees, counter-clockwise from +X) */
export function dirKey(from: { x: number; y: number; yaw: number | null }, p: readonly number[]): DirKey | undefined {
  if (from.yaw === null) return undefined;
  const a = (Math.atan2(p[1]! - from.y, p[0]! - from.x) * 180) / Math.PI - from.yaw;
  const r = ((a % 360) + 540) % 360 - 180, ar = Math.abs(r);
  if (ar < 30) return 'front';
  if (ar > 150) return 'back';
  if (ar <= 60) return r > 0 ? 'frontleft' : 'frontright';
  if (ar < 120) return r > 0 ? 'left' : 'right';
  return r > 0 ? 'backleft' : 'backright';
}

/** sound id of a shot */
export function shotSound(weapon: string): string {
  const m: Record<string, string> = { usp_s: 'usp_s', glock18: 'glock', galil: 'galil', galilar: 'galilar', m4a4: 'm4a4', zeus: 'p250' };
  return m[weapon] ?? weapon;
}

/** the demo recorded the sounds the game played (Quake games): they are played as they are, nothing is made up */
const gameSoundCache = new WeakMap<Replay, boolean>();
export function hasGameSounds(rep: Replay): boolean {
  let v = gameSoundCache.get(rep);
  if (v === undefined) { v = rep.events.some((e) => e.type === 'sound'); gameSoundCache.set(rep, v); }
  return v;
}

/** what kind of sound a Quake sample is (for its picture on the map and the sound list) */
export function sampleKind(name: string, player: number | undefined): SoundKind {
  if (/footsteps\/|\/step\d|player\/(land|wade)/.test(name)) return 'step';
  if (/land\d?$|\/land2?$|fall\d/.test(name) && name.startsWith('player/')) return 'land';
  if (/jump/.test(name) && name.startsWith('player/')) return 'jump';
  if (/death\d|udeath|gib|h2odeath|teledth|drown\d?$/.test(name) && !/pain/.test(name)) return 'death';
  if (player !== undefined && /^(weapons|hipweap|plasma)\//.test(name) && !/bounce|tink|ric\d|pkup|lock4|noammo|lowammo|change|hgrenb|rocklx|r_exp|explode|plasmx|wnalimp/.test(name)) return 'shot';
  return 'misc';
}

/** item sounds of the Quake games → the item (heard pickups are information about the enemy) */
const PICKUP_SOUND: Record<string, string> = {
  'items/armor1': 'armor', 'items/r_item2': 'mega_health', 'items/damage': 'quad', 'items/protect': 'pentagram', 'items/inv1': 'ring',
  'weapons/pkup': 'weapon', 'misc/ar1_pkup': 'armor', 'items/m_health': 'mega_health', 'misc/w_pkup': 'weapon', 'items/health1': 'health',
  'items/n_health': 'health', 'items/l_health': 'health', 'items/s_health': 'health', 'items/r_item1': 'health',
};

/** the recorded sounds of a Quake demo between two moments */
function gameSoundsBetween(rep: Replay, lo: number, to: number, out: SoundCue[]): void {
  const ev = rep.events;
  for (let i = lo; i < ev.length && ev[i]!.t <= to; i++) {
    const e = ev[i]!;
    if (e.type !== 'sound') continue;
    const id = e.name.replace(/\.(wav|ogg)$/, '');
    const kind = sampleKind(id, e.player);
    let label: string | undefined = kind === 'misc' ? PICKUP_SOUND[id] : undefined;
    if (kind === 'shot' && e.player !== undefined) {
      const tr = rep.tracks[e.player], f = frameAt(rep.frames, e.t);
      if (tr && f >= 0) label = rep.strings[tr.weapon[f]!] || undefined;
    }
    out.push({ id, t: e.t, pos: e.pos ?? null, gain: e.volume ?? 1, range: kind === 'step' || kind === 'jump' || kind === 'land' ? STEP_RANGE : QUAKE_RANGE, player: e.player, kind, label });
  }
}

/** what to play between two moments of playback (from < t ≤ to) */
export function soundsBetween(rep: Replay, dets: Detonation[], from: number, to: number): SoundCue[] {
  const out: SoundCue[] = [];
  const ev = rep.events;
  // first event after `from` (events are sorted by time)
  let lo = 0, hi = ev.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m]!.t <= from) lo = m + 1; else hi = m; }
  if (hasGameSounds(rep)) { gameSoundsBetween(rep, lo, to, out); return out; }
  for (let i = lo; i < ev.length && ev[i]!.t <= to; i++) {
    const e: ReplayEvent = ev[i]!;
    switch (e.type) {
      case 'shot': out.push({ id: shotSound(e.weapon), t: e.t, pos: e.pos ?? null, gain: e.weapon === 'knife' ? 0.6 : 0.7, player: e.player, kind: 'shot', label: e.weapon }); break;
      case 'kill': out.push({ id: e.headshot ? 'headshot' : 'death', t: e.t, pos: e.pos ?? null, gain: 0.8, player: e.victim, kind: 'death' }); break;
      case 'bomb':
        if (e.action === 'planted') { out.push({ id: 'c4_plant', t: e.t, pos: e.pos ?? null, gain: 0.9, player: e.player, kind: 'bomb', label: 'c4' }); out.push({ id: 'bomb_planted', t: e.t, pos: null, gain: 0.5, kind: 'radio' }); }
        else if (e.action === 'defused') { out.push({ id: 'c4_defused', t: e.t, pos: e.pos ?? null, gain: 0.9, player: e.player, kind: 'bomb', label: 'c4' }); out.push({ id: 'bomb_defused', t: e.t, pos: null, gain: 0.5, kind: 'radio' }); }
        else if (e.action === 'exploded') out.push({ id: 'c4_explode', t: e.t, pos: null, gain: 1, kind: 'bomb', label: 'c4' });
        break;
      case 'round_end':
        if (e.winner === 2) out.push({ id: 't_win', t: e.t, pos: null, gain: 0.45, kind: 'radio' });
        else if (e.winner === 3) out.push({ id: 'ct_win', t: e.t, pos: null, gain: 0.45, kind: 'radio' });
        break;
      default: break;
    }
  }
  // footsteps, jumps and landings (made from the movement by the library)
  const st = rep.steps;
  if (st) for (let i = stepIndex(st, from + 1e-6); i * 3 < st.length && st[i * 3]! <= to; i++) {
    const tt = st[i * 3]!, id = st[i * 3 + 1]!, kind = st[i * 3 + 2]!;
    if (tt <= from) continue;
    const p = playerAt(rep, id, tt);
    if (!p) continue;
    const snd = kind === STEP.Land ? 'land' : kind === STEP.Jump ? 'jump' : `step${1 + ((i * 7 + id) % 4)}`;
    out.push({ id: snd, t: tt, pos: [p.x, p.y, p.z], gain: kind === STEP.Step ? 0.55 : 0.7, range: STEP_RANGE, player: id, kind: kind === STEP.Land ? 'land' : kind === STEP.Jump ? 'jump' : 'step' });
  }
  let di = 0, dh = dets.length;
  while (di < dh) { const m = (di + dh) >> 1; if (dets[m]!.t <= from) di = m + 1; else dh = m; }
  for (; di < dets.length; di++) {
    const d = dets[di]!;
    if (d.t > to) break;
    const id = d.kind === 'he' ? 'he' : d.kind === 'flash' ? 'flash' : d.kind === 'smoke' ? 'smoke' : d.kind === 'molotov' ? 'molotov' : '';
    if (id) out.push({ id, t: d.t, pos: d.pos, gain: d.kind === 'smoke' ? 0.5 : 1, player: d.thrower, kind: 'nade', label: d.kind });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}
