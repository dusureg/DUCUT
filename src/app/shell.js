import { h } from '../utils/dom.js';
import { t } from '../i18n/index.js';
import { MODULES } from '../config/modules.js';

/**
 * Builds the sidebar and workspace frame inside `root`.
 * @returns {HTMLElement} the outlet where the active page is rendered
 */
export function renderShell(root, { path, notice = null }) {
  const outlet = h('main', { id: 'outlet', class: 'content', tabindex: '-1' });

  const navItems = MODULES.map((module) =>
    h(
      'li',
      {},
      h(
        'a',
        {
          href: `#${module.path}`,
          class: module.status === 'planned' ? 'planned' : undefined,
          'aria-current': module.path === path ? 'page' : undefined,
        },
        t(`module.${module.id}`),
        module.status === 'planned' ? h('span', { class: 'badge' }, t('common.phase', { phase: module.phase })) : null,
      ),
    ),
  );

  const sidebar = h(
    'aside',
    { class: 'sidebar' },
    h('div', { class: 'brand' }, t('app.title')),
    h('nav', { class: 'sidebar-nav', 'aria-label': t('nav.label') }, h('ul', {}, navItems)),
  );

  const notices = notice ? h('div', { class: `notice ${notice.kind}`, role: 'status' }, t(notice.key, notice.params ?? {})) : null;

  root.replaceChildren(
    h('div', { class: 'app-shell' }, sidebar, h('div', { class: 'workspace' }, notices, outlet)),
  );
  return outlet;
}
