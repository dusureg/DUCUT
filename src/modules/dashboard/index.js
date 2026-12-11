import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import { MODULES } from '../../config/modules.js';
import { navModel } from '../../app/nav.js';
import { icon, MODULE_ICONS } from '../../ui/icons.js';
import { chip, readout } from '../../ui/components.js';

const STATUS_CHIP = Object.freeze({ foundation: 'available', available: 'available', partial: 'partial', planned: 'planned' });

function tile(module, format) {
  return h(
    'a',
    { class: module.status === 'planned' ? 'tile planned' : 'tile', href: `#${module.path}` },
    icon(MODULE_ICONS[module.id], { size: 24 }),
    h('span', { class: 'tile-name' }, t(`module.${module.id}`)),
    h('span', { class: 'chip-row' }, chip(t('common.phase', { phase: format(module.phase) })), chip(t(`status.${module.status}`), STATUS_CHIP[module.status])),
  );
}

/** Dashboard: real status of the application, not decorative figures. */
export function render(outlet, ctx) {
  const format = (value) => formatNumber(value, { numerals: ctx.preferences.numerals });
  const available = MODULES.filter((module) => module.status !== 'planned').length;

  const databaseLine = ctx.db
    ? h('p', {}, t('dashboard.databaseOk', { version: format(ctx.db.version), stores: format(ctx.db.storeNames.length) }))
    : h('p', { class: 'error' }, t('dashboard.databaseError', { message: ctx.dbError?.message ?? 'unknown' }));

  // The dashboard itself is not listed: the board is the way into every other page.
  const groups = navModel(MODULES.filter((module) => module.id !== 'dashboard'));

  outlet.append(
    h('header', { class: 'page-header' }, h('h1', {}, t('dashboard.title')), h('p', { class: 'muted' }, t('dashboard.intro'))),
    h(
      'section',
      { class: 'readout-grid' },
      readout({ label: t('dashboard.modulesTotal'), value: format(MODULES.length) }),
      readout({ label: t('dashboard.modulesAvailable'), value: format(available) }),
    ),
    h('section', { class: 'card' }, h('h2', {}, t('dashboard.database')), databaseLine),
    h(
      'section',
      { class: 'board', 'aria-labelledby': 'board-title' },
      h('h2', { id: 'board-title' }, t('dashboard.moduleStatus')),
      groups.map(({ group, items }) => h('div', { class: 'board-group' }, h('h3', {}, t(`nav.group.${group}`)), h('div', { class: 'tiles' }, items.map((module) => tile(module, format))))),
    ),
  );
}
