import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { readout } from '../../ui/components.js';
import { buildSheetSketch, partOrderOf } from '../../engines/layout-sketch.js';
import { toDom, toSvgFile } from '../../engines/svg.js';
import { placementsToCsv } from '../../engines/job.js';
import { summarise } from '../../engines/cut-summary.js';
import { downloadText } from '../../utils/download.js';
import { messageBox, setMessage } from '../settings/form-helpers.js';
import { state, isStale, STORE } from './state.js';

function newId() {
  const random = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `CL-${Date.now().toString(36)}-${random}`;
}

/** What the tab shows before anything was drawn. */
function emptyResults(el, page) {
  const calculate = h('button', { type: 'button', class: 'primary', id: 'cut-calculate' }, t('cut.calculate'));
  calculate.addEventListener('click', () => page.calculate(calculate));
  el.append(page.messagesBox(), h('section', { class: 'card stack empty-state no-print', id: 'cut-result' }, h('p', {}, t('cut.noResult')), h('div', { class: 'button-row' }, calculate)));
}

/** The summary of the Results screen of SketchCut: one row per figure, a dash-free "not available" where there is none. */
function summaryTable(page, summary) {
  const { fmt, percent } = page;
  const { result } = state;
  const na = () => h('span', { class: 'muted' }, t('cut.sum.notAvailable'));
  const measured = (value, digits, unit) => (value === null ? na() : `${fmt(value, digits)} ${t(unit)}`);
  const { stats } = result;
  const rows = [
    ['sheetSize', `${fmt(summary.sheetLength, 1)} × ${fmt(summary.sheetWidth, 1)} ${t('cut.unit.mm')}`],
    ['sheets', fmt(summary.sheetCount, 0)],
    ['sheetArea', measured(summary.sheetArea, 3, 'cut.unit.m2')],
    ['allSheetsArea', measured(summary.allSheetsArea, 3, 'cut.unit.m2')],
    ['cutLength', measured(summary.cutLength, 3, 'cut.unit.m')],
    ['cutCount', summary.cutCount === null ? na() : fmt(summary.cutCount, 0)],
    ['parts', fmt(summary.partCount, 0)],
    ['partsArea', measured(summary.partsArea, 3, 'cut.unit.m2')],
    ['remains', measured(summary.remainsArea, 3, 'cut.unit.m2')],
    ['remainsCount', summary.remainsCount === null ? na() : fmt(summary.remainsCount, 0)],
    ['waste', measured(summary.wasteArea, 3, 'cut.unit.m2')],
    ['used', percent(summary.utilization)],
    ['bound', fmt(stats.lowerBoundSheets, 0)],
    ['method', `${t(`cut.algorithm.${result.algorithm}`)} · ${t(`cut.sort.${result.sortOrder}`)}`],
    ['tried', fmt(result.configurationsTried, 0)],
  ];
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'results-table', id: 'cut-summary' },
      h('tbody', {}, rows.map(([key, value]) => h('tr', { 'data-row': key }, h('th', { scope: 'row' }, t(`cut.sum.${key}`)), h('td', {}, value)))),
    ),
  );
}

/** One sheet: its drawing, its numbers, and the lists of parts and leftovers behind the drawing. */
function sheetFigure(page, sheet, total) {
  const { fmt, percent } = page;
  const title = t('cut.sketchTitle', { index: fmt(sheet.index, 0), total: fmt(total, 0), length: fmt(sheet.length, 1), width: fmt(sheet.width, 1), used: percent(sheet.utilization) });
  const tree = buildSheetSketch(sheet, {
    title,
    margin: state.input.margin,
    partOrder: partOrderOf(state.result),
    format: (value) => fmt(value, 1),
    turnedTitle: t('cut.turnedTitle'),
    leftoverTitle: t('cut.leftoverTitle'),
    reusableTitle: t('cut.reusableTitle'),
  });
  const table = (head, body) => h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((key) => h('th', { scope: 'col' }, t(key))))), h('tbody', {}, body)));
  const placementRows = sheet.placements.map((p) =>
    h('tr', {}, h('td', {}, p.label), h('td', {}, fmt(p.instance, 0)), h('td', {}, fmt(p.x, 1)), h('td', {}, fmt(p.y, 1)), h('td', {}, `${fmt(p.w, 1)} × ${fmt(p.h, 1)}`), h('td', {}, p.rotated ? t('common.yes') : t('common.no'))),
  );
  const remnants = sheet.remnants ?? [];
  const remnantRows = remnants.map((r) =>
    h('tr', {}, h('td', {}, `${fmt(r.w, 1)} × ${fmt(r.h, 1)}`), h('td', {}, fmt(r.x, 1)), h('td', {}, fmt(r.y, 1)), h('td', {}, r.reusable ? t('common.yes') : t('common.no'))),
  );
  return h(
    'figure',
    { class: 'sheet-figure', id: `cut-sheet-${sheet.index}` },
    h(
      'figcaption',
      { class: 'button-row' },
      h('strong', {}, t('cut.sheetHeading', { index: fmt(sheet.index, 0), total: fmt(total, 0) })),
      h('span', { class: 'muted' }, t('cut.sheetMeta', { used: percent(sheet.utilization), count: fmt(sheet.placements.length, 0) })),
      sheet.cuts?.edgeToEdge ? h('span', { class: 'muted' }, t('cut.sheetCuts', { count: fmt(sheet.cuts.count, 0), length: fmt(sheet.cuts.length / 1000, 3) })) : null,
      h('button', { type: 'button', class: 'no-print', onclick: () => downloadText(`cutting-sheet-${sheet.index}.svg`, toSvgFile(tree), 'image/svg+xml;charset=utf-8') }, t('cut.downloadSvg')),
    ),
    toDom(tree),
    h(
      'details',
      { class: 'no-print' },
      h('summary', {}, t('cut.partsOnSheet')),
      h('div', { class: 'stack' }, table(['cut.col.name', 'cut.col.piece', 'cut.col.x', 'cut.col.y', 'cut.col.size', 'cut.col.turned'], placementRows), remnants.length > 0 ? h('h3', {}, t('cut.leftoversOnSheet')) : null, remnants.length > 0 ? table(['cut.col.size', 'cut.col.x', 'cut.col.y', 'cut.col.reusable'], remnantRows) : null),
    ),
  );
}

/** The name field and the Save button of the layout that is on the screen. */
function saveRow(page) {
  const { ctx } = page;
  const nameInput = h('input', { id: 'cut-save-name', type: 'text', value: state.draft.name, autocomplete: 'off', maxlength: '120' });
  nameInput.addEventListener('input', () => {
    state.draft.name = nameInput.value;
  });
  const message = messageBox();
  const save = h('button', { type: 'button', class: 'primary', id: 'cut-save' }, t('cut.save'));
  save.addEventListener('click', async () => {
    const name = state.draft.name.trim();
    if (name === '') return setMessage(message, 'error', t('cut.nameRequired'));
    if (!ctx.db) return setMessage(message, 'error', t('cut.noDb'));
    try {
      const now = new Date().toISOString();
      await ctx.db.put(STORE, { id: newId(), name, projectId: '', createdAt: now, updatedAt: now, input: state.input, result: state.result, draft: state.calcDraft });
      setMessage(message, 'success', t('cut.saved'));
      await page.loadSaved();
    } catch (error) {
      setMessage(message, 'error', t('cut.saveFailed', { message: error.message }));
    }
  });
  return h(
    'section',
    { class: 'card stack no-print', id: 'cut-save-card' },
    h('h2', {}, t('cut.save')),
    h('p', { class: 'muted' }, t('cut.draftNote')),
    h('label', { class: 'field', for: 'cut-save-name' }, h('span', {}, t('cut.saveName')), nameInput),
    h('div', { class: 'button-row' }, save),
    message,
  );
}

/** Third tab: Results. The summary first, as on the SketchCut Results screen, then every sheet drawn. */
export function renderResults(el, page) {
  if (!state.result) return emptyResults(el, page);
  const { fmt, percent } = page;
  const summary = summarise(state.input, state.result);
  const { unplaced, sheets } = state.result;
  const dash = (value, digits) => (value === null ? '—' : fmt(value, digits));

  const redraw = h('button', { type: 'button', id: 'cut-redraw' }, t('cut.recalculate'));
  redraw.addEventListener('click', () => page.calculate(redraw));
  const staleNote = h('div', { class: 'warning card stack no-print', id: 'cut-stale', role: 'status', hidden: !isStale() }, h('p', {}, t('cut.stale')), h('div', { class: 'button-row' }, redraw));

  const plates = h(
    'div',
    { class: 'readout-grid results-plates no-print' },
    readout({ label: t('cut.sum.sheets'), value: fmt(summary.sheetCount, 0) }),
    readout({ label: t('cut.sum.cutLength'), value: dash(summary.cutLength, 3), unit: summary.cutLength === null ? null : t('cut.unit.m') }),
    readout({ label: t('cut.sum.remains'), value: dash(summary.remainsArea, 3), unit: summary.remainsArea === null ? null : t('cut.unit.m2') }),
    readout({ label: t('cut.sum.waste'), value: dash(summary.wasteArea, 3), unit: summary.wasteArea === null ? null : t('cut.unit.m2') }),
    readout({ label: t('cut.sum.used'), value: percent(summary.utilization) }),
  );

  const unplacedBox =
    unplaced.length > 0
      ? h(
          'div',
          { class: 'warning card stack', role: 'alert', id: 'cut-unplaced' },
          h('strong', {}, t('cut.unplaced')),
          h(
            'ul',
            { class: 'link-list' },
            unplaced.map((piece) =>
              h('li', {}, t('cut.unplacedRow', { label: piece.label, instance: fmt(piece.instance, 0), length: fmt(piece.length, 1), width: fmt(piece.width, 1), reason: t(`cut.reason.${piece.reason}`) })),
            ),
          ),
        )
      : null;

  const actions = h(
    'div',
    { class: 'button-row no-print' },
    h('button', { type: 'button', id: 'cut-print', onclick: () => globalThis.print?.() }, t('cut.print')),
    h('button', { type: 'button', id: 'cut-csv', onclick: () => downloadText('cutting-parts.csv', placementsToCsv(state.result), 'text/csv;charset=utf-8') }, t('cut.downloadCsv')),
    h(
      'button',
      {
        type: 'button',
        id: 'cut-json',
        onclick: () => downloadText('cutting-job.json', `${JSON.stringify({ format: 'timber-industrial-cutting-job', formatVersion: 1, input: state.input, result: state.result }, null, 2)}\n`, 'application/json;charset=utf-8'),
      },
      t('cut.downloadJson'),
    ),
  );

  el.append(
    page.messagesBox(),
    h(
      'section',
      { class: 'card stack', id: 'cut-result' },
      h('h2', { class: 'no-print' }, t('cut.result')),
      staleNote,
      plates,
      summaryTable(page, summary),
      summary.edgeToEdge ? null : h('p', { class: 'muted', id: 'cut-free-note' }, t('cut.sum.notCuttable')),
      state.result.stats.sheetCount > state.result.stats.lowerBoundSheets ? h('p', { class: 'muted no-print' }, t('cut.boundNote', { bound: fmt(state.result.stats.lowerBoundSheets, 0) })) : null,
      h('p', { class: 'muted no-print' }, t('cut.sum.truncated')),
      unplacedBox,
      h('p', { class: 'muted no-print' }, t('cut.legend')),
      actions,
      h('div', { class: 'sheets' }, sheets.map((sheet) => sheetFigure(page, sheet, sheets.length))),
    ),
    saveRow(page),
  );
}
