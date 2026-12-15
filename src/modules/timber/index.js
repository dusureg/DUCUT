import { t } from '../../i18n/index.js';
import { ENTITIES } from '../../data/entities.js';
import { renderEntityPage } from '../../ui/entity-page.js';
import { renderTabs } from '../../ui/tabs.js';
import { mountToolSwitch } from '../../ui/calc-kit.js';
import { renderSavedCalculations } from '../../ui/calc-saved.js';
import { renderConverter } from '../../ui/calc-units.js';
import { VOLUME_TOOLS, MATERIAL_TOOLS } from '../../services/calc-session.js';

const TOOLS = [...VOLUME_TOOLS, ...MATERIAL_TOOLS];
/** The tab that holds the calculator of a tool (opening a saved calculation goes there). */
const tabFor = (tool) => (VOLUME_TOOLS.includes(tool) ? 'volume' : 'materials');

/** Timber: volume and weight of a piece, how much to buy and what it costs, a unit converter, the saved calculations and the species. */
export function render(outlet, ctx) {
  renderTabs(outlet, ctx, {
    id: 'timber',
    title: t('module.timber'),
    note: t('timber.note'),
    tabs: [
      { id: 'volume', title: t('calc.tab.volume'), render: (el) => mountToolSwitch(el, ctx, { group: 'volume', tools: VOLUME_TOOLS, legend: t('calc.kind.volume') }) },
      { id: 'materials', title: t('calc.tab.materials'), render: (el) => mountToolSwitch(el, ctx, { group: 'materials', tools: MATERIAL_TOOLS, legend: t('calc.kind.materials') }) },
      { id: 'units', title: t('calc.tab.units'), render: (el) => renderConverter(el, ctx) },
      { id: 'saved', title: t('calc.tab.saved'), render: (el, _ctx, controller) => renderSavedCalculations(el, ctx, controller, { tools: TOOLS, tabFor, scope: 'timber' }) },
      { id: 'species', title: t('entity.timberSpecies'), render: (el) => renderEntityPage(el, ctx, ENTITIES.timberSpecies, { level: 2 }) },
    ],
  });
}
