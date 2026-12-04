import { t } from '../../i18n/index.js';
import { ENTITIES } from '../../data/entities.js';
import { renderEntityPage } from '../../ui/entity-page.js';
import { renderTabs } from '../../ui/tabs.js';

export function render(outlet, ctx) {
  renderTabs(outlet, ctx, {
    id: 'costing',
    title: t('module.costing'),
    note: t('partial.costing'),
    tabs: [
      { id: 'materials', title: t('entity.materials'), render: (el) => renderEntityPage(el, ctx, ENTITIES.materials, { level: 2 }) },
      { id: 'suppliers', title: t('entity.suppliers'), render: (el) => renderEntityPage(el, ctx, ENTITIES.suppliers, { level: 2 }) },
    ],
  });
}
