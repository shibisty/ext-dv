// Demo Viewer page: opening demos (worker), playback, radar, scoreboard, events, radar images, language and theme.

import { weaponKind } from '@gdrjs/all';
import { PF, frameAt, inventoryAt, teamNameAt, type GrenadeKind, type Replay, type ReplayEvent, type Round, type TeamId } from '@gdrjs/core';
import { clear, frag, h } from './dom';
import { clock, gameTitle, teamClass, weaponLabel } from './format';
import { applyDom, getLang, has, initLang, LANGS, onLangChange, setLang, t, type Lang } from './i18n';
import { deleteOverview, knownParams, loadOverview, mapKey, parseOverviewTxt, saveOverview, type OverviewParams } from './overview';
import { DEFAULT_OPTIONS, GRENADE_MARK, Radar, sameTarget, type Hull, type Layer, type PathTarget, type RadarOptions } from './radar';
import { MAX_PANES, Panes, type Pane, type PaneConf } from './panes';
import { loadMapPack, packGameTitle, packIndex, type MapPack } from './mappack';
import { meshRadar } from './meshradar';
import type { Teleporter } from './arena';
import { ITEM_SHORT, KEY_ITEMS, arenaStatsAt, isArena, lifeAt, teamScoresAt, weaponShort, type ArenaStats } from './arenastats';
import { atPlayer, cueRange, dirKey, FLOOR_DZ, SoundPlayer, soundSet, soundsBetween, spatial, type Listener, type SoundCue } from './sound';
import { blindAt, bombAt, DEFUSE, detonations, effectsAt, fullStatsAt, lowerBound } from './state';
import { areaGraph, findPath, gridGraph, movesGraph, runSpeed, WALK_FACTOR, type NavGraph, type PathResult } from './nav';
import { levelFromGraph, levelFromPack } from './level';
import { playerAt, roundAt, statsAt, type PlayerNow } from './state';
import { onThemeChange, toggleTheme } from './theme';
import { a11y, announce, onA11yChange, onboarded } from './a11y';
import { initA11yDialog, openA11y, relabelA11y } from './a11y-dialog';
import { startTour, tourActive } from './tour';
import { Timeline, winKind, type WinKind } from './timeline';
import { defaultFov, knowledge, sightsOfRound, type Know, type KnowKind, type KnowOptions, type Sight } from './knowledge';
import { Raycaster } from './raycast';
import type { LevelMesh } from './level';
import type { WorkerIn, WorkerOut } from './worker';
import { mapOfEntry, type DemoEntry } from './mapname';
import { downloadHltv, takeOver, type DlProgress } from './hltvdl';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- state ----------
let rep: Replay | null = null;
let fileName = '';
let fileSize = 0;
let parseMs = 0;
let time = 0;
let playing = false;
/** the last moment whose kills were told to screen readers */
let announcedT = 0;
let speed = 1;
let filter: 'kills' | 'all' | 'chat' = 'kills';
let worker: Worker | null = null;
let ovImage: { bmp: ImageBitmap; blob: Blob } | null = null;
let ovParams: OverviewParams | null = null;
let ovOpacity = 1;

const firstRadar = new Radar($('radar') as HTMLCanvasElement);
/** the active window's radar (split screen: keys, the view bar and the scoreboard act on it) */
let radar = firstRadar;
const timeline = new Timeline($('timeline') as HTMLCanvasElement);

// ---------- options ----------
const OPT_KEY = 'dv.options';
function loadOptions(): RadarOptions {
  try { return { ...DEFAULT_OPTIONS, ...JSON.parse(localStorage.getItem(OPT_KEY) ?? '{}') }; } catch { return { ...DEFAULT_OPTIONS }; }
}
/** view options shared by all windows */
const opts = loadOptions();
firstRadar.opts = opts;
const saveOptions = (): void => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* ignore */ } };
type BoolOpt = { [K in keyof RadarOptions]: RadarOptions[K] extends boolean ? K : never }[keyof RadarOptions];
type NumOpt = { [K in keyof RadarOptions]: RadarOptions[K] extends number ? K : never }[keyof RadarOptions];
document.querySelectorAll<HTMLInputElement>('[data-opt]').forEach((cb) => {
  const k = cb.dataset.opt as BoolOpt;
  cb.checked = opts[k];
  cb.addEventListener('change', () => {
    opts[k] = cb.checked;
    saveOptions();
    redraw();
  });
});
// map contrast and marker size
const ranges = [...document.querySelectorAll<HTMLInputElement>('[data-range]')];
function showRange(inp: HTMLInputElement): void {
  const out = inp.nextElementSibling as HTMLOutputElement | null;
  if (out) out.value = inp.dataset.range === 'markers' ? `${Number(inp.value).toFixed(1)}×` : `${inp.value}%`;
}
function syncRanges(): void {
  for (const inp of ranges) { inp.value = String(opts[inp.dataset.range as NumOpt]); showRange(inp); }
}
for (const inp of ranges) {
  inp.addEventListener('input', () => {
    opts[inp.dataset.range as NumOpt] = Number(inp.value);
    showRange(inp);
    saveOptions();
    redraw();
  });
}
syncRanges();
function setVisual(v: Partial<Pick<RadarOptions, NumOpt>>): void {
  Object.assign(opts, v);
  syncRanges();
  saveOptions();
  redraw();
}
$('btnContrast').addEventListener('click', () => setVisual({ mapBright: 60, mapContrast: 85, mapSat: 0, markers: 1.3 }));
$('btnResetView').addEventListener('click', () => setVisual({ mapBright: 100, mapContrast: 100, mapSat: 100, markers: 1 }));

// ---------- language and theme ----------
const langSel = $('lang') as HTMLSelectElement;
for (const l of LANGS) langSel.append(new Option(l.title, l.id));
// the dictionary of the language is loaded before anything is labelled
await initLang();
langSel.value = getLang();
langSel.addEventListener('change', () => { void setLang(langSel.value as Lang); });
onLangChange(() => { langSel.value = getLang(); if (rep) { fillInfo(); buildEvents(); updateBoard(true); } updateClock(); });
$('btnTheme').addEventListener('click', () => toggleTheme());
onThemeChange(() => { each((r) => r.refreshColors()); timeline.refreshColors(); redraw(); });

// ---------- accessibility and the tour ----------
initA11yDialog();
onLangChange(relabelA11y);
// contrast and text size change the canvas colors and labels
onA11yChange(() => { each((r) => r.refreshColors()); timeline.refreshColors(); redraw(); });
for (const id of ['btnA11y', 'btnA11yStart']) $(id).addEventListener('click', () => openA11y());
for (const id of ['btnTour', 'btnTourStart']) $(id).addEventListener('click', () => startTour());
// the first start after installing (background.ts opens viewer.html?welcome): the settings first, then the tour
if (new URLSearchParams(location.search).has('welcome')) {
  history.replaceState(null, '', location.pathname + location.hash);
  if (!onboarded()) openA11y(true);
}

// ---------- opening ----------
const fileInput = $('file') as HTMLInputElement;
$('btnOpen').addEventListener('click', () => fileInput.click());
$('btnOpen2').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) void openFile(f); fileInput.value = ''; });

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('drop').hidden = false; e.preventDefault(); } });
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  const files = [...(e.dataTransfer?.files ?? [])];
  const img = files.find((f) => /\.(png|jpe?g|webp|bmp)$/i.test(f.name));
  const txt = files.find((f) => /\.txt$/i.test(f.name));
  const dem = files.find((f) => !/\.(png|jpe?g|webp|bmp|txt)$/i.test(f.name));
  if (dem) void openFile(dem);
  else if (img || txt) void loadOverviewFiles(img, txt);
});

function showProgress(text: string, frac: number | null): void {
  const p = $('progress');
  p.hidden = false;
  p.classList.toggle('indef', frac === null);
  (p.querySelector('.bar i') as HTMLElement).style.width = frac === null ? '' : `${Math.round(frac * 100)}%`;
  $('progressText').textContent = text;
}

/** errors and warnings: a close button, and they go away by themselves (longer for errors; paused while hovered) */
let errTimer = 0;
function showError(msg: string | null, title = 'err.title'): void {
  const box = $('error');
  clearTimeout(errTimer);
  box.hidden = !msg;
  $('errorText').textContent = msg ?? '';
  const tl = box.querySelector('b');
  if (tl) { tl.dataset.i = title; tl.textContent = t(title); }
  if (!msg) return;
  const ms = title === 'err.title' ? 12000 : 8000;
  const bar = box.querySelector<HTMLElement>('.err-timer');
  if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = `errtimer ${ms}ms linear forwards`; }
  errTimer = window.setTimeout(() => { box.hidden = true; }, ms);
}
$('errorClose').addEventListener('click', () => showError(null));
$('error').addEventListener('pointerenter', () => { clearTimeout(errTimer); const b = $('error').querySelector<HTMLElement>('.err-timer'); if (b) b.style.animationPlayState = 'paused'; });
$('error').addEventListener('pointerleave', () => {
  if ($('error').hidden) return;
  const b = $('error').querySelector<HTMLElement>('.err-timer');
  if (b) b.style.animationPlayState = 'running';
  errTimer = window.setTimeout(() => { $('error').hidden = true; }, 4000);
});

async function openFile(f: File): Promise<void> {
  showError(null);
  setPlaying(false);
  showProgress(t('progress.read', { name: f.name }), null);
  openBytes(await f.arrayBuffer(), f.name);
}

/** parse a demo (or an archive with demos) in the worker */
function openBytes(data: ArrayBuffer, name: string): void {
  fileName = name;
  worker?.terminate();
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
    const m = ev.data;
    if (m.type === 'progress') {
      if (m.stage === 'unpack') showProgress(t('progress.unpack'), null);
      else if (m.stage === 'build') showProgress(t('progress.build'), 1);
      else if (m.total) showProgress(t('progress.parse', { p: Math.round((100 * (m.done ?? 0)) / m.total) }), (m.done ?? 0) / m.total);
    } else if (m.type === 'choose') {
      $('progress').hidden = true;
      chooseMap(m.entries, m.name);
    } else if (m.type === 'done') {
      $('progress').hidden = true;
      fileSize = m.size;
      fileName = m.name || fileName;
      parseMs = m.ms;
      worker?.terminate();
      worker = null;
      void setReplay(m.replay);
    } else {
      $('progress').hidden = true;
      worker?.terminate();
      worker = null;
      showError(m.code === 'format' ? t('err.format') : m.code === 'unsupported' && /archives/.test(m.message) ? t('err.archive') : t('err.generic', { error: m.message }));
    }
  };
  worker.onerror = (e) => { $('progress').hidden = true; showError(t('err.worker', { error: e.message })); };
  const msg: WorkerIn = { type: 'parse', data, name, sampleRate: 8 };
  worker.postMessage(msg, [data]);
}

/** an archive with several maps (an HLTV series): which one to open */
function chooseMap(entries: DemoEntry[], archive: string): void {
  const dlg = $('dlgMaps') as HTMLDialogElement, list = $('mapsList');
  $('mapsArchive').textContent = archive;
  clear(list);
  entries.forEach((e, i) => {
    const map = mapOfEntry(e.name);
    const b = h('button', { class: 'map-pick' }, h('b', { text: `${i + 1}. ${map || e.name.split(/[\\/]/).pop()}` }), h('span', { class: 'muted', text: ` ${e.name.split(/[\\/]/).pop()} · ${(e.size / 1048576).toFixed(0)} MB` }));
    b.addEventListener('click', () => {
      dlg.close();
      showProgress(t('progress.unpack'), null);
      const msg: WorkerIn = { type: 'pick', entry: e.name, sampleRate: 8 };
      worker?.postMessage(msg);
    });
    list.append(b);
  });
  dlg.onclose = () => { if ($('progress').hidden && !rep) { worker?.terminate(); worker = null; } };
  dlg.showModal();
}

// ---------- sounds ----------
const sound = new SoundPlayer();
const SND_KEY = 'dv.sound';
try { const v = JSON.parse(localStorage.getItem(SND_KEY) ?? '{}') as { v?: number; m?: boolean }; sound.setVolume(v.v ?? 0.6, !!v.m); } catch { /* defaults */ }
const volInp = $('vol') as HTMLInputElement;
volInp.value = String(sound.volume);
function syncSound(): void {
  $('btnSound').textContent = sound.muted ? '🔇' : '🔊';
  try { localStorage.setItem(SND_KEY, JSON.stringify({ v: sound.volume, m: sound.muted })); } catch { /* ignore */ }
}
syncSound();
$('btnSound').addEventListener('click', () => { sound.setVolume(sound.volume, !sound.muted); sound.resume(); syncSound(); });
volInp.addEventListener('input', () => { sound.setVolume(Number(volInp.value), false); sound.resume(); syncSound(); });
let soundFrom = 0;

async function initSounds(r: Replay): Promise<void> {
  const set = soundSet(r.info.game);
  const idx = await packIndex();
  sound.useSet(set, idx?.sounds[set]);
  sound.preload(Object.keys(idx?.sounds[set] ?? {}));
}

function listener(): Listener {
  if (rep && radar.follow !== null) {
    const p = playerAt(rep, radar.fp ? radar.eyeId ?? radar.follow : radar.follow, time);
    if (p) return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, id: p.id };
  }
  return { x: radar.cx, y: radar.cy, z: 0, yaw: null };
}

/** sounds of what happened since the last frame (only in normal playback: no bursts on seeks and at high speed) */
function playSounds(): void {
  if (!rep) return;
  const from = soundFrom;
  soundFrom = time;
  if (!playing || speed > 4 || time <= from || time - from > 1) return;
  const L = listener();
  for (const s of cuesBetween(from, time)) sound.play(s.id, s.pos, L, s.gain, s.range, atPlayer(s) ? s.player : undefined);
}

/** everything that sounds in (from, to]: game sounds and the beeps of the planted bomb (each second) */
function cuesBetween(from: number, to: number): SoundCue[] {
  if (!rep) return [];
  const out = soundsBetween(rep, detonations(rep), from, to);
  for (let s = Math.floor(from) + 1; s <= to; s++) {
    const b = bombAt(rep, s);
    if (b && b.state === 'planted') out.push({ id: 'c4_beep', t: s, pos: b.pos, gain: 0.5, kind: 'bomb', label: 'c4' });
  }
  return out;
}
/** what a window's followed player hears (for its sound lines); the active window's player is the one heard */
function paneListener(r: Radar): Listener | null {
  if (!rep || r.follow === null) return null;
  const p = playerAt(rep, r.fp ? r.eyeId ?? r.follow : r.follow, time);
  return p ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw, id: p.id } : null;
}

// ---------- what the followed player hears: the last sounds with who, what, how far and from where ----------
let lastLog = 0, slogKey = '';
function updateSoundLog(force = false): void {
  const box = $('soundLog');
  const L = paneListener(radar);
  if (!rep || !L || !opts.soundViz) { box.hidden = true; return; }
  const now = performance.now();
  if (!force && now - lastLog < 150) return;
  lastLog = now;
  box.hidden = false;
  const cues = cuesBetween(time - 4, time).filter((c) => c.pos && c.kind !== 'radio').reverse();
  // the panel changes only when sounds come and go (and the age column every 0.5 s)
  const key = `${getLang()}|${L.id}|${Math.floor(time * 2)}|${cues.slice(0, 12).map((c) => `${c.id}@${c.t}`).join(',')}`;
  if (key === slogKey && !force) return;
  slogKey = key;
  clear(box);
  box.append(h('div', { class: 'sl-head', text: t('slog.title', { n: rep.players[L.id!]?.name ?? '' }) }));
  let n = 0;
  for (const c of cues) {
    if (n >= 7) break;
    const own = atPlayer(c) && c.player === L.id;
    const sp = own ? null : spatial(c.pos!, L, cueRange(c));
    if (!own && !sp) continue;
    n++;
    const who = c.player !== undefined && c.kind !== 'death' ? rep.players[c.player]?.name ?? '?' : '';
    const team = c.player !== undefined ? playerAt(rep, c.player, c.t)?.team ?? rep.players[c.player]?.team ?? 0 : 0;
    const what = c.kind === 'shot' ? weaponLabel(c.label ?? '') : c.kind === 'nade' ? t(`g.${c.label}`) : t(`slog.${c.kind}`);
    const dx = c.pos![0] - L.x, dy = c.pos![1] - L.y, dz = c.pos![2] - L.z;
    const dist = Math.hypot(dx, dy, dz);
    const dk = own ? undefined : dirKey(L, c.pos!);
    const dir = dk ? t(`slog.${dk}`) : '';
    const floor = Math.abs(dz) > FLOOR_DZ ? (dz > 0 ? t('slog.above') : t('slog.below')) : '';
    box.append(h('div', { class: `sl-row${sp?.muffle ? ' muffled' : ''}` },
      h('span', { class: 'muted', text: `${(Math.floor((time - c.t) * 2) / 2).toFixed(1)}s` }),
      h('span', { class: `sl-what k-${c.kind}`, text: what }),
      who ? h('b', { class: teamClass(team), text: own ? t('slog.self') : who }) : null,
      own ? null : h('span', { text: `${Math.round(dist)} ${t('slog.u')}` }),
      dir ? h('span', { class: 'sl-dir', text: dir }) : null,
      floor ? h('span', { class: 'sl-floor', text: floor }) : null,
      sp?.muffle ? h('span', { class: 'muted', text: t('slog.muffled') }) : null));
  }
  if (!n) box.append(h('div', { class: 'muted', text: t('slog.none') }));
}

// ---------- map pack, 3D view, paths ----------
let pack: MapPack | null = null;
let nav: NavGraph | null = null;
let packToken = 0;

async function loadPack(r: Replay): Promise<void> {
  const token = ++packToken;
  pack = null; nav = null;
  world.teleporters = [];
  each((x) => { x.teleporters = []; });
  setLayersAll([]);
  setLevelAll(null);
  // the origin of a player above its feet: GoldSrc 36; id Tech 24 (hull −24…32; Quake II / III duck to 4)
  const id = r.info.engine === 'quake' || r.info.engine === 'quakeworld' || r.info.engine === 'quake2' || r.info.engine === 'idtech3';
  world.zOffset = r.info.engine === 'goldsrc' ? -36 : id ? -24 : 0;
  world.hull = r.info.engine === 'goldsrc' ? { stand: 72, duck: 36, r: 16, duckZ: -18 }
    : id ? { stand: 56, duck: r.info.engine === 'quake' || r.info.engine === 'quakeworld' ? 56 : 28, r: 16, duckZ: 0 } : { stand: 72, duck: 54, r: 16, duckZ: 0 };
  each((x) => { x.zOffset = world.zOffset; x.hull = world.hull; x.freeForAll = id; });
  // teleporters, tracers and projectiles are Quake things
  $('optTele').hidden = !id;
  $('optTracers').hidden = !id;
  let res: Awaited<ReturnType<typeof loadMapPack>> = null;
  try { res = await loadMapPack(r.info); } catch { res = null; }
  if (token !== packToken) return;
  const note = $('packNote');
  if (res) {
    pack = res.pack;
    world.teleporters = pack.teleporters;
    each((x) => { x.teleporters = world.teleporters; });
    nav = pack.nav.kind === 'grid' ? gridGraph(pack.nav) : areaGraph(pack.nav);
    setLevelAll(levelFromPack(pack));
    const layers: Layer[] = [];
    for (const o of pack.overviews) {
      try {
        const blob = await (await fetch('maps/' + o.file)).blob();
        layers.push({ img: await createImageBitmap(blob), params: { posX: o.posX, posY: o.posY, scale: o.scale }, w: o.w, h: o.h, zMin: o.zMin ?? -1e9, zMax: o.zMax ?? 1e9 });
      } catch { /* image missing */ }
    }
    // no radar image in the pack (the Quake games): drawn here from the level mesh
    if (!layers.length && pack.mesh && pack.nav.kind === 'grid') {
      await new Promise((r) => setTimeout(r, 0));
      const rad = meshRadar(pack);
      if (rad) {
        try {
          layers.push({ img: await createImageBitmap(new ImageData(rad.rgba, rad.w, rad.h)), params: { posX: rad.posX, posY: rad.posY, scale: rad.scale }, w: rad.w, h: rad.h, zMin: -1e9, zMax: 1e9 });
        } catch { /* no picture: the walk map stays */ }
      }
    }
    if (token !== packToken) return;
    setLayersAll(layers);
    const label = packGameTitle(pack.game) + (res.entry.version ? ` ${res.entry.version}` : '');
    note.textContent = t('pack.note', { game: label }) + ' · ' + t(`pack.${res.match}`);
    note.title = t(`pack.${res.match}.tip`);
    note.classList.toggle('approx', res.match === 'approx');
  } else {
    nav = movesGraph(r);
    setLevelAll(levelFromGraph(nav));
    note.textContent = t('pack.none');
    note.title = '';
    note.classList.remove('approx');
  }
  note.hidden = false;
  updatePath(true);
  redraw();
}


/** top / 3D / eyes for one window */
function setPaneView(p: Pane, m: '2d' | '3d', fp: boolean, free = false): void {
  const r = p.radar;
  // the free camera starts where the view looks from now (orbit or eyes)
  if (free && m === '3d' && !r.free) r.enterFree();
  r.free = free && m === '3d';
  if (r.free) fp = false;
  r.freeHint = t('free.hint');
  r.lostText = t('view3d.lost');
  if (m === '3d') {
    if (!r.setMode('3d', p.gl)) { showError(`${t('view3d.nogl')}${r.glError ? ` — ${r.glError}` : ''}`, 'view3d.err'); return; }
  } else r.setMode('2d');
  // eyes need a player: the followed or highlighted one, else the alive player nearest to the view center
  if (fp && m === '3d' && r.follow === null) {
    const id = r.highlight ?? autoPick(r);
    if (id === null) { showError(t('fp.none')); fp = false; } else { r.follow = id; r.highlight = id; }
  }
  r.fp = fp && m === '3d';
  panes.save();
  if (p === panes.active) syncViewBar();
  updateBoard(true);
  redraw();
}

/** the alive player nearest to the window's view center (first person without a chosen player) */
function autoPick(r: Radar): number | null {
  if (!rep) return null;
  let best: number | null = null, bd = Infinity;
  for (const pl of rep.players) {
    const s = playerAt(rep, pl.id, time);
    if (!s || !(s.flags & PF.Alive) || (s.team !== 2 && s.team !== 3)) continue;
    const d = Math.hypot(s.x - r.cx, s.y - r.cy);
    if (d < bd) { bd = d; best = pl.id; }
  }
  return best;
}

/** next / previous alive player for the active window (first person: [ and ]) */
function cyclePlayer(d: 1 | -1): void {
  if (!rep) return;
  const alive = rep.players.filter((pl) => { const s = playerAt(rep!, pl.id, time); return !!s && !!(s.flags & PF.Alive) && (s.team === 2 || s.team === 3); })
    .sort((a, b) => (playerAt(rep!, a.id, time)!.team - playerAt(rep!, b.id, time)!.team) || a.name.localeCompare(b.name));
  if (!alive.length) return;
  const i = alive.findIndex((pl) => pl.id === radar.follow);
  const n = alive[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + alive.length) % alive.length]!;
  radar.follow = n.id; radar.highlight = n.id;
  panes.save();
  updateBoard(true);
  redraw();
}

function setViewMode(m: '2d' | '3d'): void { setPaneView(panes.active, m, false); }
function setFree(on: boolean): void { setPaneView(panes.active, on ? '3d' : radar.mode, false, on); }
$('btnFree').addEventListener('click', () => setFree(!radar.free || radar.mode !== '3d'));

// free camera flight: keys held (WASD, Q/E, Shift faster, Alt slower) move the active window's camera every frame
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']);
const held = new Set<string>();
let flyAt = 0, flying = false;
function fly(now: number): void {
  if (!held.size || !radar.free || radar.mode !== '3d') { flying = false; return; }
  const dt = Math.min(0.1, (now - flyAt) / 1000);
  flyAt = now;
  const v = 550 * (held.has('Shift') ? 3 : 1) * (held.has('Alt') ? 0.3 : 1) * dt;
  const f = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
  const r = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
  const u = (held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0);
  radar.freeMove(f * v, r * v, u * v);
  redraw();
  requestAnimationFrame(fly);
}
document.addEventListener('keydown', (e) => {
  if (!radar.free || radar.mode !== '3d') return;
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.key === 'Shift') held.add('Shift');
  if (e.key === 'Alt') { held.add('Alt'); e.preventDefault(); }
  if (!FLY_KEYS.has(e.code) || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  held.add(e.code);
  if (!flying) { flying = true; flyAt = performance.now(); requestAnimationFrame(fly); }
});
document.addEventListener('keyup', (e) => { held.delete(e.code); if (e.key === 'Shift') held.delete('Shift'); if (e.key === 'Alt') held.delete('Alt'); });
window.addEventListener('blur', () => held.clear());
$('btnTop').addEventListener('click', () => setViewMode('2d'));
$('btn3d').addEventListener('click', () => setViewMode('3d'));
/** X-ray of the active window (the View menu sets the default for all) */
function setXray(on: boolean): void {
  radar.xray = on;
  panes.save();
  syncViewBar();
  redraw();
}
function setFp(on: boolean): void { setPaneView(panes.active, on ? '3d' : radar.mode, on); }
/** the view bar shows the active window's state */
function syncViewBar(): void {
  $('btnTop').classList.toggle('on', radar.mode === '2d');
  $('btn3d').classList.toggle('on', radar.mode === '3d' && !radar.fp && !radar.free);
  $('btnFp').classList.toggle('on', radar.fp);
  $('btnFree').classList.toggle('on', radar.free && radar.mode === '3d');
  $('btnXray').classList.toggle('on', radar.xray ?? opts.xray);
}
$('btnFp').addEventListener('click', () => setFp(!radar.fp));
$('btnXray').addEventListener('click', () => { if (radar.mode !== '3d') setViewMode('3d'); setXray(!(radar.xray ?? opts.xray)); });
$('btnResetCam').addEventListener('click', () => { radar.follow = null; radar.fit(); redraw(); });

/** Ctrl+click: the first point is a player (the start); then players, weapons on the ground or the bomb, in order */
const MAX_TARGETS = 4;
function toggleTarget(tg: PathTarget | null): void {
  if (!tg || !rep) return;
  const list = shared.targets;
  const i = list.findIndex((x) => sameTarget(x, tg));
  if (i >= 0) list.splice(i, 1);
  else {
    if (list.length >= MAX_TARGETS) list.splice(0);
    // a route starts at a player
    if (!list.length && tg.k !== 'p') { routeNote = t('path.first'); updatePath(true); return; }
    list.push(tg);
  }
  routeNote = '';
  updatePath(true);
  updateBoard(true);
  redraw();
}
let routeNote = '';

$('pathSwap').addEventListener('click', () => {
  // only routes that start and end at players can be turned around
  const l = shared.targets;
  if (l.length >= 2 && l[l.length - 1]!.k === 'p') { l.reverse(); updatePath(true); redraw(); }
});
$('pathClose').addEventListener('click', () => { shared.targets.splice(0); routeNote = ''; updatePath(true); updateBoard(true); redraw(); });

let lastPathAt = 0, lastPathKey = '';
function fmtSec(s: number): string { return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${(s % 60).toFixed(0).padStart(2, '0')}`; }

/** where a route point is now (null: dead player, gone item, no bomb) */
function targetPos(tg: PathTarget): [number, number, number] | null {
  if (!rep) return null;
  if (tg.k === 'p') {
    const p = playerAt(rep, tg.id, time);
    return p && p.flags & PF.Alive ? [p.x, p.y, radar.feet(p)] : null;
  }
  if (tg.k === 'item') {
    const it = rep.items.find((x) => x.t0 === tg.t0 && x.name === tg.name);
    return it && it.t0 <= time && time < it.t1 ? tg.pos : null;
  }
  const b = bombAt(rep, time);
  if (!b) return null;
  if (b.state === 'carried' && b.carrier !== undefined) {
    const p = playerAt(rep, b.carrier, time);
    return p ? [p.x, p.y, radar.feet(p)] : b.pos;
  }
  return b.pos;
}

function targetName(tg: PathTarget): string {
  if (tg.k === 'p') return rep?.players[tg.id]?.name ?? '?';
  if (tg.k === 'item') return tg.name === 'defuser' ? t('path.kit') : weaponLabel(tg.name);
  return t('path.bomb');
}

function updatePath(force = false): void {
  const panel = $('pathPanel'), body = $('pathBody');
  const list = shared.targets;
  if (!rep || (!list.length && !routeNote)) { panel.hidden = true; shared.path = null; return; }
  panel.hidden = false;
  $('pathTitle').textContent = list.length ? list.map(targetName).join(' → ') : '';
  ($('pathSwap') as HTMLButtonElement).disabled = !(list.length >= 2 && list[list.length - 1]!.k === 'p');
  if (list.length < 2) { shared.path = null; clear(body); body.append(h('div', { class: 'note', text: routeNote || t('path.hint') })); return; }
  const now = performance.now();
  const start = list[0]!.k === 'p' ? playerAt(rep, list[0]!.id, time) : null;
  const pts = list.map(targetPos);
  const key = pts.map((p) => (p ? p.map((v) => Math.round(v / 8)).join(',') : 'x')).join(';') + (start?.weapon ?? '') + Math.floor(time * 4);
  if (!force && (key === lastPathKey || now - lastPathAt < 150)) return;
  lastPathAt = now; lastPathKey = key;
  clear(body);
  const dead = pts.findIndex((p) => !p);
  if (!start || dead >= 0 || !nav) {
    shared.path = null;
    body.append(h('div', { class: 'note', text: !nav ? '…' : t('path.gone', { n: targetName(list[Math.max(0, dead)]!) }) }));
    return;
  }
  const v = runSpeed(rep.info.game, start.weapon);
  const legs: PathResult[] = [];
  for (let i = 1; i < pts.length; i++) {
    const r = findPath(nav, pts[i - 1]!, pts[i]!, v);
    if (!r) { shared.path = null; body.append(h('div', { class: 'note', text: t('path.none') })); return; }
    legs.push(r);
  }
  const sum = (f: (r: PathResult) => number) => legs.reduce((a, r) => a + f(r), 0);
  const total: PathResult = {
    points: legs.flatMap((r, i) => (i ? r.points.slice(1) : r.points)),
    kinds: legs.flatMap((r, i) => (i ? r.kinds.slice(1) : r.kinds)),
    length: sum((r) => r.length), horizontal: sum((r) => r.horizontal), climb: sum((r) => r.climb), descent: sum((r) => r.descent),
    run: sum((r) => r.run), walk: sum((r) => r.walk), speed: v,
  };
  shared.path = total;
  const n0 = (x: number) => String(Math.round(x));
  const rows = [
    h('tr', null, h('td', { text: t('path.len') }), h('td', { text: t('path.len.v', { d: n0(total.length), h: n0(total.horizontal), up: n0(total.climb), down: n0(total.descent) }) })),
    h('tr', null, h('td', { text: t('path.run') }), h('td', { class: 'big', text: fmtSec(total.run) })),
    h('tr', null, h('td', { text: t('path.walk') }), h('td', { class: 'big', text: fmtSec(total.walk) })),
  ];
  if (legs.length > 1) legs.forEach((r, i) => rows.push(h('tr', { class: 'leg' },
    h('td', { text: `${i + 1}→${i + 2} ${targetName(list[i + 1]!)}` }), h('td', { text: `${n0(r.length)} · ${fmtSec(r.run)} / ${fmtSec(r.walk)}` }))));
  body.append(h('table', null, h('tbody', null, ...rows)));
  // the bomb at the end: can the player get there and defuse in time?
  const last = list[list.length - 1]!;
  const bomb = last.k === 'bomb' ? bombAt(rep, time) : null;
  if (bomb && bomb.state === 'planted') {
    const left = bomb.explode - time;
    const kitOnWay = list.some((x) => x.k === 'item' && x.name === 'defuser');
    const kit = (start.flags & PF.Defuser) !== 0 || kitOnWay;
    const ct = start.team === 3;
    const box = h('div', { class: 'bombcalc' });
    box.append(h('div', { text: t(bomb.exact ? 'path.c4left' : 'path.c4left.est', { s: left.toFixed(1) }) }));
    if (ct) {
      const def = kit ? DEFUSE.kit : DEFUSE.noKit;
      box.append(h('div', { class: 'note', text: t(kit ? (kitOnWay && !(start.flags & PF.Defuser) ? 'path.def.pick' : 'path.def.kit') : 'path.def.nokit', { s: def }) }));
      for (const [mode, tm] of [['run', total.run], ['walk', total.walk]] as const) {
        const spare = left - tm - def;
        box.append(h('div', { class: spare >= 0 ? 'ok' : 'bad', text: t(spare >= 0 ? 'path.c4.ok' : 'path.c4.late', { m: t(`path.${mode}`), s: Math.abs(spare).toFixed(1) }) }));
      }
    } else {
      const spare = left - total.run;
      box.append(h('div', { class: 'note', text: t('path.c4.t', { s: spare.toFixed(1) }) }));
    }
    body.append(box);
  } else if (bomb && bomb.state !== 'planted') {
    body.append(h('div', { class: 'note', text: t('path.c4.notplanted') }));
  }
  body.append(h('div', { class: 'note', text: t('path.speed', { w: start.weapon ? weaponLabel(start.weapon) : '—', v: n0(v), wv: n0(v * WALK_FACTOR) }) }),
    h('div', { class: 'note', text: t(`path.src.${nav.source}`) }));
}

async function setReplay(r: Replay): Promise<void> {
  rep = r;
  // what the players could know belongs to the previous demo
  sightCache.clear(); knowCache.clear(); infoCache = null; infoPlayer = null; statsRound = null;
  shared.targets.splice(0);
  routeNote = '';
  shared.path = null;
  time = r.rounds[0]?.start ?? 0;
  $('start').hidden = true;
  $('hud').hidden = false;
  $('infoCard').hidden = false;
  $('board').hidden = false;
  for (const id of ['btnPlay', 'btnBack', 'btnFwd', 'btnPrev', 'btnNext', 'speed', 'btnOverview', 'btnInfo']) ($(id) as HTMLButtonElement).disabled = false;
  $('demoTitle').textContent = fileName;
  document.title = `${r.info.map || fileName} — Demo Viewer`;
  world.rep = r;
  each((x) => x.setReplay(r));
  const confs = panes.list.map((p) => ({ ...p.conf }));
  panes.list.forEach((p, i) => restorePane(p, confs[i]));
  timeline.setReplay(r);
  fillInfo();
  buildEvents();
  updateBoard(true);
  await restoreOverview();
  $('viewBar').hidden = false;
  void loadPack(r);
  void initSounds(r);
  if (r.warnings.some((w) => w.includes('not decoded yet'))) showError(t('warn.legacy'));
  redraw();
}

// ---------- info ----------
function fillInfo(): void {
  if (!rep) return;
  const i = rep.info;
  $('infoMap').textContent = i.map || '—';
  $('infoGame').textContent = gameTitle(i);
  const rows: [string, string][] = [
    ['info.server', i.server], ['info.client', i.client], ['info.duration', clock(i.duration)],
    ['info.tickrate', i.tickRate ? String(i.tickRate) : ''], ['info.rounds', String(rep.rounds.length)],
    ['info.players', String(rep.players.filter((p) => !p.bot || true).length)],
    ['info.format', `${i.format} ${i.demoProtocol}/${i.netProtocol}`],
  ];
  const list = $('infoList');
  clear(list);
  for (const [k, v] of rows) if (v) list.append(h('dt', { text: t(k) }), h('dd', { title: v, text: v }));
  const lines = [
    `${t('info.file')}: ${fileName} (${(fileSize / 1048576).toFixed(1)} MB)`,
    `${t('info.format')}: ${i.format}, ${t('info.protocol')} ${i.demoProtocol}/${i.netProtocol}${i.build ? `, ${t('info.build')} ${i.build}` : ''}`,
    `${t('info.game')}: ${gameTitle(i)} (${i.gameDir})`,
    `${t('info.map')}: ${i.map}`, `${t('info.server')}: ${i.server}`, `${t('info.client')}: ${i.client}${i.hltv ? ` (${t('misc.hltv')})` : ''}`,
    `${t('info.duration')}: ${clock(i.duration)}, ${t('info.ticks')}: ${i.ticks}, ${t('info.tickrate')}: ${i.tickRate}`,
    `${t('info.rounds')}: ${rep.rounds.length}, ${t('info.players')}: ${rep.players.length}`,
    t('info.parsed', { s: (parseMs / 1000).toFixed(2) }),
    ...Object.entries(i.extra ?? {}).map(([k, v]) => `${k}: ${v}`),
  ];
  if (rep.warnings.length) lines.push('', `${t('info.warnings')}:`, ...rep.warnings.map((w) => `  ${w}`));
  $('infoText').textContent = lines.join('\n');
}
$('btnInfo').addEventListener('click', () => ($('dlgInfo') as HTMLDialogElement).showModal());

// ---------- scoreboard ----------
const GRENADE_OF: Record<string, GrenadeKind> = { hegrenade: 'he', flashbang: 'flash', smokegrenade: 'smoke', molotov: 'molotov', incgrenade: 'molotov', decoy: 'decoy' };
const KIND_ORDER: Record<string, number> = { rifle: 0, sniper: 0, smg: 0, shotgun: 0, mg: 0, pistol: 1, other: 2, grenade: 3, bomb: 4 };

/** the carried items of a player: guns (the one in hands highlighted), grenades as colored marks, bomb, kit, armor, money */
/** Quake weapons from the weakest */
const WEAPON_RANK = ['axe', 'shotgun', 'super_shotgun', 'nailgun', 'super_nailgun', 'grenade_launcher', 'rocket_launcher', 'lightning'];
function inventoryNodes(id: number, s: PlayerNow | null, alive: boolean, money = true): Node {
  const out: (Node | string)[] = [];
  const add = (n: Node): void => { out.push(n); };
  const inv = rep ? inventoryAt(rep, id, time) : null;
  if (alive && s && rep && isArena(rep)) {
    // Quake: the weapons carried (the one in hand marked), the armour by colour with its value, powerups
    const ws = (inv ?? []).filter((n) => !ITEM_SHORT[n] && n !== 'axe' && !n.endsWith('_key'));
    if (!ws.includes(s.weapon) && s.weapon) ws.push(s.weapon);
    for (const n of ws.sort((a, b) => WEAPON_RANK.indexOf(a) - WEAPON_RANK.indexOf(b))) add(h('span', { class: `it${n === s.weapon ? ' act' : ''}`, title: weaponLabel(n), text: weaponShort(n) }));
    const arm = (inv ?? []).find((n) => n.endsWith('_armor'));
    if (s.armor > 0) add(h('span', { class: `it arm ${arm ?? ''}`, title: arm ? t(`item.${arm}`) : t('inv.armor'), text: `${arm ? ITEM_SHORT[arm] : 'A'} ${s.armor}` }));
    for (const n of inv ?? []) if (['quad', 'pentagram', 'ring', 'biosuit'].includes(n)) add(h('span', { class: `it pw ${n}`, title: t(`item.${n}`), text: ITEM_SHORT[n] ?? n }));
    if (!out.length) out.push('\u00a0');
    return frag(...out);
  }
  if (alive && s) {
    if (inv) {
      const items = inv.filter((n) => n !== 'knife' && n !== 'defuser')
        .sort((a, b) => (KIND_ORDER[weaponKind(a)] ?? 2) - (KIND_ORDER[weaponKind(b)] ?? 2) || a.localeCompare(b));
      for (const n of items) {
        const gk = GRENADE_OF[n];
        if (gk) add(h('i', { class: `gk ${gk}${n === s.weapon ? ' act' : ''}`, title: weaponLabel(n), text: GRENADE_MARK[gk] }));
        else add(h('span', { class: `it${n === s.weapon ? ' act' : ''}${n === 'c4' ? ' c4' : ''}`, text: weaponLabel(n) }));
      }
    } else if (s.weapon) add(h('span', { class: 'it act', text: weaponLabel(s.weapon) }));
    if (s.flags & PF.Defuser) add(h('span', { class: 'it kit', title: t('inv.kit'), text: 'Kit' }));
    if (s.armor > 0) add(h('span', { class: 'it arm', title: t(s.flags & PF.Helmet ? 'inv.helmet' : 'inv.armor'), text: s.flags & PF.Helmet ? 'A+H' : 'A' }));
  }
  if (money && s && s.money) add(h('span', { class: 'money', text: `$${s.money}` }));
  if (!out.length) out.push('\u00a0');
  return frag(...out);
}

let lastBoard = 0, boardKey = '';
function updateBoard(force = false): void {
  if (!rep) return;
  const now = performance.now();
  if (!force && now - lastBoard < 250) return;
  lastBoard = now;
  const stats = statsAt(rep, time);
  // rebuild the table only when something shown in it changed (rebuilding forces style and layout work)
  const sig: (string | number)[] = [getLang(), radar.follow ?? -1, pathIds().join(','), ...scoreAt(time), teamNameAt(rep, 2, time), teamNameAt(rep, 3, time),
    isArena(rep) ? arenaStatsAt(rep, time).map((a) => `${a.frags}/${a.deaths}/${a.suicides}`).join(',') : ''];
  for (const p of rep.players) {
    const s = playerAt(rep, p.id, time), st = stats[p.id]!;
    const bl = s && s.flags & PF.Alive ? blindAt(rep, p.id, time) : null;
    sig.push(p.id, s ? `${s.team}|${s.flags & (PF.Alive | PF.Bomb | PF.Defuser | PF.Helmet | PF.Air | PF.Ducking)}|${s.hp}|${s.armor}|${s.money}|${s.weapon}` : '-',
      (inventoryAt(rep, p.id, time) ?? []).join(','), `${st.kills}/${st.deaths}/${st.assists}/${st.hs}`, bl ? bl.left.toFixed(1) : '');
  }
  const key = sig.join(';');
  if (key === boardKey && !force) return;
  boardKey = key;
  const groups: Record<'2' | '3' | '0', number[]> = { 2: [], 3: [], 0: [] };
  for (const p of rep.players) {
    const s = playerAt(rep, p.id, time);
    // out of view but on a team now (POV demos: the recorder does not see everyone)
    const nowTeam = rep.tracks[p.id]!.team[frameAt(rep.frames, time)] ?? 0;
    const team = (s?.team || nowTeam || p.team) as TeamId;
    if (!s && !stats[p.id]!.kills && !stats[p.id]!.deaths && nowTeam !== 2 && nowTeam !== 3) continue;
    (team === 2 || team === 3 ? groups[team] : groups[0]).push(p.id);
  }
  const r = roundAt(rep, time);
  const sc = scoreAt(time);
  // Quake: frags (the scoreboard), deaths, suicides and team kills, efficiency
  const ar = isArena(rep) ? arenaStatsAt(rep, time) : null;
  const table = (team: 2 | 3 | 0): HTMLElement | null => {
    const ids = groups[team].sort((a, b) => ar ? ar[b]!.frags - ar[a]!.frags || ar[a]!.deaths - ar[b]!.deaths : stats[b]!.kills - stats[a]!.kills || stats[a]!.deaths - stats[b]!.deaths);
    if (!ids.length) return null;
    // id Tech games: red / blue teams, and free-for-all players are not "others"
    const idg = rep!.info.engine === 'quake' || rep!.info.engine === 'quakeworld' || rep!.info.engine === 'quake2' || rep!.info.engine === 'idtech3';
    const head = idg ? (team === 2 ? t('teams.red') : team === 3 ? t('teams.blue') : groups[2].length || groups[3].length ? t('teams.other') : t('teams.players'))
      : team === 2 ? t('teams.t') : team === 3 ? t('teams.ct') : t('teams.other');
    const name = team === 2 || team === 3 ? teamNameAt(rep!, team, time) : '';
    const score = team === 2 ? sc[0] : team === 3 ? sc[1] : '';
    const body = h('tbody');
    for (const id of ids) {
      const p = rep!.players[id]!, s = playerAt(rep!, id, time), st = stats[id]!;
      const alive = !!(s && s.flags & PF.Alive);
      // alive but out of the recorder's view (POV demos): not dead, just not seen
      const fi = frameAt(rep!.frames, time), tr = rep!.tracks[id]!;
      const unseen = !s && !!(tr.flags[fi]! & PF.Alive);
      const hp = alive ? s!.hp : unseen ? tr.hp[fi]! : 0;
      const sub = inventoryNodes(id, s, alive);
      const cls = ['pl', alive ? '' : unseen ? 'unseen' : 'dead', radar.follow === id ? 'follow' : '', pathIds().includes(id) ? 'pathsel' : ''].join(' ');
      body.append(h('tr', { class: cls, data: { id }, title: unseen ? t('score.unseen') : t('score.follow.t') },
        h('td', { class: 'name' },
          h('span', { class: 'nm' }, h('button', { class: `eye${radar.follow === id ? ' on' : ''}`, title: t('follow.t'), text: radar.follow === id ? '◉' : '○' }), p.name, p.bot ? ' ' : null, p.bot ? h('span', { class: 'muted', text: t('misc.bot') }) : null, ...statusBadges(id, s, alive)),
          h('span', { class: 'weap inv' }, sub),
          h('span', { class: 'hpbar' }, h('i', { style: `width:${hp}%` }))),
        ...(ar ? [h('td', { text: String(ar[id]!.frags) }), h('td', { text: String(ar[id]!.deaths) }), h('td', { text: String(ar[id]!.suicides + ar[id]!.teamKills) }), h('td', { text: `${ar[id]!.eff}%` })]
          : [h('td', { text: String(st.kills) }), h('td', { text: String(st.deaths) }), h('td', { text: String(st.assists) }), h('td', { text: String(st.hs) })])));
    }
    return h('div', { class: 'team' },
      h('h3', { class: teamClass(team) }, h('span', { text: head + (name ? ` · ${name}` : '') }), h('span', { class: 'sc', text: String(score) })),
      h('table', null,
        h('thead', null, h('tr', null, h('th'),
          ...(ar ? [h('th', { title: t('score.f.t'), text: t('score.f') }), h('th', { title: t('score.d.t'), text: t('score.d') }),
            h('th', { title: t('score.s.t'), text: t('score.s') }), h('th', { title: t('score.eff.t'), text: t('score.eff') })]
            : [h('th', { title: t('score.k.t'), text: t('score.k') }), h('th', { title: t('score.d.t'), text: t('score.d') }),
              h('th', { title: t('score.a.t'), text: t('score.a') }), h('th', { title: t('score.hs.t'), text: t('score.hs') })]))),
        body));
  };
  const board = $('board');
  clear(board);
  board.append(frag(table(2), table(3), table(0)));
  void r;
}
/** flash blindness and stance next to the name */
function statusBadges(id: number, s: PlayerNow | null, alive: boolean): Node[] {
  if (!rep || !alive || !s) return [];
  const out: Node[] = [];
  const bl = blindAt(rep, id, time);
  if (bl) {
    const by = bl.attacker !== undefined ? ` (${rep.players[bl.attacker]?.name ?? '?'})` : '';
    out.push(h('span', { class: 'badge blind', title: t('blind.t', { s: bl.left.toFixed(1), d: bl.dur.toFixed(1), by }), text: `✷ ${bl.left.toFixed(1)}` }));
  }
  if (s.flags & PF.Air) out.push(h('span', { class: 'badge stance', title: t('stance.air'), text: '▲' }));
  else if (s.flags & PF.Ducking) out.push(h('span', { class: 'badge stance', title: t('stance.duck'), text: '▼' }));
  return out;
}

$('board').addEventListener('click', (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>('tr.pl');
  if (!tr) return;
  const id = Number(tr.dataset.id);
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); toggleTarget({ k: 'p', id }); return; }
  followInActive(radar.follow === id ? null : id);
});
/** the active window follows this player (null: nobody); first person needs someone, so it is left for nobody */
function followInActive(id: number | null): void {
  radar.follow = id;
  radar.highlight = id;
  if (id === null && radar.fp) setPaneView(panes.active, '3d', false);
  panes.save();
  updateBoard(true);
  redraw();
}


// ---------- Tab: full statistics over the view; any round can be opened; per player "what they could know" ----------
const WIN_GLYPH: Record<WinKind, string> = { elim: '✕', bomb: '✹', defuse: '✂', time: '◷', hostage: '☺', surrender: '⚑', other: '•' };
let statsShown = false, statsPinned = false, tabDownAt = 0, lastStats = 0;
/** the round shown in the window (null: the current one) and the player whose information is open */
let statsRound: number | null = null;
let infoPlayer: number | null = null;
const KNOW_KINDS: KnowKind[] = ['see', 'radar', 'smoke', 'hear', 'blind', 'hurt', 'item', 'feed', 'death'];
const knowFilter = new Set<KnowKind>(KNOW_KINDS);
function showStats(on: boolean): void {
  if (!rep) on = false;
  statsShown = on;
  if (!on) statsPinned = false;
  $('statsOverlay').hidden = !on;
  if (on) renderStats(true);
}

// knowledge is computed once per round (who saw whom) and per player
let ray: Raycaster | null = null, rayFor: LevelMesh | null = null;
const sightCache = new Map<string, Sight[]>();
const knowCache = new Map<string, Know[]>();
function knowOptions(): KnowOptions | null {
  if (!rep) return null;
  const lv = radar.levelMesh;
  if (lv !== rayFor) { rayFor = lv; ray = lv && lv.kind !== 'moves' ? new Raycaster(lv) : null; sightCache.clear(); knowCache.clear(); infoCache = null; }
  const arena = isArena(rep);
  return { fov: defaultFov(rep.info.game), sight: SIGHT, zOffset: radar.zOffset, duckZ: radar.hull.duckZ, goldsrc: rep.info.engine === 'goldsrc', ray, cues: cuesBetween,
    // Quake: no radar; without teams everyone is an enemy
    radar: !arena, ffa: arena && !rep.players.some((p) => p.team === 2 || p.team === 3) };
}
const SIGHT = 3000;
function knowOf(r: Round, id: number): Know[] {
  const o = knowOptions()!;
  // without a radar only the player's own sight counts: no need to trace everyone (Quake lives)
  const only = o.radar === false ? id : undefined;
  const sk = only === undefined ? `${r.num}` : `${r.num}:${id}`;
  let s = sightCache.get(sk);
  if (!s) { s = sightsOfRound(rep!, r, o, only); sightCache.set(sk, s); }
  const key = `${r.num}:${id}`;
  let k = knowCache.get(key);
  if (!k) { k = knowledge(rep!, r, id, s, o); knowCache.set(key, k); }
  return k;
}

function renderStats(force = false): void {
  if (!statsShown || !rep) return;
  const now = performance.now();
  if (!force && now - lastStats < 250) return;
  lastStats = now;
  const real = $('statsOverlay');
  // keep the scroll positions across redraws
  const scMain = real.querySelector('.st-main')?.scrollTop ?? 0, scInfo = real.querySelector('.kl')?.scrollTop ?? null;
  // built off the page, then only the parts that changed replace the shown ones: a full rebuild several times a second
  // relaid the whole overlay (tens of ms with a long information list) and stuttered the playback
  const box = h('div');
  nextInfo = null;
  if (isArena(rep)) renderArenaStats(box, scInfo);
  else renderRoundStats(box, scInfo);
  patchStats(real, box, scMain, nextInfo);
}
/** the information panel the last render built or kept (it is updated in place while it shows the same life / round) */
let nextInfo: HTMLElement | null = null;

/** put the new table in place of the shown one only if it differs (then its scroll is restored); the info panel stays
 * when it is the same element */
function patchStats(real: HTMLElement, next: HTMLElement, scMain: number, info: HTMLElement | null): void {
  real.classList.toggle('with-info', next.classList.contains('with-info'));
  const main = next.firstElementChild as HTMLElement;
  const old = real.querySelector<HTMLElement>(':scope > .st-main');
  if (!old) real.prepend(main);
  else if (!old.isEqualNode(main)) { old.replaceWith(main); main.scrollTop = scMain; }
  const oldInfo = real.querySelector<HTMLElement>(':scope > .st-info');
  if (oldInfo !== info) { oldInfo?.remove(); if (info) real.append(info); }
}

/** Tab for Counter-Strike: the round table, the rounds strip, kills, and what a chosen player could know */
function renderRoundStats(box: HTMLElement, scInfo: number | null): void {
  if (!rep) return;
  const cur = roundAt(rep, time);
  const sel = statsRound !== null ? rep.rounds[statsRound - 1] ?? cur : cur;
  const isCur = !!sel && sel === cur;
  // the moment the table shows: now in the current round, else the end of the chosen round
  const tEval = isCur || !sel ? time : sel.end !== undefined ? sel.end + 0.01 : (rep.rounds[sel.num]?.start ?? rep.info.duration) - 0.01;
  const { stats, rounds } = fullStatsAt(rep, tEval);
  const [st, sct] = scoreAt(tEval);
  const bomb = bombAt(rep, tEval);
  const rt = sel ? tEval - (sel.freezeEnd ?? sel.start) : 0;
  const bombTxt = bomb?.state === 'planted' ? t(bomb.exact ? 'stats.c4' : 'stats.c4.est', { s: Math.max(0, bomb.explode - tEval).toFixed(1), site: bomb.site ? ` (${bomb.site})` : '' })
    : bomb?.state === 'dropped' ? t('stats.c4.dropped') : bomb?.state === 'carried' ? t('stats.c4.carried', { n: rep.players[bomb.carrier!]?.name ?? '?' }) : '';
  const main = h('div', { class: 'st-main' });
  const head = h('div', { class: 'st-head' },
    h('b', { text: rep.info.map }), h('span', { class: 'muted', text: gameTitle(rep.info) }),
    h('span', { class: 'st-score' }, h('span', { class: 't', text: String(st) }), ' : ', h('span', { class: 'ct', text: String(sct) })),
    h('span', { text: sel ? t('play.round', { n: sel.num, total: rep.rounds.length }) : t('play.warmup') }),
    sel ? h('span', { class: 'muted', text: isCur ? (sel.freezeEnd !== undefined && time < sel.freezeEnd ? t('play.freeze') : clock(Math.max(0, rt))) : t(tEval > time ? 'stats.at.future' : 'stats.at.end', { c: clock(Math.max(0, rt)) }) }) : null,
    bombTxt ? h('span', { class: 'st-bomb', text: bombTxt }) : null,
    h('span', { class: 'sp' }),
    !isCur && cur ? h('button', { class: 'st-btn', text: t('stats.current'), onclick: () => { statsRound = null; renderStats(true); } }) : null,
    sel && !isCur ? h('button', { class: 'st-btn', text: t('stats.goround'), onclick: () => { seek(sel.start); } }) : null,
    h('button', { class: 'st-btn', title: t('stats.pin.t'), text: statsPinned ? '📌' : '📍', onclick: () => { statsPinned = !statsPinned; renderStats(true); } }),
    h('button', { class: 'st-btn', text: '✕', onclick: () => showStats(false) }));
  main.append(head);
  // rounds: winner and how; a click opens that round here (the past and the future)
  const strip = h('div', { class: 'st-rounds' });
  for (const x of rep.rounds) {
    const k = winKind(x.reason);
    const done = x.end !== undefined;
    const why = x.reason && has(`reason.${x.reason}`) ? t(`reason.${x.reason}`) : '';
    const el = h('span', { class: `rb ${done ? teamClass(x.winner ?? 0) : 'future'}${x.end !== undefined && x.end > time ? ' later' : ''}${cur?.num === x.num ? ' cur' : ''}${sel?.num === x.num ? ' sel' : ''}`,
      title: `${t('play.round', { n: x.num, total: rep.rounds.length })}${done && why ? ` — ${why}` : ''}` },
      h('small', { text: String(x.num) }), done && k ? h('i', { text: WIN_GLYPH[k] }) : null);
    el.addEventListener('click', () => { statsRound = x.num === cur?.num ? null : x.num; renderStats(true); });
    el.addEventListener('dblclick', () => seek(x.start));
    strip.append(el);
  }
  main.append(strip);
  const hasDmg = stats.some((x) => x.dmg !== null);
  const cols: [string, string][] = [['stats.player', ''], ['stats.hp', 'stats.hp.t'], ['stats.money', ''], ['stats.inv', ''],
    ['score.k', 'score.k.t'], ['score.d', 'score.d.t'], ['score.a', 'score.a.t'], ['stats.diff', 'stats.diff.t'], ['stats.hsp', 'stats.hsp.t'],
    ...(hasDmg ? [['stats.adr', 'stats.adr.t'], ['stats.ud', 'stats.ud.t']] as [string, string][] : []),
    ['stats.ef', 'stats.ef.t'], ['stats.fk', 'stats.fk.t'], ['stats.multi', 'stats.multi.t'], ['stats.nades', 'stats.nades.t'],
    ['stats.round', 'stats.round.t'], ['stats.state', '']];
  for (const team of [2, 3] as const) {
    const ids = rep.players.filter((p) => {
      const s = playerAt(rep!, p.id, tEval), x = stats[p.id]!;
      return (s?.team || p.team) === team && (!!(s && s.flags & PF.Alive) || x.kills || x.deaths || x.assists);
    }).map((p) => p.id).sort((a, b) => stats[b]!.kills - stats[a]!.kills || stats[a]!.deaths - stats[b]!.deaths);
    if (!ids.length) continue;
    const alive = ids.filter((id) => (playerAt(rep!, id, tEval)?.flags ?? 0) & PF.Alive).length;
    const money = ids.reduce((a, id) => a + (playerAt(rep!, id, tEval)?.money ?? 0), 0);
    const body = h('tbody');
    for (const id of ids) {
      const p = rep.players[id]!, s = playerAt(rep, id, tEval), x = stats[id]!;
      const al = !!(s && s.flags & PF.Alive);
      const hsp = x.kills > 0 ? Math.round((100 * x.hs) / Math.max(1, x.kills)) : 0;
      const bl = al ? blindAt(rep, id, tEval) : null;
      const state: (Node | string)[] = [];
      if (!al) state.push(h('span', { class: 'muted', text: t('stats.dead') }));
      else {
        if (bl) state.push(h('span', { class: 'badge blind', text: t('stats.blind', { s: bl.left.toFixed(1), d: bl.dur.toFixed(1) }) }));
        if (s!.flags & PF.Air) state.push(h('span', { class: 'badge stance', text: t('stance.air') }));
        else if (s!.flags & PF.Ducking) state.push(h('span', { class: 'badge stance', text: t('stance.duck') }));
        if (s!.flags & PF.Bomb) state.push(h('span', { class: 'it c4', text: 'C4' }));
      }
      const tr = h('tr', { class: `${al ? '' : 'dead'}${infoPlayer === id ? ' info' : ''}`, title: t('know.open.t') },
        h('td', { class: 'nm' }, h('button', { class: `eye${radar.follow === id ? ' on' : ''}`, title: t('follow.tab.t'), text: radar.follow === id ? '◉' : '○',
          onclick: (e) => { e.stopPropagation(); followInActive(id); renderStats(true); } }), h('span', { class: 'ib', text: 'ⓘ' }), p.name),
        h('td', null, al ? h('span', { class: 'hpv', style: `--hp:${s!.hp}%`, text: String(s!.hp) }) : '—', al && s!.armor ? h('small', { class: 'muted', text: ` ${s!.armor}${s!.flags & PF.Helmet ? 'H' : ''}` }) : null),
        h('td', { class: 'money', text: s ? `$${s.money}` : '' }),
        h('td', { class: 'weap inv' }, inventoryAtNodes(id, s, al, tEval)),
        h('td', { text: String(x.kills) }), h('td', { text: String(x.deaths) }), h('td', { text: String(x.assists) }),
        h('td', { class: x.kills - x.deaths > 0 ? 'pos' : x.kills - x.deaths < 0 ? 'neg' : '', text: (x.kills - x.deaths > 0 ? '+' : '') + String(x.kills - x.deaths) }),
        h('td', { text: `${hsp}%` }),
        ...(hasDmg ? [h('td', { text: String(Math.round((x.dmg ?? 0) / rounds)) }), h('td', { text: String(Math.round(x.utilDmg ?? 0)) })] : []),
        h('td', { title: t('stats.ef.v', { s: x.flashSec.toFixed(1), tm: x.teamFlashed }), text: String(x.flashed) }),
        h('td', { text: `${x.entry}/${x.entryDeaths}` }),
        h('td', { text: String(x.multi) }),
        h('td', { text: String(x.nades) }),
        h('td', { text: `${x.rKills}${x.rDmg !== null ? ` · ${Math.round(x.rDmg)}` : ''}` }),
        h('td', { class: 'stt' }, ...state));
      tr.addEventListener('click', () => { infoPlayer = infoPlayer === id ? null : id; statsPinned = true; renderStats(true); });
      body.append(tr);
    }
    main.append(h('div', { class: 'st-team' },
      h('h3', { class: teamClass(team) }, h('span', { text: `${team === 2 ? t('teams.t') : t('teams.ct')}${teamNameAt(rep, team, tEval) ? ` · ${teamNameAt(rep, team, tEval)}` : ''}` }),
        h('span', { class: 'muted', text: t('stats.teamline', { a: alive, n: ids.length, m: money }) })),
      h('table', null, h('thead', null, h('tr', null, ...cols.map(([k, tt]) => h('th', { text: t(k), title: tt ? t(tt) : '' })))), body)));
  }
  if (sel) {
    const list = h('div', { class: 'st-feed' });
    for (const e of rep.events) {
      if (e.t > tEval) break;
      if (e.t < sel.start || e.type !== 'kill') continue;
      list.append(h('div', null, h('span', { class: 'muted', text: clock(Math.max(0, e.t - (sel.freezeEnd ?? sel.start))) + ' ' }), eventNode(e)));
    }
    if (list.childNodes.length) main.append(h('h4', { text: t('stats.roundkills') }), list);
  }
  main.append(h('div', { class: 'muted small', text: t('stats.hint') }));
  box.append(main);
  box.classList.toggle('with-info', infoPlayer !== null && !!sel);
  nextInfo = infoPlayer !== null && sel ? infoPanel(sel, infoPlayer, scInfo) : null;
}

/**
 * Tab for the Quake games: frags, kills by weapon, deaths, suicides, efficiency, armours / mega health / powerups taken,
 * teleports; a click on a player opens what they could know in their current life (spawn to death)
 */
function renderArenaStats(box: HTMLElement, scInfo: number | null): void {
  const r = rep!;
  const a = arenaStatsAt(r, time);
  const teams = r.players.some((p) => p.team === 2 || p.team === 3);
  const [s2, s3] = scoreAt(time);
  const main = h('div', { class: 'st-main' });
  main.append(h('div', { class: 'st-head' },
    h('b', { text: r.info.map }), h('span', { class: 'muted', text: gameTitle(r.info) }),
    teams ? h('span', { class: 'st-score' }, h('span', { class: 't', text: String(s2) }), ' : ', h('span', { class: 'ct', text: String(s3) })) : null,
    h('span', { class: 'muted', text: `${clock(time)} / ${clock(r.info.duration)}` }),
    h('span', { class: 'sp' }),
    h('button', { class: 'st-btn', title: t('stats.pin.t'), text: statsPinned ? '📌' : '📍', onclick: () => { statsPinned = !statsPinned; renderStats(true); } }),
    h('button', { class: 'st-btn', text: '✕', onclick: () => showStats(false) })));
  // the weapons that killed (most kills first) and the items someone took
  const wsum = new Map<string, number>();
  for (const s of a) for (const [w, n] of Object.entries(s.weapons)) wsum.set(w, (wsum.get(w) ?? 0) + n);
  const weapons = [...wsum.entries()].sort((x, y) => y[1] - x[1]).slice(0, 7).map(([w]) => w);
  const items = KEY_ITEMS.filter((it) => a.some((s) => s.items[it]));
  const anyTele = a.some((s) => s.teleports > 0);
  const groups: (2 | 3 | 0)[] = teams ? [2, 3, 0] : [0];
  for (const team of groups) {
    const ids = r.players.filter((p) => {
      const s = playerAt(r, p.id, time);
      const tm = s?.team || p.team;
      if (tm === 1) return false;
      return (teams ? (team === 0 ? tm !== 2 && tm !== 3 : tm === team) : true) && (!!s || a[p.id]!.kills || a[p.id]!.deaths);
    }).map((p) => p.id).sort((x, y) => a[y]!.frags - a[x]!.frags || a[x]!.deaths - a[y]!.deaths);
    if (!ids.length) continue;
    const body = h('tbody');
    const sum = (f: (s: ArenaStats) => number) => ids.reduce((acc, id) => acc + f(a[id]!), 0);
    for (const id of ids) {
      const p = r.players[id]!, s = playerAt(r, id, time), x = a[id]!;
      const al = !!(s && s.flags & PF.Alive);
      const tr = h('tr', { class: `${al ? '' : 'dead'}${infoPlayer === id ? ' info' : ''}`, title: t('know.open.t') },
        h('td', { class: 'nm' }, h('button', { class: `eye${radar.follow === id ? ' on' : ''}`, title: t('follow.tab.t'), text: radar.follow === id ? '◉' : '○',
          onclick: (e) => { e.stopPropagation(); followInActive(id); renderStats(true); } }), h('span', { class: 'ib', text: 'ⓘ' }), p.name),
        h('td', null, al ? h('span', { class: 'hpv', style: `--hp:${Math.min(100, s!.hp)}%`, text: String(s!.hp) }) : '—', al && s!.armor ? h('small', { class: 'muted', text: ` ${s!.armor}` }) : null),
        h('td', { class: 'weap inv' }, inventoryAtNodes(id, s, al, time)),
        h('td', { class: 'big', text: String(x.frags) }), h('td', { text: String(x.kills) }), h('td', { text: String(x.deaths) }),
        h('td', { class: x.suicides + x.teamKills ? 'neg' : '', title: t('stats.sui.v', { s: x.suicides, tk: x.teamKills }), text: String(x.suicides + x.teamKills) }),
        h('td', { text: `${x.eff}%` }),
        ...weapons.map((w) => h('td', { class: 'muted0', text: x.weapons[w] ? String(x.weapons[w]) : '' })),
        ...items.map((it) => h('td', { text: x.items[it] ? String(x.items[it]) : '' })),
        ...(anyTele ? [h('td', { title: t('stats.tele.v', { n: x.telefrags }), text: x.teleports ? String(x.teleports) : '' })] : []),
        h('td', { class: 'stt' }, al ? null : h('span', { class: 'muted', text: t('stats.dead') })));
      tr.addEventListener('click', () => { infoPlayer = infoPlayer === id ? null : id; statsPinned = true; renderStats(true); });
      body.append(tr);
    }
    // team totals
    if (teams && team !== 0) {
      body.append(h('tr', { class: 'tot' },
        h('td', { class: 'nm', text: t('stats.total') }), h('td'), h('td'),
        h('td', { class: 'big', text: String(sum((s) => s.frags)) }), h('td', { text: String(sum((s) => s.kills)) }), h('td', { text: String(sum((s) => s.deaths)) }),
        h('td', { text: String(sum((s) => s.suicides + s.teamKills)) }), h('td'),
        ...weapons.map((w) => h('td', { text: String(sum((s) => s.weapons[w] ?? 0) || '') })),
        ...items.map((it) => h('td', { text: String(sum((s) => s.items[it] ?? 0) || '') })),
        ...(anyTele ? [h('td', { text: String(sum((s) => s.teleports) || '') })] : []), h('td')));
    }
    const head = teams ? (team === 2 ? t('teams.red') : team === 3 ? t('teams.blue') : t('teams.other')) : t('teams.players');
    const name = team === 2 || team === 3 ? teamNameAt(r, team, time) : '';
    main.append(h('div', { class: 'st-team' },
      h('h3', { class: teamClass(team) }, h('span', { text: head + (name ? ` · ${name}` : '') }), team === 2 || team === 3 ? h('span', { class: 'muted', text: String(team === 2 ? s2 : s3) }) : null),
      h('table', null, h('thead', null, h('tr', null,
        h('th', { text: t('stats.player') }), h('th', { title: t('stats.hp.t'), text: t('stats.hp') }), h('th', { text: t('stats.weapon') }),
        h('th', { title: t('score.f.t'), text: t('score.f') }), h('th', { title: t('score.k.t'), text: t('score.k') }), h('th', { title: t('score.d.t'), text: t('score.d') }),
        h('th', { title: t('score.s.t'), text: t('score.s') }), h('th', { title: t('score.eff.t'), text: t('score.eff') }),
        ...weapons.map((w) => h('th', { class: 'wcol', title: t('stats.wkills', { w: weaponLabel(w) }), text: weaponShort(w) })),
        ...items.map((it) => h('th', { class: 'icol', title: t(`item.${it}`), text: ITEM_SHORT[it] ?? it })),
        ...(anyTele ? [h('th', { title: t('stats.tele.t'), text: t('stats.tele') })] : []),
        h('th', { text: t('stats.state') }))), body)));
  }
  main.append(h('div', { class: 'muted small', text: t('stats.hint.arena') }));
  box.append(main);
  const life = infoPlayer !== null ? lifeAt(r, infoPlayer, time) : null;
  box.classList.toggle('with-info', !!life);
  nextInfo = life && infoPlayer !== null ? infoPanel(life, infoPlayer, scInfo) : null;
}

/** inventory at a moment (the scoreboard helper reads the global time) */
function inventoryAtNodes(id: number, s: PlayerNow | null, alive: boolean, tm: number): Node {
  const keep = time;
  time = tm;
  try { return inventoryNodes(id, s, alive, false); } finally { time = keep; }
}

const KNOW_ICON: Record<KnowKind, string> = { see: '👁', radar: '◎', smoke: '☁', hear: '🔊', blind: '✷', hurt: '✚', item: '⬚', feed: '☰', death: '✝' };

/** text of one piece of information */
function knowText(k: Know): Node {
  const P = (id: number | undefined, tm = k.t) => (id === undefined ? h('span', { class: 'muted', text: t('misc.world') }) : playerNode(id, tm));
  const d = (n: number | undefined) => (n === undefined ? '' : `${Math.round(n)} ${t('slog.u')}`);
  const place = [k.dist !== undefined ? d(k.dist) : '', k.dir ? t(`slog.${k.dir}`) : '', k.floor ? t(`slog.${k.floor}`) : '', k.muffled ? t('slog.muffled') : ''].filter(Boolean).join(', ');
  const span = k.t1 !== undefined && k.t1 - k.t >= 0.3 ? t('know.for', { s: (k.t1 - k.t).toFixed(1) }) : '';
  const tail = (...xs: string[]) => { const s = xs.filter(Boolean).join(' · '); return s ? h('span', { class: 'kd', text: ` ${s}` }) : null; };
  switch (k.kind) {
    case 'see': return frag(t('know.see'), ' ', P(k.other), tail(place, span, k.distMin !== undefined && k.dist !== undefined && k.distMin < k.dist - 50 ? t('know.closest', { d: d(k.distMin) }) : ''));
    case 'smoke': return frag(P(k.other), ' ', t('know.smoke'), tail(place, span));
    case 'radar': return frag(t('know.radar'), ' ', P(k.other), ' ', h('span', { class: 'muted', text: t('know.via') }), ' ', P(k.via), tail(span));
    case 'hear': {
      const w = k.what ?? '';
      const what = w.startsWith('item:') ? t(`item.${w.slice(5)}`) : w.startsWith('nade:') ? t(`g.${w.slice(5)}`) : w.startsWith('c4:') ? t(`know.c4snd.${w.slice(3)}`) : w === 'step' || w === 'jump' || w === 'land' ? t(`slog.${w}`) : weaponLabel(w);
      return frag(t('know.hear'), ' ', h('b', { text: what }), k.other !== undefined ? frag(' ', P(k.other)) : null, k.count && k.count > 1 ? ` ×${k.count}` : '', tail(place, span));
    }
    case 'blind': return frag(t('know.blind'), ' ', P(k.other), tail(t('know.for', { s: (k.duration ?? 0).toFixed(1) })));
    case 'hurt': return frag(t('know.hurt', { n: k.damage ?? 0 }), ' ', P(k.other), k.what ? ` (${weaponLabel(k.what)})` : '', tail(place));
    case 'item': return frag(t('know.item'), ' ', h('b', { text: k.what === 'c4_planted' ? t('know.c4planted') : k.what === 'c4' ? t('know.c4ground') : k.what === 'defuser' ? t('path.kit') : weaponLabel(k.what ?? '') }), tail(place));
    case 'death': return frag(t('know.death'), ' ', P(k.other), k.what ? ` (${weaponLabel(k.what)}${k.headshot ? ', HS' : ''})` : '');
    case 'feed':
      if (k.what?.startsWith('bomb:')) return frag(t(`know.bomb.${k.what.slice(5)}`), k.other !== undefined ? frag(' — ', P(k.other)) : null);
      return frag(t('know.feed'), ' ', P(k.other), ' → ', P(k.victim), k.what ? ` (${weaponLabel(k.what)}${k.headshot ? ', HS' : ''})` : '');
  }
}

/** sidebar: everything the player could know in the round, past / now / future, with jumps to the moment. While it shows
 * the same round / life, player, filters and focus it is the same element, only the states of its rows and the "now" line
 * move (a rebuild of a long list several times a second made the playback stutter) */
let infoCache: { key: string; el: HTMLElement; list: HTMLElement; rows: { k: Know; row: HTMLElement }[]; now: HTMLElement; r: Round } | null = null;
function infoPanel(r: Round, id: number, scroll: number | null): HTMLElement {
  const focus = shared.infoFocus?.id === id ? shared.infoFocus.k : null;
  const key = `${rep!.info.duration}:${r.num}:${id}:${[...knowFilter].join()}:${getLang()}:${radar.levelMesh?.kind ?? ''}:${focus ? `${focus.kind}${focus.t}` : ''}`;
  if (infoCache?.key === key && infoCache.r.end === r.end) { updateInfoRows(infoCache); return infoCache.el; }
  const box = h('aside', { class: 'st-info' });
  const p = rep!.players[id]!;
  const geo = !radar.levelMesh || radar.levelMesh.kind === 'moves' ? t('know.geo.none') : radar.levelMesh.kind === 'mesh' ? t('know.geo.mesh') : t('know.geo.nav');
  box.append(h('div', { class: 'ki-head' },
    h('b', { class: teamClass(rep!.players[id]?.team ?? 0), text: p.name }), h('span', { class: 'muted', text: r.num < 0 ? t('stats.life', { a: clock(r.start), b: clock(r.end ?? r.start) }) : t('play.round', { n: r.num, total: rep!.rounds.length }) }),
    h('span', { class: 'sp' }), h('button', { class: 'st-btn', text: '✕', onclick: () => { infoPlayer = null; shared.infoFocus = null; renderStats(true); redraw(); } })));
  box.append(h('div', { class: 'ki-note', text: t('know.note', { fov: defaultFov(rep!.info.game), sight: SIGHT, geo }) }));
  const chips = h('div', { class: 'ki-chips' });
  // Quake: no radar, smokes or flashbangs
  for (const k of KNOW_KINDS.filter((x) => !isArena(rep!) || (x !== 'radar' && x !== 'smoke' && x !== 'blind'))) {
    const c = h('button', { class: `chip${knowFilter.has(k) ? ' on' : ''}`, title: t(`know.k.${k}`), text: `${KNOW_ICON[k]} ${t(`know.k.${k}`)}` });
    c.addEventListener('click', () => { if (knowFilter.has(k)) knowFilter.delete(k); else knowFilter.add(k); renderStats(true); });
    chips.append(c);
  }
  box.append(chips);
  const list = h('div', { class: 'kl' });
  const all = knowOf(r, id).filter((k) => knowFilter.has(k.kind));
  const base = r.freezeEnd ?? r.start;
  const now = h('div', { class: 'k-now' });
  const rows = all.map((k) => {
    const go = h('button', { class: 'k-go', title: t('know.go.t'), text: '⏵' });
    go.addEventListener('click', (e) => { e.stopPropagation(); jumpTo(id, k); });
    const row = h('div', { class: '' },
      h('span', { class: 'k-t', text: clock(Math.max(0, k.t - base)) }), h('span', { class: 'k-i', text: KNOW_ICON[k.kind] }), h('span', { class: 'k-x' }, knowText(k)), go);
    row.addEventListener('click', () => jumpTo(id, k));
    list.append(row);
    return { k, row };
  });
  if (!all.length) list.append(h('div', { class: 'muted', text: t('know.none') }));
  box.append(list);
  infoCache = { key, el: box, list, rows, now, r };
  updateInfoRows(infoCache);
  // first open: the "now" line in view; later: where the user scrolled
  requestAnimationFrame(() => {
    if (scroll !== null) list.scrollTop = scroll;
    else if (now.isConnected) list.scrollTop = now.offsetTop - list.offsetTop - list.clientHeight / 2;
  });
  return box;
}

/** past / now / future of each row and the "now" line before the first future one; only what changed is touched */
function updateInfoRows(c: NonNullable<typeof infoCache>): void {
  const { r, rows, list, now } = c;
  const focus = shared.infoFocus?.k;
  const inRound = time >= r.start && time <= (r.end ?? Infinity) + 0.5;
  let firstFuture: HTMLElement | null = null;
  for (const { k, row } of rows) {
    const state = k.t > time ? 'future' : k.t1 !== undefined && time <= k.t1 ? 'now' : 'past';
    if (state === 'future' && !firstFuture) firstFuture = row;
    const cls = `k-row ${state} k-${k.kind}${focus === k ? ' focus' : ''}`;
    if (row.className !== cls) row.className = cls;
  }
  if (!inRound) { now.remove(); return; }
  const txt = t('know.now', { c: clock(Math.max(0, time - (r.freezeEnd ?? r.start))) });
  if (now.textContent !== txt) now.textContent = txt;
  if (firstFuture) { if (now.nextSibling !== firstFuture) list.insertBefore(now, firstFuture); }
  else if (rows.length ? list.lastChild !== now : list.firstChild !== now) { if (rows.length) list.append(now); else list.prepend(now); }
}

/** go to the moment the information came: follow the player, show it in their view cone */
function jumpTo(id: number, k: Know): void {
  radar.follow = id;
  radar.highlight = id;
  shared.infoFocus = { id, k, fov: defaultFov(rep!.info.game), sight: SIGHT };
  showStats(false);
  seek(Math.max(0, k.t - 0.6));
  updateBoard(true);
}

/** [T, CT] score at time t: the score after the last finished round */
function scoreAt(tm: number): [number, number] {
  if (!rep) return [0, 0];
  // games without rounds (Quake team modes): the team scores the demo sent
  if (!rep.rounds.length) return teamScoresAt(rep, tm) ?? [0, 0];
  let s: [number, number] = [0, 0];
  for (const r of rep.rounds) if (r.end !== undefined && r.end <= tm) s = [r.scoreT, r.scoreCT];
  return s;
}

// ---------- events ----------
let eventEls: { t: number; el: HTMLElement }[] = [];
function playerNode(id: number | undefined, tm?: number): Node {
  if (id === undefined || !rep) return h('span', { class: 'muted', text: t('misc.world') });
  const s = tm !== undefined ? playerAt(rep, id, tm) : null;
  const team = s?.team ?? rep.players[id]?.team ?? 0;
  return h('b', { class: teamClass(team), text: rep.players[id]?.name ?? '?' });
}

function eventNode(e: ReplayEvent): Node | null {
  switch (e.type) {
    case 'kill': {
      const k = e.killer !== undefined && e.killer !== e.victim ? playerNode(e.killer, e.t - 0.01) : null;
      return frag(k, k ? ' ' : null, h('span', { class: 'w', text: weaponLabel(e.weapon) }), e.headshot ? ' ' : null, e.headshot ? h('span', { class: 'hs', text: 'HS' }) : null, ' ', playerNode(e.victim, e.t - 0.01));
    }
    case 'round_end': {
      const reason = e.reason && has(`reason.${e.reason}`) ? ` — ${t(`reason.${e.reason}`)}` : '';
      return frag(h('b', { class: teamClass(e.winner), text: t(`ev.win.${e.winner === 2 || e.winner === 3 ? e.winner : 0}`) }), reason,
        e.scoreT !== undefined ? ' ' : null, e.scoreT !== undefined ? h('span', { class: 'muted', text: `${e.scoreT}:${e.scoreCT}` }) : null);
    }
    case 'bomb':
      if (e.action === 'exploded') return h('b', { class: 't', text: t('ev.exploded') });
      return frag(playerNode(e.player, e.t), ' ', t(`ev.${e.action}`));
    case 'chat': return frag(playerNode(e.player), ': ', e.text);
    case 'blind': return frag(h('span', { class: 'gk flash', text: 'F' }), ' ', playerNode(e.attacker, e.t), ' ', t('ev.blinded'), ' ', playerNode(e.player, e.t), ' ', h('span', { class: 'muted', text: t('ev.blind.s', { s: e.duration.toFixed(1) }) }));
    case 'player':
      if (e.action === 'team') return frag(playerNode(e.player), ' ', t('ev.team', { team: e.team === 2 ? t('teams.t') : e.team === 3 ? t('teams.ct') : t('teams.other') }));
      return frag(playerNode(e.player), ' ', t(`ev.${e.action}`));
    default: return null;
  }
}

function buildEvents(): void {
  const box = $('events');
  clear(box);
  eventEls = [];
  if (!rep) return;
  const frag = document.createDocumentFragment();
  let n = 0;
  for (const e of rep.events) {
    if (e.type === 'round_start') {
      const sep = h('div', { class: 'round-sep' }, h('span', { text: t('events.round', { n: e.round }) }), h('span', { text: clock(e.t) }));
      sep.addEventListener('click', () => seek(e.t));
      frag.append(sep);
      continue;
    }
    const show = filter === 'all' ? e.type !== 'hurt' && e.type !== 'grenade' && e.type !== 'freeze_end' && e.type !== 'text' && e.type !== 'shot' && (e.type !== 'blind' || e.duration >= 0.8)
      : filter === 'kills' ? e.type === 'kill' || e.type === 'round_end' || (e.type === 'bomb' && (e.action === 'planted' || e.action === 'defused' || e.action === 'exploded'))
        : e.type === 'chat';
    if (!show) continue;
    const body = eventNode(e);
    if (!body) continue;
    const el = h('div', { class: 'ev' }, h('span', { class: 'tm', text: clock(e.t) }), h('span', { class: 'body' }, body));
    el.addEventListener('click', () => seek(Math.max(0, e.t - (e.type === 'kill' ? 3 : 1))));
    frag.append(el);
    eventEls.push({ t: e.t, el });
    n++;
  }
  if (!n) { const d = document.createElement('div'); d.className = 'muted'; d.textContent = t('events.none'); frag.append(d); }
  box.append(frag);
}
document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
  filter = b.dataset.filter as typeof filter;
  buildEvents();
  markEvents(true);
}));

let lastMarked = -1;
function markEvents(scroll = false): void {
  const idx = lowerBound(eventEls, time + 1e-9, (x) => x.t) - 1;
  if (idx === lastMarked && !scroll) return;
  if (lastMarked >= 0) eventEls[lastMarked]?.el.classList.remove('now');
  lastMarked = idx;
  const cur = eventEls[idx];
  if (cur) {
    cur.el.classList.add('now');
    const box = $('events');
    const top = cur.el.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTop = top - box.clientHeight / 2;
  }
}

// ---------- kill feed and HUD ----------
/** change a text only when it differs (an equal write still makes the browser redo style and layout) */
function setText(id: string, v: string): void {
  const el = $(id);
  if (el.textContent !== v) el.textContent = v;
}

function updateHud(): void {
  if (!rep) return;
  const [st, sct] = scoreAt(time);
  // free for all (Quake duels and FFA): the two leaders and their frags
  const ffa = isArena(rep) && !rep.players.some((p) => p.team === 2 || p.team === 3);
  if (ffa) {
    const a = arenaStatsAt(rep, time);
    const top = rep.players.filter((p) => p.team !== 1).map((p) => p.id).sort((x, y) => a[y]!.frags - a[x]!.frags).slice(0, 2);
    setText('hudScoreT', top[0] !== undefined ? String(a[top[0]]!.frags) : '');
    setText('hudScoreCT', top[1] !== undefined ? String(a[top[1]]!.frags) : '');
    setText('hudNameT', top[0] !== undefined ? rep.players[top[0]]!.name : '');
    setText('hudNameCT', top[1] !== undefined ? rep.players[top[1]]!.name : '');
  } else {
    setText('hudScoreT', String(st));
    setText('hudScoreCT', String(sct));
    setText('hudNameT', teamNameAt(rep, 2, time));
    setText('hudNameCT', teamNameAt(rep, 3, time));
  }
  const r = roundAt(rep, time);
  const label = r ? t('play.round', { n: r.num, total: rep.rounds.length }) + (r.freezeEnd !== undefined && time < r.freezeEnd ? ` · ${t('play.freeze')}` : '') : rep.rounds.length ? t('play.warmup') : '';
  setText('hudRound', label);
  setText('roundLabel', label);
  const feed = $('feed');
  const items: ReplayEvent[] = [];
  for (let i = lowerBound(rep.events, time - 6, (e) => e.t); i < rep.events.length; i++) {
    const e = rep.events[i]!;
    if (e.t > time) break;
    if (e.type === 'kill' && time - e.t < 6) items.push(e);
  }
  const key = items.slice(-6).map((e) => e.t).join(',');
  if (feed.dataset.key !== key) {
    feed.dataset.key = key;
    clear(feed);
    for (const e of items.slice(-6)) feed.append(h('div', { class: 'kf' }, eventNode(e)));
    // screen readers: kills as they happen during playback (not the ones passed by a jump)
    if (playing) for (const e of items) if (e.t > announcedT && time - e.t < 1.5) announce(eventNode(e)?.textContent ?? '');
  }
  announcedT = Math.max(announcedT, time);
  if (!playing) announcedT = time;
}

// ---------- playback ----------
function updateClock(): void {
  setText('clock', `${clock(time)} / ${clock(timeline.length)}`);
}

function seek(tm: number): void {
  time = Math.max(0, Math.min(timeline.length, tm));
  redraw();
  markEvents(true);
}

function setPlaying(p: boolean): void {
  playing = p && !!rep;
  $('btnPlay').textContent = playing ? '⏸' : '▶';
  if (playing) { sound.resume(); soundFrom = time; lastFrame = performance.now(); requestAnimationFrame(loop); }
}

let lastFrame = 0;
function loop(now: number): void {
  if (!playing) return;
  const dt = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;
  time += dt * speed;
  if (time >= timeline.length) { time = timeline.length; setPlaying(false); }
  // the next frame is asked for first: an error while drawing must not stop the playback
  requestAnimationFrame(loop);
  redraw();
}

let pending = false;
function redraw(): void {
  if (playing) { draw(); return; }
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; draw(); });
}
/** a failing part of the frame is reported once per kind and skipped; the rest of the frame is still drawn */
const reported = new Set<string>();
function safe(name: string, f: () => void): void {
  try { f(); } catch (e) {
    const k = `${name}: ${e instanceof Error ? e.message : String(e)}`;
    if (!reported.has(k)) { reported.add(k); console.error(`Demo Viewer, ${name}:`, e); }
  }
}
/** per-frame cost of each part (ms), for profiling: window.__dv.perf */
const perf: Record<string, number[]> = {};
function timed(name: string, f: () => void): void {
  const t0 = performance.now();
  safe(name, f);
  const a = (perf[name] ??= []);
  a.push(performance.now() - t0);
  if (a.length > 2000) a.splice(0, 1000);
}
function draw(): void {
  timed('frame', drawParts);
}
function drawParts(): void {
  timed('sounds', playSounds);
  timed('radar', () => {
    for (const p of panes.list) {
      const r = p.radar;
      r.path = shared.path; r.targets = shared.targets; r.infoFocus = shared.infoFocus;
      safe(`window ${p.id}`, () => r.draw(time));
    }
  });
  timed('timeline', () => timeline.draw(time));
  updateClock();
  timed('hud', updateHud);
  // throttled while playing; when paused (seek, step) the board must show this exact moment
  timed('board', () => updateBoard(!playing));
  timed('path', () => updatePath(!playing));
  timed('stats', () => renderStats(!playing));
  timed('soundlog', () => updateSoundLog(!playing));
  timed('events', () => markEvents());
}

timeline.onSeek = (tm) => seek(tm);
timeline.onHover = (tm, x) => {
  const h = $('tlHint');
  if (tm === null || !rep) { h.hidden = true; return; }
  const r = roundAt(rep, tm);
  h.hidden = false;
  h.style.left = `${x}px`;
  const why = r && r.end !== undefined && r.reason && has(`reason.${r.reason}`) ? t(`reason.${r.reason}`) : '';
  const who = r && r.end !== undefined && (r.winner === 2 || r.winner === 3) ? (r.winner === 2 ? t('teams.t') : t('teams.ct')) : '';
  h.textContent = `${clock(tm)}${r ? ` · ${t('play.round', { n: r.num, total: rep.rounds.length })}` : ''}${who ? ` · ${who}${why ? `: ${why}` : ''}` : ''}`;
};
new ResizeObserver(() => redraw()).observe($('stage'));
new ResizeObserver(() => { timeline.measure(); redraw(); }).observe($('timeline'));

$('btnPlay').addEventListener('click', () => setPlaying(!playing));
$('btnBack').addEventListener('click', () => seek(time - 5));
$('btnFwd').addEventListener('click', () => seek(time + 5));
const roundJump = (dir: 1 | -1) => {
  if (!rep || !rep.rounds.length) return;
  const starts = rep.rounds.map((r) => r.start);
  if (dir > 0) { const n = starts.find((s) => s > time + 0.5); if (n !== undefined) seek(n); }
  else { const cur = [...starts].reverse().find((s) => s < time - 2); seek(cur ?? 0); }
};
$('btnPrev').addEventListener('click', () => roundJump(-1));
$('btnNext').addEventListener('click', () => roundJump(1));
const speedSel = $('speed') as HTMLSelectElement;
speedSel.addEventListener('change', () => { speed = Number(speedSel.value); });
$('btnFit').addEventListener('click', () => { radar.follow = null; radar.fit(); redraw(); });

// ---------- split screen ----------
/** the route, its points and the shown information are the same in every window */
const shared: { path: PathResult | null; targets: PathTarget[]; infoFocus: Radar['infoFocus'] } = { path: null, targets: [], infoFocus: null };
const pathIds = (): number[] => shared.targets.flatMap((x) => (x.k === 'p' ? [x.id] : []));
/** data every window shows: the demo, the level, radar images, body sizes */
const world: { rep: Replay | null; level: LevelMesh | null; layers: Layer[]; ov: Parameters<Radar['setOverview']> | null; zOffset: number; hull: Hull; teleporters: Teleporter[] } = {
  rep: null, level: null, layers: [], ov: null, zOffset: 0, hull: { stand: 72, duck: 54, r: 16, duckZ: 0 }, teleporters: [],
};
function each(f: (r: Radar) => void): void { for (const p of panes.list) f(p.radar); }
function setLevelAll(m: LevelMesh | null): void { world.level = m; each((r) => r.setLevel(m)); }
function setLayersAll(l: Layer[]): void { world.layers = l; each((r) => r.setLayers(l)); }
function setOverviewAll(...a: Parameters<Radar['setOverview']>): void { world.ov = a[0] ? a : null; each((r) => r.setOverview(...a)); }

const panes = new Panes($('views'), { canvas: $('radar') as HTMLCanvasElement, gl: $('gl3d') as HTMLCanvasElement }, {
  wire(p) {
    const r = p.radar;
    r.opts = opts;
    r.onPick = (id) => { r.highlight = id; r.follow = id; panes.save(); updateBoard(true); redraw(); };
    r.onPickPath = (tg) => toggleTarget(tg);
    r.onChange = () => redraw();
    r.soundCues = cuesBetween;
    r.listener = () => paneListener(r);
    r.xray = p.conf.xray;
    r.mini = p.conf.mini;
    r.zOffset = world.zOffset; r.hull = world.hull; r.teleporters = world.teleporters;
    if (world.rep) { r.setReplay(world.rep); restorePane(p); }
    r.setLevel(world.level);
    r.setLayers(world.layers);
    if (world.ov) r.setOverview(...world.ov);
  },
  onActive(p) { radar = p.radar; syncViewBar(); updateBoard(true); redraw(); },
  onLayout() { $('btnAddPane').toggleAttribute('disabled', panes.list.length >= MAX_PANES); redraw(); },
  setView: (p, m, fp, free) => setPaneView(p, m, fp, free),
  setXray(p, on) { p.radar.xray = on; panes.save(); if (p === panes.active) syncViewBar(); redraw(); },
  setFollow(p, id) { p.radar.follow = id; p.radar.highlight = id; if (id === null && p.radar.fp) setPaneView(p, '3d', false); panes.save(); updateBoard(true); redraw(); },
  players: () => (rep ? rep.players.filter((pl) => pl.team === 2 || pl.team === 3).map((pl) => ({ id: pl.id, name: pl.name, team: pl.team })) : []),
});
panes.setFirstRadar(firstRadar);
panes.load();
/** a window's saved settings for the opened demo: the player by name, top / 3D / eyes */
function restorePane(p: Pane, c: PaneConf = { ...p.conf }): void {
  if (!rep) return;
  const r = p.radar;
  const pl = c.follow ? rep.players.find((x) => x.name === c.follow) : undefined;
  r.follow = pl ? pl.id : null;
  r.highlight = r.follow;
  r.xray = c.xray;
  r.mini = c.mini;
  if (c.mode === '3d' || c.fp) setPaneView(p, '3d', c.fp, c.free); else if (r.mode !== '2d') setPaneView(p, '2d', false);
}
window.addEventListener('beforeunload', () => panes.save());
syncViewBar();
// the windows menu in the view bar
const panesMenu = $('panesMenu');
$('btnPanes').addEventListener('click', (e) => { e.stopPropagation(); panesMenu.hidden = !panesMenu.hidden; syncPanesMenu(); });
document.addEventListener('click', (e) => { if (!panesMenu.hidden && !panesMenu.contains(e.target as Node)) panesMenu.hidden = true; });
$('btnAddPane').addEventListener('click', () => { panes.add(); syncPanesMenu(); });
$('btnOnePane').addEventListener('click', () => { panes.reset(); syncPanesMenu(); });
panesMenu.querySelectorAll<HTMLButtonElement>('[data-cols]').forEach((b) => b.addEventListener('click', () => { panes.setCols(Number(b.dataset.cols)); syncPanesMenu(); }));
function syncPanesMenu(): void {
  panesMenu.querySelectorAll<HTMLButtonElement>('[data-cols]').forEach((b) => b.classList.toggle('on', Number(b.dataset.cols) === panes.cols));
  $('panesCount').textContent = t('panes.count', { n: panes.list.length, max: MAX_PANES });
}

// view menu
const viewMenu = $('viewMenu');
$('btnView').addEventListener('click', (e) => { e.stopPropagation(); viewMenu.hidden = !viewMenu.hidden; });
document.addEventListener('click', (e) => { if (!viewMenu.hidden && !viewMenu.contains(e.target as Node)) viewMenu.hidden = true; });

// Tab: shown while held; a short press keeps it open (press again or Esc to close)
document.addEventListener('keyup', (e) => {
  if (e.code !== 'Tab' || !statsShown) return;
  if (performance.now() - tabDownAt < 280) { statsPinned = true; renderStats(true); } else if (!statsPinned) showStats(false);
});
window.addEventListener('blur', () => { if (!statsPinned) showStats(false); });
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  // a focused button takes its own Space / Enter; open dialogs and the tour keep the keys
  if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter')) return;
  if (document.querySelector('dialog[open]') || tourActive()) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO') { e.preventDefault(); fileInput.click(); return; }
  if (!rep) return;
  // keyboard users: Tab moves the focus, the statistics open with T
  if (e.code === 'Tab' && a11y().tabFocus) return;
  switch (e.code) {
    case 'KeyT':
      if (e.ctrlKey || e.metaKey || e.altKey) break;
      if (statsShown && statsPinned) showStats(false); else { tabDownAt = 0; showStats(true); statsPinned = true; renderStats(true); }
      break;
    case 'Space': e.preventDefault(); setPlaying(!playing); break;
    case 'ArrowLeft': e.preventDefault(); if (e.shiftKey) roundJump(-1); else seek(time - 5); break;
    case 'ArrowRight': e.preventDefault(); if (e.shiftKey) roundJump(1); else seek(time + 5); break;
    case 'Equal': case 'NumpadAdd': speedSel.selectedIndex = Math.min(speedSel.options.length - 1, speedSel.selectedIndex + 1); speed = Number(speedSel.value); break;
    case 'Minus': case 'NumpadSubtract': speedSel.selectedIndex = Math.max(0, speedSel.selectedIndex - 1); speed = Number(speedSel.value); break;
    case 'KeyF': radar.follow = null; radar.fit(); redraw(); break;
    case 'KeyV': setViewMode(radar.mode === '3d' ? '2d' : '3d'); break;
    case 'KeyX': setXray(!opts.xray); break;
    case 'KeyC': setFp(!radar.fp); break;
    case 'KeyG': setFree(!radar.free || radar.mode !== '3d'); break;
    case 'BracketLeft': cyclePlayer(-1); break;
    case 'BracketRight': cyclePlayer(1); break;
    case 'Tab':
      e.preventDefault();
      if (e.repeat) break;
      if (statsShown && statsPinned) { showStats(false); break; }
      tabDownAt = performance.now();
      showStats(true);
      break;
    case 'Escape': if (statsShown) { showStats(false); break; } if (radar.fp) { setFp(false); break; } if (radar.free && radar.mode === '3d') { setFree(false); break; } shared.infoFocus = null; radar.follow = null; radar.highlight = null; updateBoard(true); redraw(); break;
  }
});

// ---------- radar images ----------
const dlgOv = $('dlgOverview') as HTMLDialogElement;
const ovFile = $('ovFile') as HTMLInputElement, ovTxt = $('ovTxt') as HTMLInputElement;
const ovX = $('ovPosX') as HTMLInputElement, ovY = $('ovPosY') as HTMLInputElement, ovS = $('ovScale') as HTMLInputElement, ovO = $('ovOpacity') as HTMLInputElement;
$('btnOverview').addEventListener('click', () => { fillOvForm(); dlgOv.showModal(); });
$('ovLoad').addEventListener('click', () => ovFile.click());
$('ovLoadTxt').addEventListener('click', () => ovTxt.click());
ovFile.addEventListener('change', () => { const f = ovFile.files?.[0]; if (f) void loadOverviewFiles(f, undefined); ovFile.value = ''; });
ovTxt.addEventListener('change', () => { const f = ovTxt.files?.[0]; if (f) void loadOverviewFiles(undefined, f); ovTxt.value = ''; });
for (const inp of [ovX, ovY, ovS]) inp.addEventListener('input', () => {
  const p = { posX: Number(ovX.value), posY: Number(ovY.value), scale: Number(ovS.value) };
  if (!(p.scale > 0)) return;
  ovParams = p;
  applyOverview(true);
});
ovO.addEventListener('input', () => { ovOpacity = Number(ovO.value); each((r) => r.setOverviewOpacity(ovOpacity)); redraw(); void persistOverview(); });
$('ovFit').addEventListener('click', () => {
  if (!ovImage) return;
  ovParams = radar.fitImageParams(ovImage.bmp.width, ovImage.bmp.height);
  fillOvForm();
  applyOverview(true);
});
$('ovRemove').addEventListener('click', () => {
  ovImage = null;
  setOverviewAll(null);
  if (rep) void deleteOverview(rep.info.map);
  redraw();
});

function fillOvForm(): void {
  const p = ovParams ?? (rep ? knownParams(rep.info.map) : null);
  ovX.value = p ? String(p.posX) : '';
  ovY.value = p ? String(p.posY) : '';
  ovS.value = p ? String(p.scale) : '';
  ovO.value = String(ovOpacity);
}

function applyOverview(save: boolean): void {
  if (ovImage && ovParams) setOverviewAll(ovImage.bmp, ovImage.bmp.width, ovImage.bmp.height, ovParams, ovOpacity);
  else setOverviewAll(null);
  redraw();
  if (save) void persistOverview();
}

async function persistOverview(): Promise<void> {
  if (!rep || !ovImage || !ovParams) return;
  await saveOverview({ map: rep.info.map, params: ovParams, image: ovImage.blob, opacity: ovOpacity });
  $('ovStatus').textContent = t('ov.saved', { map: mapKey(rep.info.map) });
}

async function loadOverviewFiles(img: File | undefined, txt: File | undefined): Promise<void> {
  if (txt) {
    const p = parseOverviewTxt(await txt.text());
    const base = ovParams ?? (rep ? knownParams(rep.info.map) : null) ?? { posX: 0, posY: 0, scale: 1 };
    ovParams = { ...base, ...p };
  }
  if (img) {
    const bmp = await createImageBitmap(img);
    ovImage = { bmp, blob: img };
    if (!ovParams) ovParams = (rep ? knownParams(rep.info.map) : null) ?? radar.fitImageParams(bmp.width, bmp.height);
  }
  fillOvForm();
  applyOverview(true);
}

async function restoreOverview(): Promise<void> {
  ovImage = null;
  ovParams = null;
  setOverviewAll(null);
  if (!rep) return;
  const s = await loadOverview(rep.info.map);
  if (s) {
    try {
      ovImage = { bmp: await createImageBitmap(s.image), blob: s.image };
      ovParams = s.params;
      ovOpacity = s.opacity ?? 1;
      applyOverview(false);
    } catch { /* broken record */ }
  }
}

// ---------- a demo from an HLTV match page (the "Watch in Demo Viewer" button) ----------
async function startHltv(): Promise<void> {
  const q = new URLSearchParams(location.hash.slice(1));
  const url = q.get('hltv');
  if (!url || !/^https:\/\/(www\.)?hltv\.org\/download\/demo\/\d+/.test(url)) return;
  history.replaceState(null, '', location.pathname); // a reload must not download again
  const title = q.get('title') ?? '';
  if (title) document.title = `${title} — Demo Viewer`;
  const box = $('hltvBox'), msg = $('hltvMsg');
  box.hidden = false;
  $('hltvTitle').textContent = title;
  const ac = new AbortController();
  $('hltvCancel').onclick = () => { ac.abort(); box.hidden = true; $('progress').hidden = true; };
  const onProgress = (p: DlProgress): void => {
    const mb = (n: number) => (n / 1048576).toFixed(0);
    const text = p.stage === 'request' ? t('hltv.request') : p.stage === 'browser' ? t('hltv.browser')
      : p.total ? t('hltv.download', { d: mb(p.done), t: mb(p.total), p: Math.round((100 * p.done) / p.total) }) : t('hltv.download.n', { d: mb(p.done) });
    showProgress(text, p.total ? p.done / p.total : null);
  };
  try {
    let res = await downloadHltv(url, onProgress, ac.signal);
    if (res.kind === 'permission') {
      // a click is needed to ask for a new host
      const r = res;
      $('progress').hidden = true;
      msg.textContent = t('hltv.perm', { host: new URL(r.origin).host });
      const allow = $('hltvAllow');
      allow.hidden = false;
      const ok = await new Promise<boolean>((done) => { allow.onclick = () => { void chrome.permissions.request({ origins: [`${r.origin}/*`] }).then(done, () => done(false)); }; ac.signal.addEventListener('abort', () => done(false)); });
      allow.hidden = true;
      msg.textContent = '';
      res = ok ? await takeOver(r.downloadId, r.finalUrl, onProgress, ac.signal) : { kind: 'browser', downloadId: r.downloadId, reason: 'no permission' };
    }
    if (res.kind === 'data') {
      box.hidden = true;
      openBytes(res.data, res.name);
      return;
    }
    if (res.kind === 'browser') {
      $('progress').hidden = true;
      msg.textContent = t('hltv.saved');
      const show = $('hltvShow'), id = res.downloadId;
      show.hidden = false;
      show.onclick = () => { try { chrome.downloads.show(id); } catch { /* removed */ } };
    }
  } catch (e) {
    $('progress').hidden = true;
    if ((e as Error).name === 'AbortError') return;
    box.hidden = true;
    showError(t('hltv.err', { error: (e as Error).message }));
  }
}

applyDom(document);
updateClock();
redraw();
void startHltv();

// for end-to-end tests: route points and the radar state
(window as unknown as { __dv: unknown }).__dv = { perf, get radar() { return radar; }, panes: () => panes, toggleTarget, bombAt: (tm: number) => (rep ? bombAt(rep, tm) : null), time: () => time, seek, setPlaying, follow: (id: number | null) => followInActive(id), get rep() { return rep; }, setView: setPaneView, setXray, setFree, showStats, renderStats };
