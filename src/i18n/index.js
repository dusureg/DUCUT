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
 * maximumSignificantDigits (1-21), when given, rounds to that many significant digits instead of to a number of
 * decimals: 0.0078539816 becomes 0.007854 at 4. Whole-number digits are rounded too (1234567 at 4 is 1,235,000);
 * formatFigure() below is the one that never does that.
 */
export function formatNumber(value, { numerals = 'western', locale = currentLocale, maximumFractionDigits = 2, maximumSignificantDigits } = {}) {
  if (!Number.isFinite(value)) {
    throw new TypeError('formatNumber expects a finite number');
  }
  if (numerals !== 'western' && numerals !== 'arabic') {
    throw new RangeError(`Unsupported numeral set: ${numerals}`);
  }
  const intlLocale = locale === 'ar' ? 'ar' : 'en';
  const numberingSystem = numerals === 'arabic' ? 'arab' : 'latn';
  if (maximumSignificantDigits !== undefined) {
    if (!Number.isInteger(maximumSignificantDigits) || maximumSignificantDigits < 1 || maximumSignificantDigits > 21) {
      throw new RangeError('maximumSignificantDigits must be a whole number from 1 to 21');
    }
    return new Intl.NumberFormat(intlLocale, { numberingSystem, maximumSignificantDigits }).format(value === 0 ? 0 : value);
  }
  return new Intl.NumberFormat(intlLocale, { numberingSystem, maximumFractionDigits }).format(value === 0 ? 0 : value);
}

/**
 * A measured or calculated figure for a result: `significant` significant digits (4 by default, so a volume of
 * 0.0078539816 m³ reads 0.007854), but never fewer than the whole-number digits it has, so 1234567.89 reads 1,234,568
 * and not 1,235,000. The calculation itself always uses the full value; this is only how it is shown.
 */
export function formatFigure(value, { numerals = 'western', locale = currentLocale, significant = 4 } = {}) {
  if (!Number.isFinite(value)) {
    throw new TypeError('formatFigure expects a finite number');
  }
  const magnitude = Math.abs(value);
  const wholeDigits = magnitude < 1 ? 1 : Math.floor(Math.log10(magnitude)) + 1;
  return formatNumber(value, { numerals, locale, maximumSignificantDigits: Math.min(21, Math.max(significant, wholeDigits)) });
}

/** An amount of money: always two decimals, in the chosen digits. The currency code is shown by the page, as typed. */
export function formatMoney(value, { numerals = 'western', locale = currentLocale } = {}) {
  if (!Number.isFinite(value)) {
    throw new TypeError('formatMoney expects a finite number');
  }
  if (numerals !== 'western' && numerals !== 'arabic') {
    throw new RangeError(`Unsupported numeral set: ${numerals}`);
  }
  const intlLocale = locale === 'ar' ? 'ar' : 'en';
  const numberingSystem = numerals === 'arabic' ? 'arab' : 'latn';
  return new Intl.NumberFormat(intlLocale, { numberingSystem, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value === 0 ? 0 : value);
}

/**
 * A calendar date as YYYY-MM-DD in the chosen digits, from a Date, a timestamp, or the ISO text a record stores. A time is
 * turned into the day on the person's own clock, not the day in UTC, so a calculation saved at 00:30 in Cairo is dated that
 * day and not the day before; a bare date ("2026-12-12") has no clock to apply and is kept as written.
 * Anything that is not a date gives '' instead of "Invalid Date".
 */
export function formatDate(value, { numerals = 'western' } = {}) {
  if (numerals !== 'western' && numerals !== 'arabic') {
    throw new RangeError(`Unsupported numeral set: ${numerals}`);
  }
  let text = '';
  const bare = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim()) : null;
  if (bare) {
    const [, year, month, day] = bare.map(Number);
    const check = new Date(year, month - 1, day);
    if (check.getFullYear() === year && check.getMonth() === month - 1 && check.getDate() === day) text = value.trim();
  } else if (value instanceof Date || (typeof value === 'string' && value.trim() !== '') || typeof value === 'number') {
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isNaN(date.getTime())) {
      const two = (number) => String(number).padStart(2, '0');
      text = `${String(date.getFullYear()).padStart(4, '0')}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    }
  }
  return numerals === 'arabic' ? text.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]) : text;
}
