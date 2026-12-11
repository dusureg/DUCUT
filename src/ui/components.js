import { h } from '../utils/dom.js';

/**
 * A small status marker. The kind changes colour, and the "planned" kind also has a dashed outline, so the difference
 * does not depend on colour alone.
 * @param {string} text
 * @param {'neutral' | 'available' | 'partial' | 'planned'} kind
 */
export function chip(text, kind = 'neutral') {
  return h('span', { class: `chip chip-${kind}` }, text);
}

/**
 * A readout plate: a recessed display with a label, a lit figure and its unit. The same look is used for every figure the
 * person is meant to read at a glance, such as a count on the dashboard or a result of a calculation.
 * `value` is text already formatted for the reader (digits, decimals); the plate adds nothing to it.
 * @param {{ label: string, value: string, unit?: string | null, small?: boolean }} spec
 */
export function readout({ label, value, unit = null, small = false }) {
  return h(
    'div',
    { class: small ? 'readout readout-small' : 'readout' },
    h('span', { class: 'readout-label' }, label),
    h('span', { class: 'readout-line' }, h('span', { class: 'readout-value' }, value), unit ? h('span', { class: 'readout-unit' }, unit) : null),
  );
}
