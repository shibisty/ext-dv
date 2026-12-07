// Light and dark themes: CSS variables in viewer.css by [data-theme]; the choice is remembered, the default follows the system.

export type Theme = 'light' | 'dark';
const KEY = 'dv.theme';
const listeners = new Set<() => void>();

export function systemTheme(): Theme {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function savedTheme(): Theme | null {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : null; } catch { return null; }
}

export function currentTheme(): Theme {
  return (document.documentElement.dataset.theme as Theme | undefined) ?? savedTheme() ?? systemTheme();
}

export function applyTheme(th: Theme, save = false): void {
  document.documentElement.dataset.theme = th;
  document.documentElement.style.colorScheme = th;
  if (save) try { localStorage.setItem(KEY, th); } catch { /* ignore */ }
  for (const f of listeners) f();
}

export function initTheme(): void {
  applyTheme(savedTheme() ?? systemTheme());
  if (typeof matchMedia !== 'undefined') {
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (!savedTheme()) applyTheme(systemTheme()); });
  }
}

export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next, true);
  return next;
}

export function onThemeChange(f: () => void): void { listeners.add(f); }

/** colors used on the canvas, read from CSS variables */
export function palette(): Record<string, string> {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: v('--radar-bg'), grid: v('--radar-grid'), walk: v('--radar-walk'), walkHi: v('--radar-walk-hi'), text: v('--text'), muted: v('--muted'),
    t: v('--team-t'), ct: v('--team-ct'), ffa: v('--team-ffa'), spec: v('--muted'), dead: v('--dead'), bomb: v('--bomb'), smoke: v('--smoke'), fire: v('--fire'),
    flash: v('--flash'), he: v('--he'), sel: v('--sel'), outline: v('--radar-outline'), panel: v('--panel'),
    decoy: v('--decoy'), smokeEdge: v('--smoke-edge'), item: v('--item'), itemText: v('--item-text'), markText: v('--mark-text'), path: v('--path'), tele: v('--tele'), jumppad: v('--jumppad'),
  };
}
