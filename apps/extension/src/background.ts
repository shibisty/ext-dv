// Background: context menu on the toolbar button — open the viewer in a tab.
// No imports: the background script is built as one file (Chrome service worker and Firefox background.scripts are not modules).

const msg = (k: string, fallback: string) => chrome.i18n?.getMessage(k) || fallback;

chrome.runtime.onInstalled.addListener((d) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'dv-open', title: msg('menuOpen', 'Open Demo Viewer in a tab'), contexts: ['action'] });
  });
  // the first install: the viewer opens with the accessibility settings, then the tour
  if (d.reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html?welcome') });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'dv-open') void chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html') });
});

// HLTV match page → a viewer tab that downloads the demo archive and opens it
chrome.runtime.onMessage.addListener((m: { type?: string; url?: string; title?: string; page?: string }) => {
  if (m?.type !== 'dv-open-hltv' || !m.url || !/^https:\/\/(www\.)?hltv\.org\/download\/demo\/\d+/.test(m.url)) return;
  const q = new URLSearchParams({ hltv: m.url, title: m.title ?? '', page: m.page ?? '' });
  void chrome.tabs.create({ url: chrome.runtime.getURL(`viewer.html#${q.toString()}`) });
});
