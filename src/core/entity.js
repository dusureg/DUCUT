import { parseNumber } from '../utils/number.js';
import { STORE_NAMES } from '../database/schema.js';

/**
 * Entity definitions describe a kind of record (plywood, supplier, part ...): its fields, how they are
 * checked, and how lists show them. One definition drives validation, forms, tables and CSV, so the
 * rules exist in exactly one place.
 *
 * Field: { key, type, label, required?, min?, max?, minExclusive?, maxLength?, unit?, options?, to?, itemFields?,
 *          minItems?, maxItems?, default?, internal? }
 *   internal: the app keeps this value for itself (for example the last part code a project issued). Forms do not
 *             show it, and saving or importing a record without it keeps the value it had.
 *   types: text, textarea, number, integer, date, select, ref, boolean, list
 *   label: translation key. select options: [{ value, label }] with label a translation key.
 *   ref:   `to` is a store name or a list of store names. The value is the id of a record in one of them.
 *   list:  an array of small records described by `itemFields`.
 *
 * Entity-level extras:
 *   rules:      [(value, context) => [{ field, code, params? }]]  checks that need other records.
 *               context = { related: { store: Map<id, record> }, existing: record[], selfId: string|null }
 *               `related` holds every store the entity's ref fields point to; `existing` the other records of
 *               the same store after the save. Rules run only when the field checks have passed.
 *   bulkFields: keys of fields that the list page may change on many records at once.
 */
export const FIELD_TYPES = Object.freeze(['text', 'textarea', 'number', 'integer', 'date', 'select', 'ref', 'boolean', 'list']);
export const RESERVED_KEYS = Object.freeze(['id', 'createdAt', 'updatedAt']);
export const DEFAULT_TEXT_LENGTH = 200;
export const DEFAULT_TEXTAREA_LENGTH = 2000;
export const MAX_LIST_ITEMS = 200;

export class EntityDefinitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EntityDefinitionError';
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function checkFields(fields, where, { nested }) {
  if (!Array.isArray(fields) || fields.length === 0) throw new EntityDefinitionError(`${where}: fields must be a non-empty array`);
  const keys = new Set();
  for (const field of fields) {
    const at = `${where}.${field?.key ?? '?'}`;
    if (typeof field?.key !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(field.key)) throw new EntityDefinitionError(`${at}: invalid key`);
    if (RESERVED_KEYS.includes(field.key)) throw new EntityDefinitionError(`${at}: key is reserved`);
    if (keys.has(field.key)) throw new EntityDefinitionError(`${at}: duplicate key`);
    keys.add(field.key);
    if (!FIELD_TYPES.includes(field.type)) throw new EntityDefinitionError(`${at}: unknown type "${field.type}"`);
    if (typeof field.label !== 'string' || field.label === '') throw new EntityDefinitionError(`${at}: label (translation key) is required`);
    if (field.type === 'select') {
      if (!Array.isArray(field.options) || field.options.length === 0) throw new EntityDefinitionError(`${at}: select needs options`);
      const values = field.options.map((option) => option.value);
      if (new Set(values).size !== values.length) throw new EntityDefinitionError(`${at}: duplicate option values`);
    }
    if (field.type === 'ref') {
      const targets = Array.isArray(field.to) ? field.to : [field.to];
      if (targets.length === 0 || targets.some((store) => !STORE_NAMES.includes(store))) throw new EntityDefinitionError(`${at}: ref needs "to" naming existing stores`);
    }
    if (field.type === 'list') {
      if (nested) throw new EntityDefinitionError(`${at}: lists cannot be nested`);
      checkFields(field.itemFields, at, { nested: true });
    }
  }
}

/** Validates an entity definition and returns it frozen, with defaults filled in. Throws EntityDefinitionError. */
export function defineEntity(definition) {
  const { id, store, fields } = definition ?? {};
  if (typeof id !== 'string' || id === '') throw new EntityDefinitionError('entity id is required');
  if (!STORE_NAMES.includes(store)) throw new EntityDefinitionError(`${id}: unknown store "${store}"`);
  checkFields(fields, id, { nested: false });

  const keys = fields.map((field) => field.key);
  const computed = definition.computed ?? [];
  const computedKeys = computed.map((column) => column.key);
  for (const key of computedKeys) {
    if (keys.includes(key)) throw new EntityDefinitionError(`${id}: computed key "${key}" clashes with a field`);
  }
  const columns = definition.columns ?? [...keys.slice(0, 5), ...computedKeys];
  for (const key of columns) {
    // "id" is the record's own code, shown as a column when people know records by it (parts).
    if (key !== 'id' && !keys.includes(key) && !computedKeys.includes(key)) throw new EntityDefinitionError(`${id}: column "${key}" is not a field`);
  }
  const textKeys = fields.filter((field) => field.type === 'text').map((field) => field.key);
  const searchKeys = definition.searchKeys ?? textKeys;
  for (const key of searchKeys) {
    if (key !== 'id' && !keys.includes(key)) throw new EntityDefinitionError(`${id}: search key "${key}" is not a field`);
  }
  const unique = definition.unique ?? [];
  for (const key of unique) {
    if (!fields.some((field) => field.key === key && field.type === 'text')) throw new EntityDefinitionError(`${id}: unique key "${key}" must be a text field`);
  }
  const rules = definition.rules ?? [];
  if (!Array.isArray(rules) || rules.some((rule) => typeof rule !== 'function')) throw new EntityDefinitionError(`${id}: rules must be an array of functions`);
  const bulkFields = definition.bulkFields ?? [];
  for (const key of bulkFields) {
    const field = fields.find((candidate) => candidate.key === key);
    if (!field || field.type === 'list' || field.type === 'textarea') throw new EntityDefinitionError(`${id}: bulk field "${key}" must be a simple field`);
    if (unique.includes(key)) throw new EntityDefinitionError(`${id}: bulk field "${key}" is unique and cannot be set on many records`);
  }
  const displayKey = definition.displayKey ?? (keys.includes('name') ? 'name' : null);
  if (displayKey !== null && !keys.includes(displayKey)) throw new EntityDefinitionError(`${id}: displayKey "${displayKey}" is not a field`);

  return deepFreeze({
    ...definition,
    idPrefix: definition.idPrefix ?? id.slice(0, 3).toUpperCase(),
    columns,
    searchKeys,
    unique,
    computed,
    displayKey,
    rules,
    bulkFields,
  });
}

/* ---------- validation ---------- */

const isEmpty = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function checkRange(field, value, path, errors) {
  if (field.min !== undefined && (field.minExclusive ? value <= field.min : value < field.min)) {
    errors.push({ field: path, code: field.minExclusive ? 'GREATER_THAN' : 'MIN', params: { limit: field.min } });
    return false;
  }
  if (field.max !== undefined && value > field.max) {
    errors.push({ field: path, code: 'MAX', params: { limit: field.max } });
    return false;
  }
  return true;
}

function validateFields(fields, input, path, refs, errors) {
  const out = {};
  const source = input !== null && typeof input === 'object' ? input : {};
  for (const field of fields) {
    const at = path ? `${path}.${field.key}` : field.key;
    const raw = source[field.key];

    if (field.type === 'boolean') {
      if (raw === undefined || raw === null || raw === '') out[field.key] = field.default === true;
      else if (raw === true || raw === 'true' || raw === 'on' || raw === 'yes' || raw === '1' || raw === 1) out[field.key] = true;
      else if (raw === false || raw === 'false' || raw === 'off' || raw === 'no' || raw === '0' || raw === 0) out[field.key] = false;
      else errors.push({ field: at, code: 'TYPE' });
      continue;
    }

    if (field.type === 'list') {
      const items = raw === undefined || raw === null ? [] : raw;
      if (!Array.isArray(items)) {
        errors.push({ field: at, code: 'TYPE' });
        continue;
      }
      const minItems = field.minItems ?? (field.required ? 1 : 0);
      const maxItems = field.maxItems ?? MAX_LIST_ITEMS;
      if (items.length < minItems) errors.push({ field: at, code: 'MIN_ITEMS', params: { limit: minItems } });
      if (items.length > maxItems) errors.push({ field: at, code: 'MAX_ITEMS', params: { limit: maxItems } });
      out[field.key] = items.map((item, index) => validateFields(field.itemFields, item, `${at}[${index}]`, refs, errors));
      continue;
    }

    if (isEmpty(raw)) {
      if (field.required) errors.push({ field: at, code: 'REQUIRED' });
      continue;
    }

    switch (field.type) {
      case 'text':
      case 'textarea': {
        if (typeof raw !== 'string' && typeof raw !== 'number') {
          errors.push({ field: at, code: 'TYPE' });
          break;
        }
        const text = String(raw).trim();
        const limit = field.maxLength ?? (field.type === 'text' ? DEFAULT_TEXT_LENGTH : DEFAULT_TEXTAREA_LENGTH);
        if ([...text].length > limit) errors.push({ field: at, code: 'TOO_LONG', params: { limit } });
        else if (field.pattern && !new RegExp(field.pattern).test(text)) errors.push({ field: at, code: 'PATTERN' });
        else out[field.key] = text;
        break;
      }
      case 'number':
      case 'integer': {
        const value = parseNumber(raw);
        if (Number.isNaN(value)) errors.push({ field: at, code: 'NUMBER' });
        else if (field.type === 'integer' && !Number.isInteger(value)) errors.push({ field: at, code: 'INTEGER' });
        else if (checkRange(field, value, at, errors)) out[field.key] = value;
        break;
      }
      case 'date': {
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (isRealDate(text)) out[field.key] = text;
        else errors.push({ field: at, code: 'DATE' });
        break;
      }
      case 'select': {
        if (field.options.some((option) => option.value === raw)) out[field.key] = raw;
        else errors.push({ field: at, code: 'OPTION' });
        break;
      }
      case 'ref': {
        const targets = Array.isArray(field.to) ? field.to : [field.to];
        const known = typeof raw === 'string' && targets.some((store) => refs[store]?.has(raw));
        if (known) out[field.key] = raw;
        else errors.push({ field: at, code: 'REF' });
        break;
      }
      default:
        errors.push({ field: at, code: 'TYPE' });
    }
  }
  return out;
}

/**
 * Checks `input` against the entity. Unknown keys are dropped. Empty optional fields are left out.
 * @param {object} refs  { storeName: Set<id> } for every store a ref field points to
 * @returns {{valid: boolean, errors: {field: string, code: string, params?: object}[], value: object}}
 */
export function validateRecord(entity, input, { refs = {} } = {}) {
  const errors = [];
  const value = validateFields(entity.fields, input, '', refs, errors);
  return { valid: errors.length === 0, errors, value };
}

/** Every store the entity's ref fields (including those inside lists) can point to. */
export function refTargets(entity) {
  const targets = new Set();
  const visit = (fields) => {
    for (const field of fields) {
      if (field.type === 'ref') for (const store of Array.isArray(field.to) ? field.to : [field.to]) targets.add(store);
      if (field.type === 'list') visit(field.itemFields);
    }
  };
  visit(entity.fields);
  return targets;
}
