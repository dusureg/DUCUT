import { h } from '../../utils/dom.js';

export function messageBox() {
  return h('p', { class: 'form-message', role: 'status', 'aria-live': 'polite' });
}

export function setMessage(element, kind, text) {
  element.className = kind ? `form-message ${kind}` : 'form-message';
  element.textContent = text;
}

/** Labelled text input. Returns the input (for reading values) and the wrapping label element. */
export function textField(labelText, { id, value = '', type = 'text', ltr = false, autocomplete = 'off', placeholder } = {}) {
  const input = h('input', {
    id,
    type,
    value,
    autocomplete,
    placeholder,
    spellcheck: 'false',
    dir: ltr ? 'ltr' : undefined,
  });
  const element = h('label', { class: 'field', for: id }, h('span', {}, labelText), input);
  return { input, element };
}

export function sectionCard(title, intro, ...children) {
  return h(
    'section',
    { class: 'card stack' },
    h('h2', {}, title),
    intro ? h('p', { class: 'muted' }, intro) : null,
    ...children,
  );
}
