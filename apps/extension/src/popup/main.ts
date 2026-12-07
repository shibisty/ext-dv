// Popup: opens the full viewer in a tab (file dialogs and drag-and-drop do not work well in a popup).
import { applyDom, detectLang, setLang } from '../viewer/i18n';
import { initTheme, toggleTheme } from '../viewer/theme';
import { apply } from '../viewer/a11y';

initTheme();
// the accessibility settings of the viewer (the same storage): text size, contrast, font
apply();
setLang(detectLang(), false);
applyDom(document);
document.getElementById('btnOpen')!.addEventListener('click', () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html') });
  window.close();
});
document.getElementById('btnTheme')!.addEventListener('click', () => toggleTheme());
