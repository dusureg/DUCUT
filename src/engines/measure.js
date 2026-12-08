import { UNITS, BASE_UNIT, toBase, clean } from './units.js';

/**
 * Input checking shared by the calculators (timber, logs, materials).
 *
 * A measurement is always `{ value: number, unit: <unit id> }`. The unit is required with every value, so a
 * number can never be read in a unit the user did not choose. The calculators convert to SI (metres, cubic
 * metres, kilograms) before they calculate and say so in their results.
 *
 * Errors are plain objects `{ field, code, params? }`; the page turns them into text. Codes:
 *   REQUIRED, NOT_A_NUMBER, UNIT, NOT_POSITIVE, NEGATIVE, TOO_LARGE, NOT_INTEGER, DENSITY_RANGE
 */
export const LIMITS = Object.freeze({
  maxQuantity: 1_000_000,
  /** A typing-mistake guard: nothing measured here is longer than a kilometre. */
  maxLengthM: 1000,
  maxStations: 200,
  /** Seasoned timber is between about 100 (balsa) and about 1300 (the densest hardwoods) kg/m³. Same limits as the species records. */
  timberDensity: Object.freeze([50, 1500]),
  /** Panels (HPL, compact laminate) can be denser than timber. */
  panelDensity: Object.freeze([50, 3000]),
});

/** Sizes in metres outside these ranges are accepted but flagged, because they usually mean a wrong unit. */
export const USUAL_SIZE_M = Object.freeze({
  length: Object.freeze([0.01, 30]),
  cross: Object.freeze([0.001, 2]),
});

const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * Reads one measurement. Returns `{ value, unit, base }` (base in the SI base unit of the category) or null
 * after pushing an error. `positive: false` allows zero (a bark thickness of 0 is fine).
 */
export function readMeasure(input, field, category, errors, { positive = true, maxBase = Infinity } = {}) {
  if (input === undefined || input === null || isBlank(input.value)) {
    errors.push({ field, code: 'REQUIRED' });
    return null;
  }
  if (typeof input.value !== 'number' || !Number.isFinite(input.value)) {
    errors.push({ field, code: 'NOT_A_NUMBER' });
    return null;
  }
  if (typeof input.unit !== 'string' || !Object.hasOwn(UNITS, input.unit) || UNITS[input.unit].category !== category) {
    errors.push({ field, code: 'UNIT' });
    return null;
  }
  if (positive ? input.value <= 0 : input.value < 0) {
    errors.push({ field, code: positive ? 'NOT_POSITIVE' : 'NEGATIVE' });
    return null;
  }
  const base = toBase(input.value, input.unit);
  if (base > maxBase) {
    errors.push({ field, code: 'TOO_LARGE', params: { limit: maxBase, unit: BASE_UNIT[category] } });
    return null;
  }
  return { value: input.value, unit: input.unit, base };
}

/** Number of pieces: a whole number from 1 to LIMITS.maxQuantity. */
export function readQuantity(input, errors, field = 'quantity') {
  if (isBlank(input)) {
    errors.push({ field, code: 'REQUIRED' });
    return null;
  }
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    errors.push({ field, code: 'NOT_A_NUMBER' });
    return null;
  }
  if (!Number.isInteger(input)) {
    errors.push({ field, code: 'NOT_INTEGER' });
    return null;
  }
  if (input < 1) {
    errors.push({ field, code: 'NOT_POSITIVE' });
    return null;
  }
  if (input > LIMITS.maxQuantity) {
    errors.push({ field, code: 'TOO_LARGE', params: { limit: LIMITS.maxQuantity, unit: '' } });
    return null;
  }
  return input;
}

/**
 * Optional density. Absent (undefined, null or a blank value) is fine and gives null: the calculator then
 * simply makes no weight. A density that is given must be a number inside `range` (kg/m³).
 */
export function readDensity(input, errors, range = LIMITS.timberDensity, field = 'density') {
  if (input === undefined || input === null || isBlank(input.value)) return null;
  const density = readMeasure(input, field, 'density', errors);
  if (density === null) return null;
  if (density.base < range[0] || density.base > range[1]) {
    errors.push({ field, code: 'DENSITY_RANGE', params: { min: range[0], max: range[1] } });
    return null;
  }
  return density;
}

/** A warning when a size in metres is outside the usual range for its kind ('length' or 'cross'). */
export function sizeWarning(field, measure, kind) {
  const [low, high] = USUAL_SIZE_M[kind];
  if (measure.base < low || measure.base > high) {
    return { code: 'UNUSUAL_SIZE', params: { field, value: measure.value, unit: measure.unit, tooSmall: measure.base < low } };
  }
  return null;
}

/**
 * One line of the "calculation details" a result shows.
 *   formula     the rule in symbols, the same for every language ("L × W × H")
 *   expression  the same rule with the numbers put in: numbers and operator strings, joined by the page
 *   result      the value (rounded to 12 significant digits to remove floating-point noise) and its `unit` id
 * The page turns `id` into a label ("Volume of one piece").
 */
export const step = (id, formula, expression, result, unit) => ({ id, formula, expression, result: clean(result), unit });

/** The measurements a result was calculated from, in the unit entered and in the SI base unit used. */
export function usedValues(entries) {
  return entries.map(([key, measure]) => ({
    key,
    value: measure.value,
    unit: measure.unit,
    base: clean(measure.base),
    baseUnit: BASE_UNIT[UNITS[measure.unit].category],
  }));
}

/** Weight figures for a volume, or all null when no density was given. */
export function massFigures(volumePerPieceM3, totalVolumeM3, density) {
  if (density === null) return { densityKgM3: null, massPerPieceKg: null, totalMassKg: null };
  return {
    densityKgM3: clean(density.base),
    massPerPieceKg: clean(volumePerPieceM3 * density.base),
    totalMassKg: clean(totalVolumeM3 * density.base),
  };
}
