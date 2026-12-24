import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { icon } from '../../ui/icons.js';
import { emptyPart, isBlankPart, parsePartsText, partTotals } from '../../engines/job.js';
import { truncateTo } from '../../engines/cut-summary.js';
import { setMessage } from '../settings/form-helpers.js';
import { state } from './state.js';
import { cellInput } from './controls.js';

/**
 * Second tab: Parts. The columns follow SketchCut: length, ×, width, amount, whether the part may be turned, name.
 * Rows are added and removed one at a time, and the totals under the table follow what is typed, so the person
 * sees the number of parts and their area before drawing anything.
 */
export function renderParts(el, page) {
  const { fmt } = page;
  const tbody = h('tbody');
  const totals = h('p', { class: 'parts-totals', id: 'cut-totals', role: 'status', 'aria-live': 'polite' });

  const updateTotals = () => {
    const { count, area, skipped } = partTotals(state.draft);
    const line = t('cut.totals', { count: fmt(count, 0), area: fmt(truncateTo(area / 1e6), 3) });
    totals.textContent = skipped > 0 ? `${line} ${t('cut.totalsSkipped', { count: fmt(skipped, 0) })}` : line;
  };

  const rowFor = (part, index) => {
    const row = index + 1;
    const cell = (key, labelKey, id, options = {}) =>
      cellInput({
        value: part[key],
        onInput: (value) => {
          part[key] = value;
          updateTotals();
        },
        label: `${t(labelKey)} ${row}`,
        id: `cut-part-${row}-${id}`,
        ...options,
      });
    const rotate = h('input', { type: 'checkbox', id: `cut-part-${row}-rotate`, checked: part.rotate !== false, 'aria-label': `${t('cut.partRotate')} ${row}` });
    rotate.addEventListener('change', () => {
      part.rotate = rotate.checked;
    });
    const remove = h('button', { type: 'button', class: 'icon-button', id: `cut-part-${row}-remove`, 'aria-label': `${t('cut.removeRow')} ${row}` }, icon('close', { size: 16 }));
    remove.addEventListener('click', () => {
      state.draft.parts.splice(index, 1);
      if (state.draft.parts.length === 0) state.draft.parts.push(emptyPart());
      rebuildRows(`cut-part-${Math.min(row, state.draft.parts.length)}-length`);
    });
    return h(
      'tr',
      {},
      h('td', { class: 'muted' }, fmt(row, 0)),
      h('td', {}, cell('length', 'cut.partLength', 'length')),
      h('td', { class: 'times', 'aria-hidden': 'true' }, '×'),
      h('td', {}, cell('width', 'cut.partWidth', 'width')),
      h('td', {}, cell('quantity', 'cut.partQuantity', 'quantity', { inputmode: 'numeric' })),
      h('td', { class: 'center' }, rotate),
      h('td', {}, cell('label', 'cut.partLabel', 'label', { inputmode: 'text', ltr: false })),
      h('td', { class: 'center' }, remove),
    );
  };

  function rebuildRows(focusId) {
    tbody.replaceChildren(...state.draft.parts.map(rowFor));
    updateTotals();
    if (focusId) {
      const target = el.querySelector(`#${focusId}`);
      target?.focus();
      target?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  const addRow = h('button', { type: 'button', id: 'cut-add-row' }, t('cut.addRow'));
  addRow.addEventListener('click', () => {
    state.draft.parts.push(emptyPart());
    rebuildRows(`cut-part-${state.draft.parts.length}-length`);
  });
  const clearRows = h('button', { type: 'button', id: 'cut-clear-rows' }, t('cut.clearRows'));
  clearRows.addEventListener('click', () => {
    state.draft.parts = [emptyPart()];
    rebuildRows();
  });

  const pasteArea = h('textarea', { id: 'cut-paste', rows: 5, dir: 'auto', spellcheck: 'false', placeholder: 'Door,2000,800,2,no\nShelf,600,300,6' });
  pasteArea.value = state.pasteText;
  pasteArea.addEventListener('input', () => {
    state.pasteText = pasteArea.value;
  });
  const pasteMessage = h('p', { class: 'form-message', id: 'cut-paste-message', role: 'status', 'aria-live': 'polite' });
  const pasteApply = h('button', { type: 'button', id: 'cut-paste-apply' }, t('cut.pasteApply'));
  pasteApply.addEventListener('click', () => {
    const { parts, errors } = parsePartsText(state.pasteText);
    if (parts.length === 0 && errors.length === 0) {
      setMessage(pasteMessage, 'error', t('cut.pasteNothing'));
      return;
    }
    if (parts.length > 0) {
      const onlyBlank = state.draft.parts.every(isBlankPart);
      state.draft.parts = onlyBlank ? parts : [...state.draft.parts, ...parts];
      state.pasteText = '';
      pasteArea.value = '';
    }
    const problems = errors.map((error) => t('cut.pasteProblem', { line: fmt(error.line, 0), problem: t(`cut.pasteProblem.${error.code}`) }));
    rebuildRows();
    const text = [parts.length > 0 ? t('cut.pasteAdded', { count: fmt(parts.length, 0) }) : null, ...problems].filter(Boolean).join('\n');
    setMessage(pasteMessage, problems.length > 0 ? 'error' : 'success', text);
  });

  const calculate = h('button', { type: 'button', class: 'primary', id: 'cut-calculate' }, t('cut.calculate'));
  calculate.addEventListener('click', () => page.calculate(calculate));

  const head = (key) => h('th', { scope: 'col' }, t(key));
  el.append(
    h(
      'section',
      { class: 'card stack no-print', id: 'cut-parts-card' },
      h('h2', {}, t('cut.parts')),
      h('p', { class: 'muted', id: 'cut-parts-sheet' }, t('cut.partsSheet', { length: state.draft.sheet.length, width: state.draft.sheet.width })),
      h('div', { class: 'button-row' }, addRow, clearRows),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'parts-table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '#'), head('cut.partLength'), h('th', { scope: 'col', 'aria-hidden': 'true' }, ''), head('cut.partWidth'), head('cut.partQuantity'), head('cut.partRotate'), head('cut.partLabel'), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('cut.removeRow'))))),
          tbody,
        ),
      ),
      totals,
      h(
        'details',
        { class: 'paste-box' },
        h('summary', {}, t('cut.paste')),
        h('div', { class: 'stack' }, h('p', { class: 'muted' }, t('cut.pasteHelp')), h('label', { class: 'field', for: 'cut-paste' }, h('span', {}, t('cut.paste')), pasteArea), h('div', { class: 'button-row' }, pasteApply), pasteMessage),
      ),
    ),
    h('div', { class: 'button-row no-print' }, calculate),
    page.messagesBox(),
  );
  rebuildRows();
}
