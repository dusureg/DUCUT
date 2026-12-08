import { describe, it, expect } from 'vitest';
import { UNITS, UNIT_CATEGORIES, BASE_UNIT, UnitError, convert, clean, isUnit, toBase, fromBase, unitsOf } from '../src/engines/units.js';

describe('the unit table', () => {
  it('has every unit the specification asks for: mm, cm, m, inches, feet, cubic metres, cubic feet', () => {
    for (const id of ['mm', 'cm', 'm', 'in', 'ft']) expect(UNITS[id].category).toBe('length');
    for (const id of ['m3', 'ft3']) expect(UNITS[id].category).toBe('volume');
  });

  it('gives every category a base unit with factor 1', () => {
    for (const category of UNIT_CATEGORIES) {
      expect(UNITS[BASE_UNIT[category]]).toMatchObject({ category, factor: 1 });
      expect(unitsOf(category).length).toBeGreaterThanOrEqual(3);
    }
  });

  it('lists the units of a category in a fixed, readable order', () => {
    expect(unitsOf('length')).toEqual(['mm', 'cm', 'm', 'in', 'ft']);
    expect(unitsOf('volume')).toEqual(['mm3', 'cm3', 'l', 'm3', 'in3', 'ft3', 'bf']);
    expect(unitsOf('mass')).toEqual(['g', 'kg', 't', 'lb']);
    expect(unitsOf('density')).toEqual(['kgm3', 'gcm3', 'lbft3']);
  });

  it('recognises units and their category', () => {
    expect(isUnit('mm')).toBe(true);
    expect(isUnit('mm', 'length')).toBe(true);
    expect(isUnit('mm', 'volume')).toBe(false);
    expect(isUnit('furlong')).toBe(false);
    expect(isUnit(undefined)).toBe(false);
    expect(isUnit('toString')).toBe(false); // inherited property names are not units
  });
});

describe('convert: values worked out by hand', () => {
  const cases = [
    // [value, from, to, expected]
    [1, 'in', 'mm', 25.4],
    [1, 'ft', 'm', 0.3048],
    [1, 'ft', 'in', 12],
    [1, 'm', 'mm', 1000],
    [100, 'cm', 'm', 1],
    [2.5, 'm', 'cm', 250],
    [50, 'mm', 'in', 50 / 25.4],
    [1, 'ft2', 'm2', 0.09290304],
    [1, 'm2', 'cm2', 10000],
    [1, 'in2', 'mm2', 645.16],
    [1, 'ft3', 'm3', 0.028316846592],
    [1, 'ft3', 'in3', 1728],
    [1, 'm3', 'l', 1000],
    [1, 'l', 'cm3', 1000],
    [1, 'bf', 'in3', 144],
    [12, 'bf', 'ft3', 1],
    [1, 'bf', 'm3', 0.002359737216],
    [1, 'lb', 'kg', 0.45359237],
    [1, 't', 'kg', 1000],
    [2500, 'g', 'kg', 2.5],
    [1, 'gcm3', 'kgm3', 1000],
    [62.4, 'lbft3', 'gcm3', 62.4 * (0.45359237 / 0.3048 ** 3) / 1000],
  ];
  it.each(cases)('%d %s -> %s', (value, from, to, expected) => {
    expect(convert(value, from, to)).toBeCloseTo(expected, 10);
  });

  it('knows a cubic metre is about 35.3147 cubic feet and a cubic foot about 28.3168 litres', () => {
    expect(convert(1, 'm3', 'ft3')).toBeCloseTo(35.3146667215, 9);
    expect(convert(1, 'ft3', 'l')).toBeCloseTo(28.316846592, 9);
  });

  it('returns the value untouched when the units are the same', () => {
    expect(convert(0.1 + 0.2, 'mm', 'mm')).toBe(0.1 + 0.2);
  });

  it('removes floating-point noise instead of showing it', () => {
    expect(convert(0.1 + 0.2, 'm', 'cm')).toBe(30); // would be 30.000000000000004
    expect(clean(0.015000000000000003)).toBe(0.015);
    expect(convert(3, 'ft', 'in')).toBe(36);
  });

  it('round-trips every unit through every other unit of its category', () => {
    for (const category of UNIT_CATEGORIES) {
      for (const a of unitsOf(category)) {
        for (const b of unitsOf(category)) {
          const back = convert(convert(1234.5678, a, b), b, a);
          expect(Math.abs(back - 1234.5678) / 1234.5678).toBeLessThan(1e-10);
        }
      }
    }
  });

  it('converts negative numbers and zero', () => {
    expect(convert(-2, 'm', 'mm')).toBe(-2000);
    expect(convert(0, 'ft', 'm')).toBe(0);
  });
});

describe('convert: invalid use is an error, never a guess', () => {
  it('refuses to convert between categories', () => {
    expect(() => convert(1, 'm', 'm3')).toThrowError(expect.objectContaining({ code: 'CATEGORY_MISMATCH' }));
    expect(() => convert(1, 'm3', 'kg')).toThrowError(UnitError);
    expect(() => convert(1, 'kg', 'kgm3')).toThrowError(expect.objectContaining({ code: 'CATEGORY_MISMATCH' }));
  });

  it('refuses unknown units', () => {
    expect(() => convert(1, 'furlong', 'm')).toThrowError(expect.objectContaining({ code: 'UNKNOWN_UNIT' }));
    expect(() => convert(1, 'm', undefined)).toThrowError(expect.objectContaining({ code: 'UNKNOWN_UNIT' }));
    expect(() => convert(1, 'm', 'constructor')).toThrowError(expect.objectContaining({ code: 'UNKNOWN_UNIT' }));
  });

  it('refuses values that are not finite numbers', () => {
    for (const value of [Number.NaN, Infinity, -Infinity, '5', null, undefined]) {
      expect(() => convert(value, 'm', 'mm')).toThrowError(expect.objectContaining({ code: 'INVALID_VALUE' }));
    }
  });
});

describe('toBase and fromBase', () => {
  it('convert to and from the SI base unit without rounding', () => {
    expect(toBase(50, 'mm')).toBe(50 * 0.001);
    expect(fromBase(0.0254, 'in')).toBeCloseTo(1, 12);
    expect(() => toBase(1, 'nope')).toThrowError(expect.objectContaining({ code: 'UNKNOWN_UNIT' }));
  });
});
