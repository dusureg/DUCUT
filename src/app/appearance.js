import { getDirection, setLocale, LOCALES } from '../i18n/index.js';

/** The page background of each theme; the browser bar takes it. tests/styles.test.js checks it against tokens.css. */
export const THEME_COLORS = Object.freeze({ light: '#e3e8ec', dark: '#121820' });

const FORCED_COLOR_MARK = 'data-forced-theme-color';

/** 'light' or 'dark': what the person actually sees, given the saved choice and what the system asks for. */
export function effectiveTheme(theme, systemPrefersDark) {
  if (theme === 'light' || theme === 'dark') return theme;
  return systemPrefersDark ? 'dark' : 'light';
}

export function oppositeTheme(effective) {
  return effective === 'dark' ? 'light' : 'dark';
}

/** The language the language button switches to. */
export function otherLocale(locale) {
  return Object.keys(LOCALES).find((code) => code !== locale) ?? locale;
}

/** The theme on screen right now, read from the page (a forced theme sits on <html>, otherwise the system decides). */
export function currentTheme(doc = globalThis.document, win = globalThis.window) {
  const forced = doc.documentElement.dataset.theme;
  const prefersDark = Boolean(win?.matchMedia?.('(prefers-color-scheme: dark)').matches);
  return effectiveTheme(forced ?? 'system', prefersDark);
}

/**
 * The browser bar colour. index.html holds one tag per system theme; when the person forces a theme in the app, a tag
 * without a media query is put first so it wins, and it is removed again when the choice goes back to the system.
 */
function setForcedThemeColor(doc, color) {
  const head = doc.head;
  if (!head) return;
  let meta = head.querySelector(`meta[${FORCED_COLOR_MARK}]`);
  if (color === null) {
    meta?.remove();
    return;
  }
  if (!meta) {
    meta = doc.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute(FORCED_COLOR_MARK, '');
    head.prepend(meta);
  }
  meta.setAttribute('content', color);
}

/** Applies language, direction and theme from a validated preferences object. */
export function applyPreferences(preferences, doc = globalThis.document) {
  setLocale(preferences.locale);
  const root = doc.documentElement;
  root.lang = preferences.locale;
  root.dir = getDirection(preferences.locale);
  if (preferences.theme === 'system') {
    root.removeAttribute('data-theme');
    setForcedThemeColor(doc, null);
  } else {
    root.dataset.theme = preferences.theme;
    setForcedThemeColor(doc, THEME_COLORS[preferences.theme]);
  }
}
