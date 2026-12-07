// Radar on a canvas: map background (radar image or the movement map), players, grenades, bomb, kills, paths.
// Top view (main): world X → right, world Y → up; wheel — zoom, drag — pan, double click — fit.
// 3D view: the level is drawn by WebGL under this canvas (gl3d.ts), markers are projected onto it;
// drag — rotate, Shift/right drag — pan, wheel — closer/farther.

import { PF, frameAt, type GrenadeKind, type Replay } from '@gdrjs/core';
import type { OverviewParams } from './overview';
import { Gl3d, lookAt, mul, perspective, type Actor, type GlOverview } from './gl3d';
import type { LevelMesh } from './level';
import { Move, type PathResult } from './nav';
import { weaponLabel } from './format';
import { blindAt, bombAt, effectsAt, playBounds, playerAt, smokeRadius, spectateId, type PlayerNow } from './state';
import { t as tr } from './i18n';
import { palette } from './theme';
import type { Know } from './knowledge';
import { Raycaster } from './raycast';
import { atPlayer, cueRange, spatial, type Listener, type SoundCue } from './sound';
import { canvasFont, motionReduced } from './a11y';
import { arenaAt, teleCenter, weaponColor, TELEPORT_LIFE, TRACER_LIFE, BEAM_LIFE, type Teleporter } from './arena';

export interface RadarOptions {
  names: boolean;
  cones: boolean;
  trails: boolean;
  killLines: boolean;
  grenades: boolean;
  dead: boolean;
  walkmap: boolean;
  hp: boolean;
  /** grenade flight paths */
  paths: boolean;
  /** weapons lying on the ground */
  items: boolean;
  /** seconds left on smokes and fires */
  timers: boolean;
  /** map picture: brightness and contrast in %, saturation in % (0 = grey) */
  mapBright: number;
  mapContrast: number;
  mapSat: number;
  /** size of players, grenades and items (1 = default) */
  markers: number;
  /** 3D: hide what is above the followed player */
  cutaway: boolean;
  /** 3D: walls see-through */
  xray: boolean;
  /** 3D: players as capsules of their hitbox size (stand / crouch / jump) */
  capsules: boolean;
  /** sounds on the map: waves from the source to where they can be heard */
  soundViz: boolean;
  /** first person: after the followed player dies, look through the killer's eyes */
  deathCam: boolean;
  /** teleporters and jump pads of the map (Quake games), and players going through them */
  teleporters: boolean;
  /** shot tracers and flying projectiles (Quake games) */
  tracers: boolean;
}

export const DEFAULT_OPTIONS: RadarOptions = {
  names: true, cones: true, trails: false, killLines: true, grenades: true, dead: true, walkmap: true, hp: true,
  paths: true, items: true, timers: true, mapBright: 100, mapContrast: 100, mapSat: 100, markers: 1, cutaway: true,
  xray: false, capsules: true, soundViz: true, deathCam: true, teleporters: true, tracers: true,
};

/** vertical field of view of the 3D camera */
const FOV = (50 * Math.PI) / 180;
/** first person: the games' "fov 90" is horizontal at 4:3, so the vertical angle is the same everywhere */
const FP_VFOV = 2 * Math.atan(Math.tan(Math.PI / 4) * 0.75);

/** one-letter marks of grenade kinds (shapes and colors differ too) */
export const GRENADE_MARK: Record<GrenadeKind, string> = { he: 'H', flash: 'F', smoke: 'S', molotov: 'M', decoy: 'D' };

interface Overview { img: CanvasImageSource; w: number; h: number; params: OverviewParams; opacity: number }
/** a radar image of the map pack with its height range (lower levels of Nuke, Train, Vertigo) */
export interface Layer { img: ImageBitmap; params: OverviewParams; w: number; h: number; zMin: number; zMax: number }
/** a point of the route (Ctrl+click): a player, a weapon on the ground or the bomb */
export type PathTarget = { k: 'p'; id: number } | { k: 'item'; name: string; pos: [number, number, number]; t0: number } | { k: 'bomb' };
export const sameTarget = (a: PathTarget, b: PathTarget): boolean =>
  a.k === b.k && (a.k === 'bomb' || (a.k === 'p' && b.k === 'p' && a.id === b.id) || (a.k === 'item' && b.k === 'item' && a.t0 === b.t0 && a.name === b.name));

/** hitbox sizes: standing height, crouched height, radius */
export interface Hull { stand: number; duck: number; r: number; /** feet below the origin when crouched (GoldSrc: the hull center) */ duckZ: number }

/** orbit camera of the 3D view */
interface Cam { tx: number; ty: number; tz: number; yaw: number; pitch: number; dist: number }

export class Radar {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private rep: Replay | null = null;
  private walk: HTMLCanvasElement | null = null;
  private walkRect = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  private fitRect = { minX: -2048, minY: -2048, maxX: 2048, maxY: 2048 };
  private overview: Overview | null = null;
  private colors = palette();
  /** world point at the canvas center and pixels per world unit */
  cx = 0; cy = 0; zoom = 0.1;
  opts: RadarOptions = { ...DEFAULT_OPTIONS };
  follow: number | null = null;
  highlight: number | null = null;
  private dpr = 1;
  private drag: { x: number; y: number; cx: number; cy: number; pan: boolean; cam: Cam; x0: number; y0: number } | null = null;
  /** called after a user pan/zoom (to redraw when paused) */
  onChange: () => void = () => {};
  /** a player was clicked on the radar */
  onPick: (id: number | null) => void = () => {};
  private lastPlayers: PlayerNow[] = [];
  /** whose eyes the first person shows now: the followed player, or after their death their killer */
  eyeId: number | null = null;
  /** '2d' — top view, '3d' — rotated */
  mode: '2d' | '3d' = '2d';
  private cam: Cam = { tx: 0, ty: 0, tz: 0, yaw: -90, pitch: 55, dist: 3000 };
  private vp: Float32Array | null = null;
  private gl: Gl3d | null = null;
  private level: LevelMesh | null = null;
  private layers: Layer[] = [];
  /** height of the radar layer shown in the top view (the followed player's) */
  private focusZ = 0;
  /** player origins above the floor: GoldSrc origins are the hull center */
  zOffset = 0;
  /** path between two players (main.ts finds it) */
  path: PathResult | null = null;
  /** route points chosen with Ctrl+click */
  targets: PathTarget[] = [];
  /** players among the route points */
  get pathIds(): number[] { return this.targets.flatMap((x) => (x.k === 'p' ? [x.id] : [])); }
  /** Ctrl+click on a player, an item or the bomb */
  onPickPath: (t: PathTarget | null) => void = () => {};
  /** player hitbox of the game */
  hull: Hull = { stand: 72, duck: 54, r: 16, duckZ: 0 };
  /** free-for-all games (Quake): players without a team are drawn too, in a neutral colour */
  freeForAll = false;
  /** teleporters and jump pads of the map (from the map pack) */
  teleporters: Teleporter[] = [];
  private shown(team: number): boolean { return team === 2 || team === 3 || (this.freeForAll && team === 0); }
  /** a piece of information shown in the view cone of a player (Tab → information → ⏵) */
  infoFocus: { id: number; k: Know; fov: number; sight: number } | null = null;
  get levelMesh(): LevelMesh | null { return this.level; }
  /** why the 3D view could not start (shown to the user) */
  glError = '';
  /** 3D free camera: flies anywhere (WASD, Q/E, mouse) without following anyone */
  free = false;
  /** the free camera: position and view angles (degrees; pitch positive = down) */
  fcam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 20 };
  /** the free camera is drawn in this frame */
  private freeNow = false;

  /** start the free camera where the 3D view (orbit or eyes) looks from now */
  enterFree(): void {
    const c = this.cam, yr = (c.yaw * Math.PI) / 180, pr = (c.pitch * Math.PI) / 180;
    if (this.fp && this.rep && this.follow !== null) {
      const p = this.lastPlayers.find((x) => x.id === (this.eyeId ?? this.follow));
      if (p) { this.fcam = { x: p.x, y: p.y, z: this.feet(p) + this.eyeHeight(p), yaw: p.yaw, pitch: Math.max(-80, Math.min(80, p.pitch)) }; return; }
    }
    // from the orbit eye towards its target
    const ex = c.tx + Math.cos(pr) * Math.cos(yr) * c.dist, ey = c.ty + Math.cos(pr) * Math.sin(yr) * c.dist, ez = c.tz + Math.sin(pr) * c.dist;
    const dx = c.tx - ex, dy = c.ty - ey, dz = c.tz - ez;
    this.fcam = { x: ex, y: ey, z: ez, yaw: (Math.atan2(dy, dx) * 180) / Math.PI, pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI };
  }

  /** fly: forward / right / up in units, turn in degrees (pitch positive = down) */
  freeMove(f: number, r: number, u: number, dyaw = 0, dpitch = 0): void {
    const c = this.fcam;
    c.yaw += dyaw;
    c.pitch = Math.max(-89, Math.min(89, c.pitch + dpitch));
    const a = (c.yaw * Math.PI) / 180, b = (c.pitch * Math.PI) / 180;
    // forward follows the view (also up and down), right stays level
    c.x += Math.cos(b) * Math.cos(a) * f + Math.sin(a) * r;
    c.y += Math.cos(b) * Math.sin(a) * f - Math.cos(a) * r;
    c.z += -Math.sin(b) * f + u;
  }

  /** a small top view in the top right corner (split-screen window setting) */
  mini = false;
  /** this window's own X-ray setting (split screen); null: the View menu option */
  xray: boolean | null = null;
  /** 3D from the eyes of the followed player (an approximation: interpolated angles, no recoil or zoom) */
  fp = false;
  /** the first-person view is active in this frame */
  private fpNow: PlayerNow | null = null;
  /** sounds of a time span (main.ts: the same list that is played) */
  soundCues: (from: number, to: number) => SoundCue[] = () => [];
  /** the player who hears (followed), null: nobody */
  listener: () => Listener | null = () => null;
  private lastItems: { name: string; pos: [number, number, number]; t0: number }[] = [];
  private lastBomb: [number, number, number] | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode === '3d' && this.free) { this.freeMove(-e.deltaY * (e.shiftKey ? 4 : 1), 0, 0); this.onChange(); return; }
      if (this.mode === '3d' && this.fp && this.follow !== null) return;
      if (this.mode === '3d') { this.cam.dist = Math.min(30000, Math.max(150, this.cam.dist * Math.exp(e.deltaY * 0.0015))); this.onChange(); return; }
      const r = canvas.getBoundingClientRect();
      const [wx, wy] = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      const k = Math.exp(-e.deltaY * 0.0015);
      this.zoom = Math.min(20, Math.max(0.005, this.zoom * k));
      const [sx, sy] = this.toScreen(wx, wy);
      this.cx += (sx - (e.clientX - r.left)) / this.zoom;
      this.cy -= (sy - (e.clientY - r.top)) / this.zoom;
      this.onChange();
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => { if (this.mode === '3d') e.preventDefault(); });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && !(this.mode === '3d' && e.button === 2)) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy, pan: e.button === 2 || e.shiftKey, cam: { ...this.cam }, x0: e.clientX, y0: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      // free camera: dragging turns the view
      if (this.mode === '3d' && this.free) {
        d.x = e.clientX; d.y = e.clientY;
        this.freeMove(0, 0, 0, -dx * 0.25, dy * 0.25);
        this.onChange();
        return;
      }
      // the first-person view looks where the player looked: dragging does nothing
      if (this.mode === '3d' && this.fp && this.follow !== null) return;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.follow = null;
      if (this.mode === '3d') {
        if (d.pan) {
          // move the target in the ground plane, as far as the mouse went at the target's distance
          const k = (d.cam.dist * 2 * Math.tan(FOV / 2)) / Math.max(1, this.size().h);
          const a = (d.cam.yaw * Math.PI) / 180;
          // right = (−sin yaw, cos yaw), forward = (−cos yaw, −sin yaw): the ground follows the mouse
          this.cam.tx = d.cam.tx + (Math.sin(a) * dx - Math.cos(a) * dy) * k;
          this.cam.ty = d.cam.ty + (-Math.cos(a) * dx - Math.sin(a) * dy) * k;
        } else {
          this.cam.yaw = d.cam.yaw - dx * 0.3;
          this.cam.pitch = Math.min(89.5, Math.max(5, d.cam.pitch + dy * 0.3));
        }
        this.onChange();
        return;
      }
      this.cx = d.cx - dx / this.zoom;
      this.cy = d.cy + dy / this.zoom;
      this.onChange();
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) <= 3 && e.button === 0) {
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const id = this.pick(sx, sy);
        if (e.ctrlKey || e.metaKey) this.onPickPath(id !== null ? { k: 'p', id } : this.pickThing(sx, sy)); else this.onPick(id);
      }
    });
    canvas.addEventListener('dblclick', () => { this.fit(); this.onChange(); });
    window.addEventListener('keydown', (e) => { if (this.drag && e.key === 'Shift') this.drag.pan = true; });
  }

  refreshColors(): void {
    this.colors = palette();
    if (this.rep) this.buildWalkmap(this.rep);
  }

  /** the demo has flash blindness events (else the Flashed flag is used) */
  private hasBlind = false;
  setReplay(rep: Replay | null): void {
    this.hasBlind = !!rep && rep.events.some((e) => e.type === 'blind');
    this.rep = rep;
    this.follow = null;
    this.highlight = null;
    if (!rep) { this.walk = null; return; }
    this.fitRect = playBounds(rep);
    this.buildWalkmap(rep);
    this.fit();
  }

  setOverview(img: CanvasImageSource | null, w = 0, h = 0, params?: OverviewParams, opacity = 1): void {
    this.overview = img && params ? { img, w, h, params, opacity } : null;
    this.uploadLayers();
    if (this.overview) {
      // include the image area when fitting if the movement map is tiny
      const p = this.overview.params;
      const ix0 = p.posX, ix1 = p.posX + w * p.scale, iy1 = p.posY, iy0 = p.posY - h * p.scale;
      const f = this.fitRect;
      if (!this.rep) this.fitRect = { minX: ix0, maxX: ix1, minY: iy0, maxY: iy1 };
      else if ((f.maxX - f.minX) < (ix1 - ix0) * 0.2) this.fitRect = { minX: ix0, maxX: ix1, minY: iy0, maxY: iy1 };
    }
  }

  setOverviewOpacity(o: number): void { if (this.overview) this.overview.opacity = o; }

  /** overview parameters that place an image of size w×h over the movement map */
  fitImageParams(w: number, h: number): OverviewParams {
    const f = this.fitRect;
    const scale = Math.max((f.maxX - f.minX) / w, (f.maxY - f.minY) / h);
    const cx = (f.minX + f.maxX) / 2, cy = (f.minY + f.maxY) / 2;
    return { posX: cx - (w * scale) / 2, posY: cy + (h * scale) / 2, scale };
  }

  fit(): void {
    const f = this.fitRect;
    const { w, h } = this.size();
    if (w < 20 || h < 20) { this.sized = false; return; }
    this.cx = (f.minX + f.maxX) / 2;
    this.cy = (f.minY + f.maxY) / 2;
    this.zoom = Math.min(w / Math.max(1, f.maxX - f.minX), h / Math.max(1, f.maxY - f.minY)) * 0.96;
    this.cam3dFromTop();
  }

  /** the 3D camera looking at what the top view shows */
  private cam3dFromTop(): void {
    const { h } = this.size();
    const span = h / Math.max(1e-4, this.zoom);
    const zmid = this.level ? (this.level.min[2] + this.level.max[2]) / 2 : this.focusZ;
    this.cam = { tx: this.cx, ty: this.cy, tz: zmid, yaw: -90, pitch: 55, dist: span / (2 * Math.tan(FOV / 2)) * 1.1 };
  }

  /** switch between the top view and the 3D view (WebGL canvas under this one) */
  setMode(m: '2d' | '3d', glCanvas?: HTMLCanvasElement): boolean {
    if (m === '3d' && !this.gl && glCanvas) {
      // a canvas whose context was lost keeps returning that dead context: start on a fresh canvas element
      const fresh = (c: HTMLCanvasElement) => { const n = c.cloneNode(false) as HTMLCanvasElement; c.replaceWith(n); return n; };
      try {
        try { this.gl = new Gl3d(glCanvas); } catch { glCanvas = fresh(glCanvas); this.gl = new Gl3d(glCanvas); }
        this.gl.onState = () => this.onChange();
        this.gl.setMesh(this.level);
        this.uploadLayers();
        this.glError = '';
      } catch (e) {
        this.glError = e instanceof Error ? e.message : String(e);
        console.error('3D view:', e);
        this.gl = null;
        return false;
      }
    }
    if (m === '3d' && !this.gl) return false;
    if (m === '3d' && this.mode === '2d') this.cam3dFromTop();
    this.mode = m;
    if (this.gl) this.gl.canvas.hidden = m !== '3d';
    return true;
  }

  /** level geometry of the 3D view */
  setLevel(m: LevelMesh | null): void {
    this.level = m;
    this.gl?.setMesh(m);
    if (m && this.mode === '2d') this.cam3dFromTop();
  }

  /** radar images of the map pack (used when the user has not set an image of their own) */
  setLayers(l: Layer[]): void {
    this.layers = l;
    this.uploadLayers();
  }

  private uploadLayers(): void {
    if (!this.gl) return;
    const src: GlOverview[] = [];
    if (this.overview && this.overview.img instanceof ImageBitmap) {
      const o = this.overview;
      src.push({ img: o.img as ImageBitmap, posX: o.params.posX, posY: o.params.posY, scale: o.params.scale, w: o.w, h: o.h, zMin: -1e9, zMax: 1e9 });
    } else {
      // main layer first, the lower one second
      const ls = [...this.layers].sort((a, b) => b.zMax - a.zMax);
      for (const l of ls) src.push({ img: l.img, posX: l.params.posX, posY: l.params.posY, scale: l.params.scale, w: l.w, h: l.h, zMin: l.zMin, zMax: l.zMax });
    }
    this.gl.setOverviews(src);
  }

  /** pixels per world unit at a point (top view: the zoom) */
  ppu(x: number, y: number, z: number): number {
    if (this.mode !== '3d' || !this.vp) return this.zoom;
    const a = this.project(x, y, z), b = this.project(x + 50, y, z), c = this.project(x, y + 50, z);
    return Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) / 50;
  }

  private project(x: number, y: number, z: number): [number, number, number] {
    const m = this.vp!, { w, h } = this.size();
    const X = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, Y = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, W = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    // behind the camera: not drawn (canvas ignores NaN coordinates); the orbit camera keeps the old finite fallback
    if ((this.fpNow || this.freeNow) && W <= 2) return [NaN, NaN, W];
    const iw = W > 1 ? 1 / W : 1;
    return [(X * iw * 0.5 + 0.5) * w, (0.5 - Y * iw * 0.5) * h, W];
  }

  /** a circle lying on the ground (an ellipse in 3D) */
  private wcircle(g: CanvasRenderingContext2D, x: number, y: number, z: number, r: number): void {
    if (this.mode !== '3d') { const [sx, sy] = this.toScreen(x, y); circle(g, sx, sy, Math.max(r * this.zoom, 2)); return; }
    g.beginPath();
    for (let k = 0; k <= 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const [sx, sy] = this.toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r, z);
      if (k) g.lineTo(sx, sy); else g.moveTo(sx, sy);
    }
    g.closePath();
  }

  /** canvas size measured once per frame (reading clientWidth can force a layout) */
  private frameSize: { w: number; h: number } | null = null;
  private size(): { w: number; h: number } {
    if (this.frameSize) return this.frameSize;
    return { w: this.canvas.clientWidth || this.canvas.width, h: this.canvas.clientHeight || this.canvas.height };
  }

  toScreen(x: number, y: number, z = this.focusZ): [number, number] {
    if (this.mode === '3d' && this.vp) { const p = this.project(x, y, z); return [p[0], p[1]]; }
    const { w, h } = this.size();
    return [w / 2 + (x - this.cx) * this.zoom, h / 2 - (y - this.cy) * this.zoom];
  }

  toWorld(sx: number, sy: number): [number, number] {
    const { w, h } = this.size();
    return [this.cx + (sx - w / 2) / this.zoom, this.cy - (sy - h / 2) / this.zoom];
  }

  /** the bomb or a weapon on the ground under the mouse */
  private pickThing(sx: number, sy: number): PathTarget | null {
    if (this.lastBomb) {
      const [x, y] = this.toScreen(...this.lastBomb);
      if ((x - sx) ** 2 + (y - sy) ** 2 < 16 * 16) return { k: 'bomb' };
    }
    let best: PathTarget | null = null, bd = 14 * 14;
    for (const it of this.lastItems) {
      const [x, y] = this.toScreen(...it.pos);
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bd) { bd = d; best = { k: 'item', name: it.name, pos: it.pos, t0: it.t0 }; }
    }
    return best;
  }

  /** feet of a player (origins of GoldSrc are hull centers) */
  feet(p: PlayerNow): number {
    return p.z + (p.flags & PF.Ducking ? this.hull.duckZ : this.zOffset);
  }

  private ray: Raycaster | null = null;
  private rayFor: LevelMesh | null = null;
  /** first person: a line from the eyes to the head or chest of the other player is free of walls */
  private fpSees(o: PlayerNow): boolean {
    const f = this.feet(o), hgt = this.height(o);
    return this.fpSeesPoint([o.x, o.y, f + hgt - 8]) || this.fpSeesPoint([o.x, o.y, f + hgt * 0.55]);
  }
  private fpSeesPoint(p: number[]): boolean {
    const me = this.fpNow!;
    if (this.level !== this.rayFor) { this.rayFor = this.level; this.ray = this.level && this.level.kind !== 'moves' ? new Raycaster(this.level) : null; }
    if (!this.ray) return true;
    return !this.ray.blocked([me.x, me.y, this.feet(me) + this.eyeHeight(me)], p);
  }

  /** eyes above the feet: 64 standing; crouched 46 (Source) or 30 (GoldSrc) */
  eyeHeight(p: PlayerNow): number { return p.flags & PF.Ducking ? (this.hull.duck === 36 ? 30 : 46) : 64; }

  /** height of the player's hitbox now */
  height(p: PlayerNow): number { return p.flags & PF.Ducking ? this.hull.duck : this.hull.stand; }

  /** where the player marker is drawn: the feet, or over the head when 3D capsules are on */
  private anchor(p: PlayerNow): number {
    return this.mode === '3d' && this.vp && this.opts.capsules ? this.feet(p) + this.height(p) + 6 : this.feet(p);
  }

  private pick(sx: number, sy: number): number | null {
    let best: number | null = null, bd = 14 * 14;
    for (const p of this.lastPlayers) {
      const [x, y] = this.toScreen(p.x, p.y, this.anchor(p));
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bd) { bd = d; best = p.id; }
    }
    return best;
  }

  /** density of alive positions colored by height: a rough map of the level without game files */
  private buildWalkmap(rep: Replay): void {
    const f = this.fitRect;
    const W = 768, H = Math.max(64, Math.round((W * (f.maxY - f.minY)) / Math.max(1, f.maxX - f.minX)));
    const count = new Float32Array(W * H), zsum = new Float32Array(W * H);
    let zmin = Infinity, zmax = -Infinity;
    const sx = W / (f.maxX - f.minX), sy = H / (f.maxY - f.minY);
    for (const tr of rep.tracks) {
      for (let i = 0; i < rep.frames.count; i++) {
        if ((tr.flags[i]! & (PF.Present | PF.Alive)) !== (PF.Present | PF.Alive)) continue;
        const gx = Math.floor((tr.x[i]! - f.minX) * sx), gy = Math.floor((f.maxY - tr.y[i]!) * sy);
        if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
        const z = tr.z[i]!;
        // stamp a 3×3 brush: players are ~32 units wide and samples are sparse
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = gx + dx, y = gy + dy;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const k = y * W + x, wgt = dx === 0 && dy === 0 ? 1 : 0.5;
          count[k]! += wgt; zsum[k]! += z * wgt;
        }
        if (z < zmin) zmin = z; if (z > zmax) zmax = z;
      }
    }
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const lo = hex(this.colors.walk), hi = hex(this.colors.walkHi);
    const zr = Math.max(1, zmax - zmin);
    for (let k = 0; k < W * H; k++) {
      const n = count[k]!;
      if (n <= 0) continue;
      const z = (zsum[k]! / n - zmin) / zr;
      const a = Math.min(1, 0.35 + Math.log2(1 + n) * 0.18);
      img.data[k * 4] = lo[0] + (hi[0] - lo[0]) * z;
      img.data[k * 4 + 1] = lo[1] + (hi[1] - lo[1]) * z;
      img.data[k * 4 + 2] = lo[2] + (hi[2] - lo[2]) * z;
      img.data[k * 4 + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    this.walk = c;
    this.walkRect = { ...f };
  }

  /** the canvas had a usable size when the map was last fitted (a new split-screen window starts at 0×0) */
  private sized = false;
  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!this.sized && w > 20 && h > 20) {
      this.sized = true;
      if (this.rep) { this.frameSize = { w, h }; this.fit(); this.frameSize = null; }
    }
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.dpr = dpr;
  }

  draw(t: number): void {
    this.frameSize = null;
    this.resize();
    this.frameSize = this.size();
    try { this.drawFrame(t); } finally { this.frameSize = null; }
  }

  private drawFrame(t: number): void {
    const g = this.ctx, C = this.colors;
    const { w, h } = this.size();
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const is3d = this.mode === '3d' && !!this.gl;
    const glLost = is3d && this.gl!.lost;
    if (is3d) g.clearRect(0, 0, w, h);
    else { g.fillStyle = C.bg; g.fillRect(0, 0, w, h); }
    const rep = this.rep;
    if (!rep) return;
    const i0 = frameAt(rep.frames, t);
    const players: PlayerNow[] = [];
    for (const p of rep.players) { const s = playerAt(rep, p.id, t, i0); if (s) players.push(s); }
    this.lastPlayers = players;
    const zo = this.zOffset;
    // first person after death: the killer's eyes (the followed player stays chosen; seeking back returns to them)
    this.eyeId = this.follow !== null && is3d && this.fp && !this.free && this.opts.deathCam !== false ? spectateId(rep, this.follow, t) : this.follow;
    const followed = this.eyeId !== null ? players.find((x) => x.id === this.eyeId) : undefined;
    if (followed) {
      // glide after the player; far away (a seek, a new window, a respawn) jump there at once
      const k = Math.hypot(followed.x - this.cx, followed.y - this.cy) > 600 ? 1 : 0.2;
      const kc = Math.hypot(followed.x - this.cam.tx, followed.y - this.cam.ty) > 600 ? 1 : 0.2;
      this.cx += (followed.x - this.cx) * k; this.cy += (followed.y - this.cy) * k;
      this.cam.tx += (followed.x - this.cam.tx) * kc; this.cam.ty += (followed.y - this.cam.ty) * kc; this.cam.tz += (followed.z + zo - this.cam.tz) * kc;
    }
    // the radar layer of the followed (or highlighted) player
    const focus = followed ?? (this.highlight !== null ? players.find((x) => x.id === this.highlight) : undefined);
    this.focusZ = focus ? focus.z + zo : (this.layers.length ? Math.max(...this.layers.map((l) => Math.min(l.zMax, 1e4))) - 1 : 0);
    this.fpNow = is3d && this.fp && followed && !this.free ? followed : null;
    this.freeNow = is3d && this.free;
    if (is3d) {
      const c = this.cam, yr = (c.yaw * Math.PI) / 180, pr = (c.pitch * Math.PI) / 180;
      let eye = [c.tx + Math.cos(pr) * Math.cos(yr) * c.dist, c.ty + Math.cos(pr) * Math.sin(yr) * c.dist, c.tz + Math.sin(pr) * c.dist];
      if (this.fpNow) {
        // the player's eyes: position, view direction (pitch positive = down)
        const p = this.fpNow, a = (p.yaw * Math.PI) / 180, b = (Math.max(-89, Math.min(89, p.pitch)) * Math.PI) / 180;
        eye = [p.x, p.y, this.feet(p) + this.eyeHeight(p)];
        const at = [eye[0]! + Math.cos(b) * Math.cos(a), eye[1]! + Math.cos(b) * Math.sin(a), eye[2]! - Math.sin(b)];
        this.vp = mul(perspective(FP_VFOV, w / Math.max(1, h), 3, 16000), lookAt(eye, at, [0, 0, 1]));
      } else if (this.freeNow) {
        const f = this.fcam, a = (f.yaw * Math.PI) / 180, b = (f.pitch * Math.PI) / 180;
        eye = [f.x, f.y, f.z];
        const at = [f.x + Math.cos(b) * Math.cos(a), f.y + Math.cos(b) * Math.sin(a), f.z - Math.sin(b)];
        this.vp = mul(perspective(FP_VFOV, w / Math.max(1, h), 3, 30000), lookAt(eye, at, [0, 0, 1]));
      } else {
        const proj = perspective(FOV, w / Math.max(1, h), Math.max(4, c.dist / 200), c.dist * 20 + 20000);
        this.vp = mul(proj, lookAt(eye, [c.tx, c.ty, c.tz], [0, 0, 1]));
      }
      const bg = hex(C.bg).map((v) => v / 255);
      const tc = hex(C.t).map((v) => v / 255), cc = hex(C.ct).map((v) => v / 255);
      const actors: Actor[] = this.opts.capsules ? players
        .filter((p) => p.flags & PF.Alive && this.shown(p.team) && p.id !== this.fpNow?.id)
        .map((p) => ({ x: p.x, y: p.y, z: this.feet(p), h: this.height(p), r: this.hull.r, col: p.team === 2 ? tc : p.team === 3 ? cc : hex(C.ffa).map((v) => v / 255), sel: p.id === this.follow || p.id === this.highlight })) : [];
      const fol = followed && followed.flags & PF.Alive ? followed : undefined;
      this.gl!.draw(this.vp, w, h, this.glPixelRatio(w, h), {
        lo: hex(C.walk).map((v) => v / 255), hi: hex(C.walkHi).map((v) => v / 255), bg,
        bright: (this.opts.mapBright ?? 100) / 100, contrast: (this.opts.mapContrast ?? 100) / 100, sat: (this.opts.mapSat ?? 100) / 100,
        overview: this.opts.walkmap || !!this.overview || this.layers.length > 0,
        // roofs over the followed (or highlighted) player are cut away
        clip: focus && this.opts.cutaway !== false && !this.fpNow && !this.freeNow ? focus.z + zo + 150 : 1e9,
        cull: this.level?.kind === 'mesh',
        xray: (this.xray ?? this.opts.xray) ? 0.22 : 0,
        eye,
        // walls between the camera and the followed player are cut out
        cut: fol && !this.fpNow && !this.freeNow ? [fol.x, fol.y, this.feet(fol) + this.height(fol) * 0.6] : null,
        actors,
        ghosts: !this.fpNow,
      });
      if (!this.level) {
        g.fillStyle = C.muted; g.font = canvasFont(400, 12); g.textAlign = 'left';
        g.fillText('—', 12, h - 12);
      }
    } else {
      this.vp = null;
      this.background(g);
    }
    const fx = effectsAt(rep, t);
    const S = Math.max(0.5, Math.min(3, this.opts.markers || 1));
    const kc = (k: GrenadeKind) => (k === 'he' ? C.he : k === 'flash' ? C.flash : k === 'smoke' ? C.smoke : k === 'molotov' ? C.fire : C.decoy);
    // players and things on another radar layer than the shown one are dimmed in the top view
    const layerOf = (z: number) => this.layers.findIndex((l) => z >= l.zMin && z < l.zMax);
    const shownLayer = !is3d && this.layers.length > 1 && !this.overview ? layerOf(this.focusZ) : -1;
    const dim = (z: number) => shownLayer >= 0 && layerOf(z) !== shownLayer;

    if (this.opts.grenades) {
      const R = smokeRadius(rep);
      for (const s of fx.smokes) {
        const rw = R * Math.min(1, 0.35 + s.age * 1.3); // the cloud grows for half a second
        const fade = (s.left < 2 ? Math.max(0, s.left / 2) : 1) * (dim(s.pos[2]) ? 0.35 : 1);
        g.globalAlpha = 0.55 * fade;
        g.fillStyle = C.smoke;
        this.wcircle(g, s.pos[0], s.pos[1], s.pos[2], rw);
        g.fill();
        // the edge of the covered area
        g.globalAlpha = 0.95 * fade;
        g.strokeStyle = C.smokeEdge;
        g.lineWidth = 1.5;
        g.setLineDash([6, 4]);
        g.stroke();
        g.setLineDash([]);
        const [x, y] = this.toScreen(s.pos[0], s.pos[1], s.pos[2]);
        const rpx = rw * this.ppu(s.pos[0], s.pos[1], s.pos[2]);
        if (this.opts.timers) this.timer(g, x, y, Math.max(7, Math.min(rpx * 0.45, 16)) * S, s.left, s.dur, C.smokeEdge, fade);
      }
      for (const s of fx.fires) {
        const fade = (s.left < 1 ? Math.max(0, s.left) : 1) * (dim(s.pos[2]) ? 0.35 : 1);
        g.globalAlpha = 0.42 * fade;
        g.fillStyle = C.fire;
        this.wcircle(g, s.pos[0], s.pos[1], s.pos[2], 120);
        g.fill();
        g.globalAlpha = 0.9 * fade;
        g.strokeStyle = C.fire;
        g.lineWidth = 1.5;
        g.stroke();
        const [x, y] = this.toScreen(s.pos[0], s.pos[1], s.pos[2]);
        if (this.opts.timers) this.timer(g, x, y, 8 * S, s.left, 7, C.fire, fade);
      }
      g.globalAlpha = 1;
    }

    if (this.opts.teleporters !== false && this.teleporters.length) this.drawTeleporters(g, t, S, dim);

    this.lastItems = this.opts.items ? fx.items : [];
    this.lastBomb = fx.bomb ? fx.bomb.pos : null;
    if (this.opts.items) {
      g.font = canvasFont(600, Math.round(9 * S));
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const it of fx.items) {
        if (this.fpNow && !this.fpSeesPoint([it.pos[0], it.pos[1], it.pos[2] + 6])) continue;
        const [x, y] = this.toScreen(it.pos[0], it.pos[1], it.pos[2]);
        const showText = this.ppu(it.pos[0], it.pos[1], it.pos[2]) * S > 0.12;
        const label = weaponLabel(it.name);
        const a = dim(it.pos[2]) ? 0.35 : 0.92;
        if (showText) {
          const tw = g.measureText(label).width + 6 * S, hh = 12 * S;
          g.globalAlpha = a;
          g.fillStyle = C.item;
          roundRect(g, x - tw / 2, y - hh / 2, tw, hh, 3 * S);
          g.fill();
          g.lineWidth = 1;
          g.strokeStyle = C.outline;
          g.stroke();
          g.fillStyle = C.itemText;
          g.fillText(label, x, y + 0.5);
        } else {
          g.globalAlpha = a;
          g.fillStyle = C.item;
          g.fillRect(x - 2.5 * S, y - 2.5 * S, 5 * S, 5 * S);
          g.strokeStyle = C.outline;
          g.lineWidth = 1;
          g.strokeRect(x - 2.5 * S, y - 2.5 * S, 5 * S, 5 * S);
        }
      }
      g.globalAlpha = 1;
      g.textBaseline = 'alphabetic';
    }

    if (this.opts.trails) {
      g.lineWidth = 1.5;
      const from = Math.max(0, i0 - Math.round(3 / Math.max(1e-3, (rep.frames.time[1]! - rep.frames.time[0]!) || 0.125)));
      for (const p of players) {
        const tr = rep.tracks[p.id]!;
        g.strokeStyle = p.team === 2 ? C.t : p.team === 3 ? C.ct : C.spec;
        g.globalAlpha = 0.5;
        g.beginPath();
        let started = false;
        for (let i = from; i <= i0; i++) {
          if ((tr.flags[i]! & (PF.Present | PF.Alive)) !== (PF.Present | PF.Alive)) { started = false; continue; }
          const [x, y] = this.toScreen(tr.x[i]!, tr.y[i]!, tr.z[i]! + zo);
          if (started) g.lineTo(x, y); else { g.moveTo(x, y); started = true; }
        }
        const [x, y] = this.toScreen(p.x, p.y, p.z + zo);
        if (started && p.flags & PF.Alive) g.lineTo(x, y);
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    if (this.opts.dead) {
      g.lineWidth = 2;
      for (const d of fx.deaths) {
        const team = rep.tracks[d.victim]?.team[Math.max(0, i0)] ?? 0;
        const [x, y] = this.toScreen(d.pos[0], d.pos[1], d.pos[2] + zo);
        g.strokeStyle = team === 2 ? C.t : team === 3 ? C.ct : C.dead;
        g.globalAlpha = dim(d.pos[2] + zo) ? 0.3 : 0.7;
        const s = 5 * S;
        g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke();
      }
      g.globalAlpha = 1;
    }

    if (fx.bomb) {
      const [x, y] = this.toScreen(fx.bomb.pos[0], fx.bomb.pos[1], fx.bomb.pos[2]);
      const blink = fx.bomb.state === 'planted' ? 0.6 + 0.4 * Math.abs(Math.sin(t * 4)) : 1;
      g.globalAlpha = blink;
      g.fillStyle = C.bomb;
      g.fillRect(x - 6 * S, y - 4 * S, 12 * S, 8 * S);
      g.strokeStyle = C.outline;
      g.lineWidth = 1;
      g.strokeRect(x - 6 * S, y - 4 * S, 12 * S, 8 * S);
      g.globalAlpha = 1;
    }

    if (this.opts.killLines) {
      for (const k of fx.kills) {
        if (!k.pos || !k.killerPos || k.age > 2.5) continue;
        const [x0, y0] = this.toScreen(k.killerPos[0], k.killerPos[1], k.killerPos[2] + zo);
        const [x1, y1] = this.toScreen(k.pos[0], k.pos[1], k.pos[2] + zo);
        g.globalAlpha = 1 - k.age / 2.5;
        g.strokeStyle = C.sel;
        g.lineWidth = 1.5;
        g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        g.setLineDash([]);
      }
      g.globalAlpha = 1;
    }

    if (this.opts.grenades) {
      for (const s of fx.flashes) {
        const [x, y] = this.toScreen(s.pos[0], s.pos[1], s.pos[2]);
        g.globalAlpha = 1 - s.age / 0.6;
        g.fillStyle = C.flash;
        circle(g, x, y, (4 + s.age * 60) * S);
        g.fill();
        g.strokeStyle = C.outline;
        g.lineWidth = 1;
        g.stroke();
      }
      for (const s of fx.hes) {
        g.globalAlpha = 1 - s.age / 0.8;
        g.strokeStyle = C.he;
        g.lineWidth = 3;
        this.wcircle(g, s.pos[0], s.pos[1], s.pos[2], 350 * Math.min(1, 0.3 + s.age * 2));
        g.stroke();
      }
      for (const s of fx.decoys) {
        const [x, y] = this.toScreen(s.pos[0], s.pos[1], s.pos[2]);
        g.globalAlpha = 0.5 + 0.4 * Math.abs(Math.sin(t * 6));
        g.fillStyle = C.decoy;
        circle(g, x, y, 4 * S);
        g.fill();
      }
      g.globalAlpha = 1;

      // flights: the path so far, then the grenade itself with its kind mark
      for (const f of fx.flights) {
        const gr = f.g, col = kc(gr.kind);
        // smoke grey is close to the map colors: its path uses the stronger edge color
        const lineCol = gr.kind === 'smoke' ? C.smokeEdge : col;
        if (this.opts.paths) {
          const p = gr.path;
          g.globalAlpha = 0.85 * f.fade;
          g.strokeStyle = C.outline;
          g.lineWidth = 3.5;
          this.pathTo(g, p, t);
          g.stroke();
          g.strokeStyle = lineCol;
          g.lineWidth = 1.8;
          if (gr.kind === 'flash') g.setLineDash([4, 3]);
          else if (gr.kind === 'decoy') g.setLineDash([1, 3]);
          this.pathTo(g, p, t);
          g.stroke();
          g.setLineDash([]);
        }
        if (f.landed && gr.kind !== 'smoke' && gr.kind !== 'decoy' && t > gr.tEnd) continue;
        if (f.landed && (gr.kind === 'smoke' || gr.kind === 'decoy') && t > gr.t1 + 0.5) continue;
        const [x, y] = this.toScreen(f.pos[0], f.pos[1], f.pos[2]);
        g.globalAlpha = f.fade;
        this.grenadeIcon(g, x, y, gr.kind, Math.max(5.5, Math.min(10, this.ppu(f.pos[0], f.pos[1], f.pos[2]) * 16)) * S, col);
      }
      g.globalAlpha = 1;
    }

    this.drawArena(g, t, S, dim);
    this.drawPath(g, S);
    if (this.opts.soundViz) this.drawSounds(g, t, S, players, dim);

    // players: alive on top; in 3D the far ones first
    players.sort((a, b) => (a.flags & PF.Alive) - (b.flags & PF.Alive));
    if (is3d) {
      const d = new Map(players.map((p) => [p.id, this.project(p.x, p.y, this.feet(p))[2]]));
      players.sort((a, b) => (a.flags & PF.Alive) - (b.flags & PF.Alive) || d.get(b.id)! - d.get(a.id)!);
    }
    const caps = is3d && this.opts.capsules;
    g.font = canvasFont(600, Math.round(11 * Math.min(1.6, S)));
    g.textAlign = 'center';
    for (const p of players) {
      if (!(p.flags & PF.Alive)) continue;
      if (!this.shown(p.team)) continue;
      if (p.id === this.fpNow?.id) continue;
      // first person: only players the eyes can see get a marker and a name
      if (this.fpNow && !this.fpSees(p)) continue;
      const pz = this.feet(p);
      const az = this.anchor(p);
      const [x, y] = this.toScreen(p.x, p.y, az);
      const col = p.team === 2 ? C.t : p.team === 3 ? C.ct : C.ffa;
      const sel = p.id === this.highlight || p.id === this.follow;
      const chosen = this.pathIds.includes(p.id);
      const faded = dim(pz) && !sel;
      const ducking = (p.flags & PF.Ducking) !== 0, air = (p.flags & PF.Air) !== 0;
      g.globalAlpha = faded ? 0.45 : 1;
      if (this.opts.cones) {
        // view direction: projected, so it follows the 3D camera too (from the eyes with capsules)
        const ez = caps ? pz + this.height(p) - 8 : az;
        const [ox, oy] = caps ? this.toScreen(p.x, p.y, ez) : [x, y];
        const a = (p.yaw * Math.PI) / 180;
        const [tx, ty] = this.toScreen(p.x + Math.cos(a) * 60, p.y + Math.sin(a) * 60, ez);
        const sa = Math.atan2(ty - oy, tx - ox);
        g.fillStyle = col;
        g.globalAlpha = (faded ? 0.12 : 0.28);
        g.beginPath();
        g.moveTo(ox, oy);
        g.arc(ox, oy, 26 * S, sa - 0.35, sa + 0.35);
        g.closePath();
        g.fill();
        g.globalAlpha = faded ? 0.45 : 1;
      }
      // the capsule is the body in 3D: the marker over the head is smaller
      const r = (caps ? 4 : (sel ? 7.5 : 6) * (ducking ? 0.85 : 1)) * S;
      // in the air: a shadow ring under the marker
      if (air && !caps) {
        g.strokeStyle = C.text;
        g.lineWidth = 1;
        g.setLineDash([2, 2]);
        circle(g, x, y, r + 6);
        g.stroke();
        g.setLineDash([]);
      }
      if (this.opts.hp) {
        g.strokeStyle = C.outline;
        g.lineWidth = 3;
        circle(g, x, y, r + 2.5);
        g.stroke();
        g.strokeStyle = p.hp > 50 ? '#5fd38a' : p.hp > 20 ? '#e8c04a' : '#ff5b5b';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r + 2.5, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.min(100, p.hp)) / 100);
        g.stroke();
      }
      g.fillStyle = col;
      circle(g, x, y, r);
      g.fill();
      g.lineWidth = sel || chosen ? 2 : 1;
      g.strokeStyle = sel ? C.sel : chosen ? C.path : C.outline;
      g.stroke();
      if (chosen) { g.lineWidth = 2; g.strokeStyle = C.path; circle(g, x, y, r + 6); g.stroke(); }
      // stance: a chevron down (crouching) or up (in the air) inside the marker
      if ((ducking || air) && !caps) {
        g.fillStyle = C.bg;
        const k = r * 0.55;
        g.beginPath();
        if (air) { g.moveTo(x - k, y + k * 0.5); g.lineTo(x, y - k * 0.7); g.lineTo(x + k, y + k * 0.5); }
        else { g.moveTo(x - k, y - k * 0.5); g.lineTo(x, y + k * 0.7); g.lineTo(x + k, y - k * 0.5); }
        g.closePath();
        g.fill();
      }
      if (p.flags & PF.Bomb) { g.fillStyle = C.bomb; g.fillRect(x - 3 * S, y - 3 * S, 6 * S, 6 * S); }
      // blinded by a flashbang: a white halo, its strength and the seconds left
      const bl = blindAt(this.rep!, p.id, t);
      if (bl || (p.flags & PF.Flashed && !this.hasBlind)) {
        const k = bl ? Math.min(1, bl.left / Math.max(0.5, Math.min(bl.dur, 3))) * ((bl.alpha ?? 255) / 255) : 0.8;
        g.globalAlpha = (faded ? 0.5 : 1) * (0.35 + 0.65 * k);
        g.fillStyle = C.flash;
        circle(g, x, y, r + 1);
        g.fill();
        // a soft glow without shadowBlur (blurs are slow): a wider faint disc
        g.globalAlpha *= 0.35 * k;
        circle(g, x, y, r + 6 * S);
        g.fill();
        g.globalAlpha = faded ? 0.45 : 1;
        if (bl) {
          g.strokeStyle = C.flash;
          g.lineWidth = 2.5;
          g.beginPath();
          g.arc(x, y, r + 5.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, bl.left / bl.dur));
          g.stroke();
          if (bl.left > 0.2) {
            g.font = canvasFont(700, Math.round(9 * Math.min(1.6, S)));
            const txt = `${bl.left.toFixed(1)}`;
            g.lineWidth = 3; g.strokeStyle = C.bg;
            g.strokeText(txt, x + r + 12, y + 3);
            g.fillStyle = C.flash;
            g.fillText(txt, x + r + 12, y + 3);
            g.font = canvasFont(600, Math.round(11 * Math.min(1.6, S)));
          }
        }
      }
      // another level of the map: an arrow up or down next to the marker
      if (faded) {
        const up = pz > this.focusZ;
        g.fillStyle = C.text;
        g.beginPath();
        const ax = x - r - 6, ay = y;
        if (up) { g.moveTo(ax - 4, ay + 2); g.lineTo(ax + 4, ay + 2); g.lineTo(ax, ay - 4); } else { g.moveTo(ax - 4, ay - 2); g.lineTo(ax + 4, ay - 2); g.lineTo(ax, ay + 4); }
        g.closePath();
        g.fill();
      }
      if (this.opts.names) {
        const name = this.rep!.players[p.id]?.name ?? '';
        g.lineWidth = 3;
        g.strokeStyle = C.bg;
        g.strokeText(name, x, y - r - 6);
        g.fillStyle = sel ? C.sel : C.text;
        g.fillText(name, x, y - r - 6);
      }
      g.globalAlpha = 1;
    }
    this.drawTargets(g, S);
    this.drawFocus(g, t, players, S);
    if (this.fpNow) this.drawFpHud(g, t, w, h, fx.smokes);
    if (this.freeNow) {
      // where the free camera is and how to fly
      const f = this.fcam;
      g.font = canvasFont(600, 11);
      g.textAlign = 'center';
      const txt = `${this.freeHint} · x ${Math.round(f.x)} y ${Math.round(f.y)} z ${Math.round(f.z)}`;
      const tw = g.measureText(txt).width + 18;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      roundRect(g, w / 2 - tw / 2, h - 30, tw, 20, 5); g.fill();
      g.fillStyle = '#fff';
      g.fillText(txt, w / 2, h - 16);
    }
    if (this.mini) this.drawMinimap(g, w, h, players, fx);
    if (glLost) {
      g.fillStyle = C.bg; g.globalAlpha = 0.85; g.fillRect(0, h / 2 - 34, w, 68); g.globalAlpha = 1;
      g.fillStyle = C.text; g.font = canvasFont(600, 13); g.textAlign = 'center';
      g.fillText(this.lostText, w / 2, h / 2 + 4);
    }
  }
  /**
   * teleporters (a swirl at the entrance, a ring with the facing at the exit, a faint arc between them) and jump pads
   * (an arc to where they throw the player)
   */
  private drawTeleporters(g: CanvasRenderingContext2D, t: number, S: number, dim: (z: number) => boolean): void {
    const C = this.colors;
    g.save();
    for (const tp of this.teleporters) {
      const c = teleCenter(tp);
      const tele = tp.kind === 'teleport';
      const col = tele ? C.tele : C.jumppad;
      const r = Math.max(14, Math.min(48, Math.max(tp.max[0] - tp.min[0], tp.max[1] - tp.min[1]) / 2));
      const fade = dim(c[2]) ? 0.4 : 1;
      const [x, y] = this.toScreen(c[0], c[1], c[2]);
      const rpx = Math.max(8 * S, r * this.ppu(c[0], c[1], c[2]));
      if (tp.dest) {
        // the link: an arc from the entrance to the exit (dashed for teleporters: no flight in between)
        const [dx, dy] = this.toScreen(tp.dest[0], tp.dest[1], tp.dest[2]);
        const mx = (x + dx) / 2, my = (y + dy) / 2, len = Math.hypot(dx - x, dy - y);
        const bend = Math.min(80, len * 0.25);
        const nx = len ? -(dy - y) / len : 0, ny = len ? (dx - x) / len : 0;
        const qx = mx + nx * bend, qy = my + ny * bend;
        g.globalAlpha = (tele ? 0.38 : 0.6) * fade;
        g.strokeStyle = col;
        g.lineWidth = tele ? 1.3 : 1.8;
        g.setLineDash(tele ? [5, 5] : []);
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(qx, qy, dx, dy); g.stroke();
        g.setLineDash([]);
        // the arrow head at the end of the arc
        const a = Math.atan2(dy - qy, dx - qx), ah = 7 * S;
        g.fillStyle = col;
        g.beginPath(); g.moveTo(dx, dy); g.lineTo(dx - Math.cos(a - 0.4) * ah, dy - Math.sin(a - 0.4) * ah); g.lineTo(dx - Math.cos(a + 0.4) * ah, dy - Math.sin(a + 0.4) * ah); g.closePath(); g.fill();
        if (tele) {
          // the exit: a ring, and the way the player faces after it
          g.globalAlpha = 0.85 * fade;
          g.lineWidth = 1.5;
          circle(g, dx, dy, 6 * S);
          g.stroke();
          if (tp.yaw !== undefined) {
            const ya = (tp.yaw * Math.PI) / 180;
            const [fx, fy] = this.toScreen(tp.dest[0] + Math.cos(ya) * 40, tp.dest[1] + Math.sin(ya) * 40, tp.dest[2]);
            const fa = Math.atan2(fy - dy, fx - dx);
            g.beginPath(); g.moveTo(dx + Math.cos(fa) * 6 * S, dy + Math.sin(fa) * 6 * S); g.lineTo(dx + Math.cos(fa) * 12 * S, dy + Math.sin(fa) * 12 * S); g.stroke();
          }
        }
      }
      // the entrance: a turning swirl (teleporter) or a pad with chevrons (jump pad)
      // on the floor (a world circle, flat in 3D); never smaller than a marker on a far zoom
      const disc = () => { if (rpx > r * this.ppu(c[0], c[1], c[2]) + 0.5) circle(g, x, y, rpx); else this.wcircle(g, c[0], c[1], c[2], r); };
      g.globalAlpha = 0.28 * fade;
      g.fillStyle = col;
      disc();
      g.fill();
      g.globalAlpha = 0.95 * fade;
      g.strokeStyle = col;
      g.lineWidth = 1.6;
      disc();
      g.stroke();
      if (tele) {
        const rot = motionReduced() ? 0 : t * 2.2;
        g.lineWidth = 1.4;
        for (let k = 0; k < 3; k++) {
          const a0 = rot + (k * Math.PI * 2) / 3;
          g.beginPath(); g.arc(x, y, rpx * 0.62, a0, a0 + 1.4); g.stroke();
        }
      } else {
        g.lineWidth = 1.6;
        const k = Math.min(rpx * 0.5, 7 * S);
        for (const o of [-0.35, 0.35]) { g.beginPath(); g.moveTo(x - k, y + k * (0.4 + o)); g.lineTo(x, y - k * (0.4 - o)); g.lineTo(x + k, y + k * (0.4 + o)); g.stroke(); }
      }
    }
    g.restore();
  }

  /** shots, projectiles and players going through teleporters at time t */
  private drawArena(g: CanvasRenderingContext2D, t: number, S: number, dim: (z: number) => boolean): void {
    const rep = this.rep!, C = this.colors;
    const tracers = this.opts.tracers !== false, tele = this.opts.teleporters !== false;
    if (!tracers && !tele) return;
    const a = arenaAt(rep, t);
    if (!a.missiles.length && !a.tracers.length && !a.teleports.length) return;
    const zo = this.zOffset;
    g.save();
    g.lineCap = 'round';
    if (tracers) {
      for (const { e, age } of a.tracers) {
        const beam = e.weapon === 'lightning';
        const life = beam ? BEAM_LIFE : TRACER_LIFE;
        const fade = (1 - age / life) * (dim(e.from[2]) && dim(e.to[2]) ? 0.4 : 1);
        const [x0, y0] = this.toScreen(e.from[0], e.from[1], e.from[2]);
        const [x1, y1] = this.toScreen(e.to[0], e.to[1], e.to[2]);
        const col = weaponColor(e.weapon);
        const wide = beam || /rail/.test(e.weapon);
        if (wide) {
          // a glow under the beam
          g.globalAlpha = 0.3 * fade; g.strokeStyle = col; g.lineWidth = 6 * S;
          g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        }
        g.globalAlpha = (wide ? 1 : 0.75) * fade;
        g.strokeStyle = col;
        g.lineWidth = (wide ? 2 : 1.2) * S;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        if (!beam) { g.fillStyle = col; circle(g, x1, y1, 1.8 * S); g.fill(); }
      }
      for (const { m, pos, tail } of a.missiles) {
        const col = weaponColor(m.weapon);
        const fade = dim(pos[2]) ? 0.45 : 1;
        const [x, y] = this.toScreen(pos[0], pos[1], pos[2]);
        if (tail.length) {
          g.globalAlpha = 0.6 * fade; g.strokeStyle = col; g.lineWidth = 2.5 * S;
          g.beginPath(); g.moveTo(x, y);
          for (const q of tail) { const [tx, ty] = this.toScreen(q[0], q[1], q[2]); g.lineTo(tx, ty); }
          g.stroke();
        }
        const big = /rocket|bfg|grenade|prox/.test(m.weapon);
        g.globalAlpha = fade;
        g.fillStyle = col;
        circle(g, x, y, (big ? 3.6 : 2.2) * S);
        g.fill();
        if (big) { g.strokeStyle = C.outline; g.lineWidth = 1; g.stroke(); }
      }
    }
    if (tele) {
      for (const { e, age } of a.teleports) {
        const k = age / TELEPORT_LIFE, fade = 1 - k;
        const team = rep.tracks[e.player]?.team[Math.max(0, frameAt(rep.frames, e.t))] ?? 0;
        const col = team === 2 ? C.t : team === 3 ? C.ct : C.tele;
        const [x0, y0] = this.toScreen(e.from[0], e.from[1], e.from[2] + zo);
        const [x1, y1] = this.toScreen(e.to[0], e.to[1], e.to[2] + zo);
        // the jump: a bright arc from where the player went in to where they came out
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, len = Math.hypot(x1 - x0, y1 - y0);
        const nx = len ? -(y1 - y0) / len : 0, ny = len ? (x1 - x0) / len : 0, bend = Math.min(90, len * 0.3);
        g.globalAlpha = 0.9 * fade;
        g.strokeStyle = C.tele;
        g.lineWidth = 2.5;
        g.setLineDash([2, 5]);
        g.lineDashOffset = motionReduced() ? 0 : -t * 40;
        g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx + nx * bend, my + ny * bend, x1, y1); g.stroke();
        g.setLineDash([]);
        // rings: one closing at the entrance, one opening at the exit
        g.strokeStyle = col;
        g.lineWidth = 2;
        g.globalAlpha = fade;
        circle(g, x0, y0, (14 - 10 * Math.min(1, k * 2)) * S); g.stroke();
        circle(g, x1, y1, (4 + 22 * Math.min(1, k * 1.5)) * S); g.stroke();
      }
    }
    g.restore();
  }

  /** controls of the free camera (main.ts sets it in the user's language) */
  freeHint = 'WASD · Q/E · Shift · mouse';
  /** text over the view while the WebGL context is lost (main.ts sets it in the user's language) */
  lostText = 'WebGL context lost';

  /** the minimap: the whole play area from above with players, smokes and the bomb; the followed player with a view cone */
  private drawMinimap(g: CanvasRenderingContext2D, w: number, h: number, players: PlayerNow[], fx: ReturnType<typeof effectsAt>): void {
    const C = this.colors, rep = this.rep!;
    const S = Math.round(Math.max(110, Math.min(260, Math.min(w, h) * 0.34)));
    if (w < S + 40 || h < S + 20) return;
    const x0 = w - S - 10, y0 = 10;
    const f = this.fitRect;
    const k = (S - 8) / Math.max(f.maxX - f.minX, f.maxY - f.minY);
    const mx = (f.minX + f.maxX) / 2, my = (f.minY + f.maxY) / 2;
    const P = (x: number, y: number): [number, number] => [x0 + S / 2 + (x - mx) * k, y0 + S / 2 - (y - my) * k];
    g.save();
    g.globalAlpha = 0.92;
    g.fillStyle = C.bg;
    roundRect(g, x0, y0, S, S, 8);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = C.outline;
    g.lineWidth = 1;
    g.stroke();
    g.clip();
    // the map picture: the radar layer of the followed player's height, else the movement map
    const fol = this.follow !== null ? players.find((p) => p.id === this.follow) : undefined;
    const z = fol ? fol.z + this.zOffset : this.focusZ;
    const o = this.overview;
    if (o) {
      const [ax, ay] = P(o.params.posX, o.params.posY);
      g.drawImage(this.filtered(o.img, o.w, o.h), ax, ay, o.w * o.params.scale * k, o.h * o.params.scale * k);
    } else if (this.layers.length) {
      const l = this.layers.find((x) => z >= x.zMin && z < x.zMax) ?? this.layers[0]!;
      const [ax, ay] = P(l.params.posX, l.params.posY);
      g.drawImage(this.filtered(l.img, l.img.width, l.img.height), ax, ay, l.w * l.params.scale * k, l.h * l.params.scale * k);
    } else if (this.walk) {
      const r = this.walkRect;
      const [ax, ay] = P(r.minX, r.maxY), [bx, by] = P(r.maxX, r.minY);
      g.drawImage(this.walk, ax, ay, bx - ax, by - ay);
    }
    const R = smokeRadius(rep);
    g.fillStyle = C.smoke;
    for (const s of fx.smokes) { const [x, y] = P(s.pos[0], s.pos[1]); g.globalAlpha = 0.6; circle(g, x, y, Math.max(2, R * k)); g.fill(); }
    g.globalAlpha = 1;
    if (fx.bomb) { const [x, y] = P(fx.bomb.pos[0], fx.bomb.pos[1]); g.fillStyle = C.bomb; g.fillRect(x - 3, y - 3, 6, 6); }
    // the followed player's view cone
    if (fol && fol.flags & PF.Alive) {
      const [x, y] = P(fol.x, fol.y), a = (-fol.yaw * Math.PI) / 180, half = (this.fp ? 53 : 45) * (Math.PI / 180);
      g.fillStyle = fol.team === 2 ? C.t : fol.team === 3 ? C.ct : C.ffa;
      g.globalAlpha = 0.25;
      g.beginPath(); g.moveTo(x, y); g.arc(x, y, S * 0.18, a - half, a + half); g.closePath(); g.fill();
      g.globalAlpha = 1;
    }
    for (const p of players) {
      if (!(p.flags & PF.Alive) || !this.shown(p.team)) continue;
      const [x, y] = P(p.x, p.y);
      const me = p.id === this.follow;
      g.fillStyle = p.team === 2 ? C.t : p.team === 3 ? C.ct : C.ffa;
      circle(g, x, y, me ? 4.5 : 3.2);
      g.fill();
      g.strokeStyle = me ? C.sel : C.outline;
      g.lineWidth = me ? 2 : 1;
      g.stroke();
      // another floor: a lighter dot
      if (fol && Math.abs(p.z - fol.z) > 150) { g.fillStyle = C.bg; circle(g, x, y, 1.2); g.fill(); }
    }
    g.restore();
  }

  /** first person: smoke as clouds in view, the flash white-out, crosshair and the player's state */
  private drawFpHud(g: CanvasRenderingContext2D, t: number, w: number, h: number, smokes: { pos: [number, number, number]; age: number; left: number }[]): void {
    const C = this.colors, p = this.fpNow!, rep = this.rep!;
    g.save();
    // smoke clouds: discs around the cloud center, far ones first
    const R = smokeRadius(rep);
    const list = smokes.map((s) => ({ s, pr: this.project(s.pos[0], s.pos[1], s.pos[2] + 64) }))
      .filter((x) => Number.isFinite(x.pr[0]) && Number.isFinite(x.pr[1]) && x.pr[2] > 2).sort((a, b) => b.pr[2] - a.pr[2]);
    for (const { s, pr } of list) {
      const rw = R * Math.min(1, 0.35 + s.age * 1.3);
      const fade = s.left < 2 ? Math.max(0, s.left / 2) : 1;
      // the screen radius from the distance (neighbour points of a cloud beside the camera can fall behind it)
      const rpx = Math.min(w * 3, (rw * h) / (2 * Math.tan(FP_VFOV / 2) * pr[2]));
      if (!Number.isFinite(rpx) || rpx < 1) continue;
      const gr = g.createRadialGradient(pr[0], pr[1], 0, pr[0], pr[1], rpx * 1.1);
      gr.addColorStop(0, 'rgba(200,204,210,0.95)'); gr.addColorStop(0.75, 'rgba(190,195,202,0.85)'); gr.addColorStop(1, 'rgba(190,195,202,0)');
      g.globalAlpha = fade;
      g.fillStyle = gr;
      g.beginPath(); g.arc(pr[0], pr[1], rpx * 1.1, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    // inside a cloud: everything grey
    const inSmoke = smokes.some((s) => Math.hypot(s.pos[0] - p.x, s.pos[1] - p.y) < R * 0.8 && s.left > 1.5 && s.age > 0.6);
    if (inSmoke) { g.fillStyle = 'rgba(190,195,202,0.92)'; g.fillRect(0, 0, w, h); }
    // blinded: white over the view, fading in the last part of the time
    const bl = blindAt(rep, p.id, t);
    if (bl) {
      const a = Math.min(1, bl.left / Math.max(0.5, Math.min(bl.dur, 2.5))) * ((bl.alpha ?? 255) / 255);
      g.fillStyle = `rgba(255,255,255,${Math.min(0.97, a).toFixed(3)})`;
      g.fillRect(0, 0, w, h);
    }
    // crosshair
    const cx = w / 2, cy = h / 2;
    g.strokeStyle = '#3cff6a'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx - 12, cy); g.lineTo(cx - 4, cy); g.moveTo(cx + 4, cy); g.lineTo(cx + 12, cy);
    g.moveTo(cx, cy - 12); g.lineTo(cx, cy - 4); g.moveTo(cx, cy + 4); g.lineTo(cx, cy + 12); g.stroke();
    // the player's state at the bottom
    const name = rep.players[p.id]?.name ?? '';
    const stance = p.flags & PF.Air ? ' ▲' : p.flags & PF.Ducking ? ' ▼' : '';
    const txt = `${name} · ${p.hp} HP${p.armor ? ` · ${p.armor} AP` : ''}${p.weapon ? ` · ${weaponLabel(p.weapon)}` : ''}${stance}`;
    g.font = canvasFont(600, 13);
    g.textAlign = 'center';
    const tw = g.measureText(txt).width + 20;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(g, cx - tw / 2, h - 34, tw, 24, 6); g.fill();
    g.fillStyle = p.team === 2 ? C.t : p.team === 3 ? C.ct : C.ffa;
    g.fillText(txt, cx, h - 17);
    // looking through the killer's eyes: whose death brought us here (at the top, under the score)
    if (this.follow !== null && p.id !== this.follow) {
      const who = tr('fp.spec', { victim: rep.players[this.follow]?.name ?? '' });
      g.font = canvasFont(600, 12);
      const vw = g.measureText(who).width + 18;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(g, cx - vw / 2, 74, vw, 22, 6); g.fill();
      g.fillStyle = '#e6e6e6';
      g.fillText(who, cx, 90);
    }
    if (!(p.flags & PF.Alive)) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, h); }
    g.restore();
  }

  /** the view cone of the player and the information they got: a line to the seen / heard / hitting thing, a pulse on it */
  private drawFocus(g: CanvasRenderingContext2D, t: number, players: PlayerNow[], S: number): void {
    const F = this.infoFocus, C = this.colors;
    if (!F) return;
    const k = F.k, end = (k.t1 ?? k.t) + 2.5;
    if (t < k.t - 1.5 || t > end) return;
    const p = players.find((x) => x.id === F.id);
    if (!p || !(p.flags & PF.Alive)) return;
    const active = t >= k.t - 0.05 && t <= (k.t1 ?? k.t) + 0.4;
    const col = p.team === 2 ? C.t : p.team === 3 ? C.ct : C.ffa;
    const fz = this.feet(p);
    // the cone: field of view out to the distance of the thing (or the sight distance)
    const R = Math.max(500, Math.min(F.sight, (k.dist ?? 1500) + 300));
    const yaw = (p.yaw * Math.PI) / 180, half = (F.fov / 2) * (Math.PI / 180);
    g.save();
    g.beginPath();
    const [ox, oy] = this.toScreen(p.x, p.y, fz);
    g.moveTo(ox, oy);
    for (let i = 0; i <= 24; i++) {
      const a = yaw - half + (2 * half * i) / 24;
      const [x, y] = this.toScreen(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, fz);
      g.lineTo(x, y);
    }
    g.closePath();
    g.globalAlpha = active ? 0.16 : 0.09;
    g.fillStyle = col;
    g.fill();
    g.globalAlpha = 0.6;
    g.strokeStyle = col;
    g.lineWidth = 1;
    g.setLineDash([5, 4]);
    g.stroke();
    g.setLineDash([]);
    // where the information came from: the other player now (seen, radar, hits) or the point recorded
    let tp: [number, number, number] | null = k.pos ? [k.pos[0], k.pos[1], k.pos[2]] : null;
    if (k.other !== undefined && (k.kind === 'see' || k.kind === 'radar' || k.kind === 'smoke')) {
      const o = players.find((x) => x.id === k.other);
      if (o && o.flags & PF.Alive) tp = [o.x, o.y, this.feet(o)];
    }
    if (tp) {
      const [tx, ty] = this.toScreen(tp[0], tp[1], tp[2]);
      g.globalAlpha = active ? 0.95 : 0.45;
      g.strokeStyle = C.sel;
      g.lineWidth = 2.5;
      g.setLineDash(k.kind === 'see' || k.kind === 'hurt' || k.kind === 'item' ? [] : [7, 5]);
      g.beginPath(); g.moveTo(ox, oy); g.lineTo(tx, ty); g.stroke();
      g.setLineDash([]);
      const pulse = 10 + 8 * Math.abs(Math.sin(t * 5));
      g.lineWidth = 2.5;
      circle(g, tx, ty, pulse * S);
      g.stroke();
      if (k.kind === 'radar' && k.via !== undefined) {
        // the teammate who saw it
        const v = players.find((x) => x.id === k.via);
        if (v && v.flags & PF.Alive) {
          const [vx, vy] = this.toScreen(v.x, v.y, this.feet(v));
          g.globalAlpha = 0.5; g.lineWidth = 1.5; g.setLineDash([2, 4]);
          g.beginPath(); g.moveTo(vx, vy); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
        }
      }
    }
    g.restore();
  }

  /** sounds of the last moments: a wave from the source to the edge of hearing, the source marked and named; with a followed
   * player, a line to each sound they hear (dashed when muffled by a floor) and its direction on a ring around them */
  private drawSounds(g: CanvasRenderingContext2D, t: number, S: number, players: PlayerNow[], dim: (z: number) => boolean): void {
    const C = this.colors, rep = this.rep!;
    const LIFE = 1.3, SPREAD = 0.45;
    // Quake demos record every sound the game made: the map shows the loud ones (shots, deaths), not pickups and pains
    const all = this.soundCues(t - LIFE, t).filter((c) => c.pos && c.kind !== 'radio' && c.kind !== 'misc');
    // rapid fire (nailguns, lightning, machine guns): one wave per player and sound every 0.35 s, not one per shot
    const last = new Map<string, number>();
    const cues: SoundCue[] = [];
    for (let i = all.length - 1; i >= 0; i--) {
      const c = all[i]!;
      if (c.kind === 'shot' && c.player !== undefined) {
        const k = `${c.player}|${c.id}`, l = last.get(k);
        if (l !== undefined && l - c.t < 0.35) continue;
        last.set(k, c.t);
      }
      cues.push(c);
    }
    cues.reverse();
    if (!cues.length) return;
    const L = this.listener();
    const teamCol = (id: number | undefined) => {
      const p = id !== undefined ? players.find((x) => x.id === id) : undefined;
      const tm = p?.team ?? (id !== undefined ? rep.players[id]?.team : 0);
      return tm === 2 ? C.t : tm === 3 ? C.ct : C.text;
    };
    const kindCol = (c: SoundCue) => c.kind === 'nade' ? (c.label === 'he' ? C.he : c.label === 'flash' ? C.flash : c.label === 'smoke' ? C.smokeEdge : c.label === 'molotov' ? C.fire : C.decoy)
      : c.kind === 'bomb' ? C.bomb : c.kind === 'death' ? C.dead : teamCol(c.player);
    const lz = L ? L.z + this.zOffset : 0;
    const [lx, ly] = L ? this.toScreen(L.x, L.y, lz) : [0, 0];
    g.save();
    for (const c of cues) {
      const pos = c.pos!, age = t - c.t;
      if (age < 0 || age > LIFE) continue;
      const own = L?.id !== undefined && atPlayer(c) && c.player === L.id;
      const range = cueRange(c);
      const sp = L && !own ? spatial(pos, L, range) : null;
      const heard = !L || own || !!sp;
      const col = kindCol(c);
      const z = pos[2] + (c.kind === 'nade' || c.kind === 'bomb' ? 0 : this.zOffset);
      const fade = (1 - age / LIFE) * (dim(z) ? 0.45 : 1) * (heard ? 1 : 0.35);
      const step = c.kind === 'step' || c.kind === 'jump' || c.kind === 'land';
      // the wave: grows to the audible range in SPREAD seconds, then the edge of hearing stays and fades
      const k = Math.min(1, age / SPREAD);
      const [sx, sy] = this.toScreen(pos[0], pos[1], z);
      const ppu = this.ppu(pos[0], pos[1], z);
      g.strokeStyle = col;
      g.globalAlpha = 0.85 * fade * (k < 1 ? 1 : 0.6);
      g.lineWidth = step ? 1 : c.kind === 'shot' ? 2 : 2.5;
      // rings that do not cross the screen are not drawn; big ones are solid (dashes on a long circle cost a lot)
      const ring = (rw: number, dash: number[]) => {
        const rpx = rw * ppu;
        if (!this.ringOnScreen(sx, sy, rpx)) return;
        g.setLineDash(rpx < 600 ? dash : []);
        this.wcircle(g, pos[0], pos[1], z, rw);
        g.stroke();
      };
      ring(range * k, step ? [2, 4] : k < 1 ? [] : [6, 5]);
      // a second, inner ripple for loud sounds
      if (!step && age > 0.12) {
        g.globalAlpha = 0.4 * fade;
        ring(range * Math.min(1, (age - 0.12) / SPREAD), []);
      }
      g.setLineDash([]);
      // the source
      g.globalAlpha = fade;
      g.fillStyle = col;
      if (step) {
        for (const d of [-3, 3]) { g.beginPath(); g.ellipse(sx + d * S, sy + (d > 0 ? -1.5 : 1.5) * S, 1.6 * S, 2.6 * S, 0, 0, Math.PI * 2); g.fill(); }
      } else {
        // a speaker-like burst
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, r = (i % 2 ? 3 : 6.5) * S; g.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.strokeStyle = C.outline; g.lineWidth = 1; g.stroke();
      }
      if (this.opts.names && !step && age < 0.9) {
        const who = c.player !== undefined && c.kind !== 'death' ? rep.players[c.player]?.name ?? '' : '';
        const what = c.label ? weaponLabel(c.label === 'he' ? 'hegrenade' : c.label === 'flash' ? 'flashbang' : c.label === 'smoke' ? 'smokegrenade' : c.label) : '';
        const txt = [what, who].filter(Boolean).join(' · ');
        if (txt) {
          g.font = canvasFont(600, Math.round(9.5 * Math.min(1.5, S)));
          g.textAlign = 'left';
          g.lineWidth = 3; g.strokeStyle = C.bg;
          g.strokeText(txt, sx + 9 * S, sy + 12 * S);
          g.fillStyle = col;
          g.fillText(txt, sx + 9 * S, sy + 12 * S);
        }
      }
      // heard by the followed player: a line from them to the sound (dashed through a floor), and its direction on their ring
      if (L && sp && age < 0.9 && !this.fpNow) {
        g.globalAlpha = 0.7 * (1 - age / 0.9) * Math.min(1, sp.gain * 2);
        g.strokeStyle = col;
        g.lineWidth = 1.2;
        g.setLineDash(sp.muffle ? [3, 4] : []);
        g.beginPath(); g.moveTo(lx, ly); g.lineTo(sx, sy); g.stroke();
        g.setLineDash([]);
        const a = Math.atan2(sy - ly, sx - lx), R = 24 * S, w = 0.32;
        g.lineWidth = 4 * Math.max(0.5, Math.min(1, sp.gain * 1.5));
        g.beginPath(); g.arc(lx, ly, R, a - w, a + w); g.stroke();
      }
    }
    g.restore();
  }

  /**
   * pixel ratio of the WebGL canvas: at most ~2.5 Mpx, and lowered when frames come slowly (weak GPUs, big screens);
   * the overlay with names and markers stays sharp
   */
  private glScale = 1;
  private lastFrameAt = 0;
  private slowAvg = 16;
  private glPixelRatio(w: number, h: number): number {
    const now = performance.now(), dt = now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (dt > 0 && dt < 250) {
      this.slowAvg = this.slowAvg * 0.95 + dt * 0.05;
      if (this.slowAvg > 26 && this.glScale > 0.55) { this.glScale *= 0.9; this.slowAvg = 20; }
      else if (this.slowAvg < 17.5 && this.glScale < 1) this.glScale = Math.min(1, this.glScale * 1.03);
    }
    const cap = Math.sqrt(2.5e6 / Math.max(1, w * h));
    return Math.max(0.5, Math.min(this.dpr, cap) * this.glScale);
  }

  /** a circle (center, radius in px) crosses the visible area */
  private ringOnScreen(x: number, y: number, r: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || r < 0.5) return false;
    const { w, h } = this.size();
    const nx = Math.max(0, Math.min(w, x)), ny = Math.max(0, Math.min(h, y));
    const dmin = Math.hypot(x - nx, y - ny);
    const dmax = Math.max(Math.hypot(x, y), Math.hypot(x - w, y), Math.hypot(x, y - h), Math.hypot(x - w, y - h));
    return r >= dmin - 4 && r <= dmax + 4;
  }

  /** numbers on the route points (items and the bomb; players have their ring) */
  private drawTargets(g: CanvasRenderingContext2D, S: number): void {
    if (this.targets.length < 2) return;
    const C = this.colors;
    g.font = canvasFont(700, Math.round(10 * Math.min(1.6, S)));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    this.targets.forEach((tg, i) => {
      let pos: [number, number, number] | null = null;
      if (tg.k === 'item') pos = tg.pos;
      else if (tg.k === 'bomb') pos = this.lastBomb;
      else { const p = this.lastPlayers.find((x) => x.id === tg.id); if (p) pos = [p.x, p.y, this.anchor(p)]; }
      if (!pos) return;
      const [x, y] = this.toScreen(...pos);
      const bx = x + 12 * S, by = y - 12 * S;
      g.fillStyle = C.path;
      circle(g, bx, by, 7 * S);
      g.fill();
      g.strokeStyle = C.outline; g.lineWidth = 1; g.stroke();
      g.fillStyle = C.bg;
      g.fillText(String(i + 1), bx, by + 0.5);
    });
    g.textBaseline = 'alphabetic';
  }

  /** the path between two chosen players: outline, dashes for drops/jumps/ladders, arrows, ends */
  private drawPath(g: CanvasRenderingContext2D, S: number): void {
    const P = this.path, C = this.colors;
    if (!P || P.points.length < 2) return;
    const pts = P.points.map((p) => this.toScreen(p[0], p[1], p[2] + 4));
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = C.outline;
    g.lineWidth = 6 * Math.min(1.5, S);
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    for (let i = 1; i < pts.length; i++) {
      const k = P.kinds[i]!;
      g.strokeStyle = C.path;
      g.lineWidth = 3 * Math.min(1.5, S);
      g.setLineDash(k === Move.Walk ? [] : k === Move.Ladder ? [2, 4] : [7, 5]);
      g.beginPath(); g.moveTo(pts[i - 1]![0], pts[i - 1]![1]); g.lineTo(pts[i]![0], pts[i]![1]); g.stroke();
    }
    g.setLineDash([]);
    // arrows every ~90 px
    g.fillStyle = C.path;
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]!, [x1, y1] = pts[i]!;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const a = Math.atan2(y1 - y0, x1 - x0);
      for (let d = 90 - acc; d < len; d += 90) {
        const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
        g.lineTo(x + Math.cos(a + 2.5) * 6, y + Math.sin(a + 2.5) * 6);
        g.lineTo(x + Math.cos(a - 2.5) * 6, y + Math.sin(a - 2.5) * 6);
        g.closePath();
        g.fill();
      }
      acc = (acc + len) % 90;
    }
    const [ex, ey] = pts[pts.length - 1]!;
    g.lineWidth = 2;
    g.strokeStyle = C.path;
    circle(g, ex, ey, 9);
    g.stroke();
    g.lineCap = 'butt';
  }

  /** CSS filter for the map picture from the contrast settings ('none' at defaults) */
  private mapFilter(): string {
    const b = this.opts.mapBright ?? 100, c = this.opts.mapContrast ?? 100, s = this.opts.mapSat ?? 100;
    return b === 100 && c === 100 && s === 100 ? 'none' : `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
  }

  private background(g: CanvasRenderingContext2D): void {
    this.backgroundImages(g);
  }

  /** the image with the map contrast settings applied once (a canvas filter on every frame is slow on big zoomed images) */
  private filtered(img: CanvasImageSource, w: number, h: number): CanvasImageSource {
    const f = this.mapFilter();
    if (f === 'none') return img;
    const c = this.filterCache.get(img as object);
    if (c && c.f === f) return c.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const x = canvas.getContext('2d')!;
    x.filter = f;
    x.drawImage(img, 0, 0, w, h);
    this.filterCache.set(img as object, { f, canvas });
    return canvas;
  }
  private filterCache = new WeakMap<object, { f: string; canvas: HTMLCanvasElement }>();

  /** draw only the part of a (zoomed) image that is on screen */
  private drawClipped(g: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, x0: number, y0: number, dw: number, dh: number): void {
    const { w, h } = this.size();
    const ax = Math.max(0, x0), ay = Math.max(0, y0), bx = Math.min(w, x0 + dw), by = Math.min(h, y0 + dh);
    if (bx <= ax || by <= ay || dw <= 0 || dh <= 0) return;
    const kx = iw / dw, ky = ih / dh;
    g.drawImage(img, (ax - x0) * kx, (ay - y0) * ky, (bx - ax) * kx, (by - ay) * ky, ax, ay, bx - ax, by - ay);
  }

  /** path of a grenade up to time t */
  private pathTo(g: CanvasRenderingContext2D, p: Float32Array, t: number): void {
    g.beginPath();
    for (let i = 0; i < p.length; i += 4) {
      if (p[i]! > t) break;
      const [x, y] = this.toScreen(p[i + 1]!, p[i + 2]!, p[i + 3]!);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
  }

  /** a grenade: shape and color by kind, with its letter */
  private grenadeIcon(g: CanvasRenderingContext2D, x: number, y: number, kind: GrenadeKind, r: number, col: string): void {
    const C = this.colors;
    g.beginPath();
    if (kind === 'flash') { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.25, y); g.lineTo(x, y + r * 1.25); g.lineTo(x - r * 1.25, y); g.closePath(); }
    else if (kind === 'molotov') { g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 1.2, y + r * 0.9); g.lineTo(x - r * 1.2, y + r * 0.9); g.closePath(); }
    else if (kind === 'decoy') g.rect(x - r, y - r, r * 2, r * 2);
    else g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = col;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = C.outline;
    g.stroke();
    if (r >= 5) {
      g.font = canvasFont(700, Math.round(r * 1.25), false);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = C.markText;
      g.fillText(GRENADE_MARK[kind], x, y + (kind === 'molotov' ? r * 0.25 : 0.5));
      g.textBaseline = 'alphabetic';
    }
  }

  /** a ring that empties as the effect runs out, with the seconds left */
  private timer(g: CanvasRenderingContext2D, x: number, y: number, r: number, left: number, dur: number, col: string, fade: number): void {
    const C = this.colors;
    g.globalAlpha = 0.85 * fade;
    g.fillStyle = C.bg;
    circle(g, x, y, r);
    g.fill();
    g.strokeStyle = col;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, left / Math.max(0.1, dur))));
    g.stroke();
    g.globalAlpha = fade;
    g.fillStyle = C.text;
    g.font = canvasFont(700, Math.round(r * 0.9), false);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(Math.ceil(left)), x, y + 0.5);
    g.textBaseline = 'alphabetic';
    g.globalAlpha = 1;
  }

  private backgroundImages(g: CanvasRenderingContext2D): void {
    if (!this.overview && this.layers.length) {
      // the layer with the focus height (main level by default)
      const z = this.focusZ;
      const l = this.layers.find((x) => z >= x.zMin && z < x.zMax) ?? this.layers[0]!;
      const [x0, y0] = this.toScreen(l.params.posX, l.params.posY);
      g.imageSmoothingEnabled = true;
      this.drawClipped(g, this.filtered(l.img, l.img.width, l.img.height), l.img.width, l.img.height, x0, y0, l.w * l.params.scale * this.zoom, l.h * l.params.scale * this.zoom);
      return;
    }
    const o = this.overview;
    if (o) {
      const p = o.params;
      const [x0, y0] = this.toScreen(p.posX, p.posY);
      g.globalAlpha = o.opacity;
      g.imageSmoothingEnabled = true;
      this.drawClipped(g, this.filtered(o.img, o.w, o.h), o.w, o.h, x0, y0, o.w * p.scale * this.zoom, o.h * p.scale * this.zoom);
      g.globalAlpha = 1;
      if (!this.opts.walkmap) return;
    }
    if (this.walk && (this.opts.walkmap || !o)) {
      const f = this.walkRect;
      const [x0, y0] = this.toScreen(f.minX, f.maxY);
      const [x1, y1] = this.toScreen(f.maxX, f.minY);
      g.globalAlpha = o ? 0.35 : 1;
      g.imageSmoothingEnabled = true;
      this.drawClipped(g, this.filtered(this.walk, this.walk.width, this.walk.height), this.walk.width, this.walk.height, x0, y0, x1 - x0, y1 - y0);
      g.globalAlpha = 1;
    }
  }
}

function circle(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function hex(c: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
