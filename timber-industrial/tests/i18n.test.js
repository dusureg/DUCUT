import { describe, it, expect, afterEach } from 'vitest';
import { t, setLocale, getLocale, getDirection, formatNumber, getMissingKeys, LOCALES } from '../src/i18n/index.js';
import en from '../src/i18n/en.js';
import ar from '../src/i18n/ar.js';

afterEach(() => setLocale('en'));

describe('translation tables', () => {
  it('Arabic has exactly the same keys as English', () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  it('no translation value is empty', () => {
    for (const table of [en, ar]) {
      for (const [key, value] of Object.entries(table)) {
        expect(value.trim(), key).not.toBe('');
      }
    }
  });

  it('every module in the registry has a translated name', async () => {
    const { MODULES } = await import('../src/config/modules.js');
    for (const module of MODULES) {
      expect(en[`module.${module.id}`], module.id).toBeTypeOf('string');
      expect(ar[`module.${module.id}`], module.id).toBeTypeOf('string');
    }
  });
});

describe('t()', () => {
  it('translates using the current locale', () => {
    expect(t('dashboard.title')).toBe('Dashboard');
    setLocale('ar');
    expect(t('dashboard.title')).toBe('لوحة التحكم');
  });

  it('substitutes named placeholders', () => {
    expect(t('common.phase', { phase: 3 })).toBe('Phase 3');
    setLocale('ar');
    expect(t('common.phase', { phase: 3 })).toBe('المرحلة 3');
  });

  it('leaves placeholders without a value visible', () => {
    expect(t('common.phase', {})).toBe('Phase {phase}');
  });

  it('falls back to English when a key is missing in the current locale', () => {
    setLocale('ar');
    const original = ar['status.planned'];
    delete ar['status.planned'];
    try {
      expect(t('status.planned')).toBe(en['status.planned']);
    } finally {
      ar['status.planned'] = original;
    }
  });

  it('returns the key and records it when no translation exists', () => {
    expect(t('does.not.exist')).toBe('does.not.exist');
    expect(getMissingKeys()).toContain('does.not.exist');
  });
});

describe('locale state', () => {
  it('rejects unsupported locales instead of silently ignoring them', () => {
    expect(() => setLocale('fr')).toThrow(RangeError);
    expect(getLocale()).toBe('en');
  });

  it('returns the correct text direction for each locale', () => {
    expect(getDirection('en')).toBe('ltr');
    expect(getDirection('ar')).toBe('rtl');
    expect(LOCALES.ar.dir).toBe('rtl');
    expect(() => getDirection('xx')).toThrow(RangeError);
  });
});

describe('formatNumber()', () => {
  it('uses Western digits and grouping by default', () => {
    expect(formatNumber(1234.5)).toBe('1,234.5');
  });

  it('uses Arabic-Indic digits when requested', () => {
    const output = formatNumber(1234, { numerals: 'arabic', locale: 'ar' });
    expect(output).toMatch(/^[٠-٩]/);
    expect(output).not.toMatch(/[0-9]/);
  });

  it('limits fraction digits', () => {
    expect(formatNumber(1.23456, { maximumFractionDigits: 3 })).toBe('1.235');
  });

  it('rejects non-finite values and unknown numeral sets', () => {
    expect(() => formatNumber(NaN)).toThrow(TypeError);
    expect(() => formatNumber(Infinity)).toThrow(TypeError);
    expect(() => formatNumber(1, { numerals: 'roman' })).toThrow(RangeError);
  });
});
