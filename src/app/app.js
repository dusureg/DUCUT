import { createRouter, normalizePath } from '../core/router.js';
import { openDatabase } from '../database/db.js';
import { loadPreferences, savePreferences, validatePreferences } from '../config/preferences.js';
import { applyPreferences } from './appearance.js';
import { setStartUnit } from '../services/calc-session.js';
import { loadUiState, saveUiState } from './ui-state.js';
import { renderShell } from './shell.js';
import { createPwa } from './pwa.js';
import { ROUTES } from './routes.js';
import { h } from '../utils/dom.js';
import { t } from '../i18n/index.js';

const VIEWS = Object.freeze({
  loading(outlet) {
    outlet.replaceChildren(h('p', { class: 'loading', role: 'status' }, t('app.loading')));
  },
  error(outlet, error) {
    outlet.replaceChildren(
      h(
        'section',
        { class: 'card error-state', role: 'alert' },
        h('h1', {}, t('errors.title')),
        h('p', {}, t('errors.render', { message: error.message })),
      ),
    );
  },
  notFound(outlet, path) {
    outlet.replaceChildren(
      h(
        'section',
        { class: 'card error-state', role: 'alert' },
        h('h1', {}, t('errors.title')),
        h('p', {}, t('errors.notFound')),
        h('p', { class: 'muted' }, path),
      ),
    );
  },
});

/**
 * Starts the application inside `root`.
 * A failing database does not stop the app: pages show the error instead.
 */
export async function startApp(
  root,
  {
    storage = globalThis.localStorage,
    databaseOptions = {},
    win = globalThis.window,
    // Only a production build saves the app for offline use (see src/app/pwa.js).
    pwa = createPwa({ win, nav: win?.navigator, baseUrl: import.meta.env.BASE_URL, enabled: import.meta.env.PROD === true }),
  } = {},
) {
  // Started first and not waited for: the install prompt can arrive at any time, and the database may take a moment.
  void pwa.start();
  const loaded = loadPreferences(storage);
  const state = {
    preferences: loaded.preferences,
    warnings: loaded.warnings,
    ui: loadUiState(storage).state,
    notice: null,
    db: null,
    dbError: null,
    outlet: null,
  };
  applyPreferences(state.preferences);
  setStartUnit(state.preferences.unit);

  try {
    state.db = await openDatabase(databaseOptions);
  } catch (error) {
    state.dbError = error;
  }

  const context = {
    get db() {
      return state.db;
    },
    get dbError() {
      return state.dbError;
    },
    get preferences() {
      return state.preferences;
    },
    get warnings() {
      return state.warnings;
    },
    /** Installing the app and offline use (src/app/pwa.js). */
    pwa,
    /** Re-renders the current page, optionally with a notice. Used after data changes. */
    refresh(notice = null) {
      state.notice = notice;
      return mount();
    },
    /**
     * Validates, applies and persists a preferences change.
     * By default the page is re-rendered and a "settings saved" notice is shown (the Settings page). The quick buttons in
     * the top bar pass `notify: false`, and `remount: false` when nothing on the page depends on the change, so that what
     * the person has typed is not thrown away. A failure to save is always reported.
     */
    updatePreferences(patch, { notify = true, remount = true } = {}) {
      const check = validatePreferences({ ...state.preferences, ...patch });
      if (!check.valid) {
        state.notice = { kind: 'error', key: 'settings.invalid' };
        void mount();
        return { ok: false, reason: 'invalid', errors: check.errors };
      }
      state.preferences = check.value;
      state.warnings = [];
      applyPreferences(check.value);
      setStartUnit(check.value.unit);
      const saved = savePreferences(check.value, storage);
      if (!saved.ok) {
        state.notice = { kind: 'warning', key: 'settings.storageUnavailable' };
      } else if (notify) {
        state.notice = { kind: 'success', key: 'settings.saved' };
      }
      if (remount || state.notice) void mount();
      return saved;
    },
  };

  const router = createRouter({
    routes: ROUTES,
    getOutlet: () => state.outlet,
    getContext: () => context,
    views: VIEWS,
  });

  const currentPath = () => normalizePath(win?.location?.hash ?? '');

  /** The theme can change without redrawing the page, unless the page is the one that shows the theme. */
  const themeNeedsRedraw = () => currentPath() === '/settings';

  function mount() {
    const path = currentPath();
    // The shell is rebuilt on every navigation. A control that had the focus is found again by its key, so the keyboard
    // user keeps their place; if it is not usable (a link inside a closed drawer), the page content takes the focus.
    const focusKey = win?.document?.activeElement?.dataset?.focusKey ?? null;
    state.outlet = renderShell(root, {
      path,
      notice: state.notice,
      sidebar: state.ui.sidebar,
      onSidebarChange(sidebar) {
        // Where the menu is collapsed is a convenience: if it cannot be stored, it simply starts open next time.
        state.ui = { ...state.ui, sidebar };
        saveUiState(state.ui, storage);
      },
      onToggleLanguage: (locale) => context.updatePreferences({ locale }, { notify: false }),
      onToggleTheme: (theme) => context.updatePreferences({ theme }, { notify: false, remount: themeNeedsRedraw() }),
    });
    state.notice = null;
    if (focusKey) {
      const target = [...root.querySelectorAll('[data-focus-key]')].find((element) => element.dataset.focusKey === focusKey);
      target?.focus({ preventScroll: true });
      if (win.document.activeElement !== target) state.outlet.focus({ preventScroll: true });
    }
    return router.render(path);
  }

  win?.addEventListener('hashchange', () => {
    void mount();
  });
  await mount();

  return { mount, context };
}
