import { h, appendChildren, setChildren } from '../utils/dom.js';
import { t, formatNumber, getLocale } from '../i18n/index.js';
import { ENTITY_BY_STORE, ENTITY_LIST } from '../data/entities.js';
import { refTargets } from '../core/entity.js';
import { saveRecord, deleteRecord, exportCsv, importCsv, seedMissing, bulkUpdate } from '../services/records.js';
import { downloadText } from '../utils/download.js';

const PAGE_SIZE = 20;
const MAX_SHOWN_PROBLEMS = 12;

/**
 * Generic list, form and CSV page for any entity definition (see src/core/entity.js).
 * Everything shown is derived from the definition, so adding a record type needs no new page code.
 *
 * @param {HTMLElement} outlet
 * @param {object} ctx     app context (db, preferences)
 * @param {object} entity  a defined entity
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {1|2} [options.level]
 * @param {{key: string, value: string}} [options.scope]  show only records whose `key` equals `value`; new records get it
 *        and the form does not ask for it
 * @param {(values: object, info: {id: string|null}) => Promise<object>} [options.save]  replaces saveRecord (same result shape)
 * @param {(text: string) => Promise<object>} [options.importer]  replaces the CSV import (same result shape)
 * @param {(fieldKey: string, record: object) => boolean} [options.refFilter]  which records a reference field may offer
 * @param {(records: object[]) => void} [options.onLoaded]  called after every (re)load with the records shown
 * @param {string} [options.exportName]  file name stem of the CSV export
 */
export function renderEntityPage(
  outlet,
  ctx,
  entity,
  { title = t(`entity.${entity.id}`), level = 1, scope = null, save: saveOverride = null, importer = null, refFilter = null, onLoaded = null, exportName = entity.id } = {},
) {
  const numerals = () => ctx.preferences.numerals;
  const fmt = (value, digits = 2) => formatNumber(value, { numerals: numerals(), maximumFractionDigits: digits });
  const alive = () => outlet.isConnected;

  const state = {
    records: [],
    options: {}, // store -> [{ id, label }]
    query: '',
    sort: { key: entity.displayKey ?? 'updatedAt', dir: entity.displayKey ? 'asc' : 'desc' },
    page: 1,
    editing: null, // { id, values, errors: Map }
    message: null, // { kind, text }
    loaded: false,
    selected: new Set(), // ids ticked for bulk editing
    bulk: { key: entity.bulkFields[0] ?? null, holder: {}, errors: new Map() },
  };

  const slots = { message: h('div', { role: 'status', 'aria-live': 'polite' }), form: h('div'), bulk: h('div'), table: h('div') };

  /* ---------- data ---------- */

  async function load() {
    const all = await ctx.db.getAll(entity.store);
    state.records = scope ? all.filter((record) => record[scope.key] === scope.value) : all;
    const present = new Set(state.records.map((record) => record.id));
    for (const id of [...state.selected]) if (!present.has(id)) state.selected.delete(id);
    state.options = {};
    for (const store of refTargets(entity)) {
      const target = ENTITY_BY_STORE[store];
      const rows = await ctx.db.getAll(store);
      state.options[store] = rows
        .map((row) => ({ id: row.id, store, record: row, label: String(row[target?.displayKey] ?? row.id) }))
        .sort((a, b) => a.label.localeCompare(b.label, getLocale()));
    }
    state.loaded = true;
    onLoaded?.(state.records);
  }

  const refLabel = (id) => {
    for (const rows of Object.values(state.options)) {
      const found = rows.find((row) => row.id === id);
      if (found) return found.label;
    }
    return `? ${id}`;
  };

  /* ---------- cells ---------- */

  function rawValue(record, key) {
    const computed = entity.computed.find((column) => column.key === key);
    if (computed) {
      try {
        return computed.compute(record);
      } catch {
        return null;
      }
    }
    return record[key];
  }

  function cellText(record, key) {
    const value = rawValue(record, key);
    if (value === undefined || value === null || value === '') return '—';
    const field = entity.fields.find((candidate) => candidate.key === key);
    if (typeof value === 'boolean') return value ? t('ep.yes') : t('ep.no');
    if (typeof value === 'number') return fmt(value, 2);
    if (field?.type === 'select') return t(field.options.find((option) => option.value === value)?.label ?? 'ep.choose');
    if (field?.type === 'ref') return refLabel(value);
    if (field?.type === 'textarea') return value.length > 60 ? `${value.slice(0, 60)}…` : value;
    return String(value);
  }

  /** The id column holds codes (never split over two lines); numbers are aligned to the end of the cell. */
  function cellClass(record, key) {
    if (key === 'id') return 'code';
    return typeof rawValue(record, key) === 'number' ? 'num' : undefined;
  }

  const isNumericColumn = (key) => {
    const field = entity.fields.find((candidate) => candidate.key === key);
    return field?.type === 'number' || field?.type === 'integer';
  };

  const columnLabel = (key) => {
    if (key === 'id') return t('f.code');
    const computed = entity.computed.find((column) => column.key === key);
    return t(computed ? computed.label : entity.fields.find((field) => field.key === key).label);
  };

  function sortValue(record, key) {
    const field = entity.fields.find((candidate) => candidate.key === key);
    const value = rawValue(record, key);
    if (value === undefined || value === null) return null;
    if (field?.type === 'ref') return refLabel(value);
    return value;
  }

  function visibleRecords() {
    const query = state.query.trim().toLocaleLowerCase();
    const filtered = query === ''
      ? [...state.records]
      : state.records.filter((record) => entity.searchKeys.some((key) => String(record[key] ?? '').toLocaleLowerCase().includes(query)));
    const { key, dir } = state.sort;
    const factor = dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const x = sortValue(a, key);
      const y = sortValue(b, key);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // empty values always last
      if (y === null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * factor;
      if (typeof x === 'boolean' && typeof y === 'boolean') return (Number(x) - Number(y)) * factor;
      return String(x).localeCompare(String(y), getLocale(), { numeric: true }) * factor;
    });
    return filtered;
  }

  /* ---------- messages ---------- */

  function showMessage(kind, text, details = []) {
    state.message = text ? { kind, text, details } : null;
    slots.message.replaceChildren(
      ...(state.message
        ? [
            h(
              'div',
              { class: `notice ${kind}`, role: kind === 'error' ? 'alert' : 'status' },
              h('p', { class: 'flush' }, text),
              details.length > 0 ? h('ul', { class: 'link-list' }, details.map((line) => h('li', {}, line))) : null,
            ),
          ]
        : []),
    );
  }

  const errorText = (error) => t(`err.${error.code}`, error.params ?? {});

  /* ---------- form ---------- */

  function blankValues() {
    const values = {};
    for (const field of entity.fields) {
      if (field.type === 'boolean') values[field.key] = field.default === true;
      else if (field.type === 'list') values[field.key] = [];
      else values[field.key] = field.default ?? '';
    }
    if (scope) values[scope.key] = scope.value;
    return values;
  }

  function valuesFrom(record) {
    const values = blankValues();
    for (const field of entity.fields) {
      const value = record[field.key];
      if (value === undefined || value === null) continue;
      if (field.type === 'list') {
        values[field.key] = value.map((item) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v)])));
      } else if (field.type === 'boolean') values[field.key] = value === true;
      else values[field.key] = String(value);
    }
    return values;
  }

  function openForm(record = null) {
    state.editing = { id: record?.id ?? null, values: record ? valuesFrom(record) : blankValues(), errors: new Map() };
    showMessage(null, null);
    drawForm();
    slots.form.querySelector('input, select, textarea')?.focus();
  }

  function closeForm() {
    state.editing = null;
    drawForm();
  }

  let idCounter = 0;
  const nextId = () => `ep-${entity.id}-${(idCounter += 1)}`;

  /** One input for one field. `holder[key]` is the live value; the page never reads the DOM on save. */
  function control(field, holder, key, errorPath, errors = state.editing.errors) {
    const id = nextId();
    const error = errors.get(errorPath);
    const common = { id, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': error ? `${id}-error` : undefined };
    let input;
    switch (field.type) {
      case 'boolean':
        input = h('input', { ...common, type: 'checkbox', checked: holder[key] === true });
        input.addEventListener('change', () => {
          holder[key] = input.checked;
        });
        return { id, input, inline: true };
      case 'select':
      case 'ref': {
        const choices =
          field.type === 'select'
            ? field.options.map((option) => ({ value: option.value, label: t(option.label) }))
            : (Array.isArray(field.to) ? field.to : [field.to]).flatMap((store) =>
                (state.options[store] ?? [])
                  .filter((row) => row.id === holder[key] || !refFilter || refFilter(field.key, row.record))
                  .map((row) => ({ value: row.id, label: Array.isArray(field.to) && field.to.length > 1 ? `${row.label} (${t(`entity.${store}`)})` : row.label })),
              );
        input = h(
          'select',
          common,
          field.required && holder[key] !== '' ? null : h('option', { value: '' }, t('ep.choose')),
          choices.map((choice) => h('option', { value: choice.value, selected: holder[key] === choice.value }, choice.label)),
        );
        input.value = holder[key] ?? '';
        input.addEventListener('change', () => {
          holder[key] = input.value;
        });
        return { id, input, empty: field.type === 'ref' && choices.length === 0 };
      }
      case 'textarea':
        input = h('textarea', { ...common, rows: 3, dir: 'auto' });
        input.value = holder[key] ?? '';
        input.addEventListener('input', () => {
          holder[key] = input.value;
        });
        return { id, input };
      case 'date':
        input = h('input', { ...common, type: 'date', value: holder[key] ?? '', dir: 'ltr' });
        input.addEventListener('input', () => {
          holder[key] = input.value;
        });
        return { id, input };
      default: {
        const numeric = field.type === 'number' || field.type === 'integer';
        input = h('input', {
          ...common,
          type: 'text',
          value: holder[key] ?? '',
          autocomplete: 'off',
          inputmode: numeric ? (field.type === 'integer' ? 'numeric' : 'decimal') : undefined,
          dir: numeric ? 'ltr' : 'auto',
          maxlength: field.type === 'text' ? String(field.maxLength ?? 200) : undefined,
        });
        input.addEventListener('input', () => {
          holder[key] = input.value;
        });
        return { id, input };
      }
    }
  }

  function fieldRow(field, holder, key, errorPath, errors = state.editing.errors) {
    const { id, input, inline, empty } = control(field, holder, key, errorPath, errors);
    const error = errors.get(errorPath);
    const label = t(field.label) + (field.required ? ' *' : '');
    return h(
      'div',
      { class: `field${error ? ' invalid' : ''}${inline ? ' inline' : ''}` },
      inline ? h('label', { class: 'checkbox', for: id }, input, h('span', {}, label)) : h('label', { for: id }, h('span', {}, label)),
      inline ? null : input,
      empty ? h('p', { class: 'muted flush' }, t('ep.noTargets')) : null,
      error ? h('p', { class: 'field-error', id: `${id}-error` }, error) : null,
    );
  }

  function listEditor(field) {
    const items = state.editing.values[field.key];
    const rows = items.map((item, index) =>
      h(
        'div',
        { class: 'list-row' },
        h('div', { class: 'form-grid' }, field.itemFields.map((sub) => fieldRow(sub, item, sub.key, `${field.key}[${index}].${sub.key}`))),
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              items.splice(index, 1);
              drawForm();
            },
          },
          t('ep.removeRow'),
        ),
      ),
    );
    const listError = state.editing.errors.get(field.key);
    return h(
      'fieldset',
      { class: `list-editor${listError ? ' invalid' : ''}` },
      h('legend', {}, t(field.label) + (field.required ? ' *' : '')),
      rows,
      listError ? h('p', { class: 'field-error' }, listError) : null,
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            items.push(Object.fromEntries(field.itemFields.map((sub) => [sub.key, sub.default ?? ''])));
            drawForm();
            const added = slots.form.querySelectorAll('.list-row');
            added[added.length - 1]?.querySelector('input, select')?.focus();
          },
        },
        t('ep.addRow'),
      ),
    );
  }

  function drawForm() {
    if (!state.editing) {
      slots.form.replaceChildren();
      return;
    }
    const { id, values } = state.editing;
    const shown = (field) => !field.internal && field.key !== scope?.key;
    const topFields = entity.fields.filter((field) => field.type !== 'list' && field.type !== 'textarea' && shown(field));
    const longFields = entity.fields.filter((field) => field.type === 'textarea');
    const lists = entity.fields.filter((field) => field.type === 'list');
    const formError = state.editing.errors.get('');

    const form = h(
      'form',
      { class: 'card stack entity-form', novalidate: 'novalidate', 'aria-label': id ? t('ep.editRecord') : t('ep.newRecord') },
      h('h3', {}, id ? t('ep.editRecord') : t('ep.newRecord')),
      formError ? h('p', { class: 'field-error' }, formError) : null,
      h('div', { class: 'form-grid' }, topFields.map((field) => fieldRow(field, values, field.key, field.key))),
      lists.map((field) => listEditor(field)),
      longFields.map((field) => fieldRow(field, values, field.key, field.key)),
      h(
        'div',
        { class: 'button-row' },
        h('button', { type: 'submit', class: 'primary' }, t('ep.save')),
        h('button', { type: 'button', onclick: closeForm }, t('ep.cancel')),
      ),
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      await save();
    });
    slots.form.replaceChildren(form);
  }

  async function save() {
    const { id, values } = state.editing;
    try {
      const result = await (saveOverride ? saveOverride(values, { id }) : saveRecord(ctx.db, entity, values, { id }));
      if (!result.ok) {
        // A problem with a field the form does not show (the scope field, an internal one) goes to the top of the form.
        const visible = new Set(entity.fields.filter((field) => !field.internal && field.key !== scope?.key).map((field) => field.key));
        const errors = new Map();
        const general = [];
        for (const error of result.errors) {
          if (visible.has(error.field)) errors.set(error.field, errorText(error));
          else general.push(errorText(error));
        }
        if (general.length > 0) errors.set('', general.join(' '));
        state.editing.errors = errors;
        showMessage('error', t('ep.fixFields'));
        drawForm();
        slots.form.querySelector('.invalid input, .invalid select, .invalid textarea')?.focus();
        return;
      }
      state.editing = null;
      await load();
      if (!alive()) return;
      showMessage('success', t('ep.saved'));
      drawForm();
      drawTable();
    } catch (error) {
      showMessage('error', t('ep.failed', { message: error.message }));
    }
  }

  /* ---------- bulk edit ---------- */

  function drawBulk() {
    if (entity.bulkFields.length === 0 || state.selected.size === 0) {
      slots.bulk.replaceChildren();
      return;
    }
    const { bulk } = state;
    const field = entity.fields.find((candidate) => candidate.key === bulk.key);
    const choose = h(
      'select',
      { id: nextId(), 'aria-label': t('ep.bulkField') },
      entity.bulkFields.map((key) => h('option', { value: key, selected: key === bulk.key }, t(entity.fields.find((candidate) => candidate.key === key).label))),
    );
    choose.addEventListener('change', () => {
      bulk.key = choose.value;
      bulk.holder = {};
      bulk.errors = new Map();
      drawBulk();
    });
    bulk.holder[field.key] ??= field.type === 'boolean' ? false : '';
    const value = fieldRow({ ...field, required: false }, bulk.holder, field.key, field.key, bulk.errors);
    const apply = h('button', { type: 'button', class: 'primary' }, t('ep.bulkApply', { count: fmt(state.selected.size, 0) }));
    apply.addEventListener('click', async () => {
      apply.disabled = true;
      try {
        const result = await bulkUpdate(ctx.db, entity, [...state.selected], { [field.key]: bulk.holder[field.key] });
        if (result.ok) {
          state.selected.clear();
          bulk.holder = {};
          bulk.errors = new Map();
          await load();
          if (!alive()) return;
          showMessage('success', t('ep.bulkDone', { count: fmt(result.updated, 0) }));
          drawBulk();
          drawTable();
        } else {
          const names = new Map(state.records.map((record) => [record.id, String(record[entity.displayKey] ?? record.id)]));
          const lines = result.errors.slice(0, MAX_SHOWN_PROBLEMS).map((error) => t('ep.bulkProblem', { name: names.get(error.id) ?? error.id ?? '', message: errorText(error) }));
          if (result.errors.length > MAX_SHOWN_PROBLEMS) lines.push(t('ep.importMore', { count: fmt(result.errors.length - MAX_SHOWN_PROBLEMS, 0) }));
          showMessage('error', t('ep.bulkFailed'), lines);
          apply.disabled = false;
        }
      } catch (error) {
        showMessage('error', t('ep.failed', { message: error.message }));
        apply.disabled = false;
      }
    });
    const clear = h('button', { type: 'button' }, t('ep.bulkClear'));
    clear.addEventListener('click', () => {
      state.selected.clear();
      drawBulk();
      drawTable();
    });
    slots.bulk.replaceChildren(
      h(
        'section',
        { class: 'card stack bulk-panel', 'aria-label': t('ep.bulkTitle') },
        h('h3', {}, t('ep.bulkTitle')),
        h('p', { class: 'muted flush' }, t('ep.selected', { count: fmt(state.selected.size, 0) })),
        h('div', { class: 'form-grid' }, h('div', { class: 'field' }, h('label', { for: choose.id }, h('span', {}, t('ep.bulkField'))), choose), value),
        h('div', { class: 'button-row' }, apply, clear),
      ),
    );
  }

  /* ---------- table ---------- */

  async function remove(record) {
    const name = String(record[entity.displayKey] ?? record.id);
    if (!globalThis.confirm(t('ep.deleteConfirm', { name }))) return;
    try {
      const result = await deleteRecord(ctx.db, entity, record.id, ENTITY_LIST);
      if (result.ok) {
        await load();
        if (!alive()) return;
        showMessage('success', t('ep.deleted'));
        drawTable();
      } else if (result.code === 'REFERENCED') {
        const list = result.referrers.map((r) => t('ep.usedBy', { entity: t(`entity.${r.entityId}`), count: fmt(r.count, 0) })).join(', ');
        showMessage('error', t('ep.inUse', { name, list }));
      } else {
        showMessage('error', t('err.NOT_FOUND'));
        await load();
        drawTable();
      }
    } catch (error) {
      showMessage('error', t('ep.failed', { message: error.message }));
    }
  }

  function drawTable() {
    const all = visibleRecords();
    const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
    state.page = Math.min(state.page, pages);
    const shown = all.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

    if (!state.loaded) {
      slots.table.replaceChildren(h('p', { class: 'loading' }, t('app.loading')));
      return;
    }
    if (state.records.length === 0) {
      slots.table.replaceChildren(h('p', { class: 'muted' }, t('ep.noRecords')));
      return;
    }

    const bulkable = entity.bulkFields.length > 0;
    const allSelected = all.length > 0 && all.every((record) => state.selected.has(record.id));
    const selectAll = h('input', { type: 'checkbox', checked: allSelected, 'aria-label': t('ep.selectAll', { count: fmt(all.length, 0) }) });
    selectAll.addEventListener('change', () => {
      for (const record of all) {
        if (selectAll.checked) state.selected.add(record.id);
        else state.selected.delete(record.id);
      }
      drawBulk();
      drawTable();
    });

    const headCells = entity.columns.map((key) => {
      const active = state.sort.key === key;
      return h(
        'th',
        { class: key === 'id' ? 'code' : isNumericColumn(key) ? 'num' : undefined, 'aria-sort': active ? (state.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
        h(
          'button',
          {
            type: 'button',
            class: 'sort-button',
            title: t('ep.sortBy', { column: columnLabel(key) }),
            onclick: () => {
              state.sort = { key, dir: active && state.sort.dir === 'asc' ? 'desc' : 'asc' };
              drawTable();
            },
          },
          columnLabel(key),
          active ? (state.sort.dir === 'asc' ? ' ▲' : ' ▼') : '',
        ),
      );
    });

    const body = shown.map((record) => {
      const tick = h('input', { type: 'checkbox', checked: state.selected.has(record.id), 'aria-label': t('ep.selectRow', { name: String(record[entity.displayKey] ?? record.id) }) });
      tick.addEventListener('change', () => {
        if (tick.checked) state.selected.add(record.id);
        else state.selected.delete(record.id);
        drawBulk();
        selectAll.checked = all.every((candidate) => state.selected.has(candidate.id));
      });
      return h(
        'tr',
        {},
        bulkable ? h('td', { class: 'tick' }, tick) : null,
        entity.columns.map((key) => h('td', { class: cellClass(record, key) }, cellText(record, key))),
        h(
          'td',
          { class: 'actions' },
          h('button', { type: 'button', onclick: () => openForm(record) }, t('ep.edit')),
          ' ',
          h('button', { type: 'button', onclick: () => remove(record) }, t('ep.delete')),
        ),
      );
    });

    setChildren(
      slots.table,
      h('p', { class: 'muted' }, t('ep.count', { shown: fmt(all.length, 0), total: fmt(state.records.length, 0) })),
      all.length === 0
        ? h('p', { class: 'muted' }, t('ep.noMatches'))
        : h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, bulkable ? h('th', { class: 'tick' }, selectAll) : null, headCells, h('th', {}, ''))), h('tbody', {}, body))),
      pages > 1
        ? h(
            'div',
            { class: 'button-row' },
            h('button', { type: 'button', disabled: state.page <= 1, onclick: () => { state.page -= 1; drawTable(); } }, t('ep.prev')),
            h('span', { class: 'muted' }, t('ep.page', { page: fmt(state.page, 0), pages: fmt(pages, 0) })),
            h('button', { type: 'button', disabled: state.page >= pages, onclick: () => { state.page += 1; drawTable(); } }, t('ep.next')),
          )
        : null,
    );
  }

  /* ---------- toolbar ---------- */

  function toolbar() {
    const search = h('input', { type: 'search', id: nextId(), placeholder: t('ep.search'), 'aria-label': t('ep.search'), autocomplete: 'off', dir: 'auto' });
    search.addEventListener('input', () => {
      state.query = search.value;
      state.page = 1;
      drawTable();
    });
    const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true });
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (!chosen) return;
      try {
        const text = await chosen.text();
        const result = await (importer ? importer(text) : importCsv(ctx.db, entity, text));
        if (result.ok) {
          await load();
          showMessage('success', t('ep.imported', { created: fmt(result.created, 0), updated: fmt(result.updated, 0) }));
          drawTable();
        } else {
          const lines = result.errors.slice(0, MAX_SHOWN_PROBLEMS).map((error) =>
            t('ep.importProblem', { line: fmt(error.line, 0), field: error.field || '—', message: errorText(error) }),
          );
          if (result.errors.length > MAX_SHOWN_PROBLEMS) lines.push(t('ep.importMore', { count: fmt(result.errors.length - MAX_SHOWN_PROBLEMS, 0) }));
          showMessage('error', t('ep.importFailed', { count: fmt(result.errors.length, 0) }), lines);
        }
      } catch (error) {
        showMessage('error', t('ep.failed', { message: error.message }));
      }
    });

    return h(
      'div',
      { class: 'toolbar' },
      search,
      h('button', { type: 'button', class: 'primary', onclick: () => openForm() }, t('ep.add')),
      h('button', { type: 'button', onclick: () => downloadText(`${exportName}.csv`, exportCsv(entity, state.records), 'text/csv;charset=utf-8') }, t('ep.exportCsv')),
      h('button', { type: 'button', onclick: () => file.click() }, t('ep.importCsv')),
      file,
      entity.seed
        ? h(
            'button',
            {
              type: 'button',
              onclick: async () => {
                try {
                  const result = await seedMissing(ctx.db, entity, entity.seed);
                  await load();
                  showMessage('success', t('ep.seeded', { added: fmt(result.added, 0), skipped: fmt(result.skipped, 0) }));
                  drawTable();
                } catch (error) {
                  showMessage('error', t('ep.failed', { message: error.message }));
                }
              },
            },
            t('ep.seed'),
          )
        : null,
    );
  }

  /* ---------- page ---------- */

  const heading = h(level === 1 ? 'h1' : 'h2', {}, title);
  if (!ctx.db) {
    outlet.append(h(level === 1 ? 'header' : 'div', { class: 'page-header' }, heading), h('section', { class: 'card error-state', role: 'alert' }, h('p', {}, t('ep.noDb'))));
    return;
  }

  appendChildren(
    outlet,
    h(level === 1 ? 'header' : 'div', { class: 'page-header' }, heading),
    entity.bannerKey ? h('p', { class: 'warning card', role: 'note' }, t(entity.bannerKey)) : null,
    toolbar(),
    slots.message,
    slots.form,
    slots.bulk,
    h('section', { class: 'card stack' }, slots.table),
  );
  drawTable();
  load()
    .then(() => {
      if (alive()) drawTable();
    })
    .catch((error) => {
      if (alive()) showMessage('error', t('ep.failed', { message: error.message }));
    });
}
