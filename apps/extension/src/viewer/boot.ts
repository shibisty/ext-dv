// Applied before the first paint: theme and language, so the page does not flash in the wrong colors.
import { initTheme } from './theme';
import { apply } from './a11y';
initTheme();
// accessibility: text size, contrast, font, motion
apply();
