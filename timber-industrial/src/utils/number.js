/**
 * Number parsing for user input in English and Arabic.
 *
 * Accepts Western digits (0-9), Arabic-Indic digits (٠-٩) and Eastern Arabic-Indic digits (۰-۹),
 * the Arabic decimal separator (٫) and thousands separator (٬).
 * Ambiguity rules (documented because "1,500" and "1.500" mean different things in different places):
 *  - "1.500"        -> 1.5     (a single dot is always a decimal point)
 *  - "1,5" / "0,125"-> decimal comma
 *  - "1,500"        -> 1500    (comma followed by exactly three digits, and the integer part is not 0)
 *  - "1,234.56" and "1.234,56" -> 1234.56 (the last separator is the decimal one)
 * Anything else returns NaN. It never guesses.
 */
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigits(text) {
  let out = '';
  for (const ch of text) {
    const a = ARABIC_INDIC.indexOf(ch);
    const e = EASTERN_ARABIC_INDIC.indexOf(ch);
    out += a >= 0 ? String(a) : e >= 0 ? String(e) : ch;
  }
  return out;
}

export function parseNumber(input) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : Number.NaN;
  if (typeof input !== 'string') return Number.NaN;

  let s = normalizeDigits(input)
    .replace(/[\s  ]/g, '')
    .replace(/٫/g, '.') // Arabic decimal separator
    .replace(/[٬،]/g, ','); // Arabic thousands separator, Arabic comma
  if (s === '') return Number.NaN;

  let sign = 1;
  if (s[0] === '+' || s[0] === '-') {
    sign = s[0] === '-' ? -1 : 1;
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s)) return Number.NaN;

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');

  if (hasDot && hasComma) {
    const decimalSeparator = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thousandsSeparator = decimalSeparator === '.' ? ',' : '.';
    const at = s.lastIndexOf(decimalSeparator);
    const integerPart = s.slice(0, at);
    const fraction = s.slice(at + 1);
    if (!/^\d{1,3}(?:[.,]\d{3})+$/.test(integerPart) || integerPart.split(thousandsSeparator).length !== integerPart.split(/[.,]/).length) {
      return Number.NaN;
    }
    if (!/^\d+$/.test(fraction)) return Number.NaN;
    s = `${integerPart.split(thousandsSeparator).join('')}.${fraction}`;
  } else if (hasComma) {
    if (/^[1-9]\d{0,2}(?:,\d{3})+$/.test(s)) {
      s = s.replace(/,/g, '');
    } else if (/^\d*,\d+$/.test(s)) {
      s = s.replace(',', '.');
    } else {
      return Number.NaN;
    }
  } else if (hasDot) {
    if (!/^\d*\.\d*$/.test(s)) return Number.NaN;
  }

  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(s)) return Number.NaN;
  const value = Number(s);
  return Number.isFinite(value) ? sign * value : Number.NaN;
}

/** Rounds to a fixed number of decimals without the usual 1.005 problem. */
export function roundTo(value, decimals = 2) {
  if (!Number.isFinite(value)) throw new TypeError('roundTo expects a finite number');
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}
