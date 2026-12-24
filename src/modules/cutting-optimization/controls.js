import { h } from '../../utils/dom.js';

/** A labelled number box. Numbers are typed left to right in every language, so the box is always `ltr`. */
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
