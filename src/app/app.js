import { createRouter, normalizePath } from '../core/router.js';
import { openDatabase } from '../database/db.js';
import { loadPreferences, savePreferences, validatePreferences } from '../config/preferences.js';
import { applyPreferences } from './appearance.js';
import { renderShell } from './shell.js';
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
export async function startApp(root, { storage = globalThis.localStorage, databaseOptions = {}, win = globalThis.window } = {}) {
  const loaded = loadPreferences(storage);
  const state = {
    preferences: loaded.preferences,
    warnings: loaded.warnings,
    notice: null,
    db: null,
    dbError: null,
    outlet: null,
  };
  applyPreferences(state.preferences);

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
    /** Re-renders the current page, optionally with a notice. Used after data changes. */
    refresh(notice = null) {
      state.notice = notice;
      return mount();
    },
    /** Validates, applies and persists a preferences change, then re-renders the shell. */
    updatePreferences(patch) {
      const check = validatePreferences({ ...state.preferences, ...patch });
      if (!check.valid) {
        state.notice = { kind: 'error', key: 'settings.invalid' };
        void mount();
        return { ok: false, reason: 'invalid', errors: check.errors };
      }
      state.preferences = check.value;
      state.warnings = [];
      applyPreferences(check.value);
      const saved = savePreferences(check.value, storage);
      state.notice = saved.ok
        ? { kind: 'success', key: 'settings.saved' }
        : { kind: 'warning', key: 'settings.storageUnavailable' };
      void mount();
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

  function mount() {
    const path = currentPath();
    state.outlet = renderShell(root, { path, notice: state.notice });
    state.notice = null;
    return router.render(path);
  }

  win?.addEventListener('hashchange', () => {
    void mount();
  });
  await mount();

  return { mount, context };
}
