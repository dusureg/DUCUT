import { describe, it, expect } from 'vitest';
import {
  DIMENSION_UNITS,
  MAX_DIMENSION_MM,
  fromMm,
  mmOf,
  normalizeEntry,
  normalizeUnit,
  parseDimension,
  parseQuantityText,
  plainNumber,
  splitUnitSuffix,
  toMm,
} from '../src/engines/dimension.js';
import { UNITS } from '../src/engines/units.js';

describe('the five units', () => {
  it('are mm, cm, m, inch and foot, and each one is a length unit of the converter', () => {
    expect(DIMENSION_UNITS).toEqual(['mm', 'cm', 'm', 'in', 'ft']);
    for (const unit of DIMENSION_UNITS) expect(UNITS[unit].category).toBe('length');
  });

  it('normalizeUnit accepts the five, treats a missing unit as mm (older saved entries) and refuses anything else', () => {
    for (const unit of DIMENSION_UNITS) expect(normalizeUnit(unit)).toBe(unit);
    expect(normalizeUnit(undefined)).toBe('mm');
    expect(normalizeUnit(null)).toBe('mm');
    expect(normalizeUnit('')).toBe('mm');
    expect(normalizeUnit('yd')).toBeNull();
    expect(normalizeUnit('MM')).toBeNull();
    expect(normalizeUnit(5)).toBeNull();
  });
});

describe('toMm and fromMm', () => {
  it('use the exact definitions: 1 in = 25.4 mm, 1 ft = 304.8 mm, 1 m = 1000 mm, 1 cm = 10 mm', () => {
    expect(toMm(1, 'mm')).toBe(1);
    expect(toMm(1, 'cm')).toBe(10);
    expect(toMm(1, 'm')).toBe(1000);
    expect(toMm(1, 'in')).toBe(25.4);
    expect(toMm(1, 'ft')).toBe(304.8);
  });

  it('give clean numbers, without the noise of binary arithmetic', () => {
    expect(toMm(0.75, 'in')).toBe(19.05);
    expect(toMm(0.125, 'in')).toBe(3.175);
    expect(toMm(8, 'ft')).toBe(2438.4);
    expect(toMm(4, 'ft')).toBe(1219.2);
    expect(toMm(96, 'in')).toBe(2438.4);
    expect(toMm(48, 'in')).toBe(1219.2);
    expect(toMm(0.1, 'm')).toBe(100);
    expect(toMm(1.1, 'cm')).toBe(11);
    expect(toMm(33.3, 'cm')).toBe(333);
    expect(toMm(244, 'cm')).toBe(2440);
    expect(toMm(2.44, 'm')).toBe(2440);
    expect(toMm(720, 'mm')).toBe(720);
  });

  it('four exact pieces still fill the sheet exactly (no sliver from rounding)', () => {
    expect(toMm(12, 'in') * 4).toBe(toMm(48, 'in'));
    expect(toMm(1, 'ft') * 4).toBe(toMm(48, 'in'));
    expect(toMm(61, 'cm') * 4).toBe(toMm(244, 'cm'));
  });

  it('fromMm is the inverse for ordinary sizes in every unit', () => {
    for (const unit of DIMENSION_UNITS) {
      for (const value of [1, 2.5, 12, 33.3, 720, 2440, 0.125]) expect(fromMm(toMm(value, unit), unit)).toBeCloseTo(value, 9);
    }
    expect(fromMm(25.4, 'in')).toBe(1);
    expect(fromMm(2440, 'ft')).toBeCloseTo(8.005249, 6);
    expect(fromMm(2440, 'm')).toBe(2.44);
  });
});

describe('parseQuantityText', () => {
  it('reads decimals the way the rest of the app does', () => {
    expect(parseQuantityText('720')).toBe(720);
    expect(parseQuantityText('720.5')).toBe(720.5);
    expect(parseQuantityText('720,5')).toBe(720.5);
    expect(parseQuantityText('1,220')).toBe(1220);
    expect(parseQuantityText(' 12 ')).toBe(12);
    expect(parseQuantityText('٧٢٠')).toBe(720);
    expect(parseQuantityText('٧٢٠٫٥')).toBe(720.5);
  });

  it('reads fractions and mixed numbers', () => {
    expect(parseQuantityText('3/4')).toBe(0.75);
    expect(parseQuantityText('1/8')).toBe(0.125);
    expect(parseQuantityText('1 1/2')).toBe(1.5);
    expect(parseQuantityText('1-1/2')).toBe(1.5);
    expect(parseQuantityText('2 3/8')).toBe(2.375);
    expect(parseQuantityText('1 / 2')).toBe(0.5);
    expect(parseQuantityText('3 ⁄ 4')).toBe(0.75);
    expect(parseQuantityText('٣/٤')).toBe(0.75);
    expect(parseQuantityText('١ ١/٢')).toBe(1.5);
  });

  it('reads the fraction signs of a phone keyboard', () => {
    expect(parseQuantityText('½')).toBe(0.5);
    expect(parseQuantityText('1½')).toBe(1.5);
    expect(parseQuantityText('3¾')).toBe(3.75);
    expect(parseQuantityText('⅛')).toBe(0.125);
  });

  it('refuses what is not a number, a fraction over zero, or anything with stray characters', () => {
    for (const bad of ['', '   ', 'abc', '1/0', '0/0', '1/2/3', '1 1/', '/2', '1..2', '12x', '--1', null, undefined, {}, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(Number.isNaN(parseQuantityText(bad)), `${JSON.stringify(bad)}`).toBe(true);
    }
  });

  it('ignores spaces inside a plain number, as everywhere else in the app (1 220 is 1220)', () => {
    expect(parseQuantityText('1 220')).toBe(1220);
  });

  it('passes a real number through', () => {
    expect(parseQuantityText(5)).toBe(5);
  });
});

describe('splitUnitSuffix', () => {
  it('finds a unit typed after the number', () => {
    expect(splitUnitSuffix('90cm')).toEqual({ text: '90', unit: 'cm' });
    expect(splitUnitSuffix('90 CM')).toEqual({ text: '90', unit: 'cm' });
    expect(splitUnitSuffix('720mm')).toEqual({ text: '720', unit: 'mm' });
    expect(splitUnitSuffix('2.5 m')).toEqual({ text: '2.5', unit: 'm' });
    expect(splitUnitSuffix('2,5 metres')).toEqual({ text: '2,5', unit: 'm' });
    expect(splitUnitSuffix('3/4"')).toEqual({ text: '3/4', unit: 'in' });
    expect(splitUnitSuffix('1 1/2 in')).toEqual({ text: '1 1/2', unit: 'in' });
    expect(splitUnitSuffix('12 inches')).toEqual({ text: '12', unit: 'in' });
    expect(splitUnitSuffix("8'")).toEqual({ text: '8', unit: 'ft' });
    expect(splitUnitSuffix('8 ft')).toEqual({ text: '8', unit: 'ft' });
    expect(splitUnitSuffix('8 feet')).toEqual({ text: '8', unit: 'ft' });
    expect(splitUnitSuffix('7 mm')).toEqual({ text: '7', unit: 'mm' });
    expect(splitUnitSuffix('7.5 millimeters')).toEqual({ text: '7.5', unit: 'mm' });
  });

  it('knows the Arabic names', () => {
    expect(splitUnitSuffix('٩٠ سم')).toEqual({ text: '٩٠', unit: 'cm' });
    expect(splitUnitSuffix('٧٢٠ مم')).toEqual({ text: '٧٢٠', unit: 'mm' });
    expect(splitUnitSuffix('٢ م')).toEqual({ text: '٢', unit: 'm' });
    expect(splitUnitSuffix('٢ متر')).toEqual({ text: '٢', unit: 'm' });
    expect(splitUnitSuffix('٣ بوصة')).toEqual({ text: '٣', unit: 'in' });
    expect(splitUnitSuffix('٨ قدم')).toEqual({ text: '٨', unit: 'ft' });
  });

  it('keeps mm and m apart, and leaves alone what has no unit or no number', () => {
    expect(splitUnitSuffix('5m').unit).toBe('m');
    expect(splitUnitSuffix('5mm').unit).toBe('mm');
    expect(splitUnitSuffix('720')).toEqual({ text: '720', unit: null });
    expect(splitUnitSuffix('mm')).toEqual({ text: 'mm', unit: null });
    expect(splitUnitSuffix('5 apples')).toEqual({ text: '5 apples', unit: null });
    expect(splitUnitSuffix('')).toEqual({ text: '', unit: null });
    expect(splitUnitSuffix(undefined)).toEqual({ text: '', unit: null });
  });
});

describe('normalizeEntry', () => {
  it('moves a typed unit into the list and keeps the number as typed', () => {
    expect(normalizeEntry('90cm', 'mm')).toEqual({ text: '90', unit: 'cm' });
    expect(normalizeEntry('3/4"', 'mm')).toEqual({ text: '3/4', unit: 'in' });
    expect(normalizeEntry('720', 'cm')).toEqual({ text: '720', unit: 'cm' });
  });

  it('folds feet and inches into inches', () => {
    expect(normalizeEntry('5\'3"', 'mm')).toEqual({ text: '63', unit: 'in' });
    expect(normalizeEntry("5' 3\"", 'mm')).toEqual({ text: '63', unit: 'in' });
    expect(normalizeEntry('5 ft 3 in', 'mm')).toEqual({ text: '63', unit: 'in' });
    expect(normalizeEntry('5ft3in', 'mm')).toEqual({ text: '63', unit: 'in' });
    expect(normalizeEntry("5'-3 1/2\"", 'mm')).toEqual({ text: '63.5', unit: 'in' });
    expect(normalizeEntry("8' 0\"", 'mm')).toEqual({ text: '96', unit: 'in' });
    expect(normalizeEntry("٥' ٣\"", 'mm')).toEqual({ text: '63', unit: 'in' });
  });

  it('leaves what it does not understand as typed, and fills a missing unit from the list', () => {
    expect(normalizeEntry('abc', 'cm')).toEqual({ text: 'abc', unit: 'cm' });
    expect(normalizeEntry('', 'm')).toEqual({ text: '', unit: 'm' });
    expect(normalizeEntry('  12  ', 'in')).toEqual({ text: '12', unit: 'in' });
    expect(normalizeEntry('12', undefined)).toEqual({ text: '12', unit: 'mm' });
  });
});

describe('parseDimension', () => {
  it('turns a box and its unit into millimetres', () => {
    expect(parseDimension('720', 'mm')).toEqual({ ok: true, value: 720, unit: 'mm', mm: 720 });
    expect(parseDimension('72', 'cm')).toEqual({ ok: true, value: 72, unit: 'cm', mm: 720 });
    expect(parseDimension('0.72', 'm')).toEqual({ ok: true, value: 0.72, unit: 'm', mm: 720 });
    expect(parseDimension('3/4', 'in')).toEqual({ ok: true, value: 0.75, unit: 'in', mm: 19.05 });
    expect(parseDimension('8', 'ft')).toEqual({ ok: true, value: 8, unit: 'ft', mm: 2438.4 });
    expect(parseDimension('1 1/2', 'in').mm).toBe(38.1);
  });

  it('lets a unit typed after the number win over the list', () => {
    expect(parseDimension('90cm', 'mm')).toEqual({ ok: true, value: 90, unit: 'cm', mm: 900 });
    expect(parseDimension('2m', 'in').mm).toBe(2000);
    expect(parseDimension('3/4"', 'mm').mm).toBe(19.05);
    expect(parseDimension("8'", 'mm').mm).toBe(2438.4);
  });

  it('reads feet and inches together', () => {
    expect(parseDimension('5\'3"', 'mm')).toEqual({ ok: true, value: 63, unit: 'in', mm: 1600.2 });
    expect(parseDimension('8 ft 0 in', 'cm').mm).toBe(2438.4);
  });

  it('reads Arabic digits and unit names', () => {
    expect(parseDimension('٧٢٠', 'mm').mm).toBe(720);
    expect(parseDimension('٩٠ سم', 'mm').mm).toBe(900);
    expect(parseDimension('٣/٤ بوصة', 'mm').mm).toBe(19.05);
  });

  it('defaults to millimetres', () => {
    expect(parseDimension('720')).toEqual({ ok: true, value: 720, unit: 'mm', mm: 720 });
  });

  it('reports a blank box, text that is not a size and a unit that does not exist', () => {
    expect(parseDimension('', 'mm')).toEqual({ ok: false, code: 'REQUIRED' });
    expect(parseDimension('   ', 'mm')).toEqual({ ok: false, code: 'REQUIRED' });
    expect(parseDimension(undefined, 'mm')).toEqual({ ok: false, code: 'REQUIRED' });
    expect(parseDimension('abc', 'mm')).toEqual({ ok: false, code: 'NUMBER' });
    expect(parseDimension('12 apples', 'mm')).toEqual({ ok: false, code: 'NUMBER' });
    expect(parseDimension('1/0', 'in')).toEqual({ ok: false, code: 'NUMBER' });
    expect(parseDimension('mm', 'mm')).toEqual({ ok: false, code: 'NUMBER' });
    expect(parseDimension('5', 'yd')).toEqual({ ok: false, code: 'UNIT' });
  });

  it('keeps a negative sign so the caller can say it is not allowed', () => {
    expect(parseDimension('-5', 'mm')).toEqual({ ok: true, value: -5, unit: 'mm', mm: -5 });
  });

  it('mmOf gives NaN where parseDimension is not ok', () => {
    expect(mmOf('72', 'cm')).toBe(720);
    expect(Number.isNaN(mmOf('x', 'cm'))).toBe(true);
    expect(Number.isNaN(mmOf('', 'cm'))).toBe(true);
  });

  it('the largest accepted size is 100 m', () => {
    expect(MAX_DIMENSION_MM).toBe(100000);
  });
});

describe('plainNumber', () => {
  it('writes a number the way a box should hold it', () => {
    expect(plainNumber(63)).toBe('63');
    expect(plainNumber(63.5)).toBe('63.5');
    expect(plainNumber(1 / 3)).toBe('0.3333333333');
    expect(plainNumber(0.0000001)).toBe('0.0000001');
    expect(plainNumber(1e21)).toBe('1e+21');
  });
});
