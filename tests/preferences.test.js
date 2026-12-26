import { describe, it, expect, vi } from 'vitest';
import {
  STORAGE_KEY,
  PREFERENCE_DEFAULTS,
  validatePreferences,
  loadPreferences,
  savePreferences,
} from '../src/config/preferences.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    data,
  };
}

function throwingStorage() {
  const fail = () => {
    throw new Error('quota exceeded');
  };
  return { getItem: fail, setItem: fail };
}

describe('validatePreferences', () => {
  it('accepts a complete valid object', () => {
    const result = validatePreferences({ locale: 'ar', theme: 'dark', numerals: 'arabic', unit: 'in' });
    expect(result).toEqual({ valid: true, errors: [], value: { locale: 'ar', theme: 'dark', numerals: 'arabic', unit: 'in' } });
  });

  it.each(['auto', 'mm', 'cm', 'm', 'in', 'ft'])('accepts %s as the unit that every size starts in', (unit) => {
    expect(validatePreferences({ unit })).toMatchObject({ valid: true, value: { unit } });
  });

  it('leaves each tool in its usual unit until a unit is chosen, and reports a unit it does not know instead of guessing', () => {
    expect(PREFERENCE_DEFAULTS.unit).toBe('auto');
    const result = validatePreferences({ unit: 'yd' });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(['Invalid unit: yd']);
    expect(result.value.unit).toBe('auto');
  });

  it('fills missing fields with defaults without reporting an error', () => {
    const result = validatePreferences({ theme: 'light' });
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ ...PREFERENCE_DEFAULTS, theme: 'light' });
  });

  it('reports invalid values and replaces only those fields with defaults', () => {
    const result = validatePreferences({ locale: 'fr', theme: 'dark' });
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(['Invalid locale: fr']);
    expect(result.value).toEqual({ ...PREFERENCE_DEFAULTS, theme: 'dark' });
  });

  it.each([null, 'text', 42, ['en']])('rejects non-object input (%j)', (input) => {
    const result = validatePreferences(input);
    expect(result.valid).toBe(false);
    expect(result.value).toEqual(PREFERENCE_DEFAULTS);
  });
});

describe('loadPreferences', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadPreferences(memoryStorage())).toEqual({ preferences: PREFERENCE_DEFAULTS, warnings: [] });
  });

  it('returns stored valid preferences', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ locale: 'ar', theme: 'light', numerals: 'arabic', unit: 'ft' }) });
    expect(loadPreferences(storage).preferences).toEqual({ locale: 'ar', theme: 'light', numerals: 'arabic', unit: 'ft' });
  });

  it('reads preferences saved before units existed without a warning, with each tool in its usual unit', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ locale: 'ar', theme: 'light', numerals: 'arabic' }) });
    expect(loadPreferences(storage)).toEqual({ preferences: { locale: 'ar', theme: 'light', numerals: 'arabic', unit: 'auto' }, warnings: [] });
  });

  it('falls back to defaults and warns on corrupt JSON', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: '{not json' });
    const result = loadPreferences(storage);
    expect(result.preferences).toEqual(PREFERENCE_DEFAULTS);
    expect(result.warnings[0]).toMatch(/not valid JSON/);
  });

  it('reports invalid stored values instead of hiding them', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ theme: 'neon' }) });
    const result = loadPreferences(storage);
    expect(result.preferences.theme).toBe('system');
    expect(result.warnings).toEqual(['Invalid theme: neon']);
  });

  it('reports an unavailable storage backend and uses defaults', () => {
    const result = loadPreferences(throwingStorage());
    expect(result.preferences).toEqual(PREFERENCE_DEFAULTS);
    expect(result.warnings[0]).toMatch(/storage unavailable/);
  });

  it('uses defaults when no storage exists at all', () => {
    expect(loadPreferences(undefined).preferences).toEqual(PREFERENCE_DEFAULTS);
  });
});

describe('savePreferences', () => {
  it('writes validated preferences as JSON', () => {
    const storage = memoryStorage();
    const result = savePreferences({ locale: 'en', theme: 'dark', numerals: 'western', unit: 'cm' }, storage);
    expect(result.ok).toBe(true);
    expect(JSON.parse(storage.data.get(STORAGE_KEY))).toEqual({ locale: 'en', theme: 'dark', numerals: 'western', unit: 'cm' });
  });

  it('refuses invalid input without writing anything', () => {
    const storage = memoryStorage();
    const result = savePreferences({ locale: 'xx' }, storage);
    expect(result).toEqual({ ok: false, reason: 'invalid', errors: ['Invalid locale: xx'] });
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('reports a storage failure without throwing', () => {
    const result = savePreferences({}, throwingStorage());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('storage');
  });
});
