import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPwa, isStandalone, isAppleMobile, CACHE_PREFIX, RECHECK_AFTER_MS, SERVICE_WORKER_FILE } from '../src/app/pwa.js';

/* Stand-ins for what the browser provides ---------------------------------------------------------------------- */

class Worker extends EventTarget {
  constructor(state = 'installing') {
    super();
    this.state = state;
    this.messages = [];
  }

  postMessage(message) {
    this.messages.push(message);
  }

  become(state) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class Registration extends EventTarget {
  constructor({ installing = null, waiting = null, active = null } = {}) {
    super();
    Object.assign(this, { installing, waiting, active, updates: 0, updateError: null });
  }

  async update() {
    this.updates += 1;
    if (this.updateError) throw this.updateError;
  }

  /** The browser found a new worker and starts installing it. */
  found(worker) {
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
  }
}

function setup({ enabled = true, controller = null, registration = new Registration({ active: controller ? new Worker('activated') : null }), secure = true, standalone = false, cacheNames = [], storage, online = true, userAgent = 'Mozilla/5.0 (X11; Linux x86_64)', serviceWorker = true } = {}) {
  const calls = { register: [], reload: 0 };
  const sw = Object.assign(new EventTarget(), {
    controller,
    async register(url, options) {
      calls.register.push([url, options]);
      return registration;
    },
  });
  const nav = {
    onLine: online,
    userAgent,
    platform: 'Linux x86_64',
    maxTouchPoints: 0,
    storage,
    ...(serviceWorker ? { serviceWorker: sw } : {}),
  };
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const display = Object.assign(new EventTarget(), { matches: standalone });
  const win = Object.assign(new EventTarget(), {
    isSecureContext: secure,
    document,
    location: { reload: () => (calls.reload += 1) },
    matchMedia: (query) => (query === '(display-mode: standalone)' ? display : { matches: false }),
    caches: { keys: async () => cacheNames },
  });
  let clock = 1_000_000;
  const pwa = createPwa({ win, nav, baseUrl: '/app/', enabled, now: () => clock });
  return { pwa, win, nav, sw, registration, calls, document, display, advance: (ms) => (clock += ms) };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

/* ------------------------------------------------------------------------------------------------------------- */

describe('helpers', () => {
  it('knows the installed app from a browser tab', () => {
    expect(isStandalone({ matchMedia: () => ({ matches: true }) }, {})).toBe(true);
    expect(isStandalone({ matchMedia: () => ({ matches: false }) }, { standalone: true })).toBe(true); // iOS
    expect(isStandalone({ matchMedia: () => ({ matches: false }) }, {})).toBe(false);
    expect(isStandalone(undefined, undefined)).toBe(false);
  });

  it('knows iPhone and iPad, including an iPad that says it is a Mac', () => {
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(false);
  });

  it('uses the same cache name prefix as the service worker file', () => {
    const template = readFileSync(resolve(import.meta.dirname, '../build/sw-template.js'), 'utf8');
    expect(template).toContain(`const CACHE_PREFIX = '${CACHE_PREFIX}';`);
    expect(SERVICE_WORKER_FILE).toBe('sw.js');
  });
});

describe('registering the service worker', () => {
  it('does nothing in a development build', async () => {
    const { pwa, calls } = setup({ enabled: false });
    await pwa.start();
    expect(pwa.state.worker).toBe('disabled');
    expect(calls.register).toHaveLength(0);
  });

  it('says why when the browser cannot do it', async () => {
    const plain = setup({ serviceWorker: false, secure: false });
    await plain.pwa.start();
    expect(plain.pwa.state.worker).toBe('insecure');
    const old = setup({ serviceWorker: false, secure: true });
    await old.pwa.start();
    expect(old.pwa.state.worker).toBe('unsupported');
  });

  it('registers the worker in the app folder, with the folder as its scope', async () => {
    const { pwa, calls } = setup();
    await pwa.start();
    expect(calls.register).toEqual([['/app/sw.js', { scope: '/app/' }]]);
  });

  it('adds the closing slash to a base without one', async () => {
    const parts = setup();
    const pwa = createPwa({ win: parts.win, nav: parts.nav, baseUrl: '/repo', enabled: true });
    await pwa.start();
    expect(parts.calls.register).toEqual([['/repo/sw.js', { scope: '/repo/' }]]);
  });

  it('is ready, with the saved version, when a worker is already active', async () => {
    const { pwa } = setup({ controller: {}, cacheNames: [`${CACHE_PREFIX}abc123abc123`, 'other-cache'] });
    await pwa.start();
    await settle();
    expect(pwa.state).toMatchObject({ worker: 'ready', version: 'abc123abc123', error: null });
  });

  it('reports a registration that the browser refuses', async () => {
    const parts = setup();
    parts.sw.register = async () => {
      throw new TypeError('Failed to register a ServiceWorker: bad MIME type');
    };
    await parts.pwa.start();
    expect(parts.pwa.state).toMatchObject({ worker: 'error', error: expect.stringContaining('bad MIME type') });
  });

  it('starts only once', async () => {
    const { pwa, calls } = setup();
    await pwa.start();
    await pwa.start();
    expect(calls.register).toHaveLength(1);
  });
});

describe('the first install', () => {
  it('goes from saving to ready when the worker activates', async () => {
    const worker = new Worker('installing');
    const registration = new Registration({ installing: worker });
    const { pwa, sw } = setup({ registration, cacheNames: [`${CACHE_PREFIX}v1`] });
    const seen = [];
    pwa.subscribe((state) => seen.push(state.worker));
    await pwa.start();
    expect(pwa.state.worker).toBe('registering');
    worker.become('installed');
    expect(pwa.state.worker).toBe('registering'); // no update banner for the very first install
    worker.become('activated');
    sw.controller = {};
    sw.dispatchEvent(new Event('controllerchange'));
    await settle();
    expect(pwa.state).toMatchObject({ worker: 'ready', version: 'v1', reloadAdvised: false });
    expect(seen).toContain('ready');
  });

  it('reports an install that failed (a file could not be saved)', async () => {
    const worker = new Worker('installing');
    const { pwa } = setup({ registration: new Registration({ installing: worker }) });
    await pwa.start();
    worker.become('redundant');
    expect(pwa.state).toMatchObject({ worker: 'error', error: expect.stringContaining('could not save') });
  });
});

describe('updates', () => {
  let parts;
  beforeEach(async () => {
    parts = setup({ controller: {}, cacheNames: [`${CACHE_PREFIX}old1`] });
    await parts.pwa.start();
    await settle();
  });

  it('offers an update once the new version is saved, and not before', () => {
    const worker = new Worker('installing');
    parts.registration.found(worker);
    expect(parts.pwa.state.worker).toBe('ready'); // still the old version, still fine
    worker.become('installed');
    parts.registration.waiting = worker;
    expect(parts.pwa.state.worker).toBe('update');
  });

  it('knows about a version that was already waiting when the page opened', async () => {
    const fresh = setup({ controller: {}, registration: new Registration({ active: new Worker('activated'), waiting: new Worker('installed') }) });
    await fresh.pwa.start();
    expect(fresh.pwa.state.worker).toBe('update');
  });

  it('asks the waiting version to take over and reloads when it has', () => {
    const waiting = new Worker('installed');
    parts.registration.waiting = waiting;
    expect(parts.pwa.applyUpdate()).toBe(true);
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(parts.calls.reload).toBe(0);
    parts.sw.dispatchEvent(new Event('controllerchange'));
    expect(parts.calls.reload).toBe(1);
  });

  it('does nothing when no version is waiting', () => {
    expect(parts.pwa.applyUpdate()).toBe(false);
  });

  it('advises a reload, without forcing one, when another window updated the app', () => {
    parts.sw.dispatchEvent(new Event('controllerchange'));
    expect(parts.calls.reload).toBe(0);
    expect(parts.pwa.state.reloadAdvised).toBe(true);
  });

  it('checks for a new version on request, and says what it found', async () => {
    expect(await parts.pwa.checkForUpdate()).toBe('current');
    expect(parts.registration.updates).toBe(1);
    parts.registration.waiting = new Worker('installed');
    expect(await parts.pwa.checkForUpdate()).toBe('found');
    parts.registration.updateError = new TypeError('network');
    expect(await parts.pwa.checkForUpdate()).toBe('error');
  });

  it('does not ask the server while offline', async () => {
    parts.win.dispatchEvent(new Event('offline'));
    expect(await parts.pwa.checkForUpdate()).toBe('offline');
    expect(parts.registration.updates).toBe(0);
  });

  it('checks when the connection returns, and when a long-hidden window is shown again', async () => {
    parts.win.dispatchEvent(new Event('offline'));
    parts.win.dispatchEvent(new Event('online'));
    await settle();
    expect(parts.registration.updates).toBe(1);

    parts.document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(parts.registration.updates).toBe(1); // just checked
    parts.advance(RECHECK_AFTER_MS + 1);
    parts.document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(parts.registration.updates).toBe(2);
  });

  it('cannot check before a worker is registered', async () => {
    const { pwa } = setup({ enabled: false });
    expect(await pwa.checkForUpdate()).toBe('unavailable');
  });
});

describe('connection', () => {
  it('follows the browser going offline and online, and tells subscribers once per change', async () => {
    const { pwa, win } = setup({ enabled: false });
    await pwa.start();
    const seen = [];
    const stop = pwa.subscribe((state) => seen.push(state.online));
    win.dispatchEvent(new Event('offline'));
    win.dispatchEvent(new Event('offline'));
    win.dispatchEvent(new Event('online'));
    stop();
    win.dispatchEvent(new Event('offline'));
    expect(seen).toEqual([false, true]);
    expect(pwa.state.online).toBe(false);
  });

  it('starts offline when the browser already is', () => {
    expect(setup({ online: false }).pwa.state.online).toBe(false);
  });
});

describe('installing', () => {
  const offer = (outcome = 'accepted') => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.shown = 0;
    event.prompt = async () => {
      event.shown += 1;
    };
    event.userChoice = Promise.resolve({ outcome });
    return event;
  };

  it('keeps the browser prompt for the install button, and shows it once', async () => {
    const { pwa, win } = setup({ enabled: false });
    await pwa.start();
    expect(pwa.state.canPrompt).toBe(false);
    expect(await pwa.promptInstall()).toBe('unavailable');
    const event = offer('accepted');
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(pwa.state.canPrompt).toBe(true);
    expect(await pwa.promptInstall()).toBe('accepted');
    expect(event.shown).toBe(1);
    expect(pwa.state.canPrompt).toBe(false);
    expect(await pwa.promptInstall()).toBe('unavailable');
  });

  it('reports a dismissed prompt', async () => {
    const { pwa, win } = setup({ enabled: false });
    await pwa.start();
    win.dispatchEvent(offer('dismissed'));
    expect(await pwa.promptInstall()).toBe('dismissed');
  });

  it('notes that the app was installed', async () => {
    const { pwa, win } = setup({ enabled: false });
    await pwa.start();
    win.dispatchEvent(offer());
    win.dispatchEvent(new Event('appinstalled'));
    expect(pwa.state).toMatchObject({ installed: true, canPrompt: false });
  });

  it('follows the window changing between a tab and the installed app', async () => {
    const { pwa, display } = setup({ enabled: false });
    await pwa.start();
    expect(pwa.state.installed).toBe(false);
    display.matches = true;
    display.dispatchEvent(new Event('change'));
    expect(pwa.state.installed).toBe(true);
  });

  it('recognises an iPhone, which has no prompt', () => {
    expect(setup({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }).pwa.state.apple).toBe(true);
  });
});

describe('protecting the data', () => {
  const storage = (persisted, grants = true) => {
    const calls = { persist: 0 };
    return { calls, persisted: async () => persisted, persist: async () => ((calls.persist += 1), grants) };
  };

  it('reads whether the browser protects the data', async () => {
    const yes = setup({ enabled: false, storage: storage(true) });
    await yes.pwa.start();
    expect(yes.pwa.state.persisted).toBe(true);
    const unknown = setup({ enabled: false });
    await unknown.pwa.start();
    expect(unknown.pwa.state.persisted).toBeNull();
  });

  it('asks on request, and records the answer', async () => {
    const parts = setup({ enabled: false, storage: storage(false, true) });
    await parts.pwa.start();
    expect(parts.pwa.state.persisted).toBe(false);
    expect(await parts.pwa.requestPersistence()).toBe(true);
    expect(parts.pwa.state.persisted).toBe(true);
    const refused = setup({ enabled: false, storage: storage(false, false) });
    await refused.pwa.start();
    expect(await refused.pwa.requestPersistence()).toBe(false);
    expect(refused.pwa.state.persisted).toBe(false);
    expect(await setup({ enabled: false }).pwa.requestPersistence()).toBeNull();
  });

  it('asks by itself only in the installed app, where the browser grants it without a question', async () => {
    const tab = setup({ enabled: false, storage: storage(false) });
    await tab.pwa.start();
    expect(tab.nav.storage.calls.persist).toBe(0);
    const app = setup({ enabled: false, standalone: true, storage: storage(false) });
    await app.pwa.start();
    expect(app.nav.storage.calls.persist).toBe(1);
    expect(app.pwa.state.persisted).toBe(true);
  });
});
