import { h, appendChildren } from '../utils/dom.js';
import { t, formatNumber } from '../i18n/index.js';
import { loadProduction } from '../services/parts.js';

/**
 * Shared pieces of the production pages (parts, cut list, labels, edge banding).
 *
 * The chosen project and cut list are remembered in memory while the app is open, so moving from the parts page to
 * the labels page keeps the same project. They are not saved anywhere.
 */
export const selection = { projectId: '', cutListId: '' };

/** Number formatter that follows the numerals preference. */
export const formatterFor = (ctx) => (value, digits = 2) => formatNumber(value, { numerals: ctx.preferences.numerals, maximumFractionDigits: digits });

/** The parts of the chosen project, narrowed to the chosen cut list when there is one. */
export function selectedParts(data) {
  return data.parts.filter((part) => part.projectId === selection.projectId && (selection.cutListId === '' || part.cutListId === selection.cutListId));
}

export const selectedProject = (data) => data.projects.find((project) => project.id === selection.projectId) ?? null;

/** Drops a remembered choice that no longer exists (deleted project or cut list). */
function repairSelection(data) {
  if (!data.projects.some((project) => project.id === selection.projectId)) selection.projectId = '';
  const list = data.cutLists.find((candidate) => candidate.id === selection.cutListId);
  if (!list || list.projectId !== selection.projectId) selection.cutListId = '';
}

/**
 * The page shell: heading, an error card when there is no database, and the data for `build`.
 * `build(data, body, reload)` draws into `body`; `reload()` fetches the data again and draws again.
 */
export function productionPage(outlet, ctx, { title, note = null }, build) {
  appendChildren(outlet, h('header', { class: 'page-header' }, h('h1', {}, title), note ? h('p', { class: 'muted' }, note) : null));
  productionBody(outlet, ctx, build);
}

/** The same without the heading, for a tab inside a page. */
export function productionBody(outlet, ctx, build) {
  if (!ctx.db) {
    outlet.append(h('section', { class: 'card error-state', role: 'alert' }, h('p', {}, t('ep.noDb'))));
    return;
  }
  const body = h('div', { class: 'stack' });
  outlet.append(body);
  async function reload() {
    try {
      const data = await loadProduction(ctx.db);
      if (!outlet.isConnected) return;
      repairSelection(data);
      body.replaceChildren();
      build(data, body, reload);
    } catch (error) {
      if (outlet.isConnected) body.replaceChildren(h('section', { class: 'card error-state', role: 'alert' }, h('p', {}, t('ep.failed', { message: error.message }))));
    }
  }
  reload();
}

/**
 * Project (and optionally cut list) choosers. Changing either calls `onChange` after updating `selection`.
 * @returns {HTMLElement}
 */
export function projectPicker(data, { withCutList = true, onChange }) {
  const projectSelect = h(
    'select',
    { id: 'pick-project', 'aria-label': t('pt.project') },
    h('option', { value: '' }, t('ep.choose')),
    data.projects.map((project) => h('option', { value: project.id, selected: project.id === selection.projectId }, project.code ? `${project.name} (${project.code})` : project.name)),
  );
  projectSelect.value = selection.projectId;
  projectSelect.addEventListener('change', () => {
    selection.projectId = projectSelect.value;
    selection.cutListId = '';
    onChange();
  });
  const fields = [h('div', { class: 'field' }, h('label', { for: 'pick-project' }, h('span', {}, t('pt.project'))), projectSelect)];

  if (withCutList) {
    const lists = data.cutLists.filter((list) => list.projectId === selection.projectId).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const listSelect = h(
      'select',
      { id: 'pick-cutlist', 'aria-label': t('pt.cutList'), disabled: selection.projectId === '' },
      h('option', { value: '' }, t('pt.allParts')),
      lists.map((list) => h('option', { value: list.id, selected: list.id === selection.cutListId }, list.name)),
    );
    listSelect.value = selection.cutListId;
    listSelect.addEventListener('change', () => {
      selection.cutListId = listSelect.value;
      onChange();
    });
    fields.push(h('div', { class: 'field' }, h('label', { for: 'pick-cutlist' }, h('span', {}, t('pt.cutList'))), listSelect));
  }
  return h('section', { class: 'card picker no-print' }, fields);
}

/**
 * A plain table: headers is a list of strings, rows a list of arrays of cells (text or elements).
 * `numeric` marks the columns whose numbers are aligned to the end; `codes` marks columns of part or product codes,
 * which are never split over two lines.
 */
export function dataTable(headers, rows, { numeric = [], codes = [], caption = null } = {}) {
  const columnClass = (i) => (numeric.includes(i) ? 'num' : codes.includes(i) ? 'code' : undefined);
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      caption ? h('caption', { class: 'muted' }, caption) : null,
      h('thead', {}, h('tr', {}, headers.map((header, i) => h('th', { class: columnClass(i) }, header)))),
      h('tbody', {}, rows.map((row) => h('tr', {}, row.map((cell, i) => h('td', { class: columnClass(i) }, cell))))),
    ),
  );
}

export function statRow(items) {
  return h('div', { class: 'stat-row' }, items.map(([label, value]) => h('p', { class: 'flush' }, h('span', { class: 'muted' }, `${label}: `), h('strong', {}, value))));
}

/** The page a notice sends people to when something must be set up first. */
export const link = (href, text) => h('a', { href }, text);
