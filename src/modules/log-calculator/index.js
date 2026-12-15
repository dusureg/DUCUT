import { t } from '../../i18n/index.js';
import { renderTabs } from '../../ui/tabs.js';
import { mountCalculator } from '../../ui/calc-kit.js';
import { renderSavedCalculations } from '../../ui/calc-saved.js';

/** Log volume by four formulas side by side, with the saved calculations of the same page. */
export function render(outlet, ctx) {
  renderTabs(outlet, ctx, {
    id: 'log-calculator',
    title: t('module.log-calculator'),
    note: t('log.note'),
    tabs: [
      { id: 'calculator', title: t('calc.tab.log'), render: (el) => mountCalculator(el, ctx, { tool: 'log' }) },
      { id: 'saved', title: t('calc.tab.saved'), render: (el, _ctx, controller) => renderSavedCalculations(el, ctx, controller, { tools: ['log'], tabFor: () => 'calculator', scope: 'log' }) },
    ],
  });
}
