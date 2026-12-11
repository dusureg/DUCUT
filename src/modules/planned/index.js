import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import { getModule } from '../../config/modules.js';
import { chip } from '../../ui/components.js';

/** Honest placeholder for modules that are declared but not implemented. Offers no controls. */
export function render(outlet, ctx) {
  const id = ctx.route?.moduleId;
  const module = getModule(id);
  if (!module) {
    throw new Error(`Unknown module: ${id}`);
  }
  outlet.append(
    h(
      'header',
      { class: 'page-header' },
      h('h1', {}, t(`module.${module.id}`)),
      h('p', { class: 'chip-row' }, chip(t('common.phase', { phase: formatNumber(module.phase, { numerals: ctx.preferences.numerals }) })), chip(t('status.planned'), 'planned')),
    ),
    h('section', { class: 'card empty-state' }, h('p', {}, t('planned.body', { phase: module.phase }))),
  );
}
