import { describe, it, expect, afterEach } from 'vitest';
import { t, setLocale, getLocale, getDirection, formatNumber, formatFigure, formatMoney, formatDate, getMissingKeys, LOCALES } from '../src/i18n/index.js';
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

  it('rounds to significant digits when asked, and never prints a minus sign for zero', () => {
    expect(formatNumber(0.0078539816, { maximumSignificantDigits: 4 })).toBe('0.007854');
    expect(formatNumber(34.82856, { maximumSignificantDigits: 4 })).toBe('34.83');
    expect(formatNumber(1234567, { maximumSignificantDigits: 4 })).toBe('1,235,000');
    expect(formatNumber(-0)).toBe('0');
    expect(formatNumber(-0, { maximumSignificantDigits: 3 })).toBe('0');
    expect(() => formatNumber(1, { maximumSignificantDigits: 0 })).toThrow(RangeError);
    expect(() => formatNumber(1, { maximumSignificantDigits: 22 })).toThrow(RangeError);
    expect(() => formatNumber(1, { maximumSignificantDigits: 2.5 })).toThrow(RangeError);
  });
});

describe('formatFigure()', () => {
  it('shows four significant digits, so small volumes keep their meaning', () => {
    expect(formatFigure(0.0078539816)).toBe('0.007854');
    expect(formatFigure(0.012387072)).toBe('0.01239');
    expect(formatFigure(34.82856)).toBe('34.83');
    expect(formatFigure(0.012)).toBe('0.012');
    expect(formatFigure(7.2)).toBe('7.2');
  });

  it('never loses whole-number digits', () => {
    expect(formatFigure(1234567.89)).toBe('1,234,568');
    expect(formatFigure(12345.6)).toBe('12,346');
    expect(formatFigure(1234.4)).toBe('1,234');
    expect(formatFigure(999.96)).toBe('1,000');
    expect(formatFigure(660)).toBe('660');
  });

  it('removes floating-point noise and handles zero and negative values', () => {
    expect(formatFigure(0.1 + 0.2)).toBe('0.3');
    expect(formatFigure(0)).toBe('0');
    expect(formatFigure(-0)).toBe('0');
    expect(formatFigure(-12.3456)).toBe('-12.35');
  });

  it('takes more digits where asked (the calculation steps show six)', () => {
    expect(formatFigure(0.0078539816, { significant: 6 })).toBe('0.00785398');
    expect(formatFigure(2.4 * 0.1016 * 0.0508, { significant: 6 })).toBe('0.0123871');
  });

  it('uses Arabic-Indic digits and the Arabic separators when asked', () => {
    const output = formatFigure(1234.5, { numerals: 'arabic', locale: 'ar' });
    expect(output).not.toMatch(/[0-9]/);
    expect(output).toMatch(/^[٠-٩]/);
    expect(formatFigure(0.0078539816, { numerals: 'arabic', locale: 'ar' })).toBe(new Intl.NumberFormat('ar', { numberingSystem: 'arab', maximumSignificantDigits: 4 }).format(0.0078539816));
    expect(formatFigure(1234.5, { numerals: 'western', locale: 'ar' })).toMatch(/^[0-9]/);
  });

  it('rejects what is not a finite number', () => {
    expect(() => formatFigure(NaN)).toThrow(TypeError);
    expect(() => formatFigure(Infinity)).toThrow(TypeError);
    expect(() => formatFigure('1')).toThrow(TypeError);
  });
});

describe('formatMoney()', () => {
  it('always shows two decimals', () => {
    expect(formatMoney(495)).toBe('495.00');
    expect(formatMoney(4800)).toBe('4,800.00');
    expect(formatMoney(0.5)).toBe('0.50');
    expect(formatMoney(1234.565)).toBe('1,234.57');
    expect(formatMoney(-0)).toBe('0.00');
  });

  it('uses Arabic-Indic digits when asked and rejects bad input', () => {
    expect(formatMoney(4800, { numerals: 'arabic', locale: 'ar' })).not.toMatch(/[0-9]/);
    expect(() => formatMoney(NaN)).toThrow(TypeError);
    expect(() => formatMoney(1, { numerals: 'roman' })).toThrow(RangeError);
  });
});

describe('formatDate()', () => {
  it('writes the day of the person\'s own clock as YYYY-MM-DD', () => {
    expect(formatDate(new Date(2026, 11, 12, 0, 30))).toBe('2026-12-12'); // half past midnight is still the 12th, whatever the time zone
    expect(formatDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    // A stored timestamp goes through the same clock (built here from local parts, so the check does not depend on the zone this runs in).
    expect(formatDate(new Date(2026, 0, 5, 23, 59).toISOString())).toBe('2026-01-05');
    expect(formatDate(new Date(2026, 6, 1, 12).getTime())).toBe('2026-07-01');
  });

  it('keeps a bare date as written and pads the parts', () => {
    expect(formatDate('2026-12-12')).toBe('2026-12-12');
    expect(formatDate(' 2026-02-03 ')).toBe('2026-02-03');
    expect(formatDate(new Date(2026, 2, 4))).toBe('2026-03-04');
    expect(formatDate(new Date(900, 0, 2))).toBe('0900-01-02');
  });

  it('uses Arabic-Indic digits when asked', () => {
    expect(formatDate('2026-12-12', { numerals: 'arabic' })).toBe('٢٠٢٦-١٢-١٢');
    expect(formatDate(new Date(2026, 0, 5), { numerals: 'arabic' })).toBe('٢٠٢٦-٠١-٠٥');
  });

  it('gives an empty text for anything that is not a date, never "Invalid Date" or the 1970 epoch', () => {
    for (const value of [undefined, null, '', '   ', 'tomorrow', '2026-13-01', '2026-02-30', NaN, new Date(NaN), true, {}, []]) expect(formatDate(value), String(value)).toBe('');
    expect(formatDate(undefined, { numerals: 'arabic' })).toBe('');
  });

  it('refuses an unknown digit set', () => {
    expect(() => formatDate('2026-12-12', { numerals: 'roman' })).toThrow(RangeError);
  });
});
