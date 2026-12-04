import { describe, it, expect } from 'vitest';
import { defineEntity, validateRecord, refTargets, EntityDefinitionError } from '../src/core/entity.js';

const demo = (overrides = {}) =>
  defineEntity({
    id: 'demo',
    store: 'plywood',
    fields: [
      { key: 'name', type: 'text', label: 'f.name', required: true, maxLength: 20 },
      { key: 'thickness', type: 'number', label: 'f.t', required: true, min: 0, minExclusive: true, max: 100 },
      { key: 'plies', type: 'integer', label: 'f.p', min: 1 },
      { key: 'grade', type: 'select', label: 'f.g', options: [{ value: 'A', label: 'x' }, { value: 'B', label: 'y' }] },
      { key: 'supplierId', type: 'ref', label: 'f.s', to: 'suppliers' },
      { key: 'made', type: 'date', label: 'f.d' },
      { key: 'glued', type: 'boolean', label: 'f.b' },
      { key: 'notes', type: 'textarea', label: 'f.n' },
      {
        key: 'layers',
        type: 'list',
        label: 'f.l',
        minItems: 1,
        itemFields: [
          { key: 'name', type: 'text', label: 'f.name', required: true },
          { key: 'mm', type: 'number', label: 'f.mm', required: true, min: 0, minExclusive: true },
        ],
      },
    ],
    unique: ['name'],
    ...overrides,
  });

const ok = { name: 'Birch ply', thickness: '18', layers: [{ name: 'core', mm: '1.5' }] };

describe('defineEntity', () => {
  it('fills defaults and freezes the definition', () => {
    const entity = demo();
    expect(entity.idPrefix).toBe('DEM');
    expect(entity.displayKey).toBe('name');
    expect(entity.columns).toEqual(['name', 'thickness', 'plies', 'grade', 'supplierId']);
    expect(Object.isFrozen(entity)).toBe(true);
    expect(Object.isFrozen(entity.fields[0])).toBe(true);
  });

  it.each([
    ['no id', { id: '' }],
    ['unknown store', { store: 'nope' }],
    ['no fields', { fields: [] }],
    ['reserved key', { fields: [{ key: 'id', type: 'text', label: 'x' }] }],
    ['duplicate key', { fields: [{ key: 'a', type: 'text', label: 'x' }, { key: 'a', type: 'text', label: 'x' }] }],
    ['unknown type', { fields: [{ key: 'a', type: 'colour', label: 'x' }] }],
    ['missing label', { fields: [{ key: 'name', type: 'text' }] }],
    ['select without options', { fields: [{ key: 'name', type: 'text', label: 'x' }, { key: 'a', type: 'select', label: 'x' }] }],
    ['ref to unknown store', { fields: [{ key: 'name', type: 'text', label: 'x' }, { key: 'a', type: 'ref', label: 'x', to: 'nope' }] }],
    ['bad column', { columns: ['zzz'] }],
    ['unique on a number', { unique: ['thickness'] }],
    ['bad display key', { displayKey: 'zzz' }],
    ['nested list', { fields: [{ key: 'name', type: 'text', label: 'x' }, { key: 'a', type: 'list', label: 'x', itemFields: [{ key: 'b', type: 'list', label: 'x', itemFields: [{ key: 'c', type: 'text', label: 'x' }] }] }] }],
  ])('rejects %s', (_name, patch) => {
    expect(() => demo(patch)).toThrow(EntityDefinitionError);
  });
});

describe('validateRecord', () => {
  const entity = demo();
  const refs = { suppliers: new Set(['SUP-1']) };

  it('accepts a good record, converts numbers and drops unknown keys and empty optionals', () => {
    const result = validateRecord(entity, { ...ok, plies: '', grade: '', junk: 'x', supplierId: 'SUP-1' }, { refs });
    expect(result.valid).toBe(true);
    expect(result.value).toEqual({ name: 'Birch ply', thickness: 18, glued: false, supplierId: 'SUP-1', layers: [{ name: 'core', mm: 1.5 }] });
  });

  it('reads Arabic digits and decimal comma', () => {
    const result = validateRecord(entity, { ...ok, thickness: '١٨٫٥' });
    expect(result.value.thickness).toBe(18.5);
  });

  it.each([
    ['missing name', { name: '' }, 'name', 'REQUIRED'],
    ['name too long', { name: 'x'.repeat(21) }, 'name', 'TOO_LONG'],
    ['thickness not a number', { thickness: 'abc' }, 'thickness', 'NUMBER'],
    ['thickness zero (exclusive minimum)', { thickness: '0' }, 'thickness', 'GREATER_THAN'],
    ['thickness above maximum', { thickness: '101' }, 'thickness', 'MAX'],
    ['plies fractional', { plies: '2.5' }, 'plies', 'INTEGER'],
    ['plies below minimum', { plies: '0' }, 'plies', 'MIN'],
    ['grade not an option', { grade: 'Z' }, 'grade', 'OPTION'],
    ['unknown supplier', { supplierId: 'SUP-9' }, 'supplierId', 'REF'],
    ['impossible date', { made: '2026-02-30' }, 'made', 'DATE'],
    ['badly formatted date', { made: '3/2/2026' }, 'made', 'DATE'],
    ['glued not a boolean', { glued: 'maybe' }, 'glued', 'TYPE'],
    ['layers not an array', { layers: 'x' }, 'layers', 'TYPE'],
    ['no layers', { layers: [] }, 'layers', 'MIN_ITEMS'],
    ['layer without a name', { layers: [{ name: '', mm: 1 }] }, 'layers[0].name', 'REQUIRED'],
    ['layer thickness zero', { layers: [{ name: 'a', mm: 0 }] }, 'layers[0].mm', 'GREATER_THAN'],
  ])('reports %s', (_name, patch, field, code) => {
    const result = validateRecord(entity, { ...ok, ...patch }, { refs });
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ field, code }));
  });

  it('does not store an invalid number', () => {
    const result = validateRecord(entity, { ...ok, thickness: '1e3' });
    expect(result.value.thickness).toBeUndefined();
  });

  it('treats null input as an empty record', () => {
    const result = validateRecord(entity, null);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain('REQUIRED');
  });

  it('accepts boolean spellings', () => {
    expect(validateRecord(entity, { ...ok, glued: 'on' }).value.glued).toBe(true);
    expect(validateRecord(entity, { ...ok, glued: false }).value.glued).toBe(false);
  });
});

describe('refTargets', () => {
  it('finds ref stores, also inside lists', () => {
    const entity = defineEntity({
      id: 'x',
      store: 'parts',
      fields: [
        { key: 'name', type: 'text', label: 'x' },
        { key: 'a', type: 'ref', label: 'x', to: ['plywood', 'industrialPanels'] },
        { key: 'l', type: 'list', label: 'x', itemFields: [{ key: 'm', type: 'ref', label: 'x', to: 'materials' }] },
      ],
    });
    expect([...refTargets(entity)].sort()).toEqual(['industrialPanels', 'materials', 'plywood']);
  });
});
