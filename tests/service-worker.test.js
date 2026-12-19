import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { listFiles, versionOf, renderServiceWorker, isLeftOut, FILES_MARKER } from '../build/service-worker.js';

const template = readFileSync(resolve(import.meta.dirname, '../build/sw-template.js'), 'utf8');

/* ------------------------------------------------------------------------------------------------------------- */
/* The build step: which files are listed, and when the version changes                                           */
/* ------------------------------------------------------------------------------------------------------------- */

describe('service worker build step', () => {
  let dir;
  const put = (path, text) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sw-build-'));
    put('index.html', '<html></html>');
    put('assets/app-AAA.js', 'console.log(1)');
    put('assets/app-AAA.js.map', '{}');
    put('assets/font-1.woff2', 'font');
    put('icons/icon-192.png', 'png');
    put('sw.js', 'old worker');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('lists every file of the build, sorted, with "/" separators, leaving out the worker and the source maps', () => {
    expect(listFiles(dir)).toEqual(['assets/app-AAA.js', 'assets/font-1.woff2', 'icons/icon-192.png', 'index.html']);
    expect(isLeftOut('sw.js')).toBe(true);
    expect(isLeftOut('assets/x.js.map')).toBe(true);
    expect(isLeftOut('assets/sw.js')).toBe(false);
  });

  it('gives the same version for the same files, whatever their dates', () => {
    const files = listFiles(dir);
    const first = versionOf(dir, files);
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    utimesSync(join(dir, 'index.html'), new Date(2001, 1, 1), new Date(2001, 1, 1));
    expect(versionOf(dir, listFiles(dir))).toBe(first);
  });

  it('gives a new version when a file changes, is added or is removed', () => {
    const base = versionOf(dir, listFiles(dir));
    put('assets/font-1.woff2', 'font changed');
    const changed = versionOf(dir, listFiles(dir));
    expect(changed).not.toBe(base);
    put('assets/extra.js', 'x');
    const added = versionOf(dir, listFiles(dir));
    expect(added).not.toBe(changed);
    rmSync(join(dir, 'assets/extra.js'));
    expect(versionOf(dir, listFiles(dir))).toBe(changed);
  });

  it('is not fooled by two files swapping contents', () => {
    put('a.txt', 'one');
    put('b.txt', 'two');
    const before = versionOf(dir, listFiles(dir));
    put('a.txt', 'two');
    put('b.txt', 'one');
    expect(versionOf(dir, listFiles(dir))).not.toBe(before);
  });

  it('writes a worker that is valid JavaScript with the list and the version filled in', () => {
    const files = listFiles(dir);
    const source = renderServiceWorker(template, { version: 'abc123abc123', files });
    expect(() => new vm.Script(source)).not.toThrow();
    expect(source).toContain('"abc123abc123"');
    for (const file of files) expect(source).toContain(JSON.stringify(file));
    expect(source).not.toContain('__SW_VERSION__');
    expect(source).not.toContain('__SW_FILES__');
  });

  it('refuses a template without its places to fill in, and a build without a page', () => {
    expect(() => renderServiceWorker('const x = 1;', { version: 'v', files: ['index.html'] })).toThrow(/marker/);
    expect(() => renderServiceWorker(template, { version: 'v', files: ['assets/a.js'] })).toThrow(/index\.html/);
    expect(template).toContain(FILES_MARKER);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* The worker itself, run in a sandbox with a small stand-in for the browser's cache and network                   */
/* ------------------------------------------------------------------------------------------------------------- */

const SCOPE = 'https://example.test/app/';
const FILES = ['assets/app-1.js', 'assets/app.css', 'index.html', 'THIRD_PARTY_NOTICES.txt'];
const keyOf = (input) => (typeof input === 'string' ? input : input.url);

function fakeCaches() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(key, response) {
          store.set(keyOf(key), response.clone());
        },
        async match(key) {
          const hit = store.get(keyOf(key));
          return hit ? hit.clone() : undefined;
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
}

/** Starts the worker for a build with `version`; `network` maps an address to the text the server would send. */
function startWorker({ version = 'v1', network = {}, caches = fakeCaches(), files = FILES } = {}) {
  const handlers = {};
  const log = { fetched: [], claimed: 0, skipped: 0 };
  const state = { online: true, network: { ...network } };
  const sandbox = {
    caches,
    Request,
    Response,
    URL,
    Promise,
    JSON,
    async fetch(request) {
      const address = keyOf(request);
      log.fetched.push({ address, cache: request.cache });
      if (!state.online) throw new TypeError('Failed to fetch');
      if (!(address in state.network)) return new Response('not found', { status: 404 });
      return new Response(state.network[address], { status: 200 });
    },
  };
  sandbox.self = sandbox;
  sandbox.registration = { scope: SCOPE };
  sandbox.location = new URL(`${SCOPE}sw.js`);
  sandbox.clients = {
    async claim() {
      log.claimed += 1;
    },
  };
  sandbox.skipWaiting = () => {
    log.skipped += 1;
  };
  sandbox.addEventListener = (type, handler) => {
    handlers[type] = handler;
  };
  vm.runInNewContext(renderServiceWorker(template, { version, files }), sandbox);

  /** Runs an install or activate handler and waits for everything it asked to wait for. */
  async function lifecycle(type) {
    const pending = [];
    handlers[type]({ waitUntil: (promise) => pending.push(promise) });
    await Promise.all(pending);
  }

  /** Sends a request through the worker. Returns null when the worker leaves it alone, else the response. */
  async function request(address, { method = 'GET', mode = 'cors' } = {}) {
    let answer = null;
    let handled = false;
    handlers.fetch({
      request: { url: address, method, mode },
      respondWith: (promise) => {
        handled = true;
        answer = promise;
      },
    });
    return handled ? await answer : null;
  }

  const send = (data) => handlers.message({ data });
  const serverFiles = Object.fromEntries(files.map((file) => [`${SCOPE}${file}`, `content of ${file}`]));
  state.network = { ...serverFiles, [SCOPE]: 'content of index.html', ...network };
  return { handlers, log, state, caches, lifecycle, request, send };
}

const text = async (response) => (response ? response.text() : null);

describe('service worker: install', () => {
  it('saves every listed file under its full address, and the page also under the app address', async () => {
    const worker = startWorker();
    await worker.lifecycle('install');
    const [name] = await worker.caches.keys();
    expect(name).toBe('timber-intel-precache-v1');
    const store = worker.caches.stores.get(name);
    for (const file of FILES) expect(store.has(`${SCOPE}${file}`), file).toBe(true);
    expect(store.has(SCOPE)).toBe(true);
    expect(await store.get(SCOPE).text()).toBe('content of index.html');
  });

  it('asks the network, not the browser cache, so an old copy is never saved as the new version', async () => {
    const worker = startWorker();
    await worker.lifecycle('install');
    expect(worker.log.fetched).toHaveLength(FILES.length);
    for (const entry of worker.log.fetched) expect(entry.cache).toBe('reload');
  });

  it('fails as a whole when one file cannot be saved, so a half-saved app is never used', async () => {
    const worker = startWorker();
    delete worker.state.network[`${SCOPE}assets/app.css`];
    await expect(worker.lifecycle('install')).rejects.toThrow(/assets\/app\.css \(HTTP 404\)/);
  });

  it('fails when the network is down during install', async () => {
    const worker = startWorker();
    worker.state.online = false;
    await expect(worker.lifecycle('install')).rejects.toThrow();
  });
});

describe('service worker: activate', () => {
  it('deletes the caches of older versions of this app and keeps the current one and caches of other things', async () => {
    const caches = fakeCaches();
    await caches.open('timber-intel-precache-old1');
    await caches.open('timber-intel-precache-old2');
    await caches.open('some-other-app-cache');
    const worker = startWorker({ version: 'new1', caches });
    await worker.lifecycle('install');
    await worker.lifecycle('activate');
    expect((await caches.keys()).sort()).toEqual(['some-other-app-cache', 'timber-intel-precache-new1']);
    expect(worker.log.claimed).toBe(1);
  });
});

describe('service worker: requests', () => {
  let worker;
  beforeEach(async () => {
    worker = startWorker();
    await worker.lifecycle('install');
    await worker.lifecycle('activate');
    worker.log.fetched.length = 0;
    worker.state.online = false; // from here on there is no network at all
  });

  it('serves the app files from the saved copy with no network', async () => {
    expect(await text(await worker.request(`${SCOPE}assets/app-1.js`))).toBe('content of assets/app-1.js');
    expect(await text(await worker.request(`${SCOPE}assets/app.css`))).toBe('content of assets/app.css');
    expect(worker.log.fetched).toHaveLength(0);
  });

  it('gives the app page for the app address, for index.html and for any other page address inside the app', async () => {
    for (const address of [SCOPE, `${SCOPE}index.html`, `${SCOPE}?source=home-screen`, `${SCOPE}some/typed/path`]) {
      expect(await text(await worker.request(address, { mode: 'navigate' })), address).toBe('content of index.html');
    }
  });

  it('opens a saved file that is not the page when it is opened as a page (the licence notices)', async () => {
    expect(await text(await worker.request(`${SCOPE}THIRD_PARTY_NOTICES.txt`, { mode: 'navigate' }))).toBe('content of THIRD_PARTY_NOTICES.txt');
  });

  it('leaves other sites alone, so synchronisation with GitHub is not touched', async () => {
    expect(await worker.request('https://api.github.com/repos/o/r')).toBeNull();
    expect(await worker.request('https://example.test/other-app/index.js')).toBeNull();
    expect(await worker.request('https://example.test.evil.test/app/assets/app-1.js')).toBeNull();
  });

  it('leaves anything that is not a plain GET alone', async () => {
    expect(await worker.request(`${SCOPE}assets/app-1.js`, { method: 'POST' })).toBeNull();
  });

  it('answers a file that is not saved with a clear offline error instead of hanging', async () => {
    const response = await worker.request(`${SCOPE}assets/unknown.js`);
    expect(response.status).toBe(503);
    expect(response.statusText).toBe('Offline');
  });

  it('uses the network for a file that is not saved when there is one, without saving it', async () => {
    worker.state.online = true;
    worker.state.network[`${SCOPE}assets/late.js`] = 'late file';
    expect(await text(await worker.request(`${SCOPE}assets/late.js`))).toBe('late file');
    const [name] = await worker.caches.keys();
    expect(worker.caches.stores.get(name).has(`${SCOPE}assets/late.js`)).toBe(false);
  });
});

describe('service worker: without a saved page', () => {
  it('says so as a page when offline and nothing is saved yet', async () => {
    const worker = startWorker();
    worker.state.online = false;
    const response = await worker.request(SCOPE, { mode: 'navigate' });
    expect(response.status).toBe(503);
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(await response.text()).toContain('Offline');
  });
});

describe('service worker: updates', () => {
  it('takes over only when the page asks for it', async () => {
    const worker = startWorker();
    worker.send({ type: 'SOMETHING_ELSE' });
    worker.send(undefined);
    expect(worker.log.skipped).toBe(0);
    worker.send({ type: 'SKIP_WAITING' });
    expect(worker.log.skipped).toBe(1);
  });

  it('does not take over by itself when it installs', async () => {
    const worker = startWorker();
    await worker.lifecycle('install');
    expect(worker.log.skipped).toBe(0);
  });

  it('keeps the old version answering until the new one activates', async () => {
    const caches = fakeCaches();
    const first = startWorker({ version: 'v1', caches });
    await first.lifecycle('install');
    await first.lifecycle('activate');
    const second = startWorker({ version: 'v2', caches, network: { [`${SCOPE}assets/app-1.js`]: 'new script' } });
    await second.lifecycle('install');
    // Installed but not active: the old worker still serves the old script, both caches exist.
    expect(await text(await first.request(`${SCOPE}assets/app-1.js`))).toBe('content of assets/app-1.js');
    expect((await caches.keys()).sort()).toEqual(['timber-intel-precache-v1', 'timber-intel-precache-v2']);
    await second.lifecycle('activate');
    expect(await caches.keys()).toEqual(['timber-intel-precache-v2']);
    expect(await text(await second.request(`${SCOPE}assets/app-1.js`))).toBe('new script');
  });
});
