const { chromium } = require('playwright');
const fs = require('fs');
const SP = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + extra : '')); };

const LIST = `Side panel,720,560,2
Top/bottom,800,560,2,no
Shelf,764,520,3
Door,716,396,4,no
Back panel,716,796,1
Drawer front,396,150,6
Strip,2000,60,2,no
Plinth,1800,100,1
باب خزانة,700,350,2`;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/.test(m.text())) errors.push('console: ' + m.text()); });
  let workerSeen = false;
  page.on('worker', () => { workerSeen = true; });

  await page.goto(BASE + '#/cutting-optimization');
  await page.waitForSelector('h1');
  check('page title is "Cutting sketch"', (await page.textContent('h1')) === 'Cutting sketch');

  // empty submit shows a clear message and no result
  await page.click('#cut-calculate');
  const emptyMsg = await page.textContent('.form-message.error');
  check('empty list is rejected with a message', /at least one part/i.test(emptyMsg), emptyMsg);

  // paste a list
  await page.click('.paste-box summary');
  await page.fill('#cut-paste', LIST + '\nBad line,100');
  await page.click('#cut-paste-apply');
  const pasteMsg = await page.textContent('#cut-paste-message');
  check('paste reports added parts and the bad line', /9 parts added/.test(pasteMsg) && /Line 10/.test(pasteMsg), pasteMsg.replace(/\n/g, ' | '));
  const rowCount = await page.locator('.parts-table tbody tr').count();
  check('table has 9 rows (blank starter row replaced)', rowCount === 9, String(rowCount));

  // calculate
  await page.click('#cut-calculate');
  await page.waitForSelector('.sheet-figure svg');
  const sheets = await page.locator('.sheet-figure').count();
  const stats = (await page.textContent('.stats')).replace(/\s+/g, ' ');
  check('sketch drawn for at least one sheet', sheets >= 1, `${sheets} sheet(s); ${stats}`);
  check('calculation ran in a Web Worker', workerSeen);

  // SVG validity: serialise and re-parse as XML
  const svgChecks = await page.evaluate(() => {
    const out = [];
    for (const svg of document.querySelectorAll('.sheet-figure svg')) {
      const xml = new XMLSerializer().serializeToString(svg);
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
      out.push({ parseError: !!doc.querySelector('parsererror'), rects: svg.querySelectorAll('rect').length, texts: svg.querySelectorAll('text').length, nan: /NaN|undefined/.test(xml), arabic: xml.includes('باب خزانة') });
    }
    return out;
  });
  check('every SVG parses as valid XML with no NaN', svgChecks.every((s) => !s.parseError && !s.nan), JSON.stringify(svgChecks));
  const totalPlaced = svgChecks.reduce((n, s) => n + s.rects - 3, 0);
  check('rect count equals placed pieces (23 pieces)', totalPlaced === 23, String(totalPlaced));
  check('Arabic part name is drawn', svgChecks.some((s) => s.arabic));
  check('no unplaced warning for this list', (await page.locator('#cut-unplaced').count()) === 0);

  await page.locator('#cut-result').screenshot({ path: SP + '/shot-en.png' });

  // downloads
  const [dlSvg] = await Promise.all([page.waitForEvent('download'), page.click('#cut-sheet-1 figcaption button')]);
  const svgText = fs.readFileSync(await dlSvg.path(), 'utf8');
  check('SVG download is a standalone file', svgText.startsWith('<?xml') && svgText.includes('xmlns="http://www.w3.org/2000/svg"') && dlSvg.suggestedFilename() === 'cutting-sheet-1.svg', dlSvg.suggestedFilename());
  const [dlCsv] = await Promise.all([page.waitForEvent('download'), page.click('#cut-csv')]);
  const csv = fs.readFileSync(await dlCsv.path(), 'utf8');
  check('CSV download has 23 data rows', csv.trim().split(/\r?\n/).length === 24, csv.split(/\r?\n/)[0]);
  const [dlJson] = await Promise.all([page.waitForEvent('download'), page.click('#cut-json')]);
  const job = JSON.parse(fs.readFileSync(await dlJson.path(), 'utf8'));
  check('JSON download holds input and result', job.format === 'timber-industrial-cutting-job' && job.result.stats.placedCount === 23);

  // save, reload, open
  await page.fill('#cut-save-name', 'Kitchen base units');
  await page.click('#cut-save');
  await page.waitForSelector('#cut-saved .saved-list li');
  check('saved layout is listed', /Kitchen base units/.test(await page.textContent('#cut-saved')));
  await page.reload();
  await page.waitForSelector('#cut-saved .saved-list li');
  check('after reload the default state is back (state is not persisted unsaved)', (await page.locator('.sheet-figure').count()) === 0);
  await page.click('#cut-saved .saved-list li button');
  await page.waitForSelector('.sheet-figure svg');
  check('opening a saved layout restores inputs and sketch', (await page.locator('.parts-table tbody tr').count()) === 9 && (await page.locator('.sheet-figure').count()) === sheets);

  // a too-large part is reported
  await page.fill('#cut-part-1-length', '3000');
  await page.fill('#cut-part-1-width', '2000');
  await page.click('#cut-calculate');
  await page.waitForSelector('#cut-unplaced');
  check('oversize part is listed as unplaced', /larger than the usable sheet/.test(await page.textContent('#cut-unplaced')), (await page.textContent('#cut-unplaced')).replace(/\s+/g, ' ').slice(0, 120));
  await page.fill('#cut-part-1-length', 'abc');
  await page.click('#cut-calculate');
  check('non-numeric input gives a field-level message', /Length \(mm\) \(row 1\): not a number/.test(await page.textContent('.form-message.error')), await page.textContent('.form-message.error'));
  await page.fill('#cut-part-1-length', '٧٢٠');
  await page.fill('#cut-part-1-width', '٥٦٠');
  await page.click('#cut-calculate');
  await page.waitForSelector('#cut-unplaced', { state: 'detached' });
  check('Arabic-Indic digits are accepted', (await page.locator('#cut-unplaced').count()) === 0);
  check('stale note hidden right after calculating', await page.locator('#cut-stale').isHidden());
  await page.fill('#cut-kerf', '5');
  check('editing an input marks the sketch as out of date', await page.locator('#cut-stale').isVisible());
  await page.fill('#cut-kerf', '3');
  check('putting the value back clears the out-of-date note', await page.locator('#cut-stale').isHidden());

  // print layout: one page per sheet
  await page.emulateMedia({ media: 'print' });
  const sidebarHidden = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).display === 'none');
  check('print view hides the sidebar', sidebarHidden);
  await page.pdf({ path: SP + '/sketch.pdf', landscape: true, printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });

  // Arabic UI
  await page.evaluate(() => localStorage.setItem('timber-industrial:preferences', JSON.stringify({ locale: 'ar', theme: 'light', numerals: 'arabic' })));
  await page.reload();
  await page.waitForSelector('.sheet-figure svg, #cut-calculate');
  await page.click('#cut-saved .saved-list li button');
  await page.waitForSelector('.sheet-figure svg');
  const dir = await page.evaluate(() => document.documentElement.dir);
  check('Arabic UI is right-to-left with the Arabic title', dir === 'rtl' && (await page.textContent('h1')) === 'كروكي القص', dir);
  await page.screenshot({ path: SP + '/shot-ar-full.png', fullPage: false });
  await page.locator('#cut-result').screenshot({ path: SP + '/shot-ar.png' });

  // dark theme
  await page.evaluate(() => localStorage.setItem('timber-industrial:preferences', JSON.stringify({ locale: 'en', theme: 'dark', numerals: 'western' })));
  await page.reload();
  await page.click('#cut-saved .saved-list li button');
  await page.waitForSelector('.sheet-figure svg');
  await page.screenshot({ path: SP + '/shot-dark.png' });

  // mobile width
  const mobile = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
  const mp = await mobile.newPage();
  await mp.goto(BASE + '#/cutting-optimization');
  await mp.waitForSelector('h1');
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('mobile width has no page-level horizontal scroll', !overflow);

  check('no console or page errors', errors.length === 0, errors.join(' || '));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
