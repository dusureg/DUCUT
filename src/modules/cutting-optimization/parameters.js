import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { icon } from '../../ui/icons.js';
import { ALGORITHMS, START_CORNERS } from '../../engines/packing.js';
import { state } from './state.js';
import { measureField, numberField } from './controls.js';
import { methodIcon } from './method-icons.js';

/** The three ways of cutting that come first on the page, in the order SketchCut shows them. */
export const METHODS = Object.freeze(['by-length', 'by-width', 'optimal']);

/**
 * The first card of the first tab: how the sheet is cut. Three large buttons, each drawn as the pattern of cuts it makes,
 * with one honest sentence about what it does. The other methods the engine has (free layouts and the single guillotine
 * rules) stay in a select below, kept in step with the buttons, so an older saved layout that used one still opens as it was.
 */
function methodCard() {
  const radios = new Map();
  const note = h('p', { class: 'muted', id: 'cut-method-note', role: 'status' });
  // On a phone the three buttons sit in one row with only their names, and the sentence of the chosen one is read here.
  const chosenHelp = h('p', { class: 'method-chosen-help', id: 'cut-method-chosen' });
  const select = h(
    'select',
    { id: 'cut-algorithm' },
    ALGORITHMS.map((algorithm) => h('option', { value: algorithm }, t(`cut.algorithm.${algorithm}`))),
  );
  const other = h(
    'details',
    { class: 'paste-box', id: 'cut-other-methods' },
    h('summary', {}, t('cut.otherMethods')),
    h('div', { class: 'stack' }, h('p', { class: 'muted' }, t('cut.otherMethodsNote')), h('label', { class: 'field', for: 'cut-algorithm' }, h('span', {}, t('cut.algorithm')), select)),
  );

  const choose = (algorithm) => {
    state.draft.algorithm = algorithm;
    select.value = algorithm;
    for (const [method, input] of radios) input.checked = method === algorithm;
    const onButtons = METHODS.includes(algorithm);
    chosenHelp.textContent = onButtons ? t(`cut.methodHelp.${algorithm}`) : '';
    note.hidden = onButtons || !ALGORITHMS.includes(algorithm);
    note.textContent = note.hidden ? '' : t('cut.otherMethodActive', { method: t(`cut.algorithm.${algorithm}`) });
    if (!onButtons) other.open = true;
  };

  const tiles = METHODS.map((method) => {
    const input = h('input', { type: 'radio', name: 'cut-method', id: `cut-method-${method}`, value: method, class: 'method-input', 'aria-describedby': `cut-method-help-${method}` });
    input.addEventListener('change', () => {
      if (input.checked) choose(method);
    });
    radios.set(method, input);
    return h(
      'label',
      { class: 'method', for: input.id },
      input,
      h(
        'span',
        { class: 'method-card' },
        h('span', { class: 'method-plate' }, methodIcon(method)),
        h('span', { class: 'method-text' }, h('span', { class: 'method-name' }, t(`cut.method.${method}`)), h('span', { class: 'method-help', id: `cut-method-help-${method}` }, t(`cut.methodHelp.${method}`))),
        h('span', { class: 'method-check' }, icon('success', { size: 18 })),
      ),
    );
  });

  select.addEventListener('change', () => choose(select.value));
  choose(state.draft.algorithm);

  return h(
    'section',
    { class: 'card stack no-print', id: 'cut-method-card', 'aria-labelledby': 'cut-method-title' },
    h('h2', { id: 'cut-method-title' }, t('cut.methodTitle')),
    h('div', { class: 'method-group', role: 'radiogroup', 'aria-labelledby': 'cut-method-title' }, tiles),
    chosenHelp,
    note,
    other,
  );
}

/**
 * One size of the draft with its unit list. `holder[key]` is what was typed and `holder[key + 'Unit']` the unit chosen for it;
 * the millimetre value under the box is worked out by the same code that the calculation uses (see src/engines/dimension.js).
 */
function sizeField(page, label, id, holder, key, { help = null } = {}) {
  return measureField(label, {
    id,
    text: holder[key],
    unit: holder[`${key}Unit`],
    help,
    format: (mm) => page.fmt(mm, 3),
    onChange: ({ text, unit }) => {
      holder[key] = text;
      holder[`${key}Unit`] = unit;
    },
  });
}

/** Sheet size, blade width, offset from the edge, the number of sheets, and whether parts may be turned. */
function sheetCard(page) {
  const { draft } = state;
  const rotation = h('input', { type: 'checkbox', id: 'cut-rotation', checked: draft.allowRotation });
  rotation.addEventListener('change', () => {
    draft.allowRotation = rotation.checked;
  });
  return h(
    'section',
    { class: 'card stack no-print', id: 'cut-sheet-card' },
    h('h2', {}, t('cut.settings')),
    h('p', { class: 'muted', id: 'cut-units-help' }, t('cut.unitsHelp')),
    h(
      'div',
      { class: 'form-grid' },
      sizeField(page, t('cut.sheetLength'), 'cut-sheet-length', draft.sheet, 'length'),
      sizeField(page, t('cut.sheetWidth'), 'cut-sheet-width', draft.sheet, 'width'),
      sizeField(page, t('cut.kerf'), 'cut-kerf', draft, 'kerf'),
      sizeField(page, t('cut.margin'), 'cut-margin', draft, 'margin', { help: t('cut.marginHelp') }),
      numberField(t('cut.maxSheets'), draft.maxSheets, (value) => (draft.maxSheets = value), 'cut-max-sheets', { help: t('cut.maxSheetsHelp'), inputmode: 'numeric' }),
    ),
    h('label', { class: 'checkbox', for: 'cut-rotation' }, rotation, h('span', {}, t('cut.allowRotation'))),
  );
}

/**
 * The corner the first part goes in, and the smallest leftover worth keeping. The four corners are drawn in a box that
 * is always left to right: the corners are places on a sheet that lies in front of the saw, not a reading direction.
 */
function cornerCard(page) {
  const { draft } = state;
  const corners = START_CORNERS.map((corner) => {
    const input = h('input', { type: 'radio', name: 'cut-corner', id: `cut-corner-${corner}`, value: corner, checked: draft.startCorner === corner });
    input.addEventListener('change', () => {
      if (input.checked) draft.startCorner = corner;
    });
    return h('label', { class: `corner corner-${corner}`, for: input.id }, input, h('span', {}, t(`cut.corner.${corner}`)));
  });
  return h(
    'section',
    { class: 'card stack no-print', id: 'cut-corner-card' },
    h('h2', { id: 'cut-corner-title' }, t('cut.cornerTitle')),
    h('p', { class: 'muted' }, t('cut.cornerHelp')),
    h('div', { class: 'corner-picker', role: 'radiogroup', 'aria-labelledby': 'cut-corner-title', dir: 'ltr' }, corners),
    h(
      'div',
      { class: 'form-grid' },
      sizeField(page, t('cut.minRemnant'), 'cut-min-remnant', draft, 'minRemnant', { help: t('cut.minRemnantHelp') }),
    ),
  );
}

/** First tab: Parameters. The three cutting methods come first, as the person asked. */
export function renderParameters(el, page) {
  const calculate = h('button', { type: 'button', class: 'primary', id: 'cut-calculate' }, t('cut.calculate'));
  calculate.addEventListener('click', () => page.calculate(calculate));
  el.append(
    methodCard(),
    sheetCard(page),
    cornerCard(page),
    h('div', { class: 'button-row no-print' }, calculate),
    page.messagesBox(),
  );
}
