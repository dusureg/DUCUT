import { UNITS, UNIT_CATEGORIES, unitsOf, convert } from '../engines/units.js';
import { readText } from './calc-forms.js';

/**
 * The unit converter page: one typed value in one unit, shown in every unit of its category.
 *
 * Nothing is guessed. A length stays a length: the converter has no way to turn a volume into a weight, because that needs
 * a density and is a calculation (the timber calculators do it). The factors are the exact ones in engines/units.js.
 */

/** The largest value accepted. Far beyond anything measured in a workshop, and small enough that every row stays readable. */
export const CONVERTER_MAX = 1e12;

/** The kinds of quantity the converter offers, in the order shown. */
export const CONVERTER_CATEGORIES = UNIT_CATEGORIES;

/** What the page starts with, and what it goes back to when a category is chosen: one unit per category. */
export const CONVERTER_DEFAULT_UNITS = Object.freeze({ length: 'mm', area: 'm2', volume: 'm3', mass: 'kg', density: 'kgm3' });

/**
 * Converts the typed text to every unit of the category.
 * @returns {{ ok: true, value: number, rows: { unit: string, value: number }[] } | { ok: false, code: 'REQUIRED' | 'NOT_A_NUMBER' | 'NEGATIVE' | 'TOO_LARGE', params?: object }}
 * @throws {RangeError} for a category or a unit the converter does not have, which is a mistake in the page and not in what was typed
 */
export function unitTable({ category, unit, text }) {
  if (!CONVERTER_CATEGORIES.includes(category)) throw new RangeError(`Unknown category: ${String(category)}`);
  if (!Object.hasOwn(UNITS, unit) || UNITS[unit].category !== category) throw new RangeError(`${String(unit)} is not a unit of ${category}`);
  const typed = readText(text);
  if (typed === '') return { ok: false, code: 'REQUIRED' };
  if (Number.isNaN(typed)) return { ok: false, code: 'NOT_A_NUMBER' };
  if (typed < 0) return { ok: false, code: 'NEGATIVE' };
  const value = typed === 0 ? 0 : typed; // "-0" is zero
  if (value > CONVERTER_MAX) return { ok: false, code: 'TOO_LARGE', params: { limit: CONVERTER_MAX } };
  return { ok: true, value, rows: unitsOf(category).map((id) => ({ unit: id, value: convert(value, unit, id) })) };
}
