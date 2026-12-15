import { h } from '../utils/dom.js';
import { t, formatFigure } from '../i18n/index.js';
import { INPUT_UNITS } from '../services/calc-forms.js';
import { visibleSections } from '../services/calc-layouts.js';

/**
 * The input side of a calculator page, drawn from its layout (src/services/calc-layouts.js).
 *
 * What is typed goes straight into `state.values` as text, exactly as typed; nothing is converted until the calculator
 * runs. A typed value or a chosen unit calls `onChange()`: the results are worked out again and the form is left alone,
 * so the caret stays where it is. A choice that changes which fields apply, a unit of the stations table, or a row added
 * or removed calls `onStructure(focusId)`: the page draws the form again from the state and puts the focus back.
 */

const MAX_TEXT = 30; // the longest typed number a saved calculation can hold
export const MAX_STATIONS = 200;
const HELP_CHOICES = new Set(['segmentMethod', 'middleKind', 'shape']); // choices that explain the option picked (calc.help.<key>.<option>)
const NOTED_SECTIONS = new Set(['log']); // sections that open with a short note (calc.secNote.<id>)
const blankRow = () => ({ position: '', size1: '', size2: '' });

/** A number as plain text to put back into an input: no exponent, no grouping, at most 10 significant digits. */
export const plainNumber = (value) => new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 10 }).format(value);

const label = (key) => t(`calc.f.${key}`);
const symbol = (unit) => t(`calc.sym.${unit}`);

/** The columns of the stations table: [name in the saved row, name of the field it is], in the order shown. */
export function stationColumns(values) {
  return values.shape === 'rectangular' ? [['position', 'position'], ['size1', 'width'], ['size2', 'height']] : [['position', 'position'], ['size1', 'diameter']];
}

/**
 * Builds the form.
 * `loadSpecies()` (optional) gives a promise of the species list for the density box; `volumeFromCalculator()` (optional)
 * gives `{ display, unit }`, the volume of the timber calculator, or null when there is none.
 * @returns {{ element: HTMLElement, controls: Map<string, { wrapper: HTMLElement, error: HTMLElement, inputs: HTMLElement[] }> }}
 */
export function buildForm({ ctx, tool, state, prefix, onChange, onStructure, loadSpecies, volumeFromCalculator }) {
  const values = state.values;
  const controls = new Map();
  const idOf = (key) => `${prefix}-${key}`;
  const figure = (value) => formatFigure(value, { numerals: ctx.preferences.numerals });
  const optionalMark = () => h('span', { class: 'optional' }, ` (${t('calc.optional')})`);

  /** A field: its label, the input and a place for a mistake. Mistakes are reported by the name given here. */
  function wrap(name, labelNode, inputNode, hint = null) {
    const error = h('p', { class: 'field-error', id: `${idOf(name)}-error`, hidden: true });
    const wrapper = h('div', { class: 'field', 'data-field': name }, labelNode, inputNode, hint ? h('p', { class: 'muted flush field-hint' }, hint) : null, error);
    controls.set(name, { wrapper, error, inputs: [] });
    return wrapper;
  }
  const register = (name, ...inputs) => controls.get(name).inputs.push(...inputs);

  function textInput(key, { inputmode = 'decimal', placeholder = null, className = null, maxlength = MAX_TEXT, errorOf = key } = {}) {
    const input = h('input', {
      id: idOf(key),
      class: className,
      type: 'text',
      inputmode,
      autocomplete: 'off',
      autocapitalize: className === 'currency' ? 'characters' : 'off',
      spellcheck: 'false',
      maxlength,
      placeholder,
      value: values[key] ?? '',
      'data-name': key,
      'aria-describedby': `${idOf(errorOf)}-error`,
    });
    input.addEventListener('input', () => {
      values[key] = input.value;
      onChange();
    });
    return input;
  }

  function unitSelect(forKey, unitKey, list, text, { structural = false, id = `${idOf(forKey)}-unit` } = {}) {
    const select = h('select', { id, 'data-name': unitKey, 'aria-label': t('calc.unitOf', { field: label(forKey) }) }, list.map((unit) => h('option', { value: unit }, text(unit))));
    select.value = values[unitKey] ?? list[0];
    select.addEventListener('change', () => {
      values[unitKey] = select.value;
      if (structural) onStructure(select.id);
      else onChange();
    });
    return select;
  }

  /** Puts a value into the state and into the control that shows it (the controls are found by `data-name`). */
  function setValue(key, text) {
    values[key] = text;
    const control = form.querySelector(`[data-name="${CSS.escape(key)}"]`);
    if (control) control.value = text;
  }

  // --- the kinds of field ---------------------------------------------------------------------------------------------------

  function measure(field) {
    const { key, category } = field;
    const input = textInput(key);
    const select = unitSelect(key, `${key}Unit`, INPUT_UNITS[category], symbol);
    const wrapper = wrap(key, h('label', { for: idOf(key) }, label(key), field.optional ? optionalMark() : null), h('div', { class: 'measure' }, input, select));
    register(key, input, select);
    if (field.species) wrapper.append(speciesPicker(field));
    if (field.fromCalculator) wrapper.append(volumeButton(field));
    return wrapper;
  }

  function count(field) {
    const input = textInput(field.key, { inputmode: 'numeric' });
    const wrapper = wrap(field.key, h('label', { for: idOf(field.key) }, label(field.key)), input);
    register(field.key, input);
    return wrapper;
  }

  function plain(field) {
    const input = textInput(field.key);
    const wrapper = wrap(field.key, h('label', { for: idOf(field.key) }, label(field.key)), field.suffix ? h('div', { class: 'measure' }, input, h('span', { class: 'suffix' }, t(`calc.suffix.${field.suffix}`))) : input);
    register(field.key, input);
    return wrapper;
  }

  function currency(field) {
    const input = textInput(field.key, { inputmode: 'text', placeholder: 'EGP', className: 'currency', maxlength: 3 });
    const wrapper = wrap(field.key, h('label', { for: idOf(field.key) }, label(field.key)), input, t('calc.currencyHint'));
    register(field.key, input);
    return wrapper;
  }

  function price(field) {
    const input = textInput(field.key);
    const select = unitSelect(field.key, field.unitKey, field.units, (unit) => t(`calc.per.${unit}`));
    const currencyInput = textInput(field.currencyKey, { inputmode: 'text', placeholder: 'EGP', className: 'currency', maxlength: 3, errorOf: field.key });
    currencyInput.setAttribute('aria-label', label(field.currencyKey));
    const wrapper = wrap(field.key, h('label', { for: idOf(field.key) }, label(field.key), field.optional ? optionalMark() : null), h('div', { class: 'measure price' }, input, select, currencyInput), t('calc.priceHint'));
    register(field.key, input, select, currencyInput);
    // The unit and the currency have no place of their own: a mistake in them is written under the price.
    const shared = controls.get(field.key);
    controls.set(field.unitKey, shared);
    controls.set(field.currencyKey, shared);
    return wrapper;
  }

  function unitField(field) {
    const select = unitSelect(field.key, field.key, INPUT_UNITS[field.category], symbol, { structural: true, id: idOf(field.key) });
    const wrapper = wrap(field.key, h('label', { for: idOf(field.key) }, label(field.key)), select);
    register(field.key, select);
    return wrapper;
  }

  function choice(field) {
    const { key, options } = field;
    const group = h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': `${idOf(key)}-legend` });
    for (const option of options) {
      const input = h('input', { type: 'radio', name: idOf(key), id: `${idOf(key)}-${option}`, value: option, checked: values[key] === option, 'data-name': key });
      input.addEventListener('change', () => {
        if (!input.checked) return;
        values[key] = option;
        onStructure(input.id);
      });
      group.append(h('label', { class: 'segment' }, input, h('span', {}, t(`calc.opt.${key}.${option}`))));
    }
    const help = HELP_CHOICES.has(key) && options.includes(values[key]) ? t(`calc.help.${key}.${values[key]}`) : null;
    const error = h('p', { class: 'field-error', id: `${idOf(key)}-error`, hidden: true });
    const wrapper = h('fieldset', { class: 'field choice', 'data-field': key }, h('legend', { id: `${idOf(key)}-legend` }, label(key)), group, help ? h('p', { class: 'muted flush field-hint' }, help) : null, error);
    controls.set(key, { wrapper, error, inputs: [...group.querySelectorAll('input')] });
    return wrapper;
  }

  // The species list fills the density. The choice is forgotten as soon as the density is typed over, so the box never
  // claims a species that the number no longer belongs to.
  function speciesPicker(field) {
    const select = h('select', { id: `${prefix}-species`, disabled: true }, h('option', { value: '' }, t('calc.species.loading')));
    const note = h('p', { class: 'muted flush field-hint', 'aria-live': 'polite' });
    const holder = h('div', { class: 'species-picker no-print' }, h('label', { for: `${prefix}-species`, class: 'muted' }, t('calc.species.label')), select, note);
    if (typeof loadSpecies !== 'function') {
      holder.hidden = true;
      return holder;
    }
    controls.get(field.key).inputs[0].addEventListener('input', () => {
      select.value = '';
      note.textContent = '';
    });
    loadSpecies().then(
      (list) => {
        select.replaceChildren(h('option', { value: '' }, list.length > 0 ? t('ep.choose') : t('calc.species.none')));
        for (const species of list) select.append(h('option', { value: species.id }, t('calc.species.option', { name: species.name, density: figure(species.density) })));
        select.disabled = list.length === 0;
        select.addEventListener('change', () => {
          const picked = list.find((species) => species.id === select.value);
          if (!picked) return;
          setValue(field.key, String(picked.density));
          setValue(`${field.key}Unit`, 'kgm3');
          const hasPrice = picked.pricePerM3 !== null && picked.pricePerM3 !== undefined && picked.pricePerM3 !== '';
          if (tool === 'material-timber' && hasPrice) {
            setValue('price', String(picked.pricePerM3));
            setValue('priceUnit', 'm3');
            if (picked.currency) setValue('currency', String(picked.currency));
          }
          note.textContent = t('calc.species.filled', { name: picked.name, density: figure(picked.density) });
          onChange();
        });
      },
      () => select.replaceChildren(h('option', { value: '' }, t('calc.species.none'))),
    );
    return holder;
  }

  // The volume of the timber calculator, offered on the materials page. It is worked out when the page is drawn.
  function volumeButton(field) {
    const offer = typeof volumeFromCalculator === 'function' ? volumeFromCalculator() : null;
    const button = h('button', { type: 'button', class: 'use-volume no-print', disabled: offer === null }, offer === null ? t('calc.useVolumeNone') : t('calc.useVolume', { value: figure(offer.display), unit: symbol(offer.unit) }));
    if (offer !== null) {
      button.addEventListener('click', () => {
        setValue(field.key, plainNumber(offer.display));
        setValue(`${field.key}Unit`, offer.unit);
        onChange();
        form.querySelector(`#${CSS.escape(idOf(field.key))}`)?.focus();
      });
    }
    return button;
  }

  // --- the stations table -------------------------------------------------------------------------------------------------

  function stations() {
    const columns = stationColumns(values);
    const nameOf = Object.fromEntries(columns);
    const sizeUnit = symbol(values.sizeUnit);
    const headings = { position: `${label('position')} (${symbol(values.positionUnit)})`, diameter: `${label('diameter')} (${sizeUnit})`, width: `${label('width')} (${sizeUnit})`, height: `${label('height')} (${sizeUnit})` };
    const cellId = (rowIndex, column) => `${prefix}-rows-${rowIndex}-${column}`;

    const cell = (rowIndex, column) => {
      const name = `rows.${rowIndex}.${column}`;
      const input = h('input', {
        id: cellId(rowIndex, column),
        type: 'text',
        inputmode: 'decimal',
        autocomplete: 'off',
        spellcheck: 'false',
        maxlength: MAX_TEXT,
        value: state.rows[rowIndex][column] ?? '',
        'data-name': name,
        'aria-label': t('calc.stationCell', { row: figure(rowIndex + 1), column: headings[nameOf[column]] }),
        'aria-describedby': `${cellId(rowIndex, column)}-error`,
      });
      input.addEventListener('input', () => {
        state.rows[rowIndex][column] = input.value;
        onChange();
      });
      // Enter moves down the column, and from the last row starts a new one, so a long list is typed without the mouse.
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (rowIndex < state.rows.length - 1) {
          form.querySelector(`#${CSS.escape(cellId(rowIndex + 1, column))}`)?.focus();
        } else if (state.rows.length < MAX_STATIONS) {
          state.rows.push(blankRow());
          onStructure(cellId(rowIndex + 1, column));
        }
      });
      const error = h('p', { class: 'field-error', id: `${cellId(rowIndex, column)}-error`, hidden: true });
      const td = h('td', {}, input, error);
      controls.set(name, { wrapper: td, error, inputs: [input] });
      return td;
    };

    const body = state.rows.map((row, rowIndex) =>
      h(
        'tr',
        {},
        h('th', { scope: 'row', class: 'num' }, figure(rowIndex + 1)),
        columns.map(([column]) => cell(rowIndex, column)),
        h(
          'td',
          { class: 'actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'row-remove',
              'aria-label': t('calc.removeRow', { row: figure(rowIndex + 1) }),
              title: t('calc.removeRow', { row: figure(rowIndex + 1) }),
              onclick: () => {
                state.rows.splice(rowIndex, 1);
                if (state.rows.length === 0) state.rows.push(blankRow());
                onStructure();
              },
            },
            '×',
          ),
        ),
      ),
    );
    const error = h('p', { class: 'field-error', id: `${prefix}-stations-error`, hidden: true });
    const help = values.shape === 'rectangular' ? t('calc.stationsHelpRectangle') : t('calc.stationsHelpRound');
    const wrapper = h(
      'div',
      { class: 'field stations', 'data-field': 'stations' },
      h('p', { class: 'muted flush field-hint' }, help),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'stations-table' },
          h('caption', { class: 'sr-only' }, t('calc.stationsCaption')),
          h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), columns.map(([, name]) => h('th', {}, headings[name])), h('th', {}, h('span', { class: 'sr-only' }, t('calc.removeColumn'))))),
          h('tbody', {}, body),
        ),
      ),
      h(
        'div',
        { class: 'button-row' },
        h(
          'button',
          {
            type: 'button',
            id: `${prefix}-add-row`,
            disabled: state.rows.length >= MAX_STATIONS,
            onclick: () => {
              state.rows.push(blankRow());
              onStructure(cellId(state.rows.length - 1, 'position'));
            },
          },
          t('calc.addRow'),
        ),
        h('span', { class: 'muted' }, t('calc.rowCount', { count: figure(state.rows.length), max: figure(MAX_STATIONS) })),
      ),
      error,
    );
    controls.set('stations', { wrapper, error, inputs: [] });
    return wrapper;
  }

  // --- the form -----------------------------------------------------------------------------------------------------------

  const BUILDERS = { measure, count, plain, price, currency, choice, unit: unitField, stations };
  const form = h('div', { class: 'calc-form-body' });
  for (const section of visibleSections(tool, values)) {
    form.append(
      h(
        'section',
        { class: 'calc-section', 'data-section': section.id },
        h('h3', {}, t(`calc.sec.${section.id}`)),
        NOTED_SECTIONS.has(section.id) ? h('p', { class: 'muted flush' }, t(`calc.secNote.${section.id}`)) : null,
        h('div', { class: 'form-grid calc-grid' }, section.fields.map((field) => BUILDERS[field.type](field))),
      ),
    );
  }
  return { element: form, controls };
}
