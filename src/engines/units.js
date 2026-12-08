/**
 * Unit conversion for the calculators.
 *
 * Every unit belongs to one category and has a factor to the category's SI base unit:
 *   length m, area m², volume m³, mass kg, density kg/m³.
 * The factors below are exact by definition (the international inch and foot, the avoirdupois pound),
 * so a conversion only has floating-point noise. `convert` removes that noise by rounding the result to
 * 12 significant digits, far more than any measurement in a workshop has.
 *
 * Converting between categories is an error. The converter never guesses, and it never turns a volume into
 * a mass without a density (that is a calculation, done in the timber and material calculators).
 *
 * The board foot is the volume of a board 1 ft x 1 ft x 1 in (144 in³). It is a unit of volume only. The
 * lumber trade often counts board feet from NOMINAL sizes, which are larger than the real sizes of planed
 * timber; this converter is geometric and knows nothing about nominal sizes.
 */
const INCH = 0.0254; // metres, exact
const FOOT = 0.3048; // metres, exact
const POUND = 0.45359237; // kilograms, exact

const table = (category, entries) => Object.entries(entries).map(([id, factor]) => [id, Object.freeze({ category, factor })]);

export const UNITS = Object.freeze(
  Object.fromEntries([
    ...table('length', { mm: 0.001, cm: 0.01, m: 1, in: INCH, ft: FOOT }),
    ...table('area', { mm2: 1e-6, cm2: 1e-4, m2: 1, in2: INCH ** 2, ft2: FOOT ** 2 }),
    ...table('volume', { mm3: 1e-9, cm3: 1e-6, l: 1e-3, m3: 1, in3: INCH ** 3, ft3: FOOT ** 3, bf: 144 * INCH ** 3 }),
    ...table('mass', { g: 0.001, kg: 1, t: 1000, lb: POUND }),
    ...table('density', { kgm3: 1, gcm3: 1000, lbft3: POUND / FOOT ** 3 }),
  ]),
);

export const UNIT_CATEGORIES = Object.freeze(['length', 'area', 'volume', 'mass', 'density']);

/** The unit each category is stored in by the calculators. */
export const BASE_UNIT = Object.freeze({ length: 'm', area: 'm2', volume: 'm3', mass: 'kg', density: 'kgm3' });

export class UnitError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'UnitError';
    this.code = code;
  }
}

/** Unit ids of a category, in the order a list should show them. */
export const unitsOf = (category) => Object.keys(UNITS).filter((id) => UNITS[id].category === category);

export const isUnit = (id, category = null) => typeof id === 'string' && Object.hasOwn(UNITS, id) && (category === null || UNITS[id].category === category);

function unitInfo(id) {
  if (typeof id !== 'string' || !Object.hasOwn(UNITS, id)) throw new UnitError(`Unknown unit: ${String(id)}`, 'UNKNOWN_UNIT');
  return UNITS[id];
}

/** Rounds away binary floating-point noise: 12 significant digits. */
export const clean = (value) => Number(value.toPrecision(12));

/**
 * Converts a number between two units of the same category.
 * @throws {UnitError} INVALID_VALUE, UNKNOWN_UNIT or CATEGORY_MISMATCH
 */
export function convert(value, from, to) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new UnitError('The value must be a finite number', 'INVALID_VALUE');
  const source = unitInfo(from);
  const target = unitInfo(to);
  if (source.category !== target.category) throw new UnitError(`Cannot convert ${source.category} to ${target.category}`, 'CATEGORY_MISMATCH');
  if (from === to) return value;
  return clean((value * source.factor) / target.factor);
}

/** The value in the SI base unit of its category, unrounded (used inside the calculators). */
export function toBase(value, unit) {
  return value * unitInfo(unit).factor;
}

/** The value of an SI base quantity in another unit of the same category, unrounded. */
export function fromBase(value, unit) {
  return value / unitInfo(unit).factor;
}
