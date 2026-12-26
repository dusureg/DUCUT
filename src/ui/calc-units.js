import { h } from '../utils/dom.js';
import { t, formatFigure } from '../i18n/index.js';
import { unitsOf } from '../engines/units.js';
import { CONVERTER_CATEGORIES, CONVERTER_DEFAULT_UNITS, unitTable } from '../services/unit-table.js';
import { INPUT_UNITS } from '../services/calc-forms.js';
import { errorMessage } from './calc-results.js';
import { dataTable } from './production.js';
import { chip } from './components.js';

/**
 * The unit converter tab: a value in one unit, shown in every unit of its kind. What was typed is kept while the app is
 * open, so moving to another tab and back finds it as it was.
 */

const CONVERTER_DIGITS = 8; // the factors are exact, so the table can show more digits than a measurement deserves
const state = { category: 'length', text: '', units: { ...CONVERTER_DEFAULT_UNITS }, seededLength: CONVERTER_DEFAULT_UNITS.length };

export function renderConverter(el, ctx) {
  // The list of lengths starts in the unit chosen in Settings, for as long as nothing has been typed or chosen in the converter.
  const wanted = INPUT_UNITS.length.includes(ctx.preferences.unit) ? ctx.preferences.unit : CONVERTER_DEFAULT_UNITS.length;
  if (state.text === '' && state.units.length === state.seededLength) state.units.length = wanted;
  state.seededLength = wanted;
  const figure = (value) => formatFigure(value, { numerals: ctx.preferences.numerals, significant: CONVERTER_DIGITS });
  const symbol = (unit) => t(`calc.sym.${unit}`);
  const tableHost = h('div', { class: 'conv-table', 'aria-live': 'polite' });
  const error = h('p', { class: 'field-error', id: 'conv-value-error', hidden: true });

  const input = h('input', { id: 'conv-value', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', maxlength: 30, value: state.text, 'aria-describedby': 'conv-value-error' });
  const select = h('select', { id: 'conv-unit', 'aria-label': t('calc.conv.unit') });
  const valueField = h('div', { class: 'field' }, h('label', { for: 'conv-value' }, t('calc.conv.value')), h('div', { class: 'measure' }, input, select), error);

  function fillUnits() {
    select.replaceChildren(...unitsOf(state.category).map((unit) => h('option', { value: unit }, `${t(`calc.unit.${unit}`)} (${symbol(unit)})`)));
    select.value = state.units[state.category];
  }

  function drawTable() {
    const outcome = unitTable({ category: state.category, unit: state.units[state.category], text: state.text });
    valueField.classList.toggle('invalid', !outcome.ok && outcome.code !== 'REQUIRED');
    if (!outcome.ok && outcome.code !== 'REQUIRED') input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    error.hidden = outcome.ok || outcome.code === 'REQUIRED';
    error.textContent = error.hidden ? '' : errorMessage(ctx, { code: outcome.code, params: outcome.params });
    if (!outcome.ok) {
      tableHost.replaceChildren(outcome.code === 'REQUIRED' ? h('p', { class: 'calc-prompt' }, t('calc.conv.enter')) : h('p', { class: 'calc-prompt calc-fix' }, t('calc.fix')));
      return;
    }
    const source = state.units[state.category];
    const rows = outcome.rows.map((row) => [
      h('span', { class: 'conv-name' }, t(`calc.unit.${row.unit}`), ' ', h('span', { class: 'muted' }, `(${symbol(row.unit)})`), row.unit === source ? chip(t('calc.conv.entered')) : null),
      h('span', { dir: 'ltr' }, figure(row.value)),
    ]);
    tableHost.replaceChildren(dataTable([t('calc.conv.unit'), t('calc.conv.result')], rows, { numeric: [1], caption: t('calc.conv.caption', { value: figure(outcome.value), unit: symbol(source) }) }));
  }

  input.addEventListener('input', () => {
    state.text = input.value;
    drawTable();
  });
  select.addEventListener('change', () => {
    state.units[state.category] = select.value;
    drawTable();
  });

  const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': 'conv-category-legend' });
  for (const category of CONVERTER_CATEGORIES) {
    const radio = h('input', { type: 'radio', name: 'conv-category', id: `conv-category-${category}`, value: category, checked: state.category === category });
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.category = category;
      fillUnits();
      drawTable();
    });
    group.append(h('label', { class: 'segment' }, radio, h('span', {}, t(`calc.cat.${category}`))));
  }

  el.append(
    h(
      'div',
      { class: 'calc conv' },
      h('h2', { class: 'sr-only' }, t('calc.tab.units')),
      h('p', { class: 'muted calc-intro' }, t('calc.conv.intro')),
      h('section', { class: 'card stack' }, h('fieldset', { class: 'field choice' }, h('legend', { id: 'conv-category-legend' }, t('calc.conv.category')), group), valueField, tableHost),
      h('p', { class: 'muted' }, t('calc.conv.note')),
    ),
  );
  fillUnits();
  drawTable();
}
