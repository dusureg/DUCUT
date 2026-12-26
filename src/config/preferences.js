/**
 * User preferences stored in localStorage (lightweight settings only).
 * Invalid values are reported, never silently coerced into something else:
 * a rejected field falls back to its default and the problem is returned to the caller.
 */
import { AUTO_UNIT, DIMENSION_UNITS } from '../engines/dimension.js';

export const STORAGE_KEY = 'timber-industrial:preferences';

export const PREFERENCE_OPTIONS = Object.freeze({
  locale: Object.freeze(['en', 'ar']),
  theme: Object.freeze(['system', 'light', 'dark']),
  numerals: Object.freeze(['western', 'arabic']),
  // The unit every size box starts in, so that a person who works in inches never has to change a list. 'auto' leaves each tool in
  // its usual unit (the log calculator in metres and centimetres, say). Sizes already typed keep the unit they were typed in.
  unit: Object.freeze([AUTO_UNIT, ...DIMENSION_UNITS]),
});

export const PREFERENCE_DEFAULTS = Object.freeze({
  locale: 'en',
  theme: 'system',
  numerals: 'western',
  unit: AUTO_UNIT,
});

/**
 * @param {unknown} input
 * @returns {{ valid: boolean, errors: string[], value: typeof PREFERENCE_DEFAULTS }}
 */
export function validatePreferences(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: ['Preferences must be an object'], value: { ...PREFERENCE_DEFAULTS } };
  }
  const errors = [];
  const value = {};
  for (const [key, allowed] of Object.entries(PREFERENCE_OPTIONS)) {
    const candidate = input[key] ?? PREFERENCE_DEFAULTS[key];
    if (allowed.includes(candidate)) {
      value[key] = candidate;
    } else {
      errors.push(`Invalid ${key}: ${String(candidate)}`);
      value[key] = PREFERENCE_DEFAULTS[key];
    }
  }
  return { valid: errors.length === 0, errors, value };
}

/**
 * @param {Storage | undefined} storage
 * @returns {{ preferences: typeof PREFERENCE_DEFAULTS, warnings: string[] }}
 */
export function loadPreferences(storage = globalThis.localStorage) {
  const defaults = { ...PREFERENCE_DEFAULTS };
  let raw;
  try {
    raw = storage?.getItem(STORAGE_KEY) ?? null;
  } catch (error) {
    return { preferences: defaults, warnings: [`Preferences storage unavailable: ${error.message}`] };
  }
  if (raw === null) {
    return { preferences: defaults, warnings: [] };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { preferences: defaults, warnings: ['Stored preferences are not valid JSON; defaults applied'] };
  }
  const result = validatePreferences(parsed);
  return { preferences: result.value, warnings: result.errors };
}

/**
 * @returns {{ ok: true, preferences: typeof PREFERENCE_DEFAULTS } | { ok: false, reason: 'invalid' | 'storage', errors: string[] }}
 */
export function savePreferences(input, storage = globalThis.localStorage) {
  const check = validatePreferences(input);
  if (!check.valid) {
    return { ok: false, reason: 'invalid', errors: check.errors };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(check.value));
    return { ok: true, preferences: check.value };
  } catch (error) {
    return { ok: false, reason: 'storage', errors: [error.message] };
  }
}
