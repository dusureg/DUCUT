import en from './en.js';
import ar from './ar.js';

export const LOCALES = Object.freeze({
  en: { code: 'en', dir: 'ltr', label: 'English', messages: en },
  ar: { code: 'ar', dir: 'rtl', label: 'العربية', messages: ar },
});

export const DEFAULT_LOCALE = 'en';

let currentLocale = DEFAULT_LOCALE;
const missingKeys = new Set();

export function getLocale() {
  return currentLocale;
}

export function getDirection(locale = currentLocale) {
  if (!Object.hasOwn(LOCALES, locale)) {
    throw new RangeError(`Unsupported locale: ${locale}`);
  }
  return LOCALES[locale].dir;
}

export function setLocale(code) {
  if (!Object.hasOwn(LOCALES, code)) {
    throw new RangeError(`Unsupported locale: ${code}`);
  }
  currentLocale = code;
}

/**
 * Translates a key, substituting {name} placeholders.
 * Falls back to English, then to the key itself (recorded in getMissingKeys()).
 */
export function t(key, params = {}) {
  let template = LOCALES[currentLocale].messages[key];
  if (template === undefined) {
    template = en[key];
  }
  if (template === undefined) {
    missingKeys.add(key);
    return key;
  }
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function getMissingKeys() {
  return [...missingKeys];
}

/**
 * Formats a number with the chosen digit set.
 * numerals: 'western' gives 0-9; 'arabic' gives Arabic-Indic digits (٠-٩).
 */
export function formatNumber(value, { numerals = 'western', locale = currentLocale, maximumFractionDigits = 2 } = {}) {
  if (!Number.isFinite(value)) {
    throw new TypeError('formatNumber expects a finite number');
  }
  if (numerals !== 'western' && numerals !== 'arabic') {
    throw new RangeError(`Unsupported numeral set: ${numerals}`);
  }
  const intlLocale = locale === 'ar' ? 'ar' : 'en';
  const numberingSystem = numerals === 'arabic' ? 'arab' : 'latn';
  return new Intl.NumberFormat(intlLocale, { numberingSystem, maximumFractionDigits }).format(value);
}
