import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { DIMENSION_UNITS, normalizeEntry, parseDimension } from '../../engines/dimension.js';

/** A labelled number box, for a count and the like. Numbers are typed left to right in every language, so the box is always `ltr`. */
export function numberField(labelText, value, onInput, id, { help = null, inputmode = 'decimal' } = {}) {
  const input = h('input', { id, type: 'text', inputmode, value, autocomplete: 'off', dir: 'ltr' });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'field', for: id }, h('span', {}, labelText), input, help ? h('small', { class: 'muted' }, help) : null);
}

/** One box in a table row. The label is for screen readers; the column heading is what a sighted person reads. */
export function cellInput({ value, onInput, label, id, inputmode = 'decimal', ltr = true }) {
  const input = h('input', { id, type: 'text', inputmode, value, autocomplete: 'off', 'aria-label': label });
  if (ltr) input.setAttribute('dir', 'ltr');
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

/** What a size comes to in millimetres, when it was typed in another unit: `= 19.05 mm`. Empty when there is nothing to add. */
export function millimetreHint(text, unit, format) {
  const parsed = parseDimension(text, unit);
  if (!parsed.ok || parsed.unit === 'mm') return '';
  return `= ${format(parsed.mm)} ${t('calc.sym.mm')}`;
}

/**
 * The number box and the unit list of one size. `onChange({ text, unit })` is called after every edit; what was typed and the
 * unit are kept apart, and nothing is converted here (the engine converts, see src/engines/dimension.js).
 * Changing the unit keeps the number typed: the list says what the number means. A unit typed after the number
 * ("90cm", "3/4\"", "5'3\"") moves into the list when the person leaves the box.
 */
function sizeBox({ id, label, text, unit, onChange, className, inputmode = 'decimal', ariaLabel = null }) {
  const input = h('input', { id, type: 'text', inputmode, value: text, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr' });
  if (ariaLabel) input.setAttribute('aria-label', ariaLabel);
  const select = h('select', { id: `${id}-unit`, 'aria-label': t('calc.unitOf', { field: label }) }, DIMENSION_UNITS.map((option) => h('option', { value: option }, t(`calc.sym.${option}`))));
  select.value = DIMENSION_UNITS.includes(unit) ? unit : DIMENSION_UNITS[0];
  const emit = () => onChange({ text: input.value, unit: select.value });
  input.addEventListener('input', emit);
  select.addEventListener('change', emit);
  input.addEventListener('change', () => {
    const entry = normalizeEntry(input.value, select.value);
    if (entry.text === input.value && entry.unit === select.value) return;
    input.value = entry.text;
    select.value = entry.unit;
    emit();
  });
  return { box: h('div', { class: className }, input, select), input, select };
}

/**
 * A labelled size: the label, the number box with its unit list and, under them, what it comes to in millimetres when the unit
 * is not millimetres. `format(mm)` writes that number the way the page writes numbers.
 */
export function measureField(labelText, { text, unit, onChange, id, help = null, format }) {
  const hint = h('small', { class: 'muted measure-hint', id: `${id}-hint`, 'aria-live': 'polite' });
  const refresh = (entry) => {
    hint.textContent = millimetreHint(entry.text, entry.unit, format);
  };
  const { box, input } = sizeBox({
    id,
    label: labelText,
    text,
    unit,
    className: 'measure',
    onChange: (entry) => {
      onChange(entry);
      refresh(entry);
    },
  });
  input.setAttribute('aria-describedby', `${id}-hint`);
  refresh({ text, unit });
  return h('div', { class: 'field' }, h('label', { for: id }, h('span', {}, labelText)), box, help ? h('small', { class: 'muted' }, help) : null, hint);
}

/** A size in a table row: no visible label (the column heading is the label), the same number box and unit list. */
export function measureCell({ id, label, text, unit, onChange, format }) {
  const { box, input, select } = sizeBox({
    id,
    label,
    text,
    unit,
    ariaLabel: label,
    className: 'measure cell',
    onChange: (entry) => {
      onChange(entry);
      refresh(entry);
    },
  });
  const refresh = (entry) => {
    const hint = millimetreHint(entry.text, entry.unit, format);
    for (const control of [input, select]) {
      if (hint === '') control.removeAttribute('title');
      else control.setAttribute('title', hint);
    }
  };
  refresh({ text, unit });
  return box;
}
