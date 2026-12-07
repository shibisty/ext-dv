// A guided tour of the window: the page is dimmed except the part being explained, a card next to it says what it is
// for. → / Enter — next, ← — back, Esc — leave; the focus stays in the card. Parts hidden at the moment (the view
// buttons before a demo is open) are shown for their step and hidden again after it.

import { t } from './i18n';
import { h } from './dom';

interface Step { sel: string; key: string; reveal?: boolean }

const STEPS: Step[] = [
  { sel: '#btnOpen', key: 'open' },
  { sel: '#btnView', key: 'view' },
  { sel: '#btnOverview', key: 'radar' },
  { sel: '#lang', key: 'lang' },
  { sel: '#btnA11y', key: 'a11y' },
  { sel: '#left', key: 'players' },
  { sel: '#views', key: 'map' },
  { sel: '#viewBar', key: 'views', reveal: true },
  { sel: '#right', key: 'events' },
  { sel: '#bottom', key: 'play' },
  { sel: '#views', key: 'stats' },
  { sel: '#btnTour', key: 'end' },
];

let active: { end: () => void } | null = null;

export function tourActive(): boolean { return !!active; }

/** start the tour; `onEnd` runs when it is finished or left */
export function startTour(onEnd?: () => void): void {
  active?.end();
  const steps = STEPS.filter((s) => {
    const el = document.querySelector<HTMLElement>(s.sel);
    return !!el && (s.reveal || el.getClientRects().length > 0);
  });
  if (!steps.length) return;
  const before = document.activeElement as HTMLElement | null;
  const hole = h('div', { class: 'tour-hole' });
  const title = h('h2', { id: 'tourTitle' });
  const text = h('p', { id: 'tourText' });
  const count = h('span', { class: 'tour-step' });
  const back = h('button', { text: t('tour.back') });
  const next = h('button', { class: 'primary' });
  const skip = h('button', { text: t('tour.skip') });
  const card = h('div', { class: 'tour-card', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tourTitle', 'aria-describedby': 'tourText' } },
    title, text, h('div', { class: 'tour-nav' }, count, h('span', { class: 'spacer' }), skip, back, next));
  const root = h('div', { id: 'tour' }, hole, card);
  document.body.append(root);
  let i = 0;
  let shown: HTMLElement | null = null;

  const place = (): void => {
    const s = steps[i]!;
    const el = document.querySelector<HTMLElement>(s.sel);
    if (!el) return;
    const r = el.getBoundingClientRect(), pad = 6, vw = innerWidth, vh = innerHeight;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
    let x: number, y: number;
    if (r.bottom + gap + ch <= vh) { y = r.bottom + gap; x = r.left; } // below
    else if (r.top - gap - ch >= 0) { y = r.top - gap - ch; x = r.left; } // above
    else if (r.right + gap + cw <= vw) { x = r.right + gap; y = r.top; } // right
    else if (r.left - gap - cw >= 0) { x = r.left - gap - cw; y = r.top; } // left
    else { x = (vw - cw) / 2; y = (vh - ch) / 2; } // over a big area: in its middle
    card.style.left = `${Math.max(8, Math.min(vw - cw - 8, x))}px`;
    card.style.top = `${Math.max(8, Math.min(vh - ch - 8, y))}px`;
  };

  const show = (): void => {
    if (shown) { shown.hidden = true; shown = null; }
    const s = steps[i]!;
    const el = document.querySelector<HTMLElement>(s.sel);
    if (s.reveal && el?.hidden) { el.hidden = false; shown = el; }
    title.textContent = t(`tour.s.${s.key}`);
    text.textContent = t(`tour.s.${s.key}.t`);
    count.textContent = t('tour.count', { n: i + 1, total: steps.length });
    back.disabled = i === 0;
    next.textContent = i === steps.length - 1 ? t('tour.finish') : t('tour.next');
    place();
    next.focus();
  };

  const end = (): void => {
    if (shown) shown.hidden = true;
    root.remove();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    active = null;
    before?.focus?.();
    onEnd?.();
  };

  const go = (d: number): void => {
    const n = i + d;
    if (n < 0) return;
    if (n >= steps.length) { end(); return; }
    i = n;
    show();
  };

  function onKey(e: KeyboardEvent): void {
    // the tour owns the keyboard: the player's keys (Space, arrows, Tab…) do not reach the page
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); end(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); return; }
    if (e.key === 'Enter' && document.activeElement === document.body) { e.preventDefault(); go(1); return; }
    if (e.key === 'Tab') {
      // keep the focus in the card
      const f = [skip, back, next].filter((b) => !b.disabled);
      const k = f.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? f.length - 1 : 1)) % f.length]?.focus();
    }
  }

  back.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  skip.addEventListener('click', end);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  active = { end };
  show();
  // the card size is known after the first layout
  requestAnimationFrame(place);
}
