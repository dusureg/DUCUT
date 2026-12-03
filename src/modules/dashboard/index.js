import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import { MODULES } from '../../config/modules.js';

function stat(label, value) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label muted' }, label));
}

/** Dashboard: real status of the application, not decorative figures. */
export function render(outlet, ctx) {
  const format = (value) => formatNumber(value, { numerals: ctx.preferences.numerals });
  const available = MODULES.filter((module) => module.status !== 'planned').length;

  const databaseLine = ctx.db
    ? h('p', {}, t('dashboard.databaseOk', { version: format(ctx.db.version), stores: format(ctx.db.storeNames.length) }))
    : h('p', { class: 'error' }, t('dashboard.databaseError', { message: ctx.dbError?.message ?? 'unknown' }));

  const rows = MODULES.map((module) =>
    h(
      'tr',
      {},
      h('td', {}, t(`module.${module.id}`)),
      h('td', {}, format(module.phase)),
      h('td', {}, t(`status.${module.status}`)),
    ),
  );

  outlet.append(
    h('header', { class: 'page-header' }, h('h1', {}, t('dashboard.title')), h('p', { class: 'muted' }, t('dashboard.intro'))),
    h(
      'section',
      { class: 'stats' },
      stat(t('dashboard.modulesTotal'), format(MODULES.length)),
      stat(t('dashboard.modulesAvailable'), format(available)),
    ),
    h('section', { class: 'card' }, h('h2', {}, t('dashboard.database')), databaseLine),
    h(
      'section',
      { class: 'card' },
      h('h2', {}, t('dashboard.moduleStatus')),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          {},
          h(
            'thead',
            {},
            h('tr', {}, h('th', {}, t('common.module')), h('th', {}, t('common.phaseColumn')), h('th', {}, t('common.status'))),
          ),
          h('tbody', {}, rows),
        ),
      ),
    ),
  );
}
