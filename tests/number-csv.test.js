import { describe, it, expect } from 'vitest';
import { parseNumber, roundTo, normalizeDigits } from '../src/utils/number.js';
import { parseCsv, toCsv, detectDelimiter, CsvError } from '../src/utils/csv.js';

describe('parseNumber', () => {
  it.each([
    ['2440', 2440],
    ['  12.5 ', 12.5],
    ['-3', -3],
    ['+7', 7],
    ['.5', 0.5],
    ['5.', 5],
    ['١٢٣', 123],
    ['۱۲۳', 123],
    ['٣٫٥', 3.5],
    ['١٬٢٣٤', 1234],
    ['1,5', 1.5],
    ['0,125', 0.125],
    ['1,500', 1500],
    ['1,234,567', 1234567],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['1.500', 1.5],
    ['1 234', 1234],
  ])('reads %j as %d', (text, expected) => {
    expect(parseNumber(text)).toBeCloseTo(expected, 10);
  });

  it.each(['', '   ', 'abc', '12abc', '1,2,3', '1..2', '1.2.3', '--1', '1e5', '0x10', ',', '.', '1,23,456', '12,34.5', null, undefined, {}, [], true])(
    'rejects %j',
    (value) => {
      expect(parseNumber(value)).toBeNaN();
    },
  );

  it('passes finite numbers through and rejects NaN and Infinity', () => {
    expect(parseNumber(5)).toBe(5);
    expect(parseNumber(Number.NaN)).toBeNaN();
    expect(parseNumber(Infinity)).toBeNaN();
  });

  it('normalizes digit sets', () => {
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ab')).toBe('01234567890123456789ab');
  });
});

describe('roundTo', () => {
  it('rounds without the 1.005 problem', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.5, 0)).toBe(3);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
  });
  it('rejects non-finite input', () => {
    expect(() => roundTo(Number.NaN)).toThrow(TypeError);
  });
});

describe('CSV', () => {
  it('detects comma, semicolon and tab', () => {
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(detectDelimiter('a;b;c')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('"a;b",c')).toBe(',');
    expect(detectDelimiter('single')).toBe(',');
  });

  it('parses quoted fields, escaped quotes, embedded newlines and CRLF', () => {
    const rows = parseCsv('name,note\r\n"A, B","say ""hi"""\r\n"line1\nline2",x\r\n');
    expect(rows).toEqual([
      ['name', 'note'],
      ['A, B', 'say "hi"'],
      ['line1\nline2', 'x'],
    ]);
  });

  it('skips blank lines, strips a BOM and keeps empty cells', () => {
    expect(parseCsv('﻿a,,c\n\n  \nd,e,f')).toEqual([['a', '', 'c'], ['d', 'e', 'f']]);
  });

  it('reads Arabic text and semicolon files', () => {
    expect(parseCsv('باب;800;2000;2')).toEqual([['باب', '800', '2000', '2']]);
  });

  it('reports an unclosed quote', () => {
    expect(() => parseCsv('a,"b')).toThrowError(expect.objectContaining({ code: 'UNCLOSED_QUOTE' }));
    expect(() => parseCsv(5)).toThrow(CsvError);
  });

  it('writes and re-reads awkward values', () => {
    const rows = [['a,b', 'say "x"', 'two\nlines'], [1, -2.5, true]];
    const text = toCsv(rows);
    expect(parseCsv(text)).toEqual([['a,b', 'say "x"', 'two\nlines'], ['1', '-2.5', 'true']]);
  });

  it('defuses spreadsheet formulas in text but leaves negative numbers alone', () => {
    const text = toCsv([['=SUM(A1)', '+1', '-1', '@x', -5, 'ok']]);
    expect(text).toBe("'=SUM(A1),'+1,'-1,'@x,-5,ok\r\n");
  });

  it('can write a BOM and another delimiter', () => {
    expect(toCsv([['a', 'b;c']], { delimiter: ';', bom: true })).toBe('﻿a;"b;c"\r\n');
  });
});
