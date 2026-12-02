// Timeline: rounds as colored segments (winner) with a mark of how the round was won, kill ticks, the playhead;
// click or drag to seek.

import type { Replay } from '@gdrjs/core';
import { palette } from './theme';

/** how a round was won, as a kind of mark */
export type WinKind = 'elim' | 'bomb' | 'defuse' | 'time' | 'hostage' | 'surrender' | 'other';
export function winKind(reason: string | undefined): WinKind | null {
  if (!reason) return null;
  if (reason === 'ter_win' || reason === 'ct_win' || reason === 'vip_killed' || reason === 'escape_neutralized') return 'elim';
  if (reason === 'bomb_exploded') return 'bomb';
  if (reason === 'bomb_defused') return 'defuse';
  if (reason === 'target_saved' || reason === 'hostages_not_rescued' || reason === 'ter_not_escaped' || reason === 'vip_not_escaped' || reason === 'cts_prevent_escape') return 'time';
  if (reason === 'hostages_rescued' || reason === 'vip_escaped' || reason === 'ter_escaped') return 'hostage';
  if (reason.endsWith('surrender')) return 'surrender';
  return 'other';
}

/** draw a win mark (about 9 px) centered at x, y */
export function drawWinMark(g: CanvasRenderingContext2D, k: WinKind, x: number, y: number, col: string): void {
  g.save();
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.6; g.lineCap = 'round';
  g.beginPath();
  switch (k) {
    case 'elim': // a cross: everyone killed
      g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); break;
    case 'bomb': // a burst
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, r = i % 2 ? 2 : 4.5; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      g.closePath(); g.fill(); break;
    case 'defuse': // pliers cutting a wire: a wire with a gap
      g.moveTo(x - 4.5, y); g.lineTo(x - 1.2, y); g.moveTo(x + 1.2, y); g.lineTo(x + 4.5, y); g.stroke();
      g.beginPath(); g.moveTo(x - 1.5, y - 4); g.lineTo(x + 1.5, y + 4); g.moveTo(x + 1.5, y - 4); g.lineTo(x - 1.5, y + 4); g.lineWidth = 1.1; g.stroke(); break;
    case 'time': // a clock
      g.arc(x, y, 3.8, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x, y - 2.5); g.lineTo(x, y); g.lineTo(x + 2, y + 1); g.lineWidth = 1.2; g.stroke(); break;
    case 'hostage': // a person
      g.arc(x, y - 2.2, 1.6, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(x - 3, y + 4); g.lineTo(x, y); g.lineTo(x + 3, y + 4); g.stroke(); break;
    case 'surrender': // a flag
      g.moveTo(x - 2.5, y + 4.5); g.lineTo(x - 2.5, y - 4.5); g.stroke();
      g.beginPath(); g.moveTo(x - 2.5, y - 4.5); g.lineTo(x + 3.5, y - 2.5); g.lineTo(x - 2.5, y - 0.5); g.closePath(); g.fill(); break;
    default:
      g.arc(x, y, 1.8, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

export class Timeline {
  private readonly ctx: CanvasRenderingContext2D;
  private rep: Replay | null = null;
  private duration = 1;
  private dragging = false;
  private colors = palette();
  onSeek: (t: number) => void = () => {};
  /** text of the hover hint */
  onHover: (t: number | null, x: number) => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const seek = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      this.onSeek(Math.max(0, Math.min(this.duration, ((e.clientX - r.left) / r.width) * this.duration)));
    };
    canvas.addEventListener('pointerdown', (e) => { this.dragging = true; canvas.setPointerCapture(e.pointerId); seek(e); });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.onHover(((e.clientX - r.left) / r.width) * this.duration, e.clientX - r.left);
      if (this.dragging) seek(e);
    });
    canvas.addEventListener('pointerleave', () => this.onHover(null, 0));
    canvas.addEventListener('pointerup', () => { this.dragging = false; });
  }

  refreshColors(): void { this.colors = palette(); this.layerKey = ''; }

  setReplay(rep: Replay | null): void {
    this.rep = rep;
    this.layerKey = '';
    this.duration = Math.max(1, rep ? Math.max(rep.info.duration, rep.frames.count ? rep.frames.time[rep.frames.count - 1]! : 0) : 1);
  }

  get length(): number { return this.duration; }

  /** rounds, marks and ticks do not change while playing: drawn once into a layer, the playhead on top each frame */
  private layer: HTMLCanvasElement | null = null;
  private layerKey = '';
  private size = { w: 0, h: 0 };
  /** call when the window size may have changed (ResizeObserver) — reading sizes every frame can force a layout */
  measure(): void { this.size = { w: this.canvas.clientWidth, h: this.canvas.clientHeight }; }

  draw(t: number): void {
    const c = this.canvas, C = this.colors;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!this.size.w) this.measure();
    const { w, h } = this.size;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const key = `${c.width}x${c.height}|${this.duration}|${C.t}|${C.ct}|${C.text}|${this.rep?.info.map ?? ''}|${this.rep?.events.length ?? 0}`;
    if (key !== this.layerKey || !this.layer) {
      this.layerKey = key;
      this.layer ??= document.createElement('canvas');
      this.layer.width = c.width; this.layer.height = c.height;
      this.drawStatic(this.layer.getContext('2d')!, w, h, dpr);
    }
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.layer, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.rep) return;
    const px = (t / this.duration) * w;
    g.fillStyle = C.sel;
    g.fillRect(Math.round(px) - 1, 2, 2, h - 4);
    g.beginPath();
    g.arc(px, h / 2, 5, 0, Math.PI * 2);
    g.fill();
  }

  private drawStatic(g: CanvasRenderingContext2D, w: number, h: number, dpr: number): void {
    const C = this.colors;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = C.grid;
    g.fillRect(0, h / 2 - 3, w, 6);
    const rep = this.rep;
    if (!rep) return;
    const X = (s: number) => (s / this.duration) * w;
    for (const r of rep.rounds) {
      const x0 = X(r.start), x1 = X(r.end ?? this.duration);
      g.fillStyle = r.winner === 2 ? C.t : r.winner === 3 ? C.ct : C.muted;
      g.globalAlpha = r.end === undefined ? 0.25 : 0.55;
      g.fillRect(x0, h / 2 - 5, Math.max(1, x1 - x0 - 1), 10);
    }
    // how each round was won (when the segment is wide enough)
    g.globalAlpha = 1;
    for (const r of rep.rounds) {
      const k = winKind(r.reason);
      if (!k || r.end === undefined) continue;
      const x0 = X(r.start), x1 = X(r.end);
      if (x1 - x0 < 11) continue;
      drawWinMark(g, k, (x0 + x1) / 2, h / 2, C.bg);
    }
    g.globalAlpha = 0.9;
    g.fillStyle = C.text;
    for (const e of rep.events) {
      if (e.type !== 'kill') continue;
      g.fillRect(Math.round(X(e.t)), h / 2 - 9, 1, 4);
    }
    g.fillStyle = C.bomb;
    for (const e of rep.events) if (e.type === 'bomb' && (e.action === 'planted' || e.action === 'exploded' || e.action === 'defused')) g.fillRect(Math.round(X(e.t)) - 1, h / 2 + 5, 3, 3);
    g.globalAlpha = 1;
  }
}
