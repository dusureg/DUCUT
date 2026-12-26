import { normalizeDigits, parseNumber } from '../utils/number.js';
import { UNITS, clean } from './units.js';

/**
 * A size typed by a person, with the unit it was typed in.
 *
 * Every size on the cutting and edging pages is two things: the text exactly as typed and a unit chosen from a list
 * (mm, cm, m, inch, foot). The engines work in millimetres only; this file is the one place that turns what was typed
 * into millimetres, so a unit can never be guessed or applied twice.
 *
 * What a box accepts:
 *   720   720.5   720,5            a number in the unit chosen next to the box
 *   3/4   1 1/2   1-1/2   1½       fractions, as used with inches
 *   90cm  2.5 m   3/4"   8'        a unit typed after the number replaces the one in the list
 *   5'3"  5 ft 3 1/2 in  5'-3"     feet and inches together (kept as inches)
 *   ٧٢٠  ٣/٤ ٩٠ سم                Arabic digits and Arabic unit names
 * Anything else is a mistake and is reported, never guessed.
 */
export const DIMENSION_UNITS = Object.freeze(['mm', 'cm', 'm', 'in', 'ft']);
export const DEFAULT_UNIT = 'mm';

/** The choice "every tool starts in its own usual unit" in the unit preference (src/config/preferences.js). */
export const AUTO_UNIT = 'auto';

/** The unit a size box of the cutting sketch starts in, for a stored unit preference: the unit chosen, or millimetres for "usual unit". */
export const startUnit = (preference) => (DIMENSION_UNITS.includes(preference) ? preference : DEFAULT_UNIT);

/** A size above this (100 m) is almost always a wrong unit (2440 typed with "ft" chosen), so it is refused. */
export const MAX_DIMENSION_MM = 100_000;

const VULGAR = Object.freeze({ '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅓': '1/3', '⅔': '2/3' });

/** The words and signs that name each unit, lower case. */
const NAMES = Object.freeze({
  mm: ['mm', 'millimetre', 'millimetres', 'millimeter', 'millimeters', 'مم', 'ملم'],
  cm: ['cm', 'centimetre', 'centimetres', 'centimeter', 'centimeters', 'سم'],
  m: ['m', 'metre', 'metres', 'meter', 'meters', 'متر', 'م'],
  in: ['in', 'inch', 'inches', '"', '″', '”', 'بوصة', 'بوصه', 'انش', 'إنش'],
  ft: ['ft', 'foot', 'feet', "'", '′', '’', 'قدم'],
});
const UNIT_OF_NAME = new Map(Object.entries(NAMES).flatMap(([unit, names]) => names.map((name) => [name, unit])));
const SUFFIX = /^(.*?)\s*([A-Za-z\u0600-\u06FF"'″′”’]+)$/;
const FEET_MARK = "(?:ft|feet|foot|قدم|'|′|’)";
const INCH_MARK = '(?:in|inch|inches|بوصة|بوصه|"|″|”)';
const COMPOUND = new RegExp(`^(\\d[\\d.,\\s/]*?)\\s*${FEET_MARK}\\s*-?\\s*(\\d[\\d.,\\s/-]*?)\\s*${INCH_MARK}?$`, 'i');

/** The unit id for a unit field, 'mm' for a field with none (older saved entries), or null for something that is not a unit. */
export function normalizeUnit(unit) {
  if (unit === undefined || unit === null || unit === '') return DEFAULT_UNIT;
  return typeof unit === 'string' && DIMENSION_UNITS.includes(unit) ? unit : null;
}

/** A plain number as text for a box: no exponent, no grouping, at most 10 significant digits. */
export function plainNumber(value) {
  const rounded = Number(value.toPrecision(10));
  const text = String(rounded);
  if (!/e/i.test(text)) return text;
  return rounded.toFixed(9).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * A number, a fraction or a mixed number as a number; NaN for anything else.
 * Decimals follow `parseNumber` (a comma or a point, Arabic digits and separators, thousands grouping).
 */
export function parseQuantityText(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : Number.NaN;
  if (typeof text !== 'string') return Number.NaN;
  let s = normalizeDigits(text).replace(/\u00a0/g, ' ').replace(/⁄/g, '/');
  s = s.replace(/[½¼¾⅛⅜⅝⅞⅓⅔]/g, (mark) => ` ${VULGAR[mark]}`).trim();
  if (s === '') return Number.NaN;
  const mixed = /^(\d+)\s*[-\s]\s*(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator === 0 ? Number.NaN : Number(mixed[1]) + Number(mixed[2]) / denominator;
  }
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator === 0 ? Number.NaN : Number(fraction[1]) / denominator;
  }
  return parseNumber(s);
}

/** Splits a unit typed after the number: `{ text: '90', unit: 'cm' }`. `unit` is null when there is none. */
export function splitUnitSuffix(text) {
  const raw = String(text ?? '').trim();
  const match = SUFFIX.exec(raw);
  if (!match) return { text: raw, unit: null };
  const unit = UNIT_OF_NAME.get(match[2].toLowerCase());
  const number = match[1].trim();
  if (!unit || number === '') return { text: raw, unit: null };
  return { text: number, unit };
}

/** Feet and inches typed together as total inches, or null when the text is not of that form. */
function feetAndInches(raw) {
  const match = COMPOUND.exec(normalizeDigits(raw).replace(/[½¼¾⅛⅜⅝⅞⅓⅔]/g, (mark) => ` ${VULGAR[mark]}`));
  if (!match) return null;
  const feet = parseQuantityText(match[1]);
  const inches = parseQuantityText(match[2]);
  if (!Number.isFinite(feet) || !Number.isFinite(inches)) return null;
  return feet * 12 + inches;
}

/**
 * What a box holds after the person has left it: a unit typed after the number moves into the list, and feet and inches
 * typed together become inches. What is not understood is left as typed, to be reported when it is used.
 * @returns {{ text: string, unit: string }}
 */
export function normalizeEntry(text, unit = DEFAULT_UNIT) {
  const raw = String(text ?? '').trim();
  const fallback = normalizeUnit(unit) ?? DEFAULT_UNIT;
  const inches = feetAndInches(raw);
  if (inches !== null) return { text: plainNumber(inches), unit: 'in' };
  const split = splitUnitSuffix(raw);
  if (split.unit) return { text: split.text, unit: split.unit };
  return { text: raw, unit: fallback };
}

/** A value in a unit as millimetres, without binary floating-point noise. */
export const toMm = (value, unit) => clean(value * UNITS[unit].factor * 1000);

/** Millimetres as a value in a unit, without binary floating-point noise. */
export const fromMm = (mm, unit) => clean(mm / 1000 / UNITS[unit].factor);

/**
 * Reads what was typed in one box.
 * @param {string} text  as typed
 * @param {string} unit  the unit chosen in the list; a unit typed after the number wins over it
 * @returns {{ ok: true, value: number, unit: string, mm: number } | { ok: false, code: 'REQUIRED' | 'NUMBER' | 'UNIT' }}
 *   `value` is in `unit`; `mm` is the size in millimetres.
 */
export function parseDimension(text, unit = DEFAULT_UNIT) {
  const chosen = normalizeUnit(unit);
  if (chosen === null) return { ok: false, code: 'UNIT' };
  const raw = String(text ?? '').trim();
  if (raw === '') return { ok: false, code: 'REQUIRED' };
  const entry = normalizeEntry(raw, chosen);
  const value = parseQuantityText(entry.text);
  if (!Number.isFinite(value)) return { ok: false, code: 'NUMBER' };
  return { ok: true, value, unit: entry.unit, mm: toMm(value, entry.unit) };
}

/** The millimetres in a box, or NaN when it cannot be read. For totals shown while typing. */
export function mmOf(text, unit = DEFAULT_UNIT) {
  const parsed = parseDimension(text, unit);
  return parsed.ok ? parsed.mm : Number.NaN;
}
