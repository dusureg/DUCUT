import { getDirection, setLocale } from '../i18n/index.js';

/** Applies language, direction and theme from a validated preferences object. */
export function applyPreferences(preferences, doc = globalThis.document) {
  setLocale(preferences.locale);
  const root = doc.documentElement;
  root.lang = preferences.locale;
  root.dir = getDirection(preferences.locale);
  if (preferences.theme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.dataset.theme = preferences.theme;
  }
}
