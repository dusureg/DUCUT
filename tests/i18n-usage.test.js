import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import en from '../src/i18n/en.js';
import ar from '../src/i18n/ar.js';

/** Finds every `t('key')` call in the source and checks that the key exists in both languages. */
function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.js') ? [path] : [];
  });
}

const files = sourceFiles(new URL('../src', import.meta.url).pathname).filter((file) => !file.includes('/i18n/'));
const STATIC = /(?<![\w.$])t\(\s*(['"])([A-Za-z][\w.-]*)\1/g;
const TEMPLATE_STATIC = /(?<![\w.$])t\(\s*`([A-Za-z][\w.-]*)`/g;
const TEMPLATE_DYNAMIC = /(?<![\w.$])t\(\s*`([A-Za-z][\w.-]*\.)\$\{/g;

const used = new Map(); // key -> file
const prefixes = new Map(); // prefix -> file
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(STATIC)) used.set(match[2], file);
  for (const match of text.matchAll(TEMPLATE_STATIC)) used.set(match[1], file);
  for (const match of text.matchAll(TEMPLATE_DYNAMIC)) prefixes.set(match[1], file);
}

describe('translation keys used in the source', () => {
  it('finds a believable number of calls (guards against the scan silently finding nothing)', () => {
    expect(used.size).toBeGreaterThan(300);
    expect(prefixes.size).toBeGreaterThan(5);
  });

  it('every key used with t() exists in English and in Arabic', () => {
    const missing = [...used].filter(([key]) => !(key in en) || !(key in ar)).map(([key, file]) => `${key} (${file.split('/src/')[1]})`);
    expect(missing).toEqual([]);
  });

  it('every computed key has at least one translation under its prefix, in both languages', () => {
    const missing = [...prefixes].filter(([prefix]) => !Object.keys(en).some((key) => key.startsWith(prefix)) || !Object.keys(ar).some((key) => key.startsWith(prefix))).map(([prefix, file]) => `${prefix} (${file.split('/src/')[1]})`);
    expect(missing).toEqual([]);
  });

  it('Arabic uses the same {placeholders} as English for every key', () => {
    const names = (text) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();
    const different = Object.keys(en).filter((key) => key in ar && JSON.stringify(names(en[key])) !== JSON.stringify(names(ar[key])));
    expect(different).toEqual([]);
  });
});

describe('translations for computed keys', () => {
  // Each family lists the real values the code can produce, taken from the modules themselves where they are exported.
  it('every value of every family has text in both languages', async () => {
    const { LABEL_TEMPLATES, CODE_MODES } = await import('../src/engines/labels.js');
    const { PRINT_MODES } = await import('../src/engines/label-print.js');
    const { QR_LEVELS } = await import('../src/engines/codes.js');
    const { GRAINS, EDGE_SIDES } = await import('../src/engines/parts.js');
    const families = {
      'lbl.template.': [...LABEL_TEMPLATES.map((template) => template.id), 'custom'],
      'lbl.codes.': CODE_MODES,
      'lbl.mode.': PRINT_MODES,
      'code.level.': QR_LEVELS,
      'code.err.': ['EMPTY', 'TOO_LONG', 'NOT_ASCII', 'LEVEL'],
      'lbl.warn.': ['BARCODE_TOO_DENSE', 'QR_TOO_DENSE', 'LINES_DROPPED'],
      'lbl.line.': ['name', 'size', 'material', 'direction', 'edges', 'notes'],
      'lbl.layoutError.': ['MODE', 'TOO_BIG'],
      'lbl.lookupFail.': ['EMPTY', 'NOT_FOUND', 'NO_SUCH_PIECE'],
      'lbl.side.': EDGE_SIDES.map((side) => side.letter),
      'eb.warn.': ['PRODUCT_MISSING', 'NOT_EDGE_BAND', 'NO_PRICE', 'UNIT_NOT_METRE'],
      'pt.check.': ['MATERIAL_MISSING', 'THICKNESS_MISMATCH', 'EXCEEDS_SHEET'],
      'pt.mergeFailed.': ['NEED_TWO', 'NOT_FOUND', 'NOT_DUPLICATES', 'QUANTITY_TOO_LARGE'],
      'pt.imp.': ['TYPE', 'TOO_BIG', 'MISSING_COLUMN', 'EMPTY', 'NO_HEADER', 'JSON_INVALID', 'JSON_SHAPE', 'TOO_MANY_ROWS', 'UNKNOWN_MATERIAL', 'AMBIGUOUS_MATERIAL', 'UNKNOWN_EDGE', 'AMBIGUOUS_EDGE', 'EDGE_DEFAULT_MISSING', 'UNKNOWN_CUTLIST', 'UNKNOWN_VALUE', 'NUMBER'],
      'pt.imp.field.': ['name', 'length', 'width', 'thickness', 'quantity', 'materialId', 'grain', 'surface', 'color', ...EDGE_SIDES.map((side) => side.key), 'cuttingAllowance', 'machiningAllowance', 'notes', 'cutListId', 'projectId'],
      'opt.grain.': GRAINS,
      'opt.surface.': ['any', 'top', 'bottom', 'both'],
      err: ['REQUIRED', 'NUMBER', 'MIN', 'MAX', 'GREATER_THAN', 'INTEGER', 'OPTION', 'REF', 'CUTLIST_PROJECT', 'EDGE_CATEGORY', 'TOO_LONG', 'PATTERN', 'DUPLICATE', 'PROJECT_NO_CODE'].map((code) => code),
    };
    const missing = [];
    for (const [prefix, values] of Object.entries(families)) {
      const base = prefix === 'err' ? 'err.' : prefix;
      for (const value of values) for (const [name, table] of [['en', en], ['ar', ar]]) if (typeof table[`${base}${value}`] !== 'string') missing.push(`${name}: ${base}${value}`);
    }
    expect(missing).toEqual([]);
  });
});
