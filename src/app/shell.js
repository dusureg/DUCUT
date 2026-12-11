import { h } from '../utils/dom.js';
import { t, getLocale, LOCALES } from '../i18n/index.js';
import { icon, brandMark, MODULE_ICONS } from '../ui/icons.js';
import { navModel, locate } from './nav.js';
import { toggledSidebar } from './ui-state.js';
import { currentTheme, oppositeTheme, otherLocale } from './appearance.js';

/** At this width and above the menu sits beside the page and can be collapsed to icons; below it, it is a drawer. */
export const DOCKED_QUERY = '(min-width: 1024px)';

let cleanupPrevious = null;

/** Keeps `item` inside the visible part of the scrolling `container` without moving the page. */
function keepVisible(container, item) {
  const box = container.getBoundingClientRect();
  const rect = item.getBoundingClientRect();
  if (rect.top < box.top) container.scrollTop -= box.top - rect.top + 8;
  else if (rect.bottom > box.bottom) container.scrollTop += rect.bottom - box.bottom + 8;
}

function navItem(module, path, onFollow) {
  const label = t(`module.${module.id}`);
  const planned = module.status === 'planned';
  const phase = t('common.phase', { phase: module.phase });
  return h(
    'li',
    {},
    h(
      'a',
      {
        href: `#${module.path}`,
        class: planned ? 'planned' : undefined,
        'aria-current': module.path === path ? 'page' : undefined,
        // The label is hidden when the menu is collapsed to icons, so the full name is kept as a tooltip.
        title: planned ? `${label} (${phase}, ${t('status.planned')})` : label,
        'data-focus-key': `nav:${module.path}`,
        onclick: onFollow,
      },
      icon(MODULE_ICONS[module.id], { className: 'nav-icon' }),
      h('span', { class: 'nav-label' }, label),
      planned ? h('span', { class: 'badge' }, phase) : null,
    ),
  );
}

/**
 * Builds the frame of the application inside `root`: the side menu, the top bar and the outlet where the page is drawn.
 *
 * The menu has two modes. On a wide screen it sits beside the page and the menu button collapses it to a strip of icons;
 * the choice is reported through `onSidebarChange` so it can be remembered, and the page is not re-rendered. On a narrow
 * screen it is a drawer that the menu button opens over the page.
 *
 * @returns {HTMLElement} the outlet where the active page is rendered
 */
export function renderShell(root, { path, notice = null, sidebar = 'expanded', onSidebarChange, onToggleLanguage, onToggleTheme, doc = globalThis.document, win = globalThis.window }) {
  cleanupPrevious?.();
  doc.documentElement.classList.remove('drawer-open');
  const previousScroll = root.querySelector('.sidebar-nav')?.scrollTop ?? 0;

  const dockedQuery = win?.matchMedia?.(DOCKED_QUERY) ?? null;
  const isDocked = () => (dockedQuery ? dockedQuery.matches : (win?.innerWidth ?? 1280) >= 1024);
  const darkQuery = win?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;

  let sidebarState = sidebar;
  let drawerOpen = false;

  const found = locate(path);
  const outlet = h('main', { id: 'outlet', class: 'content', tabindex: '-1' });
  const shell = h('div', { class: 'app-shell', 'data-sidebar': sidebarState, 'data-drawer': 'closed' });

  // --- Menu button -------------------------------------------------------------------------------------------------
  const menuButton = h(
    'button',
    { type: 'button', class: 'icon-button menu-toggle', 'aria-controls': 'sidebar', 'data-focus-key': 'menu-toggle', onclick: toggleMenu },
    icon('menu', { className: 'ico-menu' }),
    icon('menu-collapse', { className: 'ico-collapse flip-rtl' }),
    icon('menu-expand', { className: 'ico-expand flip-rtl' }),
  );

  function syncMenuButton() {
    const docked = isDocked();
    const expanded = docked ? sidebarState === 'expanded' : drawerOpen;
    const action = docked ? (expanded ? 'collapse' : 'expand') : expanded ? 'close' : 'open';
    menuButton.setAttribute('aria-expanded', String(expanded));
    menuButton.setAttribute('aria-label', t(`topbar.menu.${action}`));
    menuButton.title = t(`topbar.menu.${action}`);
  }

  function onEscape(event) {
    if (event.key === 'Escape' && drawerOpen) {
      event.preventDefault();
      setDrawer(false, { restoreFocus: true });
    }
  }

  function setDrawer(open, { restoreFocus = false } = {}) {
    drawerOpen = open;
    shell.dataset.drawer = open ? 'open' : 'closed';
    workspace.toggleAttribute('inert', open);
    doc.documentElement.classList.toggle('drawer-open', open);
    if (open) {
      doc.addEventListener('keydown', onEscape);
      (sidebarEl.querySelector('a[aria-current="page"]') ?? sidebarEl.querySelector('a'))?.focus({ preventScroll: true });
    } else {
      doc.removeEventListener('keydown', onEscape);
      if (restoreFocus) menuButton.focus({ preventScroll: true });
    }
    syncMenuButton();
  }

  function toggleMenu() {
    if (isDocked()) {
      sidebarState = toggledSidebar(sidebarState);
      shell.dataset.sidebar = sidebarState;
      onSidebarChange?.(sidebarState);
      syncMenuButton();
    } else {
      setDrawer(!drawerOpen, { restoreFocus: true });
    }
  }

  // --- Top bar -----------------------------------------------------------------------------------------------------
  const themeButton = h(
    'button',
    {
      type: 'button',
      class: 'icon-button theme-toggle',
      'data-focus-key': 'theme-toggle',
      onclick: () => {
        onToggleTheme?.(oppositeTheme(currentTheme(doc, win)));
        syncThemeButton();
      },
    },
    icon('sun', { className: 'ico-sun' }),
    icon('moon', { className: 'ico-moon' }),
  );

  // The icon shows the theme the button switches to: a sun while the page is dark, a moon while it is light.
  function syncThemeButton() {
    const current = currentTheme(doc, win);
    const label = t(oppositeTheme(current) === 'light' ? 'topbar.theme.light' : 'topbar.theme.dark');
    themeButton.dataset.mode = current;
    themeButton.setAttribute('aria-label', label);
    themeButton.title = label;
  }

  const targetLocale = otherLocale(getLocale());
  const languageName = LOCALES[targetLocale].label;
  const languageButton = h(
    'button',
    {
      type: 'button',
      class: 'topbar-button lang-toggle',
      'data-focus-key': 'lang-toggle',
      title: t('topbar.language', { language: languageName }),
      'aria-label': t('topbar.language', { language: languageName }),
      onclick: () => onToggleLanguage?.(targetLocale),
    },
    icon('language'),
    h('span', { lang: targetLocale }, languageName),
  );

  const crumb = found
    ? h(
        'div',
        { class: 'crumb' },
        found.groupSize > 1 ? [h('span', { class: 'crumb-group' }, t(`nav.group.${found.module.group}`)), icon('chevron-right', { size: 14, className: 'crumb-sep flip-rtl' })] : null,
        h('span', { class: 'crumb-page' }, t(`module.${found.module.id}`)),
      )
    : h('div', { class: 'crumb' }, h('span', { class: 'crumb-page' }, t('app.title')));

  const topbar = h(
    'header',
    { class: 'topbar' },
    menuButton,
    h('div', { class: 'topbar-brand' }, brandMark({ size: 28 })),
    crumb,
    h('div', { class: 'topbar-actions' }, languageButton, themeButton),
  );

  // --- Side menu ---------------------------------------------------------------------------------------------------
  const followLink = () => {
    // A link to the page already open changes nothing, so the drawer has to be closed by hand.
    if (drawerOpen) setDrawer(false);
  };

  const sidebarEl = h(
    'aside',
    { class: 'sidebar', id: 'sidebar' },
    h(
      'div',
      { class: 'brand' },
      brandMark({ size: 40 }),
      h('div', { class: 'brand-name' }, h('span', { class: 'brand-top' }, t('app.brand.top')), h('span', { class: 'brand-bottom' }, t('app.brand.bottom'))),
      h('button', { type: 'button', class: 'icon-button drawer-close', 'aria-label': t('topbar.menu.close'), title: t('topbar.menu.close'), onclick: () => setDrawer(false, { restoreFocus: true }) }, icon('close')),
    ),
    h(
      'nav',
      { class: 'sidebar-nav', 'aria-label': t('nav.label') },
      navModel().map(({ group, items }) =>
        h(
          'div',
          { class: 'nav-group', role: 'group', 'aria-labelledby': `nav-group-${group}` },
          h('span', { class: 'nav-group-title', id: `nav-group-${group}` }, t(`nav.group.${group}`)),
          h('ul', {}, items.map((module) => navItem(module, path, followLink))),
        ),
      ),
    ),
  );

  // --- Workspace ---------------------------------------------------------------------------------------------------
  const noticeIcon = { success: 'success', warning: 'warning', error: 'error' };
  const noticeEl = notice
    ? h(
        'div',
        { class: 'notice-slot' },
        h('div', { class: `notice ${notice.kind}`, role: 'status' }, icon(noticeIcon[notice.kind] ?? 'info', { size: 18 }), h('span', {}, t(notice.key, notice.params ?? {}))),
      )
    : null;

  const workspace = h('div', { class: 'workspace' }, topbar, noticeEl, outlet);
  const skip = h('button', { type: 'button', class: 'skip-link', onclick: () => outlet.focus() }, t('topbar.skip'));
  const scrim = h('div', { class: 'scrim', 'aria-hidden': 'true', onclick: () => setDrawer(false, { restoreFocus: true }) });

  shell.append(sidebarEl, scrim, workspace);
  root.replaceChildren(skip, shell);

  // The page is rebuilt on every navigation, so the menu would jump back to the top; put it back and keep the open page in view.
  const nav = sidebarEl.querySelector('.sidebar-nav');
  nav.scrollTop = previousScroll;
  const active = nav.querySelector('a[aria-current="page"]');
  if (active) keepVisible(sidebarEl, active);

  doc.title = found ? `${t(`module.${found.module.id}`)} - ${t('app.title')}` : t('app.title');
  syncMenuButton();
  syncThemeButton();

  // --- Things that change outside the page -------------------------------------------------------------------------
  const onModeChange = () => {
    if (drawerOpen) setDrawer(false);
    syncMenuButton();
  };
  dockedQuery?.addEventListener?.('change', onModeChange);
  darkQuery?.addEventListener?.('change', syncThemeButton);
  cleanupPrevious = () => {
    dockedQuery?.removeEventListener?.('change', onModeChange);
    darkQuery?.removeEventListener?.('change', syncThemeButton);
    doc.removeEventListener('keydown', onEscape);
  };

  return outlet;
}

