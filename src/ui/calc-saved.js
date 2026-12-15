import { h } from '../utils/dom.js';
import { t, formatFigure, formatMoney, formatNumber, formatDate } from '../i18n/index.js';
import { listCalculations, deleteCalculation, unpackSummary } from '../services/calculations.js';
import { listRecords } from '../services/records.js';
import { summaryItems } from '../services/calc-forms.js';
import { openSaved, hasUnsavedWork, getSession, detachSaved } from '../services/calc-session.js';
import { projects } from '../data/entities.js';

/**
 * The list of saved calculations of some calculators, with a search and filters.
 *
 * Opening one puts its inputs back into the calculator's session and moves to the tab that shows that calculator; the
 * figures are worked out again there, with today's formulas. The figures in this list are the ones stored when the
 * calculation was saved and are only here to recognise it.
 *
 * @param {{ tools: string[], tabFor: (tool: string) => string, scope: string }} options
 *   `tabFor(tool)` names the tab that holds the calculator of a tool; `scope` keeps the ids of two pages apart.
 */

const ALL = '';
const NO_PROJECT = '__none__';
const MAX_NOTE = 140;

/** The unit each kind of stored figure is kept in (the list shows what is stored, in SI). */
const KIND_UNIT = { volume: 'm3', mass: 'kg', area: 'm2' };

export function renderSavedCalculations(el, ctx, controller, { tools, tabFor, scope }) {
  if (!ctx.db) {
    el.append(h('section', { class: 'card' }, h('p', { class: 'flush' }, t('ep.noDb'))));
    return;
  }
  const numerals = ctx.preferences.numerals;
  const state = { records: [], projectNames: new Map(), query: '', tool: ALL, project: ALL };
  const id = (part) => `calc-saved-${scope}-${part}`;

  const message = h('p', { class: 'form-message', role: 'status' });
  const count = h('p', { class: 'muted flush', 'aria-live': 'polite' });
  const list = h('ul', { class: 'calc-saved-list' });
  const empty = h('div', { class: 'card empty-state' });

  const search = h('input', { id: id('search'), type: 'search', autocomplete: 'off', placeholder: t('calc.saved.search') });
  search.setAttribute('aria-label', t('calc.saved.search'));
  const toolSelect = h('select', { id: id('tool'), 'aria-label': t('calc.saved.toolFilter') }, h('option', { value: ALL }, t('calc.saved.allTools')), tools.map((tool) => h('option', { value: tool }, t(`opt.calc.${tool}`))));
  const projectSelect = h('select', { id: id('project'), 'aria-label': t('calc.saved.projectFilter') }, h('option', { value: ALL }, t('calc.saved.allProjects')), h('option', { value: NO_PROJECT }, t('calc.saved.noProject')));
  search.addEventListener('input', () => {
    state.query = search.value;
    draw();
  });
  toolSelect.addEventListener('change', () => {
    state.tool = toolSelect.value;
    draw();
  });
  projectSelect.addEventListener('change', () => {
    state.project = projectSelect.value;
    draw();
  });

  const showMessage = (kind, text) => {
    message.className = `form-message ${kind}`;
    message.textContent = text;
  };

  function visible() {
    const query = state.query.trim().toLocaleLowerCase();
    return state.records.filter((record) => {
      if (state.tool !== ALL && record.tool !== state.tool) return false;
      if (state.project === NO_PROJECT ? Boolean(record.projectId) : state.project !== ALL && record.projectId !== state.project) return false;
      return query === '' || [record.name, record.notes].some((text) => String(text ?? '').toLocaleLowerCase().includes(query));
    });
  }

  /** The figures kept with a saved calculation, as "label value unit" pairs. */
  function figuresOf(record) {
    return summaryItems(unpackSummary(record)).map((item) => {
      const value =
        item.kind === 'money'
          ? `${formatMoney(item.value, { numerals })} ${item.currency}`.trim()
          : item.kind === 'count'
            ? formatNumber(item.value, { numerals, maximumFractionDigits: 0 })
            : `${formatFigure(item.value, { numerals })} ${t(`calc.sym.${KIND_UNIT[item.kind]}`)}`;
      return h('div', {}, h('dt', { class: 'muted' }, t(`calc.sum.${item.key}`)), h('dd', {}, h('span', { dir: 'ltr' }, value)));
    });
  }

  function open(record) {
    // Opening replaces what the calculator now holds, so ask first when that would lose typed work.
    if (hasUnsavedWork(record.tool) && !globalThis.confirm(t('calc.saved.replaceConfirm', { calculator: t(`opt.calc.${record.tool}`), name: record.name }))) return;
    openSaved(record);
    controller.select(tabFor(record.tool));
  }

  async function remove(record) {
    if (!globalThis.confirm(t('calc.saved.deleteConfirm', { name: record.name }))) return;
    try {
      const result = await deleteCalculation(ctx.db, record.id);
      // The calculator that had it open keeps its inputs but is no longer linked to a saved calculation.
      if (getSession(record.tool).meta.id === record.id) detachSaved(record.tool);
      if (!el.isConnected) return;
      showMessage(result.ok ? 'success' : 'warning', result.ok ? t('calc.saved.deleted', { name: record.name }) : t('err.NOT_FOUND'));
      await load();
      if (el.isConnected) draw();
    } catch (error) {
      if (el.isConnected) showMessage('error', t('ep.failed', { message: error.message }));
    }
  }

  function item(record) {
    const project = record.projectId ? (state.projectNames.get(record.projectId) ?? `? ${record.projectId}`) : null;
    const figures = figuresOf(record);
    const notes = String(record.notes ?? '').trim();
    return h(
      'li',
      { class: 'calc-saved-item', 'data-id': record.id },
      h(
        'div',
        { class: 'calc-saved-main' },
        h('h3', { class: 'calc-saved-name' }, record.name),
        h('div', { class: 'calc-saved-meta muted' }, h('span', {}, t(`opt.calc.${record.tool}`)), project ? h('span', {}, t('calc.saved.inProject', { project })) : null, h('span', {}, t('calc.saved.updated', { date: formatDate(record.updatedAt, { numerals }) }))),
        figures.length > 0 ? h('dl', { class: 'calc-saved-figures' }, figures) : null,
        notes === '' ? null : h('p', { class: 'calc-saved-notes flush' }, notes.length > MAX_NOTE ? `${notes.slice(0, MAX_NOTE)}…` : notes),
      ),
      h(
        'div',
        { class: 'button-row calc-saved-actions' },
        h('button', { type: 'button', class: 'primary', 'data-action': 'open', 'aria-label': t('calc.saved.openNamed', { name: record.name }), onclick: () => open(record) }, t('calc.saved.open')),
        h('button', { type: 'button', 'data-action': 'delete', 'aria-label': t('calc.saved.deleteNamed', { name: record.name }), onclick: () => remove(record) }, t('ep.delete')),
      ),
    );
  }

  function draw() {
    const shown = visible();
    list.replaceChildren(...shown.map(item));
    list.hidden = shown.length === 0;
    empty.hidden = shown.length > 0;
    empty.replaceChildren(h('p', { class: 'flush' }, state.records.length === 0 ? t('calc.saved.none') : t('ep.noMatches')));
    count.textContent = t('calc.saved.count', { shown: formatNumber(shown.length, { numerals, maximumFractionDigits: 0 }), total: formatNumber(state.records.length, { numerals, maximumFractionDigits: 0 }) });
  }

  async function load() {
    const [records, projectList] = await Promise.all([listCalculations(ctx.db, { tools }), listRecords(ctx.db, projects)]);
    state.records = records;
    state.projectNames = new Map(projectList.map((project) => [project.id, project.code ? `${project.name} (${project.code})` : project.name]));
    if (!el.isConnected) return;
    // The project filter lists the projects that exist now; a filter on one that was deleted falls back to "all".
    const keep = state.projectNames.has(state.project) || state.project === NO_PROJECT ? state.project : ALL;
    projectSelect.replaceChildren(
      h('option', { value: ALL }, t('calc.saved.allProjects')),
      h('option', { value: NO_PROJECT }, t('calc.saved.noProject')),
      ...[...state.projectNames].sort((a, b) => a[1].localeCompare(b[1], ctx.preferences.locale)).map(([projectId, name]) => h('option', { value: projectId }, name)),
    );
    state.project = keep;
    projectSelect.value = keep;
  }

  el.append(
    h(
      'section',
      { class: 'card stack calc-saved' },
      h('h2', {}, t('calc.saved.title')),
      h('p', { class: 'muted flush' }, t('calc.saved.note')),
      h('div', { class: 'toolbar no-print' }, search, tools.length > 1 ? toolSelect : null, projectSelect),
      count,
      list,
      empty,
      message,
    ),
  );
  empty.hidden = true;
  list.hidden = true;
  load().then(
    () => {
      if (el.isConnected) draw();
    },
    (error) => {
      if (el.isConnected) showMessage('error', t('ep.failed', { message: error.message }));
    },
  );
}
