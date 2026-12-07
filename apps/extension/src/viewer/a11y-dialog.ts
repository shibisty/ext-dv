// The accessibility dialog: every change applies at once. After installing it opens first as a welcome ("set up the
// viewer for you, then a short tour"); later from the Aa button in the top bar.

import { a11y, onA11yChange, resetA11y, setA11y, setOnboarded, type A11y } from './a11y';
import { t } from './i18n';
import { clear, h } from './dom';
import { startTour } from './tour';

const dlg = (): HTMLDialogElement => document.getElementById('dlgA11y') as HTMLDialogElement;
let welcome = false;

/** keyboard shortcuts listed in the dialog: [keys, i18n key of what they do] */
const KEYS: [string[], string][] = [
  [['Space'], 'keys.play'], [['←', '→'], 'keys.seek'], [['Shift', '← / →'], 'keys.round'], [['+', '−'], 'keys.speed'],
  [['Tab'], 'keys.stats'], [['T'], 'keys.statsT'], [['V'], 'keys.3d'], [['X'], 'keys.xray'], [['C'], 'keys.eyes'], [['[', ']'], 'keys.cycle'],
  [['G'], 'keys.free'], [['F'], 'keys.fit'], [['Esc'], 'keys.esc'], [['Ctrl', 'O'], 'keys.open'],
];

function sync(): void {
  const s = a11y();
  const text = document.getElementById('a11yText') as HTMLInputElement;
  text.value = String(Math.round(s.textScale * 100));
  (document.getElementById('a11yTextOut') as HTMLOutputElement).textContent = `${text.value} %`;
  for (const cb of dlg().querySelectorAll<HTMLInputElement>('input[data-a11y]')) cb.checked = !!s[cb.dataset.a11y as keyof A11y];
}

function texts(): void {
  document.getElementById('a11yTitle')!.textContent = t(welcome ? 'a11y.welcome' : 'a11y.title');
  document.getElementById('a11yIntro')!.textContent = t(welcome ? 'a11y.welcome.t' : 'a11y.intro');
  document.getElementById('a11yDone')!.textContent = t(welcome ? 'a11y.skip' : 'a11y.done');
  const keys = document.getElementById('a11yKeys')!;
  clear(keys);
  for (const [k, what] of KEYS) {
    const kk = h('span');
    k.forEach((x, i) => { if (i) kk.append(' '); kk.append(h('kbd', { text: x })); });
    keys.append(kk, h('span', { text: t(what) }));
  }
}

export function initA11yDialog(): void {
  const d = dlg();
  const text = document.getElementById('a11yText') as HTMLInputElement;
  text.addEventListener('input', () => setA11y({ textScale: Number(text.value) / 100 }));
  for (const cb of d.querySelectorAll<HTMLInputElement>('input[data-a11y]')) {
    cb.addEventListener('change', () => setA11y({ [cb.dataset.a11y as keyof A11y]: cb.checked } as Partial<A11y>));
  }
  document.getElementById('a11yReset')!.addEventListener('click', () => resetA11y());
  document.getElementById('a11yDone')!.addEventListener('click', () => d.close());
  document.getElementById('a11yTour')!.addEventListener('click', () => { d.close(); startTour(); });
  d.addEventListener('close', () => { if (welcome) { welcome = false; setOnboarded(); } });
  onA11yChange(sync);
}

/** open the dialog; `first`: the welcome after installing (the tour is offered next) */
export function openA11y(first = false): void {
  welcome = first;
  texts();
  sync();
  const d = dlg();
  if (!d.open) d.showModal();
  (document.getElementById('a11yText') as HTMLInputElement).focus();
}

/** the language changed: the texts built here follow */
export function relabelA11y(): void { if (dlg().open) texts(); }
