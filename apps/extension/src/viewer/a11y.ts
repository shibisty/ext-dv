// Accessibility settings: text size, high-contrast interface, a readable font, less motion, an always visible focus ring,
// spoken kills for screen readers, Tab for keyboard focus. Kept in localStorage; the defaults follow the system
// (prefers-reduced-motion, prefers-contrast / forced-colors). Applied as classes on <html> (hc, rf, rm, fr) and the
// --fs variable (CSS font sizes are calc(Npx * var(--fs))); canvas text uses canvasFont().

export interface A11y {
  /** text size, 1 = 100 % … 1.75 */
  textScale: number;
  /** high-contrast interface: black / white, yellow focus and selection */
  contrast: boolean;
  /** a readable font (Atkinson Hyperlegible, Verdana) */
  readableFont: boolean;
  /** no transitions and animations, no spinning teleporters */
  reduceMotion: boolean;
  /** a thick focus ring on every focused control, not only after a key press */
  focusRing: boolean;
  /** screen readers announce kills during playback (an aria-live region) */
  announce: boolean;
  /** Tab moves the keyboard focus; the statistics open with T */
  tabFocus: boolean;
}

const KEY = 'dv.a11y';
const ONBOARD = 'dv.onboarded';
const listeners = new Set<() => void>();

const mq = (q: string): boolean => typeof matchMedia !== 'undefined' && matchMedia(q).matches;

export function defaults(): A11y {
  return {
    textScale: 1,
    contrast: mq('(prefers-contrast: more)') || mq('(forced-colors: active)'),
    readableFont: false,
    reduceMotion: mq('(prefers-reduced-motion: reduce)'),
    focusRing: false,
    announce: false,
    tabFocus: false,
  };
}

let cur: A11y = load();

function load(): A11y {
  const d = defaults();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<A11y> | null;
    if (!v || typeof v !== 'object') return d;
    const out = { ...d };
    for (const k of Object.keys(d) as (keyof A11y)[]) if (typeof v[k] === typeof d[k]) (out as Record<string, unknown>)[k] = v[k];
    out.textScale = Math.min(1.75, Math.max(1, out.textScale));
    return out;
  } catch { return d; }
}

export function a11y(): Readonly<A11y> { return cur; }

export function setA11y(p: Partial<A11y>): void {
  cur = { ...cur, ...p };
  cur.textScale = Math.min(1.75, Math.max(1, Math.round(cur.textScale * 100) / 100));
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* private mode */ }
  apply();
  for (const f of listeners) f();
}

export function resetA11y(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  cur = defaults();
  apply();
  for (const f of listeners) f();
}

export function onA11yChange(f: () => void): void { listeners.add(f); }

/** classes and the text size on <html> */
export function apply(): void {
  const el = document.documentElement;
  el.style.setProperty('--fs', String(cur.textScale));
  el.classList.toggle('hc', cur.contrast);
  el.classList.toggle('rf', cur.readableFont);
  el.classList.toggle('rm', cur.reduceMotion);
  el.classList.toggle('fr', cur.focusRing);
}

/** a canvas font: the size grows with the text size, the readable font when chosen */
export function canvasFont(weight: number | string, px: number, scale = true): string {
  const fam = cur.readableFont ? '"Atkinson Hyperlegible", Verdana, sans-serif' : 'system-ui, sans-serif';
  return `${weight} ${Math.round(px * (scale ? cur.textScale : 1) * 10) / 10}px ${fam}`;
}

export const motionReduced = (): boolean => cur.reduceMotion;

/** the first start after installing: the settings are shown first, then the tour */
export function onboarded(): boolean {
  try { return localStorage.getItem(ONBOARD) === '1'; } catch { return true; }
}
export function setOnboarded(): void {
  try { localStorage.setItem(ONBOARD, '1'); } catch { /* ignore */ }
}

/** say something to screen readers (polite: after what they are reading) */
export function announce(text: string): void {
  if (!cur.announce || !text) return;
  const el = document.getElementById('srLive');
  if (!el) return;
  // a new node each time, so the same text is read again
  const p = document.createElement('p');
  p.textContent = text;
  el.append(p);
  while (el.childNodes.length > 3) el.firstChild!.remove();
}
