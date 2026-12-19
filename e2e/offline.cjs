// Installing and offline use, in a real browser against the built app (npm run build, then vite preview).
//
// The service worker is registered only by a production build, so this suite needs `dist/`. It checks, in this order:
//   - the page registers the worker, and the worker saves exactly the files its own list names (no more, no fewer);
//   - the network is switched OFF and the app is reloaded: every page of the app opens, in English and Arabic, with its
//     scripts and fonts coming from the saved copy, and without a single failed request;
//   - data saved while online (IndexedDB) is there offline, and new data can be saved offline;
//   - a newer version is picked up: installed and waiting (not taking over by itself), then taking over when asked, and the
//     old saved files are removed;
//   - the browser accepts the manifest as an installable app.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const OUT = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const DIST = path.resolve(__dirname, '..', 'dist');
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed += 1;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + String(extra).slice(0, 300) : ''));
};

const tab = (page, index) => page.click(`.tab >> nth=${index}`);
const ROUTES = ['#/', '#/timber', '#/log-calculator', '#/cutting-optimization', '#/parts-management', '#/identification', '#/settings', '#/plywood', '#/reports'];

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow' });
  const page = await context.newPage();
  const problems = [];
  const failedRequests = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => failedRequests.push(r.url() + ' ' + (r.failure()?.errorText ?? '')));

  // --- 1. First visit: the worker installs and the app is saved ---------------------------------------------------
  await page.goto(BASE + '#/');
  await page.waitForSelector('h1');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20000 });
  const status = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    const names = (await caches.keys()).filter((n) => n.startsWith('timber-intel-precache-'));
    const cache = names.length ? await caches.open(names[0]) : null;
    const saved = cache ? (await cache.keys()).map((r) => r.url) : [];
    return { scope: registration?.scope, active: registration?.active?.state, names, saved };
  });
  check('the worker is active and controls the page', status.active === 'activated', JSON.stringify(status.active));
  check('the worker scope is the app folder', status.scope === BASE, status.scope);
  check('exactly one saved version exists', status.names.length === 1, status.names.join(','));

  const workerSource = await (await page.request.get(BASE + 'sw.js')).text();
  const listed = JSON.parse(workerSource.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
  const savedPaths = new Set(status.saved.map((u) => u.slice(BASE.length)));
  const missing = listed.filter((f) => !savedPaths.has(f));
  check('every file in the worker list is saved', missing.length === 0, missing.join(', '));
  check('the saved copy has the list plus the app address, nothing else', status.saved.length === listed.length + 1, `${status.saved.length} vs ${listed.length} + 1`);
  const onDisk = fs.readdirSync(path.join(DIST, 'assets')).filter((f) => !f.endsWith('.map'));
  check('every built script, style and font is in the list', onDisk.every((f) => listed.includes('assets/' + f)), onDisk.filter((f) => !listed.includes('assets/' + f)).join(', '));
  check('the page also carries the saved version name', /^timber-intel-precache-[0-9a-f]{12}$/.test(status.names[0] ?? ''), status.names[0]);

  // --- 2. Data made while online ------------------------------------------------------------------------------------
  await page.goto(BASE + '#/timber');
  await page.waitForSelector('#calc-rectangular-length');
  for (const [id, value] of [['length', '2400'], ['width', '100'], ['height', '50'], ['quantity', '10'], ['density', '600']]) await page.fill(`#calc-rectangular-${id}`, value);
  await page.fill('#calc-rectangular-save-name', 'Saved while online');
  await page.click('.calc-save button.primary');
  await page.waitForTimeout(400);
  await tab(page, 3);
  await page.waitForSelector('.calc-saved-item');
  const onlineSaved = await page.$$eval('.calc-saved-item', (items) => items.length);
  check('a calculation can be saved while online', onlineSaved === 1, onlineSaved);

  // --- 3. Network off: reload and use the app -----------------------------------------------------------------------
  await context.setOffline(true);
  failedRequests.length = 0;
  problems.length = 0;
  await page.reload();
  await page.waitForSelector('h1', { timeout: 15000 });
  check('the app opens after a reload with the network off', (await page.title()).includes('Timber'), await page.title());
  check('the browser reports being offline', (await page.evaluate(() => navigator.onLine)) === false);

  const opened = [];
  for (const route of ROUTES) {
    await page.goto(BASE + route);
    await page.waitForSelector('h1', { timeout: 15000 });
    await page.waitForTimeout(150);
    const heading = (await page.textContent('h1')).trim();
    opened.push(`${route} => ${heading}`);
    const crashed = await page.$('.error-state');
    check(`offline: ${route} opens`, heading.length > 0 && !crashed, heading);
  }

  // Arabic, with the Arabic font file that only the saved copy can provide now.
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), ['timber-industrial:preferences', { locale: 'ar', theme: 'dark', numerals: 'arabic' }]);
  await page.goto(BASE + '#/timber');
  await page.reload();
  await page.waitForSelector('h1');
  await page.waitForTimeout(400);
  const arabic = await page.evaluate(async () => {
    await document.fonts.ready;
    const faces = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.weight} ${f.unicodeRange.slice(0, 12)}`);
    return { dir: document.documentElement.dir, lang: document.documentElement.lang, heading: document.querySelector('h1').textContent.trim(), faces };
  });
  check('Arabic opens offline, right to left', arabic.dir === 'rtl' && arabic.lang === 'ar' && /[\u0600-\u06FF]/.test(arabic.heading), JSON.stringify(arabic));
  check('the Arabic font is loaded from the saved copy', arabic.faces.some((f) => /Tajawal/.test(f) && /U\+6/i.test(f)), arabic.faces.join(' | '));

  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), ['timber-industrial:preferences', { locale: 'en', theme: 'dark', numerals: 'western' }]);
  await page.goto(BASE + '#/timber');
  await page.reload();
  await page.waitForSelector('#calc-rectangular-length');

  // Data from before is there, and new data can be saved.
  await tab(page, 3);
  await page.waitForSelector('.calc-saved-item');
  const stillThere = await page.$$eval('.calc-saved-item', (items) => items.map((i) => i.textContent.replace(/\s+/g, ' ').trim()));
  check('the calculation saved while online is there offline', stillThere.length === 1 && /Saved while online/.test(stillThere[0]), stillThere.join(' | '));
  await tab(page, 0);
  for (const [id, value] of [['length', '1000'], ['width', '100'], ['height', '20'], ['quantity', '1'], ['density', '600']]) await page.fill(`#calc-rectangular-${id}`, value);
  const volume = await page.$$eval('.calc-out .readout', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  check('calculations still work offline (1 m x 100 mm x 20 mm = 0.002 m3)', /0\.002/.test(volume), volume);
  await page.fill('#calc-rectangular-save-name', 'Saved offline');
  await page.click('.calc-save button.primary');
  await page.waitForTimeout(400);
  await tab(page, 3);
  await page.waitForFunction(() => document.querySelectorAll('.calc-saved-item').length === 2);
  check('a calculation can be saved while offline', true);

  check('no request failed while offline', failedRequests.length === 0, failedRequests.join('; '));
  check('no script or console error while offline', problems.length === 0, problems.join('; '));

  // Something that needs the network fails in a clear way instead of hanging.
  const outcome = await page.evaluate(async () => {
    try { await fetch('https://api.github.com/'); return 'reached'; } catch (error) { return error.name; }
  });
  check('a request to another site (GitHub) fails fast when offline, it is not answered from the saved copy', outcome === 'TypeError', outcome);

  await context.setOffline(false);

  // --- 4. A newer version: waits until asked, then takes over -----------------------------------------------------
  // Simulate a deployment by changing the version in the served worker; its saved files are the same ones, so the install succeeds.
  const original = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  try {
    const next = original.replace(/const VERSION = "([0-9a-f]{12})"/, 'const VERSION = "ffffffffffff"');
    check('the test could change the worker version', next !== original);
    fs.writeFileSync(path.join(DIST, 'sw.js'), next);
    const found = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.update();
      await new Promise((resolve) => {
        const check = () => (registration.waiting ? resolve() : setTimeout(check, 50));
        check();
      });
      const names = (await caches.keys()).filter((n) => n.startsWith('timber-intel-precache-')).sort();
      return { waiting: registration.waiting.state, active: registration.active.state, names };
    });
    check('the new version installs and waits, the old one keeps running', found.waiting === 'installed' && found.active === 'activated', JSON.stringify(found));
    check('both saved versions exist while waiting', found.names.length === 2 && found.names.includes('timber-intel-precache-ffffffffffff'), found.names.join(','));

    const took = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      // The page's controller changes as soon as the new worker starts activating; its activate step (removing the old files) finishes a moment later.
      await new Promise((resolve) => {
        const poll = () => (registration.active?.state === 'activated' && !registration.waiting ? resolve() : setTimeout(poll, 50));
        poll();
      });
      const names = (await caches.keys()).filter((n) => n.startsWith('timber-intel-precache-'));
      return { names, active: registration.active.state, controlled: Boolean(navigator.serviceWorker.controller) };
    });
    check('when asked, the new version takes over and the old saved files are removed', took.names.length === 1 && took.names[0] === 'timber-intel-precache-ffffffffffff' && took.active === 'activated' && took.controlled, JSON.stringify(took));
    await page.reload();
    await page.waitForSelector('h1');
    check('the app still opens after the update', (await page.title()).includes('Timber'), await page.title());
  } finally {
    fs.writeFileSync(path.join(DIST, 'sw.js'), original);
  }

  // --- 5. Installable -------------------------------------------------------------------------------------------------
  const client = await context.newCDPSession(page);
  const answer = await client.send('Page.getAppManifest');
  const manifestJson = JSON.parse(answer.data || '{}'); // the manifest file as the browser read it
  const { url, errors } = answer;
  check('the browser finds the manifest without errors', errors.length === 0 && Boolean(url), JSON.stringify(errors));
  check('the manifest names the app and opens it as its own window', manifestJson.display === 'standalone' && /Timber/.test(manifestJson.name), JSON.stringify({ keys: Object.keys(answer), n: manifestJson.name, d: manifestJson.display }));
  const installability = await client.send('Page.getInstallabilityErrors');
  check('the browser sees no reason the app cannot be installed', installability.installabilityErrors.length === 0, JSON.stringify(installability.installabilityErrors));

  const icons = await page.evaluate(async () => {
    const links = [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon], link[rel=manifest]')].map((l) => l.href);
    const results = [];
    for (const href of links) { const r = await fetch(href); results.push([href.split('/').pop(), r.status, r.headers.get('content-type')]); }
    return results;
  });
  check('the icons and the manifest are served', icons.length === 4 && icons.every(([, code]) => code === 200), JSON.stringify(icons));
  await page.screenshot({ path: path.join(OUT, 'offline-final.png') });

  await browser.close();
  console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})().catch((error) => { console.error(error); process.exit(1); });
