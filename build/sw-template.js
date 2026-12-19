/*
 * Service worker of Timber & Industrial Material Intelligence.
 *
 * This file is a template. build/service-worker.js turns it into dist/sw.js when the app is built, replacing the
 * version and the list of files below with the ones of that build. Nothing here is loaded while developing.
 *
 * What it does, and nothing more:
 *   - install:  saves every file of the build (page, scripts, styles, fonts, icons) in one versioned cache. If any file
 *               cannot be saved the install fails, so the previous version keeps working: a half-saved app never runs.
 *   - activate: deletes the caches of older versions and takes over the open pages.
 *   - fetch:    answers requests for the app's own files from that cache, and gives the saved page for any page address
 *               inside the app (the app is one page; its routes live after the #). Requests to other sites (GitHub) and
 *               anything that is not a plain GET are never touched, so synchronisation is unaffected.
 *   - message:  { type: 'SKIP_WAITING' } makes a waiting version take over. The page sends it only when the person
 *               chooses to update, so the code is never swapped while they are typing.
 */
'use strict';

const CACHE_PREFIX = 'timber-intel-precache-';
const VERSION = '__SW_VERSION__';
const FILES = /*__SW_FILES__*/ [];
const CACHE_NAME = CACHE_PREFIX + VERSION;

/** The address of the app's folder, with a closing slash. Files are listed relative to it. */
const SCOPE = self.registration.scope;

const addressOf = (file) => new URL(file, SCOPE).href;

async function saveEverything() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    FILES.map(async (file) => {
      const address = addressOf(file);
      // `reload` skips the browser's own HTTP cache, so an old copy kept by a server or proxy is never saved as the new version.
      const response = await fetch(new Request(address, { cache: 'reload' }));
      if (!response.ok) throw new Error(`Could not save ${file} (HTTP ${response.status})`);
      if (file === 'index.html') await cache.put(SCOPE, response.clone());
      await cache.put(address, response);
    }),
  );
}

async function removeOldVersions() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)));
}

async function answer(request) {
  const cache = await caches.open(CACHE_NAME);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  if (request.mode === 'navigate') {
    // Any other page address inside the app (a trailing "?x=1", a typed path) gets the app page.
    const page = await cache.match(SCOPE);
    if (page) return page;
  }
  try {
    return await fetch(request);
  } catch {
    return new Response(request.mode === 'navigate' ? '<!doctype html><meta charset="utf-8"><title>Offline</title><p>Offline, and this file is not saved on this device.</p>' : '', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': request.mode === 'navigate' ? 'text/html; charset=utf-8' : 'text/plain' },
    });
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveEverything());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(removeOldVersions().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (!request.url.startsWith(SCOPE)) return; // other sites (the GitHub API) and anything outside the app
  event.respondWith(answer(request));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
