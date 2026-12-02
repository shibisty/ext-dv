// Content script on HLTV match pages: a "Watch in Demo Viewer" button next to each GOTV demo link. The click only passes
// the link to the extension; the viewer downloads the archive (the user's own action, one match at a time — no crawling).
// No imports: content scripts are classic scripts.

const MARK = 'data-dv-button';

function demoLinks(): HTMLElement[] {
  const out = new Set<HTMLElement>();
  for (const el of document.querySelectorAll<HTMLElement>('[data-demo-link], a[href*="/download/demo/"]')) out.add(el);
  return [...out];
}

function linkOf(el: HTMLElement): string | null {
  const raw = el.getAttribute('data-demo-link') ?? el.getAttribute('href');
  if (!raw || !/\/download\/demo\/\d+/.test(raw)) return null;
  try { return new URL(raw, location.origin).href; } catch { return null; }
}

/** the match title: "Team A vs. Team B" and the event, for the viewer's tab */
function matchTitle(): string {
  const teams = [...document.querySelectorAll('.teamsBox .teamName')].map((x) => x.textContent?.trim()).filter(Boolean);
  const event = document.querySelector('.timeAndEvent .event a')?.textContent?.trim();
  return [teams.join(' vs '), event].filter(Boolean).join(' — ') || document.title;
}

function addButtons(): void {
  for (const el of demoLinks()) {
    if (el.hasAttribute(MARK)) continue;
    const url = linkOf(el);
    if (!url) continue;
    el.setAttribute(MARK, '1');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = chrome.i18n.getMessage('hltvButton') || '▶ Watch in Demo Viewer';
    b.title = chrome.i18n.getMessage('hltvButtonTip') || '';
    b.style.cssText = 'display:inline-block;margin:6px 0 0 0;padding:4px 10px;border:1px solid #2f7fd0;border-radius:4px;background:#2f7fd0;color:#fff;font:600 12px/1.4 system-ui,sans-serif;cursor:pointer';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void chrome.runtime.sendMessage({ type: 'dv-open-hltv', url, title: matchTitle(), page: location.href });
    });
    el.insertAdjacentElement('afterend', b);
  }
}

addButtons();
// the streams and demo boxes can be filled in after the page loads
// (live score updates change the page often: at most one check per frame)
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; addButtons(); });
}).observe(document.body, { childList: true, subtree: true });
