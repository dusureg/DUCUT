import { t } from '../../i18n/index.js';
import { ENTITIES } from '../../data/entities.js';
import { renderEntityPage } from '../../ui/entity-page.js';
import { renderTabs } from '../../ui/tabs.js';

export function render(outlet, ctx) {
  renderTabs(outlet, ctx, {
    id: 'timber',
    title: t('module.timber'),
    note: t('partial.timber'),
    tabs: [
      { id: 'species', title: t('entity.timberSpecies'), render: (el) => renderEntityPage(el, ctx, ENTITIES.timberSpecies, { level: 2 }) },
    ],
  });
}
