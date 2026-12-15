import { describe, it, expect } from 'vitest';
import { unitTable, CONVERTER_MAX, CONVERTER_CATEGORIES, CONVERTER_DEFAULT_UNITS } from '../src/services/unit-table.js';
import { UNITS, unitsOf } from '../src/engines/units.js';

const row = (table, unit) => table.rows.find((entry) => entry.unit === unit).value;
// A number typed back into the box: plain digits, as a person would write it (the page does not read "1e-7").
const typedBack = (number) => number.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });

describe('unitTable()', () => {
  it('shows a length in every length unit, in the order of the unit list', () => {
    const table = unitTable({ category: 'length', unit: 'ft', text: '1' });
    expect(table.ok).toBe(true);
    expect(table.value).toBe(1);
    expect(table.rows.map((entry) => entry.unit)).toEqual(['mm', 'cm', 'm', 'in', 'ft']);
    expect(row(table, 'mm')).toBe(304.8); // 1 ft is exactly 304.8 mm
    expect(row(table, 'cm')).toBe(30.48);
    expect(row(table, 'm')).toBe(0.3048);
    expect(row(table, 'in')).toBe(12);
    expect(row(table, 'ft')).toBe(1);
  });

  it('works out an inch from millimetres and a foot from an inch (hand-checked)', () => {
    const table = unitTable({ category: 'length', unit: 'mm', text: '25.4' });
    expect(row(table, 'in')).toBe(1);
    expect(row(table, 'cm')).toBe(2.54);
    expect(row(table, 'm')).toBe(0.0254);
    expect(row(table, 'ft')).toBe(0.0833333333333); // 1/12, kept to 12 significant digits
  });

  it('converts a board foot as 144 cubic inches', () => {
    const table = unitTable({ category: 'volume', unit: 'bf', text: '1' });
    expect(row(table, 'in3')).toBe(144);
    expect(row(table, 'ft3')).toBe(0.0833333333333);
    expect(row(table, 'm3')).toBe(0.002359737216); // 144 x 0.0254^3
    expect(row(table, 'l')).toBe(2.359737216);
    expect(row(table, 'cm3')).toBe(2359.737216);
    expect(row(table, 'mm3')).toBe(2359737.216);
  });

  it('converts pounds, areas and densities', () => {
    const pounds = unitTable({ category: 'mass', unit: 'lb', text: '1' });
    expect(row(pounds, 'kg')).toBe(0.45359237);
    expect(row(pounds, 'g')).toBe(453.59237);
    expect(row(pounds, 't')).toBe(0.00045359237);
    const area = unitTable({ category: 'area', unit: 'm2', text: '1' });
    expect(row(area, 'cm2')).toBe(10000);
    expect(row(area, 'mm2')).toBe(1000000);
    expect(row(area, 'ft2')).toBeCloseTo(10.7639104167, 9);
    const density = unitTable({ category: 'density', unit: 'gcm3', text: '1' });
    expect(row(density, 'kgm3')).toBe(1000);
    expect(row(density, 'lbft3')).toBeCloseTo(62.42796, 5); // the textbook figure for water
  });

  it('reads the typed text the way every other page does: comma, Arabic digits, spaces', () => {
    expect(unitTable({ category: 'length', unit: 'm', text: '2,5' }).value).toBe(2.5);
    expect(unitTable({ category: 'length', unit: 'm', text: '١٢٫٥' }).value).toBe(12.5);
    expect(unitTable({ category: 'length', unit: 'mm', text: '  1,500 ' }).value).toBe(1500);
    expect(row(unitTable({ category: 'length', unit: 'mm', text: '1,500' }), 'm')).toBe(1.5);
  });

  it('zero converts to zero everywhere, and "-0" is just zero', () => {
    for (const text of ['0', '-0', '0.0']) {
      const table = unitTable({ category: 'mass', unit: 'kg', text });
      expect(table.ok).toBe(true);
      expect(table.rows.every((entry) => Object.is(entry.value, 0))).toBe(true);
      expect(Object.is(table.value, 0)).toBe(true);
    }
  });

  it('says what is wrong with the text, without a result', () => {
    expect(unitTable({ category: 'length', unit: 'm', text: '' })).toEqual({ ok: false, code: 'REQUIRED' });
    expect(unitTable({ category: 'length', unit: 'm', text: '   ' })).toEqual({ ok: false, code: 'REQUIRED' });
    expect(unitTable({ category: 'length', unit: 'm', text: undefined })).toEqual({ ok: false, code: 'REQUIRED' });
    for (const text of ['abc', '1e5', '1..2', '--1', '12 mm', 'Infinity', '1,2,3']) expect(unitTable({ category: 'length', unit: 'm', text }), text).toEqual({ ok: false, code: 'NOT_A_NUMBER' });
    expect(unitTable({ category: 'length', unit: 'm', text: '-0.5' })).toEqual({ ok: false, code: 'NEGATIVE' });
  });

  it('accepts the limit itself and refuses anything above it', () => {
    expect(CONVERTER_MAX).toBe(1e12);
    expect(unitTable({ category: 'length', unit: 'm', text: '1000000000000' }).ok).toBe(true);
    expect(unitTable({ category: 'length', unit: 'm', text: '1000000000001' })).toEqual({ ok: false, code: 'TOO_LARGE', params: { limit: 1e12 } });
  });

  it('refuses a category or a unit it does not have: that is a mistake in the page, not in the typing', () => {
    expect(() => unitTable({ category: 'speed', unit: 'm', text: '1' })).toThrow(RangeError);
    expect(() => unitTable({ category: 'length', unit: 'kg', text: '1' })).toThrow(RangeError); // never length -> mass
    expect(() => unitTable({ category: 'length', unit: 'furlong', text: '1' })).toThrow(RangeError);
    expect(() => unitTable({ category: 'length', unit: 'toString', text: '1' })).toThrow(RangeError);
    expect(() => unitTable({ category: 'toString', unit: 'm', text: '1' })).toThrow(RangeError);
  });

  it('offers every unit of every category, each once, and starts each category on a unit that belongs to it', () => {
    expect(CONVERTER_CATEGORIES).toEqual(['length', 'area', 'volume', 'mass', 'density']);
    for (const category of CONVERTER_CATEGORIES) {
      expect(UNITS[CONVERTER_DEFAULT_UNITS[category]].category).toBe(category);
      const table = unitTable({ category, unit: CONVERTER_DEFAULT_UNITS[category], text: '1' });
      expect(table.rows.map((entry) => entry.unit)).toEqual(unitsOf(category));
      expect(new Set(table.rows.map((entry) => entry.unit)).size).toBe(table.rows.length);
    }
  });

  it('is consistent: going to another unit and back gives the same number, for any value', () => {
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (const category of CONVERTER_CATEGORIES) {
      const ids = unitsOf(category);
      for (let i = 0; i < 60; i += 1) {
        const value = Math.round(next() * 1e6) / 1e3 + 0.001; // 0.001 .. 1000.001
        const from = ids[Math.floor(next() * ids.length)];
        const to = ids[Math.floor(next() * ids.length)];
        const there = row(unitTable({ category, unit: from, text: typedBack(value) }), to);
        const back = row(unitTable({ category, unit: to, text: typedBack(there) }), from);
        // 12 significant digits are kept at each step, so the way back agrees to about 11.
        expect(Math.abs(back - value) / value, `${value} ${from} -> ${to}`).toBeLessThan(1e-10);
      }
    }
  });
});
