import { codeImage } from '../src/engines/code-image.js';
import { describe, it, expect } from 'vitest';
import { code128Modules, qrMatrix, barcodeShape, qrShape, CodeError, BARCODE_QUIET_MODULES, QR_QUIET_MODULES, MAX_CODE_LENGTH } from '../src/engines/codes.js';
import { buildLabel, detailLines, fitText, estimateWidth, tileLabels, isRtlText, LABEL_TEMPLATES, DEFAULT_CAPTIONS, MIN_BAR_MM } from '../src/engines/labels.js';
import { labelData, expandPieces } from '../src/engines/identification.js';
import { serialize } from '../src/engines/svg.js';

const STOP = '1100011101011'; // Code 128 stop pattern including the final bar

/** Splits a module string into runs: [{ bar: true, length }]. */
function runs(modules) {
  const out = [];
  for (const char of modules) {
    const bar = char === '1';
    if (out.length > 0 && out[out.length - 1].bar === bar) out[out.length - 1].length += 1;
    else out.push({ bar, length: 1 });
  }
  return out;
}

describe('code128Modules', () => {
  it('is built from 11-module symbols and a 13-module stop', () => {
    for (const text of ['A', 'KIT-003-02', '0123456789', 'Hello World ~!#', 'a'.repeat(MAX_CODE_LENGTH)]) {
      const modules = code128Modules(text);
      expect((modules.length - 13) % 11, text).toBe(0);
      expect(modules.endsWith(STOP), text).toBe(true);
    }
  });
  it('starts and ends with a bar, and every symbol has three bars and three spaces within 11 modules', () => {
    const modules = code128Modules('KIT-003-02');
    expect(modules[0]).toBe('1');
    expect(modules.at(-1)).toBe('1');
    const body = modules.slice(0, -13);
    for (let i = 0; i < body.length; i += 11) {
      const symbol = body.slice(i, i + 11);
      const r = runs(symbol);
      expect(r, symbol).toHaveLength(6);
      expect(r.filter((x) => x.bar)).toHaveLength(3);
      expect(r.every((x) => x.length >= 1 && x.length <= 4), symbol).toBe(true);
    }
  });
  it('is longer for longer text and the same for the same text', () => {
    expect(code128Modules('KIT-003-02')).toBe(code128Modules('KIT-003-02'));
    expect(code128Modules('KIT-003-02')).not.toBe(code128Modules('KIT-003-03'));
    expect(code128Modules('ABCDEFGHIJ').length).toBeGreaterThan(code128Modules('ABCDE').length);
  });
  it('rejects empty, non-string, too long and non-ASCII input', () => {
    for (const bad of ['', null, undefined, 42]) expect(() => code128Modules(bad)).toThrow(CodeError);
    expect(() => code128Modules('a'.repeat(MAX_CODE_LENGTH + 1))).toThrow(expect.objectContaining({ code: 'TOO_LONG' }));
    for (const bad of ['باب', 'café', 'tab\there', 'line\nbreak', '\u0000']) expect(() => code128Modules(bad), JSON.stringify(bad)).toThrow(expect.objectContaining({ code: bad === '' ? 'EMPTY' : 'NOT_ASCII' }));
  });
});

describe('qrMatrix', () => {
  const finder = (m, r0, c0) => {
    // 7x7 finder: dark ring, light ring, dark 3x3 centre
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        const expected = ring !== 2;
        if (m[r0 + r][c0 + c] !== expected) return false;
      }
    }
    return true;
  };
  it('is a square matrix of a valid size with the three finder patterns', () => {
    for (const text of ['A', 'KIT-003-02', 'x'.repeat(60)]) {
      const m = qrMatrix(text);
      expect(m.length).toBeGreaterThanOrEqual(21);
      expect((m.length - 17) % 4).toBe(0);
      expect(m.every((row) => row.length === m.length)).toBe(true);
      expect(finder(m, 0, 0) && finder(m, 0, m.length - 7) && finder(m, m.length - 7, 0), text).toBe(true);
    }
  });
  it('grows with the text, is deterministic, and depends on the error-correction level', () => {
    expect(qrMatrix('x'.repeat(70)).length).toBeGreaterThan(qrMatrix('x').length);
    expect(qrMatrix('KIT-003-02')).toEqual(qrMatrix('KIT-003-02'));
    expect(qrMatrix('KIT-003-02', { level: 'H' })).not.toEqual(qrMatrix('KIT-003-02', { level: 'L' }));
  });
  it('rejects bad text and unknown levels', () => {
    expect(() => qrMatrix('')).toThrow(CodeError);
    expect(() => qrMatrix('باب')).toThrow(CodeError);
    expect(() => qrMatrix('A', { level: 'Z' })).toThrow(expect.objectContaining({ code: 'LEVEL' }));
  });
});

describe('shapes', () => {
  const numbers = (d) => [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  it('draws the barcode inside its box with the quiet zones empty', () => {
    const box = { x: 5, y: 7, width: 80, height: 12 };
    const { tree, moduleSize, modules } = barcodeShape('KIT-003-02', box);
    expect(moduleSize).toBeCloseTo(80 / (modules + 2 * BARCODE_QUIET_MODULES), 10);
    const path = tree.children[1].attrs.d;
    const xs = [...path.matchAll(/M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[3])]);
    expect(Math.min(...xs.map(([x]) => x))).toBeGreaterThanOrEqual(box.x + BARCODE_QUIET_MODULES * moduleSize - 1e-3);
    expect(Math.max(...xs.map(([x, w]) => x + w))).toBeLessThanOrEqual(box.x + box.width - BARCODE_QUIET_MODULES * moduleSize + 1e-3);
    expect(tree.children[0].attrs).toMatchObject({ ...box, fill: '#fff' });
  });
  it('draws the barcode bars with widths that are whole multiples of the module', () => {
    const { tree, moduleSize } = barcodeShape('KIT-003-02', { x: 0, y: 0, width: 100, height: 10 });
    const widths = [...tree.children[1].attrs.d.matchAll(/h(-?[\d.]+)v/g)].map((m) => Number(m[1]));
    for (const w of widths) expect(Math.abs(w / moduleSize - Math.round(w / moduleSize))).toBeLessThan(0.01);
  });
  it('draws the QR code inside its square with the quiet zone empty', () => {
    const { tree, moduleSize, modules } = qrShape('KIT-003-02', { x: 2, y: 3, size: 30 });
    expect(moduleSize).toBeCloseTo(30 / (modules + 2 * QR_QUIET_MODULES), 10);
    const all = numbers(tree.children[1].attrs.d);
    expect(all.length).toBeGreaterThan(0);
    const origins = [...tree.children[1].attrs.d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(Math.min(...origins.map(([x]) => x))).toBeGreaterThanOrEqual(2 + QR_QUIET_MODULES * moduleSize - 1e-3);
    expect(Math.min(...origins.map(([, y]) => y))).toBeGreaterThanOrEqual(3 + QR_QUIET_MODULES * moduleSize - 1e-3);
  });
  it('draws exactly the dark modules of the QR matrix', () => {
    const matrix = qrMatrix('KIT-003-02');
    const dark = matrix.flat().filter(Boolean).length;
    const { tree } = qrShape('KIT-003-02', { x: 0, y: 0, size: 29 });
    const widths = [...tree.children[1].attrs.d.matchAll(/h(-?[\d.]+)v/g)].map((m) => Number(m[1]));
    const moduleSize = 29 / (matrix.length + 8);
    expect(Math.round(widths.reduce((a, b) => a + b, 0) / moduleSize)).toBe(dark);
  });
});

/* ---------- labels ---------- */

const part = { id: 'KIT-003', projectId: 'p', name: 'Door', materialId: 'm', length: 720, width: 396, thickness: 18, quantity: 4, color: 'Oak', grain: 'along', surface: 'top', notes: 'Drill hinges', edgeNorth: 'A', edgeSouth: 'A', edgeEast: 'B' };
const data = (extra = {}) => labelData(expandPieces([{ ...part, ...extra }])[1], { projectCode: 'KIT', materialName: 'Birch 18', bandName: (id) => ({ A: 'PVC white', B: 'ABS oak' })[id] });
const text = (svg) => serialize(svg.tree);

describe('buildLabel', () => {
  it('offers templates that all fit the allowed sizes', () => {
    for (const tpl of LABEL_TEMPLATES) expect(() => buildLabel(data(), { width: tpl.width, height: tpl.height, codes: tpl.codes })).not.toThrow();
  });
  it('is an SVG with the physical size in millimetres', () => {
    const label = buildLabel(data(), { width: 100, height: 60 });
    expect(label.tree.attrs).toMatchObject({ viewBox: '0 0 100 60', width: '100mm', height: '60mm' });
    expect(text(label)).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });
  it('shows project, piece number, name, size, material, colour, grain, face, edges, notes and the code', () => {
    const svg = text(buildLabel(data(), { width: 100, height: 60 }));
    for (const expected of ['KIT', '2/4', 'Door', '720 × 396 × 18 mm', 'Birch 18 · Oak', 'Grain along length · Show face up', 'Edges: N+S PVC white · E ABS oak', 'Drill hinges', 'KIT-003-02']) {
      expect(svg, expected).toContain(expected);
    }
  });
  it('draws a QR code and a barcode for "both", only a QR code for "qr", only a barcode for "barcode"', () => {
    const count = (mode) => buildLabel(data(), { width: 100, height: 60, codes: mode }).tree.children.flat().filter((c) => c?.tag === 'g').length;
    expect(count('both')).toBe(2);
    expect(count('qr')).toBe(1);
    expect(count('barcode')).toBe(1);
  });
  it('escapes markup in names and notes', () => {
    const svg = text(buildLabel(data({ name: '<script>alert(1)</script> & "x"', notes: '</text><g onload="x">' }), { width: 100, height: 60 }));
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<g onload');
    expect(svg).toContain('&lt;script&gt;');
  });
  it('omits grain and face lines when there are none, and edge lines when nothing is banded', () => {
    const lines = detailLines(data({ grain: 'none', surface: 'any', edgeNorth: undefined, edgeSouth: undefined, edgeEast: undefined, notes: undefined })).map((l) => l.id);
    expect(lines).toEqual(['name', 'size', 'material']);
  });
  it('uses the translated words and the number formatter it is given', () => {
    const ar = { mm: 'مم', number: (v) => `<${v}>`, edges: 'حواف', sides: { N: 'ش', S: 'ج', E: 'ق', W: 'غ' } };
    const lines = detailLines(data(), ar).map((l) => l.text);
    expect(lines[1]).toBe('<720> × <396> × <18> مم');
    expect(lines.find((l) => l.startsWith('حواف'))).toBe('حواف: ش+ج PVC white · ق ABS oak');
  });
  it('marks right-to-left text and anchors it at the right edge of the column', () => {
    expect(isRtlText('باب')).toBe(true);
    expect(isRtlText('Door 12')).toBe(false);
    const svg = text(buildLabel(data({ name: 'باب خزانة' }), { width: 100, height: 60 }));
    expect(svg).toContain('direction="rtl"');
    expect(text(buildLabel(data(), { width: 100, height: 60 }))).not.toContain('direction="rtl"');
  });
  it('is always left-to-right at the root, so a right-to-left page cannot flip where the text sits', () => {
    for (const name of ['Door', 'باب خزانة']) {
      const svg = text(buildLabel(data({ name }), { width: 100, height: 60 }));
      expect(svg).toMatch(/^<svg [^>]*direction="ltr"/);
    }
    const code = text(codeImage('barcode', 'KIT-001-01', { width: 60, height: 20 }));
    expect(code).toMatch(/^<svg [^>]*direction="ltr"/);
  });
  it('reports a barcode that is too dense to scan reliably, and says how narrow the bars are', () => {
    const tiny = buildLabel(data({ id: 'A-VERY-LONG-PART-CODE-WITH-MANY-CHARACTERS-0123456789' }), { width: 30, height: 20, codes: 'barcode' });
    const warning = tiny.warnings.find((w) => w.code === 'BARCODE_TOO_DENSE');
    expect(warning).toBeDefined();
    expect(warning.moduleMm).toBeLessThan(MIN_BAR_MM);
    expect(buildLabel(data(), { width: 100, height: 60 }).warnings.filter((w) => w.code === 'BARCODE_TOO_DENSE')).toEqual([]);
  });
  it('reports the lines it had to leave out on a small label, and never leaves out the name', () => {
    const label = buildLabel(data(), { width: 50, height: 30, codes: 'both' });
    expect(label.warnings).toContainEqual(expect.objectContaining({ code: 'LINES_DROPPED' }));
    expect(text(label)).toContain('Door');
    expect(label.warnings.find((w) => w.code === 'LINES_DROPPED').lines).not.toContain('name');
  });
  it('rejects sizes outside the limits and unknown modes', () => {
    expect(() => buildLabel(data(), { width: 20, height: 60 })).toThrow(RangeError);
    expect(() => buildLabel(data(), { width: 100, height: 400 })).toThrow(RangeError);
    expect(() => buildLabel(data(), { width: Number.NaN, height: 60 })).toThrow(RangeError);
    expect(() => buildLabel(data(), { width: 100, height: 60, codes: 'dm' })).toThrow(RangeError);
  });
  it('still draws a label for a part without project code, colour, notes or edges', () => {
    const bare = labelData(expandPieces([{ id: 'X-01', name: 'Plain', length: 100, width: 50, thickness: 6, quantity: 1 }])[0]);
    const svg = text(buildLabel(bare, { width: 70, height: 40 }));
    expect(svg).toContain('X-01');
    expect(svg).not.toMatch(/null|undefined|NaN/);
  });
});

describe('text fitting', () => {
  it('leaves short text alone and shrinks, then shortens, long text', () => {
    expect(fitText('Door', 4, 50)).toEqual({ text: 'Door', size: 4 });
    const shrunk = fitText('A moderately long name here', 4, 40);
    expect(shrunk.size).toBeLessThan(4);
    expect(shrunk.size).toBeGreaterThanOrEqual(2.4);
    const cut = fitText('x'.repeat(200), 4, 40);
    expect(cut.text.endsWith('…')).toBe(true);
    expect(estimateWidth(cut.text, cut.size)).toBeLessThanOrEqual(40);
  });
  it('never returns a font smaller than the readable minimum when the request is larger', () => {
    expect(fitText('x'.repeat(500), 3, 10).size).toBeGreaterThanOrEqual(1.7);
  });
});

describe('tileLabels', () => {
  it('counts how many labels fit on an A4 page', () => {
    expect(tileLabels(100, 60)).toMatchObject({ columns: 1, rows: 4, perPage: 4 });
    expect(tileLabels(70, 40)).toMatchObject({ columns: 2, rows: 6, perPage: 12 });
    expect(tileLabels(50, 30)).toMatchObject({ columns: 3, rows: 8, perPage: 24 });
  });
  it('returns zero when the label is larger than the page', () => {
    expect(tileLabels(300, 60).perPage).toBe(0);
  });
});

describe('default captions', () => {
  it('are English words for every grain, face and side', () => {
    expect(Object.keys(DEFAULT_CAPTIONS.grain)).toEqual(['along', 'across']);
    expect(Object.keys(DEFAULT_CAPTIONS.surface)).toEqual(['top', 'bottom', 'both']);
    expect(Object.keys(DEFAULT_CAPTIONS.sides)).toEqual(['N', 'S', 'E', 'W']);
  });
});
