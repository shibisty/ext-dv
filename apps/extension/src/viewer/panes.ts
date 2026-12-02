// Split screen: up to 12 view windows in 1–4 columns. Each window has its own radar (camera, top / 3D / eyes, followed
// player, X-ray) and its own height (a weight inside its column); the layout is remembered. The first window owns the
// page's #radar and #gl3d canvases and cannot be closed. Keys, the scoreboard and the view bar act on the active window.

import { h } from './dom';
import { t } from './i18n';
import { Radar } from './radar';

export const MAX_PANES = 12;

export interface PaneConf {
  col: number;
  /** share of the column height (1–6) */
  weight: number;
  mode: '2d' | '3d';
  fp: boolean;
  /** own X-ray setting; null: the View menu setting */
  xray: boolean | null;
  /** followed player by name (ids differ between demos) */
  follow: string | null;
  /** a minimap (top view) in the top right corner */
  mini: boolean;
  /** 3D free camera */
  free: boolean;
}

export interface Pane {
  id: number;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  gl: HTMLCanvasElement;
  badge: HTMLElement;
  radar: Radar;
  conf: PaneConf;
}

const KEY = 'dv.layout';
const defConf = (): PaneConf => ({ col: 1, weight: 2, mode: '2d', fp: false, xray: null, follow: null, mini: false, free: false });

export interface PanesHooks {
  /** a new window's radar: give it the shared options and data */
  wire: (p: Pane) => void;
  /** the active window changed */
  onActive: (p: Pane) => void;
  /** windows were added, removed or rearranged */
  onLayout: () => void;
  /** switch a window between top / 3D / eyes (main.ts knows how) */
  setView: (p: Pane, mode: '2d' | '3d', fp: boolean, free: boolean) => void;
  setXray: (p: Pane, on: boolean | null) => void;
  setFollow: (p: Pane, id: number | null) => void;
  players: () => { id: number; name: string; team: number }[];
}

export class Panes {
  readonly list: Pane[] = [];
  cols = 1;
  active!: Pane;
  private seq = 0;
  private menu: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement, first: { canvas: HTMLCanvasElement; gl: HTMLCanvasElement }, private readonly hooks: PanesHooks) {
    this.host.classList.add('panes');
    const p = this.make(first.canvas, first.gl, defConf());
    this.active = p;
    p.el.classList.add('active');
    // close the window menu when clicking elsewhere
    document.addEventListener('pointerdown', (e) => { if (this.menu && !this.menu.contains(e.target as Node) && !(e.target as HTMLElement).closest('.pane-badge')) this.closeMenu(); }, true);
  }

  /** a window around a canvas pair (new canvases unless given) */
  private make(canvas?: HTMLCanvasElement, gl?: HTMLCanvasElement, conf: PaneConf = defConf()): Pane {
    const id = this.seq++;
    const glC = gl ?? h('canvas', { class: 'pgl' });
    const c = canvas ?? h('canvas', { class: 'p2d' });
    glC.hidden = true;
    const badge = h('button', { class: 'pane-badge', title: t('pane.menu.t') });
    const el = h('div', { class: 'pane', data: { pane: id } }, glC, c, badge);
    const radar = id === 0 ? null : new Radar(c);
    const p: Pane = { id, el, canvas: c, gl: glC, badge, radar: radar!, conf };
    el.addEventListener('pointerdown', () => this.activate(p), true);
    badge.addEventListener('click', (e) => { e.stopPropagation(); this.openMenu(p); });
    this.list.push(p);
    return p;
  }

  /** the first window's radar is made by main.ts (it existed before split screen) */
  setFirstRadar(r: Radar): void { this.list[0]!.radar = r; this.hooks.wire(this.list[0]!); }

  activate(p: Pane): void {
    if (this.active === p) return;
    this.active.el.classList.remove('active');
    this.active = p;
    p.el.classList.add('active');
    this.hooks.onActive(p);
  }

  add(conf?: Partial<PaneConf>): Pane | null {
    if (this.list.length >= MAX_PANES) return null;
    // a new window goes to the column with the fewest windows
    const counts = Array.from({ length: this.cols }, (_, i) => this.list.filter((x) => x.conf.col === i + 1).length);
    const col = counts.indexOf(Math.min(...counts)) + 1;
    const p = this.make(undefined, undefined, { ...defConf(), col, ...conf });
    this.hooks.wire(p);
    this.layout();
    this.activate(p);
    this.save();
    return p;
  }

  remove(p: Pane): void {
    if (p.id === 0 || this.list.length <= 1) return;
    const i = this.list.indexOf(p);
    this.list.splice(i, 1);
    p.el.remove();
    if (this.active === p) { this.active = this.list[0]!; this.active.el.classList.add('active'); this.hooks.onActive(this.active); }
    this.layout();
    this.save();
  }

  /** a new number of columns: the windows are dealt out over them in order (then each can be moved in its menu) */
  setCols(n: number): void {
    this.cols = Math.max(1, Math.min(4, n));
    this.list.forEach((p, i) => { p.conf.col = (i % this.cols) + 1; });
    this.layout();
    this.save();
  }

  /** move a window within the order (and so within its column) */
  move(p: Pane, d: -1 | 1): void {
    const i = this.list.indexOf(p), j = i + d;
    if (j < 0 || j >= this.list.length) return;
    [this.list[i], this.list[j]] = [this.list[j]!, this.list[i]!];
    this.layout();
    this.save();
  }

  /** columns of windows; each window's height is its weight within the column */
  layout(): void {
    const cols = Array.from({ length: this.cols }, () => h('div', { class: 'pane-col' }));
    for (const p of this.list) {
      const c = cols[Math.min(this.cols, Math.max(1, p.conf.col)) - 1]!;
      p.el.style.flex = `${p.conf.weight} 1 0`;
      c.append(p.el);
    }
    // empty columns are dropped from the layout (no blank strips)
    for (const el of [...this.host.querySelectorAll(':scope > .pane-col')]) el.remove();
    for (const c of cols) if (c.childElementCount) this.host.append(c);
    this.host.classList.toggle('multi', this.list.length > 1);
    this.list.forEach((p, i) => { p.badge.textContent = `⚙ ${i + 1}`; });
    this.hooks.onLayout();
  }

  save(): void {
    // the current state of each window (names, not ids: ids differ between demos)
    const pl = this.hooks.players();
    for (const p of this.list) {
      if (!p.radar) continue;
      p.conf.mode = p.radar.mode; p.conf.fp = p.radar.fp; p.conf.xray = p.radar.xray; p.conf.mini = p.radar.mini; p.conf.free = p.radar.free;
      if (pl.length) p.conf.follow = p.radar.follow !== null ? pl.find((x) => x.id === p.radar.follow)?.name ?? null : null;
    }
    try { localStorage.setItem(KEY, JSON.stringify({ cols: this.cols, panes: this.list.map((p) => p.conf) })); } catch { /* ignore */ }
  }

  /** windows from the last session (the first window's settings and the extra ones) */
  load(): void {
    let s: { cols?: number; panes?: PaneConf[] } = {};
    try { s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* ignore */ }
    this.cols = Math.max(1, Math.min(4, s.cols ?? 1));
    const confs = (s.panes ?? []).slice(0, MAX_PANES);
    if (confs[0]) this.list[0]!.conf = { ...defConf(), ...confs[0] };
    for (const c of confs.slice(1)) { const p = this.make(undefined, undefined, { ...defConf(), ...c }); this.hooks.wire(p); }
    this.layout();
  }

  /** back to one window */
  reset(): void {
    for (const p of [...this.list.slice(1)]) { this.list.splice(this.list.indexOf(p), 1); p.el.remove(); }
    this.cols = 1;
    this.list[0]!.conf.col = 1;
    this.activate(this.list[0]!);
    this.layout();
    this.save();
  }

  closeMenu(): void { this.menu?.remove(); this.menu = null; }

  /** settings of one window: what it shows, whom it follows, height, column, order */
  openMenu(p: Pane): void {
    this.closeMenu();
    this.activate(p);
    const c = p.conf;
    const m = h('div', { class: 'pane-menu' });
    const row = (label: string, ...kids: (Node | string)[]) => h('label', { class: 'pm-row' }, h('span', { text: label }), ...kids);
    // view
    const view = h('select');
    for (const [v, k] of [['2d', 'view3d.top'], ['3d', 'view3d.3d'], ['fp', 'view3d.fp'], ['free', 'view3d.free']] as const) {
      const o = h('option', { text: t(k) }); o.value = v; view.append(o);
    }
    view.value = p.radar.mode === '3d' && p.radar.free ? 'free' : p.radar.fp ? 'fp' : p.radar.mode;
    view.addEventListener('change', () => { const v = view.value; this.hooks.setView(p, v === '2d' ? '2d' : '3d', v === 'fp', v === 'free'); this.save(); });
    // player
    const who = h('select');
    const none = h('option', { text: t('pane.nobody') }); none.value = ''; who.append(none);
    for (const pl of this.hooks.players()) { const o = h('option', { text: pl.name }); o.value = String(pl.id); who.append(o); }
    who.value = p.radar.follow !== null ? String(p.radar.follow) : '';
    who.addEventListener('change', () => { this.hooks.setFollow(p, who.value === '' ? null : Number(who.value)); this.save(); });
    // X-ray: as in the View menu / on / off
    const xr = h('select');
    for (const [v, k] of [['', 'pane.xray.def'], ['1', 'pane.xray.on'], ['0', 'pane.xray.off']] as const) { const o = h('option', { text: t(k) }); o.value = v; xr.append(o); }
    xr.value = c.xray === null ? '' : c.xray ? '1' : '0';
    xr.addEventListener('change', () => { this.hooks.setXray(p, xr.value === '' ? null : xr.value === '1'); this.save(); });
    // minimap
    const mini = h('input'); mini.type = 'checkbox'; mini.checked = p.radar.mini;
    mini.addEventListener('change', () => { p.radar.mini = mini.checked; this.save(); this.hooks.onLayout(); });
    // height and column
    const hw = h('input'); hw.type = 'range'; hw.min = '1'; hw.max = '6'; hw.step = '1'; hw.value = String(c.weight);
    hw.addEventListener('input', () => { c.weight = Number(hw.value); this.layout(); this.save(); });
    const col = h('select');
    for (let i = 1; i <= this.cols; i++) { const o = h('option', { text: String(i) }); o.value = String(i); col.append(o); }
    col.value = String(Math.min(c.col, this.cols));
    col.addEventListener('change', () => { c.col = Number(col.value); this.layout(); this.save(); });
    const order = h('span', { class: 'pm-btns' },
      h('button', { text: '▲', title: t('pane.up'), onclick: () => this.move(p, -1) }),
      h('button', { text: '▼', title: t('pane.down'), onclick: () => this.move(p, 1) }));
    m.append(h('div', { class: 'pm-head', text: t('pane.title', { n: this.list.indexOf(p) + 1 }) }),
      row(t('pane.view'), view), row(t('pane.follow'), who), row(t('pane.xray'), xr), row(t('pane.mini'), mini), row(t('pane.height'), hw), row(t('pane.col'), col), row(t('pane.order'), order));
    if (p.id !== 0) m.append(h('button', { class: 'pm-close', text: t('pane.close'), onclick: () => { this.closeMenu(); this.remove(p); } }));
    p.el.append(m);
    this.menu = m;
  }
}
