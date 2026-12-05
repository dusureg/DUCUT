import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import { ALGORITHMS, PackingError, validateLayout } from '../../engines/packing.js';
import { buildSheetSketch, partOrderOf } from '../../engines/layout-sketch.js';
import { toDom, toSvgFile } from '../../engines/svg.js';
import { defaultDraft, draftToInput, emptyPart, inputToDraft, isBlankPart, jobToDraft, parsePartsText, placementsToCsv } from '../../engines/job.js';
import { runPacking } from './run.js';
import { downloadText } from '../../utils/download.js';
import { messageBox, setMessage } from '../settings/form-helpers.js';
import { takeCuttingHandoff } from '../../services/handoff.js';

const STORE = 'cuttingLayouts';

/**
 * Page state lives at module level so entries survive language changes and moving between pages.
 * It is not saved to the database until the user saves a layout.
 */
const state = {
  draft: defaultDraft(),
  input: null,
  result: null,
  messages: [],
  busy: false,
  stale: false,
  calcKey: null,
  pasteText: '',
  saved: null,
  damaged: 0,
};

const FIELD_KEYS = {
  sheetLength: 'cut.sheetLength',
  sheetWidth: 'cut.sheetWidth',
  kerf: 'cut.kerf',
  margin: 'cut.margin',
  maxSheets: 'cut.maxSheets',
  partLength: 'cut.partLength',
  partWidth: 'cut.partWidth',
  partQuantity: 'cut.partQuantity',
};

/** Identifies the inputs a sketch was drawn from. The layout name is not part of the calculation. */
const draftKey = (draft) => JSON.stringify({ ...draft, name: undefined });

function newId() {
  const random = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `CL-${Date.now().toString(36)}-${random}`;
}

function describeProblem(error) {
  if (error.field === 'parts') return t('cut.err.noParts');
  const label = t(FIELD_KEYS[error.field] ?? error.field);
  const where = error.row ? t('cut.where', { field: label, row: error.row }) : label;
  return t(`cut.err.${error.code}`, { where });
}

function engineProblems(error) {
  if (!(error instanceof PackingError)) return [{ kind: 'error', text: t('cut.err.engine', { message: error.message }) }];
  if (error.code !== 'INVALID_INPUT') return [{ kind: 'error', text: t('cut.err.engine', { message: error.message }) }];
  return error.details.map((detail) => ({
    kind: 'error',
    text: detail.code === 'MARGIN_TOO_LARGE' ? t('cut.err.marginTooLarge') : t('cut.err.engine', { message: `${detail.path} ${detail.code}` }),
  }));
}

/* ---------- small form controls ---------- */

function numberField(labelText, value, onInput, id) {
  const input = h('input', { id, type: 'text', inputmode: 'decimal', value, autocomplete: 'off', dir: 'ltr' });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'field', for: id }, h('span', {}, labelText), input);
}

function cellInput({ value, onInput, label, inputmode, ltr = true, id }) {
  const input = h('input', { id, type: 'text', value, 'aria-label': label, inputmode, autocomplete: 'off', dir: ltr ? 'ltr' : undefined });
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

/* ---------- page ---------- */

/** A job handed over from the parts or cut list pages replaces the draft once; nothing is calculated until the person asks. */
function applyHandoff() {
  const job = takeCuttingHandoff();
  if (!job) return null;
  state.draft = jobToDraft(job);
  state.input = null;
  state.result = null;
  state.stale = false;
  state.calcKey = null;
  state.saved = null;
  state.pasteText = '';
  return job;
}

export function render(outlet, ctx) {
  const handedOver = applyHandoff();
  if (handedOver) {
    state.messages = [{ kind: 'success', text: t('cut.handoff', { name: handedOver.name ?? '', count: handedOver.rows.length }) }];
    if (!handedOver.sheet) state.messages.push({ kind: 'warning', text: t('cut.handoffNoSheet') });
  }
  const numerals = () => ctx.preferences.numerals;
  const fmt = (value, digits = 2) => formatNumber(value, { numerals: numerals(), maximumFractionDigits: digits });
  const percent = (ratio) => `${fmt(ratio * 100, 1)}%`;

  const slots = { messages: h('div', { class: 'stack' }), parts: null, result: null, saved: null };
  const alive = () => outlet.isConnected;

  /* The drawn sketch belongs to the inputs it was calculated from. Any later edit marks it as out of date. */
  function markStale() {
    if (!state.result) return;
    state.stale = draftKey(state.draft) !== state.calcKey;
    const note = outlet.querySelector('#cut-stale');
    if (note) note.hidden = !state.stale;
  }
  const IGNORED_FOR_STALE = new Set(['cut-save-name', 'cut-paste']);
  const onEdit = (event) => {
    if (!IGNORED_FOR_STALE.has(event.target?.id)) markStale();
  };
  outlet.addEventListener('input', onEdit);
  outlet.addEventListener('change', onEdit);

  /* messages */
  function showMessages() {
    slots.messages.replaceChildren(
      ...state.messages.map((message) => h('p', { class: `form-message ${message.kind}`, role: message.kind === 'error' ? 'alert' : 'status' }, message.text)),
    );
  }
  const say = (kind, text) => {
    state.messages = [{ kind, text }];
    showMessages();
  };

  /* settings card */
  function settingsCard() {
    const algorithmSelect = h(
      'select',
      { id: 'cut-algorithm' },
      ALGORITHMS.map((algorithm) => h('option', { value: algorithm, selected: algorithm === state.draft.algorithm }, t(`cut.algorithm.${algorithm}`))),
    );
    algorithmSelect.addEventListener('change', () => {
      state.draft.algorithm = algorithmSelect.value;
    });
    const rotation = h('input', { id: 'cut-rotation', type: 'checkbox', checked: state.draft.allowRotation });
    rotation.addEventListener('change', () => {
      state.draft.allowRotation = rotation.checked;
    });
    return h(
      'section',
      { class: 'card stack no-print' },
      h('h2', {}, t('cut.settings')),
      h(
        'div',
        { class: 'form-grid' },
        numberField(t('cut.sheetLength'), state.draft.sheet.length, (v) => (state.draft.sheet.length = v), 'cut-sheet-length'),
        numberField(t('cut.sheetWidth'), state.draft.sheet.width, (v) => (state.draft.sheet.width = v), 'cut-sheet-width'),
        numberField(t('cut.kerf'), state.draft.kerf, (v) => (state.draft.kerf = v), 'cut-kerf'),
        numberField(t('cut.margin'), state.draft.margin, (v) => (state.draft.margin = v), 'cut-margin'),
        numberField(t('cut.maxSheets'), state.draft.maxSheets, (v) => (state.draft.maxSheets = v), 'cut-max-sheets'),
        h('label', { class: 'field', for: 'cut-algorithm' }, h('span', {}, t('cut.algorithm')), algorithmSelect),
      ),
      h('label', { class: 'checkbox', for: 'cut-rotation' }, rotation, h('span', {}, t('cut.allowRotation'))),
    );
  }

  /* parts card */
  function partsCard() {
    const rows = state.draft.parts.map((part, index) => {
      const row = index + 1;
      const rotate = h('input', { type: 'checkbox', checked: part.rotate !== false, 'aria-label': `${t('cut.partRotate')} ${row}` });
      rotate.addEventListener('change', () => {
        part.rotate = rotate.checked;
      });
      return h(
        'tr',
        {},
        h('td', { class: 'muted' }, fmt(row, 0)),
        h('td', {}, cellInput({ value: part.label, onInput: (v) => (part.label = v), label: `${t('cut.partLabel')} ${row}`, ltr: false, id: `cut-part-${row}-label` })),
        h('td', {}, cellInput({ value: part.length, onInput: (v) => (part.length = v), label: `${t('cut.partLength')} ${row}`, inputmode: 'decimal', id: `cut-part-${row}-length` })),
        h('td', {}, cellInput({ value: part.width, onInput: (v) => (part.width = v), label: `${t('cut.partWidth')} ${row}`, inputmode: 'decimal', id: `cut-part-${row}-width` })),
        h('td', {}, cellInput({ value: part.quantity, onInput: (v) => (part.quantity = v), label: `${t('cut.partQuantity')} ${row}`, inputmode: 'numeric', id: `cut-part-${row}-quantity` })),
        h('td', { class: 'center' }, rotate),
        h(
          'td',
          {},
          h(
            'button',
            {
              type: 'button',
              'aria-label': `${t('cut.removeRow')} ${row}`,
              onclick: () => {
                state.draft.parts.splice(index, 1);
                markStale();
                if (state.draft.parts.length === 0) state.draft.parts.push(emptyPart());
                refreshParts();
              },
            },
            t('cut.removeRow'),
          ),
        ),
      );
    });

    const pasteArea = h('textarea', {
      id: 'cut-paste',
      rows: 5,
      dir: 'auto',
      spellcheck: 'false',
      placeholder: 'Door,2000,800,2,no\nShelf,600,300,6',
    });
    pasteArea.value = state.pasteText;
    pasteArea.addEventListener('input', () => {
      state.pasteText = pasteArea.value;
    });
    const pasteMessage = h('p', { class: 'form-message', id: 'cut-paste-message', role: 'status', 'aria-live': 'polite' });

    return h(
      'section',
      { class: 'card stack no-print', id: 'cut-parts-card' },
      h('h2', {}, t('cut.parts')),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'parts-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, '#'),
              h('th', {}, t('cut.partLabel')),
              h('th', {}, t('cut.partLength')),
              h('th', {}, t('cut.partWidth')),
              h('th', {}, t('cut.partQuantity')),
              h('th', {}, t('cut.partRotate')),
              h('th', {}, ''),
            ),
          ),
          h('tbody', {}, rows),
        ),
      ),
      h(
        'div',
        { class: 'button-row' },
        h(
          'button',
          {
            type: 'button',
            id: 'cut-add-row',
            onclick: () => {
              state.draft.parts.push(emptyPart());
              refreshParts(`cut-part-${state.draft.parts.length}-label`);
            },
          },
          t('cut.addRow'),
        ),
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              state.draft.parts = [emptyPart()];
              markStale();
              refreshParts();
            },
          },
          t('cut.clearRows'),
        ),
      ),
      h(
        'details',
        { class: 'paste-box' },
        h('summary', {}, t('cut.paste')),
        h('p', { class: 'muted' }, t('cut.pasteHelp')),
        h('label', { class: 'field', for: 'cut-paste' }, h('span', {}, t('cut.paste')), pasteArea),
        h(
          'div',
          { class: 'button-row' },
          h(
            'button',
            {
              type: 'button',
              id: 'cut-paste-apply',
              onclick: () => {
                const { parts, errors } = parsePartsText(state.pasteText);
                if (parts.length === 0 && errors.length === 0) {
                  setMessage(pasteMessage, 'error', t('cut.pasteNothing'));
                  return;
                }
                if (parts.length > 0) {
                  const onlyBlank = state.draft.parts.every(isBlankPart);
                  state.draft.parts = onlyBlank ? parts : [...state.draft.parts, ...parts];
                  state.pasteText = '';
                  markStale();
                }
                const problems = errors.map((error) => t('cut.pasteProblem', { line: fmt(error.line, 0), problem: t(`cut.pasteProblem.${error.code}`) }));
                refreshParts();
                const box = outlet.querySelector('#cut-paste-message');
                if (box) {
                  const text = [parts.length > 0 ? t('cut.pasteAdded', { count: fmt(parts.length, 0) }) : null, ...problems].filter(Boolean).join('\n');
                  setMessage(box, problems.length > 0 ? 'error' : 'success', text);
                  box.closest('details').open = true;
                }
              },
            },
            t('cut.pasteApply'),
          ),
        ),
        pasteMessage,
      ),
    );
  }

  /* result */
  function sheetFigure(sheet, total) {
    const title = t('cut.sketchTitle', {
      index: fmt(sheet.index, 0),
      total: fmt(total, 0),
      length: fmt(sheet.length, 1),
      width: fmt(sheet.width, 1),
      used: percent(sheet.utilization),
    });
    const tree = buildSheetSketch(sheet, {
      title,
      margin: state.input.margin,
      partOrder: partOrderOf(state.result),
      format: (value) => fmt(value, 1),
      turnedTitle: t('cut.turnedTitle'),
    });
    const placementRows = sheet.placements.map((p) =>
      h(
        'tr',
        {},
        h('td', {}, p.label),
        h('td', {}, fmt(p.instance, 0)),
        h('td', {}, fmt(p.x, 1)),
        h('td', {}, fmt(p.y, 1)),
        h('td', {}, `${fmt(p.w, 1)} × ${fmt(p.h, 1)}`),
        h('td', {}, p.rotated ? t('common.yes') : t('common.no')),
      ),
    );
    return h(
      'figure',
      { class: 'sheet-figure', id: `cut-sheet-${sheet.index}` },
      h(
        'figcaption',
        { class: 'button-row' },
        h('strong', {}, t('cut.sheetHeading', { index: fmt(sheet.index, 0), total: fmt(total, 0) })),
        h('span', { class: 'muted' }, t('cut.sheetMeta', { used: percent(sheet.utilization), count: fmt(sheet.placements.length, 0) })),
        h(
          'button',
          {
            type: 'button',
            class: 'no-print',
            onclick: () => downloadText(`cutting-sheet-${sheet.index}.svg`, toSvgFile(tree), 'image/svg+xml;charset=utf-8'),
          },
          t('cut.downloadSvg'),
        ),
      ),
      toDom(tree),
      h(
        'details',
        { class: 'no-print' },
        h('summary', {}, t('cut.partsOnSheet')),
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            {},
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', {}, t('cut.col.name')),
                h('th', {}, t('cut.col.piece')),
                h('th', {}, t('cut.col.x')),
                h('th', {}, t('cut.col.y')),
                h('th', {}, t('cut.col.size')),
                h('th', {}, t('cut.col.turned')),
              ),
            ),
            h('tbody', {}, placementRows),
          ),
        ),
      ),
    );
  }

  function resultCard() {
    if (!state.result) {
      return h('section', { class: 'card empty-state no-print', id: 'cut-result' }, h('p', {}, t('cut.noResult')));
    }
    const { stats, sheets, unplaced } = state.result;
    const stat = (label, value, small = false) =>
      h('div', { class: 'stat' }, h('span', { class: small ? 'stat-value small' : 'stat-value' }, value), h('span', { class: 'stat-label muted' }, label));
    const wasteM2 = stats.wasteArea / 1e6;
    return h(
      'section',
      { class: 'card stack', id: 'cut-result' },
      h('h2', { class: 'no-print' }, t('cut.result')),
      h('p', { class: 'warning card', id: 'cut-stale', role: 'status', hidden: !state.stale }, t('cut.stale')),
      h(
        'div',
        { class: 'stats no-print' },
        stat(t('cut.stat.sheets'), fmt(stats.sheetCount, 0)),
        stat(t('cut.stat.pieces'), `${fmt(stats.placedCount, 0)} / ${fmt(stats.pieceCount, 0)}`),
        stat(t('cut.stat.utilization'), percent(stats.utilization)),
        stat(t('cut.stat.waste'), fmt(wasteM2, 2)),
        stat(t('cut.stat.lowerBound'), fmt(stats.lowerBoundSheets, 0)),
        stat(t('cut.stat.method'), `${t(`cut.algorithm.${state.result.algorithm}`)} · ${t(`cut.sort.${state.result.sortOrder}`)}`, true),
        stat(t('cut.stat.tried'), fmt(state.result.configurationsTried, 0)),
      ),
      stats.sheetCount > stats.lowerBoundSheets
        ? h('p', { class: 'muted no-print' }, t('cut.boundNote', { bound: fmt(stats.lowerBoundSheets, 0) }))
        : null,
      unplaced.length > 0
        ? h(
            'div',
            { class: 'warning card stack', role: 'alert', id: 'cut-unplaced' },
            h('strong', {}, t('cut.unplaced')),
            h(
              'ul',
              { class: 'link-list' },
              unplaced.map((piece) =>
                h(
                  'li',
                  {},
                  t('cut.unplacedRow', {
                    label: piece.label,
                    instance: fmt(piece.instance, 0),
                    length: fmt(piece.length, 1),
                    width: fmt(piece.width, 1),
                    reason: t(`cut.reason.${piece.reason}`),
                  }),
                ),
              ),
            ),
          )
        : null,
      h('p', { class: 'muted no-print' }, t('cut.legend')),
      h(
        'div',
        { class: 'button-row no-print' },
        h('button', { type: 'button', id: 'cut-print', onclick: () => globalThis.print?.() }, t('cut.print')),
        h(
          'button',
          { type: 'button', id: 'cut-csv', onclick: () => downloadText('cutting-parts.csv', placementsToCsv(state.result), 'text/csv;charset=utf-8') },
          t('cut.downloadCsv'),
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'cut-json',
            onclick: () =>
              downloadText(
                'cutting-job.json',
                `${JSON.stringify({ format: 'timber-industrial-cutting-job', formatVersion: 1, input: state.input, result: state.result }, null, 2)}\n`,
                'application/json;charset=utf-8',
              ),
          },
          t('cut.downloadJson'),
        ),
      ),
      sheets.map((sheet) => sheetFigure(sheet, sheets.length)),
      saveRow(),
    );
  }

  function saveRow() {
    const nameInput = h('input', { id: 'cut-save-name', type: 'text', value: state.draft.name, autocomplete: 'off', maxlength: '120' });
    nameInput.addEventListener('input', () => {
      state.draft.name = nameInput.value;
    });
    const message = messageBox();
    return h(
      'div',
      { class: 'stack no-print' },
      h('hr'),
      h('h3', {}, t('cut.save')),
      h('label', { class: 'field', for: 'cut-save-name' }, h('span', {}, t('cut.saveName')), nameInput),
      h(
        'div',
        { class: 'button-row' },
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            id: 'cut-save',
            onclick: async () => {
              const name = state.draft.name.trim();
              if (name === '') return setMessage(message, 'error', t('cut.nameRequired'));
              if (!ctx.db) return setMessage(message, 'error', t('cut.noDb'));
              try {
                const now = new Date().toISOString();
                await ctx.db.put(STORE, { id: newId(), name, projectId: '', createdAt: now, updatedAt: now, input: state.input, result: state.result });
                setMessage(message, 'success', t('cut.saved'));
                await loadSaved();
                refreshSaved();
              } catch (error) {
                setMessage(message, 'error', t('cut.saveFailed', { message: error.message }));
              }
            },
          },
          t('cut.save'),
        ),
      ),
      message,
    );
  }

  /* saved layouts */
  async function loadSaved() {
    state.saved = [];
    state.damaged = 0;
    if (!ctx.db) return;
    const records = await ctx.db.getAll(STORE);
    for (const record of records) {
      if (record?.input && Array.isArray(record.input.parts) && record.input.sheet && typeof record.name === 'string') state.saved.push(record);
      else state.damaged += 1;
    }
    state.saved.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  function savedCard() {
    let body;
    if (!ctx.db) body = h('p', { class: 'muted' }, t('cut.noDb'));
    else if (state.saved === null) body = h('p', { class: 'loading' }, t('app.loading'));
    else if (state.saved.length === 0) body = h('p', { class: 'muted' }, t('cut.noSaved'));
    else {
      body = h(
        'ul',
        { class: 'link-list saved-list' },
        state.saved.map((record) =>
          h(
            'li',
            {},
            h('strong', {}, record.name),
            ' ',
            h('span', { class: 'muted' }, t('cut.savedMeta', { sheets: fmt(record.result?.stats?.sheetCount ?? 0, 0), date: String(record.updatedAt).slice(0, 10) })),
            ' ',
            h('button', { type: 'button', onclick: () => openSaved(record) }, t('cut.open')),
            ' ',
            h(
              'button',
              {
                type: 'button',
                onclick: async () => {
                  if (!globalThis.confirm(t('cut.deleteConfirm', { name: record.name }))) return;
                  try {
                    await ctx.db.remove(STORE, record.id);
                    await loadSaved();
                    refreshSaved();
                    say('success', t('cut.deleted'));
                  } catch (error) {
                    say('error', t('cut.saveFailed', { message: error.message }));
                  }
                },
              },
              t('cut.delete'),
            ),
          ),
        ),
      );
    }
    return h(
      'section',
      { class: 'card stack no-print', id: 'cut-saved' },
      h('h2', {}, t('cut.savedList')),
      body,
      state.damaged > 0 ? h('p', { class: 'warning' }, t('cut.damaged', { count: fmt(state.damaged, 0) })) : null,
    );
  }

  function openSaved(record) {
    state.draft = inputToDraft(record.input, record.name);
    let problems = ['missing'];
    if (record.result && Array.isArray(record.result.sheets)) {
      try {
        problems = validateLayout(record.input, record.result);
      } catch {
        problems = ['unreadable'];
      }
    }
    if (problems.length === 0) {
      state.input = record.input;
      state.result = record.result;
      state.stale = false;
      state.calcKey = draftKey(state.draft);
      state.messages = [{ kind: 'success', text: t('cut.opened', { name: record.name }) }];
    } else {
      state.input = null;
      state.result = null;
      state.messages = [{ kind: 'error', text: t('cut.openCheckFailed', { name: record.name }) }];
    }
    build();
  }

  /* refreshers: replace one section without rebuilding (and losing the scroll position of) the whole page */
  function refreshParts(focusId) {
    const next = partsCard();
    slots.parts.replaceWith(next);
    slots.parts = next;
    if (focusId) outlet.querySelector(`#${focusId}`)?.focus();
  }
  function refreshResult() {
    const next = resultCard();
    slots.result.replaceWith(next);
    slots.result = next;
  }
  function refreshSaved() {
    const next = savedCard();
    slots.saved.replaceWith(next);
    slots.saved = next;
  }

  /* calculate */
  async function calculate(button) {
    if (state.busy) return;
    const built = draftToInput(state.draft);
    if (!built.ok) {
      state.messages = built.errors.map((error) => ({ kind: 'error', text: describeProblem(error) }));
      showMessages();
      return;
    }
    state.busy = true;
    button.disabled = true;
    button.textContent = t('cut.calculating');
    try {
      const result = await runPacking(built.input);
      const problems = validateLayout(built.input, result);
      if (problems.length > 0) {
        state.result = null;
        state.input = null;
        state.messages = [{ kind: 'error', text: t('cut.err.internal', { count: fmt(problems.length, 0) }) }];
      } else {
        state.input = built.input;
        state.result = result;
        state.stale = false;
        state.calcKey = draftKey(state.draft);
        state.messages = [];
      }
    } catch (error) {
      state.result = null;
      state.input = null;
      state.messages = engineProblems(error);
    } finally {
      state.busy = false;
    }
    if (!alive()) return;
    button.disabled = false;
    button.textContent = t('cut.calculate');
    showMessages();
    refreshResult();
    outlet.querySelector('#cut-result')?.scrollIntoView?.({ block: 'start' });
  }

  /* build the page */
  function build() {
    const calcButton = h('button', { type: 'button', class: 'primary', id: 'cut-calculate' }, t('cut.calculate'));
    calcButton.addEventListener('click', () => calculate(calcButton));
    slots.parts = partsCard();
    slots.result = resultCard();
    slots.saved = savedCard();
    showMessages();
    outlet.replaceChildren(
      h('header', { class: 'page-header no-print' }, h('h1', {}, t('cut.title')), h('p', { class: 'muted' }, t('cut.intro')), h('p', { class: 'muted' }, t('cut.draftNote'))),
      settingsCard(),
      slots.parts,
      h('div', { class: 'button-row no-print' }, calcButton),
      slots.messages,
      slots.result,
      slots.saved,
    );
  }

  build();
  loadSaved()
    .then(() => {
      if (alive()) refreshSaved();
    })
    .catch(() => {
      state.saved = [];
      if (alive()) refreshSaved();
    });
}
