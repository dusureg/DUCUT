import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { getModule } from '../../config/modules.js';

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
      h('p', { class: 'muted' }, t('common.phase', { phase: module.phase }), ' · ', t('status.planned')),
    ),
    h('section', { class: 'card empty-state' }, h('p', {}, t('planned.body', { phase: module.phase }))),
  );
}
