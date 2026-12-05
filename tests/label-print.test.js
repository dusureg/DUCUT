import { describe, it, expect } from 'vitest';
import { printLayout, pageCount, labelPages, printCss, PRINT_MODES } from '../src/engines/label-print.js';
import { codeImage, IMAGE_LIMITS } from '../src/engines/code-image.js';
import { serialize } from '../src/engines/svg.js';
import { CodeError } from '../src/engines/codes.js';
import { safeFileName } from '../src/utils/download.js';
import { pieceCsv, PIECE_COLUMNS } from '../src/engines/cutlist-export.js';
import { expandPieces } from '../src/engines/identification.js';
import { parseCsv } from '../src/utils/csv.js';

describe('printLayout', () => {
  it('roll: the page is the label, one per page, no offset', () => {
    expect(printLayout('roll', { width: 100, height: 60 })).toEqual({ ok: true, mode: 'roll', labelWidth: 100, labelHeight: 60, pageWidth: 100, pageHeight: 60, columns: 1, rows: 1, perPage: 1, gap: 0, offsetX: 0, offsetY: 0 });
  });
  it('sheet: A4 portrait grid, centred inside the margins', () => {
    const l = printLayout('sheet', { width: 100, height: 60 });
    // (210 - 16 + 2) / 102 = 1 column; (297 - 16 + 2) / 62 = 4 rows
    expect(l).toMatchObject({ ok: true, pageWidth: 210, pageHeight: 297, columns: 1, rows: 4, perPage: 4, gap: 2 });
    expect(l.offsetX).toBe(55);
    expect(l.offsetY).toBe(25.5); // (297 - (4*60 + 3*2)) / 2
  });
  it('sheet: many small labels', () => {
    const l = printLayout('sheet', { width: 50, height: 30 });
    expect(l.columns).toBe(3); // (194 + 2) / 52 = 3.77
    expect(l.rows).toBe(8); // (281 + 2) / 32 = 8.8
    expect(l.perPage).toBe(24);
    expect(l.offsetX * 2 + 3 * 50 + 2 * 2).toBeCloseTo(210, 5);
    expect(l.offsetY).toBeGreaterThanOrEqual(8);
  });
  it('sheet: refuses a label that does not fit', () => {
    expect(printLayout('sheet', { width: 200, height: 60 })).toEqual({ ok: false, code: 'TOO_BIG' });
    expect(printLayout('sheet', { width: 100, height: 290 })).toEqual({ ok: false, code: 'TOO_BIG' });
  });
  it('refuses an unknown mode', () => {
    expect(printLayout('poster', { width: 10, height: 10 })).toEqual({ ok: false, code: 'MODE' });
    expect(PRINT_MODES).toEqual(['roll', 'sheet']);
  });
  it('counts and splits pages', () => {
    const l = printLayout('sheet', { width: 100, height: 60 });
    expect(pageCount(0, l)).toBe(0);
    expect(pageCount(4, l)).toBe(1);
    expect(pageCount(5, l)).toBe(2);
    const pages = labelPages([1, 2, 3, 4, 5, 6, 7, 8, 9], l);
    expect(pages).toEqual([[1, 2, 3, 4], [5, 6, 7, 8], [9]]);
    expect(labelPages([], l)).toEqual([]);
    expect(pageCount(7, printLayout('roll', { width: 50, height: 30 }))).toBe(7);
  });
});

describe('printCss', () => {
  it('sets the page size and the grid', () => {
    const css = printCss(printLayout('sheet', { width: 50, height: 30 }));
    expect(css).toContain('@page { size: 210mm 297mm; margin: 0; }');
    expect(css).toContain('grid-template-columns: repeat(3, 50mm)');
    expect(css).toContain('grid-auto-rows: 30mm');
    expect(css).toContain('break-after: page');
    expect(css).toContain('.label-page:last-child { break-after: auto');
  });
  it('roll pages are exactly the label size', () => {
    const css = printCss(printLayout('roll', { width: 70, height: 40 }));
    expect(css).toContain('@page { size: 70mm 40mm; margin: 0; }');
    expect(css).toContain('padding: 0mm 0 0 0mm');
  });
  it('only ever writes numbers into the style, even if given text', () => {
    const css = printCss({ pageWidth: '1}</style><script>', pageHeight: 1, columns: 1, labelWidth: 1, labelHeight: 1, gap: 0, offsetX: 0, offsetY: 0 });
    expect(css).not.toContain('<script>');
    expect(css).toContain('NaNmm');
  });
});

describe('codeImage', () => {
  it('draws a barcode of the requested size with the text under it', () => {
    const r = codeImage('barcode', 'KIT-001-01', { width: 60, height: 20 });
    const svg = serialize(r.tree);
    expect(r).toMatchObject({ width: 60, height: 20, warnings: [] });
    expect(svg).toContain('viewBox="0 0 60 20"');
    expect(svg).toContain('width="60mm"');
    expect(svg).toContain('>KIT-001-01</text>');
    expect(svg).toContain('<title>KIT-001-01</title>');
  });
  it('leaves the text out when asked', () => {
    expect(serialize(codeImage('barcode', 'A-1', { showText: false }).tree)).not.toContain('<text');
  });
  it('draws a square QR code, with a text line below that adds to the height', () => {
    const r = codeImage('qr', 'KIT-001-01', { size: 40 });
    expect(r.width).toBe(40);
    expect(r.height).toBeGreaterThan(40);
    expect(r.height).toBeLessThanOrEqual(44.5);
    expect(codeImage('qr', 'KIT-001-01', { size: 40, showText: false }).height).toBe(40);
  });
  it('warns when the narrowest bar or module is too small to scan reliably', () => {
    const bar = codeImage('barcode', 'KIT-001-01-EXTRA-LONG-CODE-0123456789', { width: 20, height: 10 });
    expect(bar.warnings[0]).toMatchObject({ code: 'BARCODE_TOO_DENSE' });
    expect(bar.warnings[0].moduleMm).toBeLessThan(0.2);
    expect(codeImage('qr', 'KIT-001-01', { size: 10 }).warnings).toEqual([]); // 21 modules + quiet zone: 0.34 mm each
    const qr = codeImage('qr', 'KIT-001-01-EXTRA-LONG-CODE-0123456789', { size: 10 });
    expect(qr.warnings[0]).toMatchObject({ code: 'QR_TOO_DENSE' });
    expect(qr.warnings[0].moduleMm).toBeLessThan(0.3);
  });
  it('rejects bad text with a CodeError and bad sizes with a RangeError', () => {
    expect(() => codeImage('qr', '')).toThrow(CodeError);
    expect(() => codeImage('barcode', 'مرحبا')).toThrow(CodeError);
    expect(() => codeImage('barcode', 'x'.repeat(81))).toThrow(CodeError);
    expect(() => codeImage('barcode', 'A', { width: 19, height: 20 })).toThrow(RangeError);
    expect(() => codeImage('barcode', 'A', { width: 60, height: 101 })).toThrow(RangeError);
    expect(() => codeImage('qr', 'A', { size: 9 })).toThrow(RangeError);
    expect(() => codeImage('qr', 'A', { size: 151 })).toThrow(RangeError);
    expect(() => codeImage('datamatrix', 'A')).toThrow(RangeError);
    expect(IMAGE_LIMITS.qr.maxSize).toBe(150);
  });
  it('escapes the text so it cannot add markup', () => {
    const svg = serialize(codeImage('barcode', '<b>&"', { width: 60, height: 20 }).tree);
    expect(svg).not.toContain('<b>');
    expect(svg).toContain('&lt;b&gt;&amp;&quot;');
  });
});

describe('safeFileName', () => {
  it('keeps letters and digits of any language and turns the rest into hyphens', () => {
    expect(safeFileName('Kitchen #2 / Base units')).toBe('Kitchen-2-Base-units');
    expect(safeFileName('مطبخ أحمد 2')).toBe('مطبخ-أحمد-2');
  });
  it('never returns an empty name, a path, or a very long name', () => {
    expect(safeFileName('///')).toBe('file');
    expect(safeFileName('', 'parts')).toBe('parts');
    expect(safeFileName(null)).toBe('file');
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('a'.repeat(200)).length).toBe(80);
    expect(safeFileName('a'.repeat(79) + '-b')).toBe('a'.repeat(79));
  });
});

describe('pieceCsv', () => {
  const parts = [{ id: 'KIT-001', name: 'Side', materialId: 'M1', thickness: 18, length: 720, width: 560, quantity: 3 }, { id: 'KIT-002', name: 'Top, "wide"', materialId: 'M1', thickness: 18, length: 800, width: 560, quantity: 1 }];
  const rows = parseCsv(pieceCsv(expandPieces(parts), { projectCode: 'KIT', materialName: () => 'Birch 18' }));
  it('has one row per piece with its code', () => {
    expect(rows[0]).toEqual([...PIECE_COLUMNS]);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['KIT-001-01', 'KIT-001-02', 'KIT-001-03', 'KIT-002-01']);
    expect(rows[2]).toEqual(['KIT-001-02', 'KIT-001', '2', '3', 'KIT', 'Side', 'Birch 18', '18', '720', '560']);
    expect(rows[4][5]).toBe('Top, "wide"');
  });
});
