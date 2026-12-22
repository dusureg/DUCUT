import { describe, it, expect } from 'vitest';
import { node, serialize, escapeXml, toSvgFile } from '../src/engines/svg.js';
import { buildSheetSketch, planPartText, partOrderOf, PALETTE } from '../src/engines/layout-sketch.js';
import { packSheets } from '../src/engines/packing.js';
import { draftToInput, inputToDraft, defaultDraft, parsePartsText, partTotals, placementsToCsv } from '../src/engines/job.js';
import { parseCsv } from '../src/utils/csv.js';

describe('svg serialisation', () => {
  it('escapes text and attributes', () => {
    const tree = node('text', { title: 'a"b<c>&\'' }, '<script>alert(1)</script> & "q"');
    const out = serialize(tree);
    expect(out).not.toContain('<script>');
    expect(out).toBe('<text title="a&quot;b&lt;c&gt;&amp;&apos;">&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot;</text>');
  });

  it('removes characters XML cannot hold and keeps Arabic text', () => {
    expect(escapeXml('a\u0000b\u0008c')).toBe('abc');
    expect(escapeXml('باب مطبخ')).toBe('باب مطبخ');
  });

  it('self-closes empty elements and skips false/undefined attributes', () => {
    expect(serialize(node('rect', { x: 1, y: undefined, z: false }))).toBe('<rect x="1"/>');
  });

  it('writes a standalone file with an XML declaration', () => {
    expect(toSvgFile(node('svg', {}))).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<svg/>\n');
  });
});

describe('sheet sketch', () => {
  const input = {
    sheet: { length: 2440, width: 1220 },
    kerf: 3,
    margin: 10,
    parts: [
      { id: 'a', label: 'Door <A> & "B"', length: 800, width: 500, quantity: 3 },
      { id: 'b', label: 'باب', length: 700, width: 300, quantity: 2 },
      { id: 'c', label: 'Strip', length: 1000, width: 60, quantity: 1 },
    ],
  };
  const result = packSheets(input);
  const svg = serialize(buildSheetSketch(result.sheets[0], { title: 'Sheet 1', margin: 10, partOrder: partOrderOf(result) }));

  it('draws one rectangle per part plus the sheet, the trim line and the background', () => {
    const rects = svg.match(/<rect /g).length;
    expect(rects).toBe(result.sheets[0].placements.length + 3);
  });

  it('never emits NaN or Infinity', () => {
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('escapes part names and keeps Arabic names', () => {
    expect(svg).toContain('Door &lt;A&gt; &amp; &quot;B&quot;');
    expect(svg).toContain('باب');
    expect(svg).not.toContain('<A>');
  });

  it('has a viewBox that contains the whole sheet', () => {
    const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    expect(x).toBeLessThan(0);
    expect(y).toBeLessThan(0);
    expect(x + w).toBeGreaterThan(2440);
    expect(y + h).toBeGreaterThan(1220);
  });

  it('gives each part type its own colour', () => {
    const order = partOrderOf(result);
    expect(order).toHaveLength(3);
    expect(new Set(order.map((_, i) => PALETTE[i])).size).toBe(3);
  });

  it('writes tall narrow parts as turned text and skips text on tiny parts', () => {
    const format = (v) => String(Math.round(v));
    const strip = planPartText({ label: 'S', w: 60, h: 1000 }, { minFont: 12, maxFont: 40, format });
    expect(strip.vertical).toBe(true);
    const tiny = planPartText({ label: 'Tiny', w: 20, h: 15 }, { minFont: 12, maxFont: 40, format });
    expect(tiny).toBeNull();
    const big = planPartText({ label: 'Big', w: 800, h: 500 }, { minFont: 12, maxFont: 40, format });
    expect(big).toMatchObject({ vertical: false, lines: 2 });
  });
});

describe('draftToInput', () => {
  const draft = () => ({ ...defaultDraft(), parts: [{ label: 'Door', length: '2000', width: '800', quantity: '2', rotate: true }] });

  it('builds an engine request from typed text', () => {
    const result = draftToInput(draft());
    expect(result.ok).toBe(true);
    expect(result.input).toMatchObject({ sheet: { length: 2440, width: 1220 }, kerf: 3, margin: 10, maxSheets: null });
    expect(result.input.parts).toEqual([{ id: 'P1', label: 'Door', length: 2000, width: 800, quantity: 2, rotate: true }]);
  });

  it('reads Arabic digits', () => {
    const d = draft();
    d.parts[0].length = '٢٠٠٠';
    d.sheet.length = '٢٤٤٠';
    const result = draftToInput(d);
    expect(result.input.parts[0].length).toBe(2000);
    expect(result.input.sheet.length).toBe(2440);
  });

  it('skips untouched rows but reports half-filled rows with their row number', () => {
    const d = draft();
    d.parts.push({ label: '', length: '', width: '', quantity: '1', rotate: true });
    d.parts.push({ label: 'x', length: '100', width: '', quantity: '1', rotate: true });
    const result = draftToInput(d);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ field: 'partWidth', row: 3, code: 'REQUIRED' }]);
  });

  it.each([
    ['sheetLength', (d) => { d.sheet.length = 'abc'; }, 'NUMBER'],
    ['sheetWidth', (d) => { d.sheet.width = '0'; }, 'POSITIVE'],
    ['kerf', (d) => { d.kerf = '-1'; }, 'NON_NEGATIVE'],
    ['margin', (d) => { d.margin = ''; }, 'REQUIRED'],
    ['maxSheets', (d) => { d.maxSheets = '2.5'; }, 'INTEGER'],
    ['partQuantity', (d) => { d.parts[0].quantity = '1.5'; }, 'INTEGER'],
    ['partLength', (d) => { d.parts[0].length = '-5'; }, 'POSITIVE'],
  ])('reports %s problems', (field, mutate, code) => {
    const d = draft();
    mutate(d);
    const result = draftToInput(d);
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ field, code }));
  });

  it('starts with the optimal method, the first part in the top-left corner and leftovers of 100 mm kept', () => {
    const fresh = defaultDraft();
    expect(fresh).toMatchObject({ algorithm: 'optimal', startCorner: 'top-left', minRemnant: '100' });
    expect(draftToInput(draft()).input).toMatchObject({ algorithm: 'optimal', startCorner: 'top-left', minRemnant: 100 });
  });

  it('carries the method, the starting corner and the smallest leftover into the request', () => {
    const d = { ...draft(), algorithm: 'by-width', startCorner: 'bottom-right', minRemnant: '٢٥٠' };
    expect(draftToInput(d).input).toMatchObject({ algorithm: 'by-width', startCorner: 'bottom-right', minRemnant: 250 });
  });

  it('reports a smallest leftover that is not a number', () => {
    const d = { ...draft(), minRemnant: '-3' };
    expect(draftToInput(d).errors).toContainEqual(expect.objectContaining({ field: 'minRemnant', code: 'NON_NEGATIVE' }));
  });

  it('opens an older saved layout that has no corner or leftover setting', () => {
    const old = { sheet: { length: 2440, width: 1220 }, kerf: 3, margin: 10, algorithm: 'auto', parts: [{ id: 'P1', label: 'x', length: 500, width: 300, quantity: 1 }] };
    expect(inputToDraft(old)).toMatchObject({ algorithm: 'auto', startCorner: 'top-left', minRemnant: '100' });
  });

  it('requires at least one part', () => {
    const result = draftToInput(defaultDraft());
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ field: 'parts', code: 'REQUIRED' }]);
  });

  it('round-trips through inputToDraft', () => {
    const first = draftToInput(draft()).input;
    const second = draftToInput(inputToDraft(first)).input;
    expect(second).toEqual(first);
  });
});

describe('partTotals', () => {
  const rows = (...parts) => ({ ...defaultDraft(), parts: parts.map(([label, length, width, quantity]) => ({ label, length, width, quantity, rotate: true })) });

  it('adds up the parts and their area as the rows are typed', () => {
    // 50 parts of 500 x 500: 12.5 m2
    expect(partTotals(rows(['a', '500', '500', '50']))).toEqual({ count: 50, area: 12_500_000, skipped: 0 });
    expect(partTotals(rows(['a', '600', '300', '6'], ['b', '2000', '800', '2']))).toEqual({ count: 8, area: 600 * 300 * 6 + 2000 * 800 * 2, skipped: 0 });
  });

  it('is zero for an empty table, and a blank row is not a skipped row', () => {
    expect(partTotals(defaultDraft())).toEqual({ count: 0, area: 0, skipped: 0 });
  });

  it('does not count a row that is not complete, and says how many it left out', () => {
    expect(partTotals(rows(['a', '500', '', '2'], ['b', '300', '200', '4']))).toEqual({ count: 4, area: 300 * 200 * 4, skipped: 1 });
    expect(partTotals(rows(['a', 'abc', '200', '1'], ['b', '300', '200', '0'], ['c', '300', '200', '1.5'], ['d', '-5', '200', '1']))).toEqual({ count: 0, area: 0, skipped: 4 });
  });

  it('reads Arabic digits and a decimal comma like the calculation does', () => {
    expect(partTotals(rows(['a', '٥٠٠', '٥٠٠', '٢']))).toEqual({ count: 2, area: 500_000, skipped: 0 });
    expect(partTotals(rows(['a', '500,5', '200', '1']))).toEqual({ count: 1, area: 500.5 * 200, skipped: 0 });
  });

  it('agrees with the request that draftToInput builds for a complete table', () => {
    const draft = rows(['a', '600', '300', '6'], ['b', '2000', '800', '2'], ['c', '450.5', '300', '3']);
    const { input } = draftToInput(draft);
    const expected = input.parts.reduce((sum, part) => sum + part.length * part.width * part.quantity, 0);
    expect(partTotals(draft).area).toBeCloseTo(expected, 6);
    expect(partTotals(draft).count).toBe(input.parts.reduce((sum, part) => sum + part.quantity, 0));
  });
});

describe('parsePartsText', () => {
  it('reads name, length, width, quantity and may-turn', () => {
    const { parts, errors } = parsePartsText('Door,2000,800,2,no\nShelf,600,300\n');
    expect(errors).toEqual([]);
    expect(parts).toEqual([
      { label: 'Door', length: '2000', width: '800', quantity: '2', rotate: false },
      { label: 'Shelf', length: '600', width: '300', quantity: '1', rotate: true },
    ]);
  });

  it('skips a header row, accepts Arabic words and digits and tabs', () => {
    const { parts, errors } = parsePartsText('name\tlength\twidth\tqty\tturn\nباب\t٢٠٠٠\t٨٠٠\t٢\tلا');
    expect(errors).toEqual([]);
    expect(parts).toEqual([{ label: 'باب', length: '2000', width: '800', quantity: '2', rotate: false }]);
  });

  it('reports bad lines and keeps the good ones', () => {
    const { parts, errors } = parsePartsText('Good,100,50\nBad,100\nAlso,100,50,1,maybe\nOk,10,10');
    expect(parts.map((p) => p.label)).toEqual(['Good', 'Ok']);
    expect(errors).toEqual([{ line: 2, code: 'COLUMNS' }, { line: 3, code: 'ROTATE' }]);
  });

  it('reports an unclosed quote', () => {
    expect(parsePartsText('a,"b,1').errors).toEqual([{ line: 1, code: 'QUOTE' }]);
  });
});

describe('placementsToCsv', () => {
  it('lists every placed piece and can be read back', () => {
    const input = { sheet: { length: 1000, width: 500 }, parts: [{ id: 'a', label: '=evil', length: 400, width: 200, quantity: 2 }] };
    const result = packSheets(input);
    const rows = parseCsv(placementsToCsv(result, { bom: false }));
    expect(rows[0]).toEqual(['sheet', 'part_id', 'name', 'instance', 'x_mm', 'y_mm', 'length_mm', 'width_mm', 'turned']);
    expect(rows).toHaveLength(3);
    expect(rows[1][2]).toBe("'=evil");
  });
});
