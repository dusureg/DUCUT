/**
 * Installing the app and using it without a network connection.
 *
 * The page registers the service worker that the build writes (build/service-worker.js, template build/sw-template.js),
 * which saves the whole app on the device, and follows what happens to it: saved and ready, a newer version waiting,
 * the connection going away and coming back, the browser offering to install. The interface reads this state (the top
 * bar, the Settings page) and calls the actions; nothing here draws anything.
 *
 * Only a production build registers the worker: while developing, a worker that serves saved files would hide every
 * change. Browsers only allow workers on secure addresses (https, or localhost), so on a plain http address the app still
 * works, just not offline; the state says why.
 *
 * Everything the browser provides is passed in, so the whole life cycle is tested with stand-ins (tests/pwa.test.js).
 */

export const SERVICE_WORKER_FILE = 'sw.js';

/** Must match CACHE_PREFIX in build/sw-template.js (a test compares them). The part after it is the saved version. */
export const CACHE_PREFIX = 'timber-intel-precache-';

/** How long a window that was in the background may go without asking whether a newer version exists. */
export const RECHECK_AFTER_MS = 30 * 60 * 1000;

/** True when this window is the installed app rather than a browser tab. */
export function isStandalone(win, nav) {
  return Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches || nav?.standalone === true);
}

/** iPhone, iPod and iPad (iPadOS reports itself as a Mac with a touch screen). They install from the Share menu, not from a prompt. */
export function isAppleMobile(nav) {
  const agent = nav?.userAgent ?? '';
  return /iPhone|iPad|iPod/.test(agent) || (nav?.platform === 'MacIntel' && (nav?.maxTouchPoints ?? 0) > 1);
}

/**
 * @param {object} [options]
 * @param {Window} [options.win]
 * @param {Navigator} [options.nav]
 * @param {string} [options.baseUrl] the folder the app is served from ("/" or "/<repository>/")
 * @param {boolean} [options.enabled] false while developing
 * @param {() => number} [options.now]
 *
 * State (read from `state`, delivered to subscribers):
 *   worker        'disabled' | 'unsupported' | 'insecure' | 'registering' | 'ready' | 'update' | 'error'
 *                 ready = the whole app is saved on this device; update = a newer version is saved and waiting for the person to choose
 *   error         why the worker could not be set up, or null
 *   online        the browser's idea of the connection (it can say "online" with no real internet, never "offline" while connected)
 *   installed     this window is the installed app
 *   canPrompt     the browser offered an install prompt that can be shown now
 *   apple         iPhone/iPad: install by hand from the Share menu
 *   persisted     true, false, or null when the browser does not say: whether the browser promised not to delete the data to free space
 *   version       the code of the saved version, or null
 *   reloadAdvised another window installed an update, so this one runs old code against new files
 */
export function createPwa({ win = globalThis.window, nav = globalThis.navigator, baseUrl = '/', enabled = false, now = () => Date.now() } = {}) {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const listeners = new Set();
  const state = {
    worker: 'unsupported',
    error: null,
    online: nav?.onLine !== false,
    installed: isStandalone(win, nav),
    canPrompt: false,
    apple: isAppleMobile(nav),
    persisted: null,
    version: null,
    reloadAdvised: false,
  };
  let registration = null;
  let installEvent = null;
  let applying = false;
  let hadController = false;
  let lastCheck = 0;
  let started = false;

  const snapshot = () => ({ ...state });

  function set(patch) {
    let changed = false;
    for (const [key, value] of Object.entries(patch)) {
      if (state[key] !== value) {
        state[key] = value;
        changed = true;
      }
    }
    if (changed) for (const listener of [...listeners]) listener(snapshot());
  }

  const listen = (target, type, handler) => target?.addEventListener?.(type, handler);

  async function readVersion() {
    try {
      const names = await win?.caches?.keys?.();
      const saved = (names ?? []).filter((name) => name.startsWith(CACHE_PREFIX)).sort();
      set({ version: saved.length ? saved.at(-1).slice(CACHE_PREFIX.length) : null });
    } catch {
      set({ version: null });
    }
  }

  function markReady() {
    set({ worker: 'ready', error: null });
    void readVersion();
  }

  /** Follows a worker that is installing: first install leads to "ready", an update leads to "update". */
  function follow(worker) {
    if (!worker) return;
    if (!nav.serviceWorker.controller) set({ worker: 'registering' });
    listen(worker, 'statechange', () => {
      if (worker.state === 'installed') {
        if (nav.serviceWorker.controller) set({ worker: 'update' });
      } else if (worker.state === 'activated') {
        markReady();
      } else if (worker.state === 'redundant' && state.worker === 'registering') {
        set({ worker: 'error', error: 'The browser could not save the app files.' });
      }
    });
  }

  function onControllerChange() {
    if (applying) {
      win.location.reload();
      return;
    }
    // A new version took over without this window asking: another window of the app chose to update.
    if (hadController) set({ reloadAdvised: true });
    hadController = true;
    markReady();
  }

  async function register() {
    if (!enabled) {
      set({ worker: 'disabled' });
      return;
    }
    if (!nav?.serviceWorker) {
      set({ worker: win?.isSecureContext === false ? 'insecure' : 'unsupported' });
      return;
    }
    hadController = Boolean(nav.serviceWorker.controller);
    listen(nav.serviceWorker, 'controllerchange', onControllerChange);
    set({ worker: 'registering' });
    try {
      registration = await nav.serviceWorker.register(`${base}${SERVICE_WORKER_FILE}`, { scope: base });
    } catch (error) {
      set({ worker: 'error', error: String(error?.message ?? error) });
      return;
    }
    listen(registration, 'updatefound', () => follow(registration.installing));
    if (registration.waiting && nav.serviceWorker.controller) set({ worker: 'update' });
    else if (registration.installing) follow(registration.installing);
    else if (registration.active) markReady();
  }

  async function readPersistence() {
    try {
      const value = await nav?.storage?.persisted?.();
      set({ persisted: typeof value === 'boolean' ? value : null });
    } catch {
      set({ persisted: null });
    }
  }

  /** Asks the browser not to delete this site's data when the device runs low on space. Returns true/false, or null when it cannot be asked. */
  async function requestPersistence() {
    if (typeof nav?.storage?.persist !== 'function') return null;
    try {
      const granted = Boolean(await nav.storage.persist());
      set({ persisted: granted });
      return granted;
    } catch {
      return null;
    }
  }

  /** Asks the server whether a newer version exists. 'unavailable' | 'offline' | 'error' | 'found' | 'current'. */
  async function checkForUpdate() {
    if (!registration) return 'unavailable';
    if (!state.online) return 'offline';
    try {
      await registration.update();
    } catch {
      return 'error';
    }
    lastCheck = now();
    return registration.waiting || registration.installing ? 'found' : 'current';
  }

  /** Shows the browser's install prompt. 'accepted' | 'dismissed' | 'unavailable'. */
  async function promptInstall() {
    if (!installEvent) return 'unavailable';
    const event = installEvent;
    installEvent = null; // a prompt can be shown once
    set({ canPrompt: false });
    try {
      await event.prompt();
      const choice = await event.userChoice;
      return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      return 'unavailable';
    }
  }

  /** Lets a waiting version take over. The window reloads when it does. Returns false when nothing is waiting. */
  function applyUpdate() {
    const waiting = registration?.waiting;
    if (!waiting) return false;
    applying = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }

  async function start() {
    if (started) return;
    started = true;
    listen(win, 'online', () => {
      set({ online: true });
      void checkForUpdate();
    });
    listen(win, 'offline', () => set({ online: false }));
    listen(win, 'beforeinstallprompt', (event) => {
      event.preventDefault?.(); // keep the prompt for the install button instead of the browser's own banner
      installEvent = event;
      set({ canPrompt: true });
    });
    listen(win, 'appinstalled', () => {
      installEvent = null;
      set({ installed: true, canPrompt: false });
    });
    listen(win?.document, 'visibilitychange', () => {
      if (win.document.visibilityState === 'visible' && now() - lastCheck > RECHECK_AFTER_MS) void checkForUpdate();
    });
    listen(win?.matchMedia?.('(display-mode: standalone)'), 'change', () => set({ installed: isStandalone(win, nav) }));
    await Promise.all([register(), readPersistence()]);
    // An installed app is exactly what the browser may protect without asking; ask quietly.
    if (state.installed && state.persisted === false) await requestPersistence();
  }

  return {
    get state() {
      return snapshot();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    promptInstall,
    applyUpdate,
    checkForUpdate,
    requestPersistence,
  };
}
