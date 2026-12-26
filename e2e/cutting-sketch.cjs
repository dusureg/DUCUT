const { chromium } = require('playwright');
const fs = require('fs');
const { execFileSync } = require('child_process');
const SP = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const PREF = 'timber-industrial:preferences';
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

// The tabs, in order: Parameters, Parts, Results, Saved.
const TAB = { parameters: 0, parts: 1, results: 2, saved: 3 };
const WAIT = { parameters: '.method-group', parts: '#cut-parts-card', results: '#cut-result', saved: '#cut-saved' };
async function openTab(page, name) {
  await page.locator('.tab').nth(TAB[name]).click();
  await page.waitForSelector(WAIT[name]);
}
const activeTab = (page) => page.locator('.tab[aria-selected="true"]').evaluate((el) => [...el.parentElement.children].indexOf(el));
const clean = (text) => text.replace(/\s+/g, ' ').trim();
const summaryRow = async (page, key) => clean(await page.textContent(`#cut-summary tr[data-row="${key}"] td`));
async function setPart(page, row, length, width, quantity) {
  await page.fill(`#cut-part-${row}-length`, String(length));
  await page.fill(`#cut-part-${row}-width`, String(width));
  await page.fill(`#cut-part-${row}-quantity`, String(quantity));
}
async function draw(page) {
  await page.click('#cut-calculate');
  await page.waitForSelector('#cut-summary, #cut-unplaced, .form-message.error');
}
/** The 50-part job from the SketchCut Results screen: 500 x 500 on 2440 x 1220, kerf 3, edge offset 10. */
async function enterCalibrationJob(page) {
  await openTab(page, 'parts');
  await page.click('#cut-clear-rows');
  await setPart(page, 1, 500, 500, 50);
}
async function chooseMethod(page, method) {
  await openTab(page, 'parameters');
  await page.click(`label.method:has(#cut-method-${method})`);
}
async function noSideScroll(page, wait = 700) {
  await page.waitForTimeout(wait); // the font arrives a moment after the page, and the table moves with it
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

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
  await page.waitForSelector('.method-group');
  check('page title is "Cutting sketch"', (await page.textContent('h1')) === 'Cutting sketch');

  // ---------- the three cutting methods come first ----------
  const tabNames = await page.locator('.tab').allTextContents();
  check('four tabs: Parameters, Parts, Results, Saved', tabNames.join('|') === 'Parameters|Parts|Results|Saved', tabNames.join('|'));
  check('the first tab is open and its first card is the cutting method', (await activeTab(page)) === 0 && (await page.evaluate(() => document.querySelector('.tab-panel section.card')?.id)) === 'cut-method-card');
  const radios = await page.locator('input.method-input').evaluateAll((list) => list.map((r) => ({ value: r.value, name: r.name, checked: r.checked })));
  check('three methods in the order By length, By width, Optimal', radios.map((r) => r.value).join() === 'by-length,by-width,optimal' && radios.every((r) => r.name === 'cut-method'), JSON.stringify(radios.map((r) => r.value)));
  check('Optimal is the method chosen at first', radios[2].checked && !radios[0].checked && !radios[1].checked);
  const names = await page.locator('.method-name').allTextContents();
  check('the buttons are named By length, By width, Optimal', names.join('|') === 'By length|By width|Optimal', names.join('|'));
  check('each button is drawn with the pattern of its cuts', (await page.locator('.method .method-icon').count()) === 3 && (await page.locator('.method .mi-first').count()) > 0 && (await page.locator('.method .mi-star').count()) === 1);
  const boxes = await page.locator('.method-card').evaluateAll((list) => list.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left }; }));
  const sheetBox = await page.locator('#cut-sheet-length').boundingBox();
  check('the three buttons are side by side, above the sheet size and in the first screen', boxes.every((b) => Math.abs(b.top - boxes[0].top) < 2 && b.bottom < 900) && boxes[0].left < boxes[1].left && boxes[1].left < boxes[2].left && boxes[0].bottom < sheetBox.y, JSON.stringify(boxes.map((b) => Math.round(b.top))));
  const radioState = () => page.evaluate(() => ({ checked: [...document.querySelectorAll('input.method-input')].filter((r) => r.checked).map((r) => r.value), select: document.querySelector('#cut-algorithm').value }));
  await page.click('label.method:has(#cut-method-by-length)');
  let s = await radioState();
  check('choosing By length selects it and the advanced list follows', s.checked.join() === 'by-length' && s.select === 'by-length', JSON.stringify(s));
  await page.click('label.method:has(#cut-method-by-width)');
  s = await radioState();
  check('choosing By width selects it and the advanced list follows', s.checked.join() === 'by-width' && s.select === 'by-width', JSON.stringify(s));
  await page.focus('#cut-method-by-width');
  await page.keyboard.press('ArrowRight');
  s = await radioState();
  check('the arrow keys move between the methods', s.checked.join() === 'optimal' && s.select === 'optimal', JSON.stringify(s));
  await page.keyboard.press('ArrowLeft');
  s = await radioState();
  check('the left arrow goes back', s.checked.join() === 'by-width', JSON.stringify(s));
  const focusRing = await page.evaluate(() => { const card = document.querySelector('#cut-method-by-width + .method-card'); return getComputedStyle(card).outlineStyle !== 'none' && parseFloat(getComputedStyle(card).outlineWidth) >= 2; });
  check('the focused method shows a keyboard focus ring', focusRing);
  await page.click('#cut-other-methods summary');
  await page.selectOption('#cut-algorithm', 'maxrects-bssf');
  s = await radioState();
  check('a method from "Other methods" unselects the three buttons and says so', s.checked.length === 0 && /Method in use: Free layout/.test(clean(await page.textContent('#cut-method-note'))), clean(await page.textContent('#cut-method-note')));
  await page.selectOption('#cut-algorithm', 'optimal');
  s = await radioState();
  check('choosing Optimal in the list selects its button again', s.checked.join() === 'optimal' && (await page.locator('#cut-method-note').isHidden()));

  // ---------- parts ----------
  await page.click('#cut-calculate');
  await page.waitForSelector('#cut-parts-card');
  check('drawing with no parts opens the Parts tab with a clear message', (await activeTab(page)) === 1 && /at least one part/i.test(await page.textContent('.form-message.error')), await page.textContent('.form-message.error'));
  await page.click('.paste-box summary');
  await page.fill('#cut-paste', LIST + '\nBad line,100');
  await page.click('#cut-paste-apply');
  const pasteMsg = await page.textContent('#cut-paste-message');
  check('paste reports added parts and the bad line', /9 parts added/.test(pasteMsg) && /Line 10/.test(pasteMsg), pasteMsg.replace(/\n/g, ' | '));
  check('table has 9 rows (blank starter row replaced)', (await page.locator('.parts-table tbody tr').count()) === 9);
  const totals = clean(await page.textContent('#cut-totals'));
  check('the totals under the table: 23 parts, 5.864 m2 (cut off, not rounded)', /23/.test(totals) && /5\.864 m²/.test(totals), totals);
  const headings = (await page.locator('.parts-table thead th').allTextContents()).map(clean);
  check('table columns follow SketchCut: #, length, x, width, amount, turn, name', headings.slice(0, 7).join('|') === '#|Length||Width|Amount|May turn|Name', headings.join('|'));

  // ---------- draw (Optimal, the first method) ----------
  await draw(page);
  await page.waitForSelector('.sheet-figure svg');
  check('drawing opens the Results tab', (await activeTab(page)) === 2);
  const sheets = await page.locator('.sheet-figure').count();
  check('sketch drawn for at least one sheet', sheets >= 1, `${sheets} sheet(s)`);
  check('calculation ran in a Web Worker', workerSeen);
  const svgChecks = await page.evaluate(() => {
    const out = [];
    for (const svg of document.querySelectorAll('.sheet-figure svg')) {
      const xml = new XMLSerializer().serializeToString(svg);
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
      out.push({ parseError: !!doc.querySelector('parsererror'), rects: svg.querySelectorAll('rect').length, nan: /NaN|undefined/.test(xml), arabic: xml.includes('باب خزانة') });
    }
    return out;
  });
  check('every SVG parses as valid XML with no NaN', svgChecks.every((c) => !c.parseError && !c.nan), JSON.stringify(svgChecks));
  check('rect count equals placed pieces (23 pieces)', svgChecks.reduce((n, c) => n + c.rects - 3, 0) === 23);
  check('Arabic part name is drawn', svgChecks.some((c) => c.arabic));
  check('no unplaced warning for this list', (await page.locator('#cut-unplaced').count()) === 0);
  const rowKeys = await page.locator('#cut-summary tr').evaluateAll((list) => list.map((r) => r.dataset.row));
  check('the summary table has the figures of the SketchCut Results screen', ['sheetSize', 'sheets', 'sheetArea', 'allSheetsArea', 'cutLength', 'cutCount', 'parts', 'partsArea', 'remains', 'remainsCount', 'waste', 'used'].every((k) => rowKeys.includes(k)), rowKeys.join());
  check('summary: sheets match the drawings, 23 parts, parts area 5.864 m2', (await summaryRow(page, 'sheets')) === String(sheets) && (await summaryRow(page, 'parts')) === '23' && (await summaryRow(page, 'partsArea')) === '5.864 m²');
  check('five readout plates above the table', (await page.locator('.results-plates .readout').count()) === 5);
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

  // ---------- the SketchCut example: 50 parts of 500 x 500, by width ----------
  await enterCalibrationJob(page);
  await chooseMethod(page, 'by-width');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const byWidth = {};
  for (const key of ['sheetSize', 'sheets', 'sheetArea', 'allSheetsArea', 'cutLength', 'cutCount', 'parts', 'partsArea', 'remains', 'remainsCount', 'waste', 'used']) byWidth[key] = await summaryRow(page, key);
  check('50 parts, by width: 7 sheets of 2,440 x 1,220 mm', byWidth.sheets === '7' && byWidth.sheetSize === '2,440 × 1,220 mm', JSON.stringify(byWidth));
  check('areas as SketchCut shows them: sheet 2.976, all sheets 20.837, parts 12.5 m2', byWidth.sheetArea === '2.976 m²' && byWidth.allSheetsArea === '20.837 m²' && byWidth.partsArea === '12.5 m²');
  check('length of cuts 105.735 m and 103 cuts', byWidth.cutLength === '105.735 m' && byWidth.cutCount === '103');
  check('new remains 7.663 m2 in 32 pieces, waste 0.674 m2, 60% used', byWidth.remains === '7.663 m²' && byWidth.remainsCount === '32' && byWidth.waste === '0.674 m²' && byWidth.used === '60%');
  check('the method row names By width', /^By width/.test(await summaryRow(page, 'method')), await summaryRow(page, 'method'));
  const sheet1 = await page.evaluate(() => { const svg = document.querySelector('#cut-sheet-1 svg'); const xml = new XMLSerializer().serializeToString(svg); return { hatched: svg.querySelectorAll('path').length, red: (xml.match(/#c0201a/g) || []).length, sizes: [...svg.querySelectorAll('text')].map((t) => t.textContent) }; });
  check('sheet 1 draws the hatched leftovers with their sizes in red (408 x 1200 and four 500 x 194)', sheet1.hatched >= 5 && sheet1.red >= 5 && ['408', '1,200', '500', '194'].every((v) => sheet1.sizes.includes(v)), JSON.stringify(sheet1.sizes.filter((v) => /^[0-9,]+$/.test(v))));
  check('the last sheet is titled 7/7', /Sheet 7\/7/.test(await page.textContent('#cut-sheet-7 svg')));

  // print layout: the summary page, then one page per sheet
  await page.waitForTimeout(400);
  await page.emulateMedia({ media: 'print' });
  check('print view hides the sidebar', await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).display === 'none'));
  const pdf = SP + '/sketch.pdf';
  await page.pdf({ path: pdf, landscape: true, printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'screen' });
  try {
    const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }))[1]);
    const firstPage = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-layout', pdf, '-'], { encoding: 'utf8' });
    check('printed: one summary page, then one page per sheet (8 pages for 7 sheets)', pages === 8, String(pages));
    check('the printed summary page holds the whole table', /105\.735 m/.test(firstPage) && /Layouts tried/.test(firstPage));
  } catch (error) {
    check('printed pages (needs poppler-utils: pdfinfo and pdftotext)', false, error.message);
  }

  // By length: a different, real layout
  await chooseMethod(page, 'by-length');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const byLength = { sheets: await summaryRow(page, 'sheets'), cutLength: await summaryRow(page, 'cutLength'), cutCount: await summaryRow(page, 'cutCount'), remains: await summaryRow(page, 'remains'), method: await summaryRow(page, 'method') };
  check('by length gives its own layout (7 sheets, 107.231 m, 91 cuts, 7.658 m2 remains)', byLength.sheets === '7' && byLength.cutLength === '107.231 m' && byLength.cutCount === '91' && byLength.remains === '7.658 m²', JSON.stringify(byLength));
  check('the method row names By length', /^By length/.test(byLength.method), byLength.method);
  // Optimal: never worse than either
  await chooseMethod(page, 'optimal');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const optimal = { sheets: Number(await summaryRow(page, 'sheets')), cutLength: await summaryRow(page, 'cutLength'), tried: Number(await summaryRow(page, 'tried')) };
  check('optimal: 7 sheets, cuts no longer than by width, and it tried more layouts', optimal.sheets === 7 && optimal.cutLength === '105.735 m' && optimal.tried > 8, JSON.stringify(optimal));
  // another method from the advanced list
  await openTab(page, 'parameters');
  await page.click('#cut-other-methods summary');
  await page.selectOption('#cut-algorithm', 'guillotine-sas');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  check('a method from the advanced list draws and is named in the result', /^Guillotine/.test(await summaryRow(page, 'method')) && (await summaryRow(page, 'sheets')) === '7', await summaryRow(page, 'method'));
  // starting corner
  await chooseMethod(page, 'by-width');
  await page.click('#cut-corner-bottom-right');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const leftoverSide = await page.evaluate(() => {
    const svg = document.querySelector('#cut-sheet-1 svg');
    const box = svg.getBoundingClientRect();
    const label = [...svg.querySelectorAll('text')].find((t) => t.textContent === '408');
    if (!label) return null;
    const r = label.getBoundingClientRect();
    return (r.left + r.right) / 2 < (box.left + box.right) / 2 ? 'left' : 'right';
  });
  check('starting in the bottom-right corner puts the 408 mm leftover on the left (top-left puts it on the right)', leftoverSide === 'left', String(leftoverSide));
  check('the figures do not depend on the corner (7 sheets, 105.735 m)', (await summaryRow(page, 'sheets')) === '7' && (await summaryRow(page, 'cutLength')) === '105.735 m');
  await openTab(page, 'parameters');
  await page.click('#cut-corner-top-left');

  // ---------- save, reload, open ----------
  await openTab(page, 'parameters');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  await page.fill('#cut-save-name', 'Fifty panels');
  await page.click('#cut-save');
  await page.waitForSelector('#cut-save-card .form-message.success');
  await openTab(page, 'saved');
  check('saved layout is listed', /Fifty panels/.test(await page.textContent('#cut-saved')));
  // make it look like a layout saved before the cut analysis existed
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('timber-industrial');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('cuttingLayouts', 'readwrite');
      const store = tx.objectStore('cuttingLayouts');
      const all = store.getAll();
      all.onsuccess = () => {
        for (const record of all.result) {
          for (const sheet of record.result.sheets) { delete sheet.cuts; delete sheet.remnants; }
          for (const key of ['edgeToEdge', 'cutCount', 'cutLength', 'remnantCount', 'remnantArea', 'scrapArea']) delete record.result.stats[key];
          delete record.result.requestedAlgorithm;
          delete record.result.variant;
          store.put(record);
        }
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await page.waitForSelector('.method-group');
  check('after reload the page starts from its defaults (an unsaved entry is not kept)', (await page.locator('.sheet-figure').count()) === 0 && (await page.inputValue('#cut-sheet-length')) === '2440');
  await openTab(page, 'saved');
  await page.waitForSelector('#cut-saved .saved-list li');
  await page.click('#cut-saved .saved-list li button');
  await page.waitForSelector('#cut-summary');
  check('opening a saved layout goes to its results', (await activeTab(page)) === 2 && (await page.locator('.sheet-figure').count()) === 7);
  check('an older saved layout gets its cut figures when opened (105.735 m, 32 remains)', (await summaryRow(page, 'cutLength')) === '105.735 m' && (await summaryRow(page, 'remainsCount')) === '32' && (await summaryRow(page, 'remains')) === '7.663 m²', await summaryRow(page, 'cutLength'));
  await openTab(page, 'parts');
  check('opening restores the parts table and the method', (await page.inputValue('#cut-part-1-quantity')) === '50' && (await page.locator('.parts-table tbody tr').count()) === 1);
  await openTab(page, 'parameters');
  check('opening restores the method (By width)', (await radioState()).checked.join() === 'by-width');

  // ---------- problems in the entries ----------
  await openTab(page, 'parts');
  await page.fill('#cut-part-1-length', '3000');
  await page.fill('#cut-part-1-width', '2000');
  await draw(page);
  await page.waitForSelector('#cut-unplaced');
  check('oversize part is listed as unplaced', /larger than the usable sheet/.test(await page.textContent('#cut-unplaced')), clean(await page.textContent('#cut-unplaced')).slice(0, 120));
  await openTab(page, 'parts');
  await page.fill('#cut-part-1-length', 'abc');
  await draw(page);
  await page.waitForSelector('.form-message.error');
  check('non-numeric input stays on the Parts tab with a field-level message', (await activeTab(page)) === 1 && /Length \(row 1\): not a number/.test(await page.textContent('.form-message.error')), await page.textContent('.form-message.error'));
  await page.fill('#cut-part-1-length', '٧٢٠');
  await page.fill('#cut-part-1-width', '٥٦٠');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  check('Arabic-Indic digits are accepted', (await page.locator('#cut-unplaced').count()) === 0 && (await summaryRow(page, 'parts')) === '50');
  await openTab(page, 'parameters');
  await page.fill('#cut-kerf', 'x');
  await draw(page);
  await page.waitForSelector('.form-message.error');
  check('a problem in the sheet settings keeps the Parameters tab open', (await activeTab(page)) === 0 && /Blade width, the saw kerf: not a number/.test(await page.textContent('.form-message.error')), await page.textContent('.form-message.error'));
  await page.fill('#cut-kerf', '3');

  // ---------- out of date ----------
  await openTab(page, 'results');
  check('out-of-date note hidden right after calculating', await page.locator('#cut-stale').isHidden());
  await openTab(page, 'parameters');
  await page.fill('#cut-kerf', '5');
  await openTab(page, 'results');
  check('editing an input marks the result as out of date', await page.locator('#cut-stale').isVisible());
  await openTab(page, 'parameters');
  await page.fill('#cut-kerf', '3');
  await openTab(page, 'results');
  check('putting the value back clears the out-of-date note', await page.locator('#cut-stale').isHidden());

  // ---------- Arabic ----------
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'ar', theme: 'light', numerals: 'arabic' })), PREF);
  await page.reload();
  await page.waitForSelector('.method-group');
  check('Arabic UI is right-to-left with the Arabic title', (await page.evaluate(() => document.documentElement.dir)) === 'rtl' && (await page.textContent('h1')) === 'كروكي القص');
  const arNames = await page.locator('.method-name').allTextContents();
  check('the three methods in Arabic: بالطول، بالعرض، الأمثل (By length first, on the right)', arNames.join('|') === 'بالطول|بالعرض|الأمثل', arNames.join('|'));
  const arBoxes = await page.locator('.method-card').evaluateAll((list) => list.map((el) => el.getBoundingClientRect().left));
  check('in Arabic the first method is on the right', arBoxes[0] > arBoxes[1] && arBoxes[1] > arBoxes[2]);
  check('the corner picker stays left to right (corners are places on the sheet)', (await page.getAttribute('.corner-picker', 'dir')) === 'ltr');
  await page.screenshot({ path: SP + '/shot-ar-parameters.png', fullPage: true });
  await enterCalibrationJob(page);
  await chooseMethod(page, 'by-width');
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const arCut = await summaryRow(page, 'cutLength');
  check('Arabic result shows Arabic digits: 105.735 m', /١٠٥[٫.]٧٣٥/.test(arCut), arCut);
  const english = await page.evaluate(() => [...(document.querySelector('main.content')?.innerText ?? '').matchAll(/[A-Za-z]{3,}/g)].map((m) => m[0]));
  // The language button says "English" on purpose; SketchCut is the name of the reference app; PDF, CSV, JSON and SVG are file formats.
  const allowed = new Set(['English', 'SketchCut', 'PDF', 'CSV', 'JSON', 'SVG']);
  check('no English words left on the Arabic Results page', english.filter((w) => !allowed.has(w)).length === 0, [...new Set(english)].join(' '));
  await page.screenshot({ path: SP + '/shot-ar-results.png', fullPage: false });
  check('Arabic results: no sideways page scroll', await noSideScroll(page));

  // ---------- dark theme ----------
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'en', theme: 'dark', numerals: 'western' })), PREF);
  await page.reload();
  await page.waitForSelector('.method-group');
  await page.screenshot({ path: SP + '/shot-dark.png', fullPage: true });
  const selectedBorder = await page.evaluate(() => getComputedStyle(document.querySelector('#cut-method-optimal + .method-card')).borderColor);
  const plainBorder = await page.evaluate(() => getComputedStyle(document.querySelector('#cut-method-by-length + .method-card')).borderColor);
  check('dark theme: the chosen method has a different border from the others', selectedBorder !== plainBorder, `${selectedBorder} vs ${plainBorder}`);


  // ---------- units: every size has its own unit ----------
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'en', theme: 'light', numerals: 'western' })), PREF);
  await page.reload();
  await page.waitForSelector('.method-group');
  const SIZE_IDS = ['sheet-length', 'sheet-width', 'kerf', 'margin', 'min-remnant'];
  const unitsOf = async (ids) => Promise.all(ids.map((id) => page.inputValue(`#cut-${id}-unit`)));
  check('every size on the Parameters tab has a unit list, and it starts in mm', (await unitsOf(SIZE_IDS)).join() === 'mm,mm,mm,mm,mm', (await unitsOf(SIZE_IDS)).join());
  check('the list offers mm, cm, m, in and ft', (await page.locator('#cut-kerf-unit option').allTextContents()).join() === 'mm,cm,m,in,ft');
  await page.selectOption('#cut-kerf-unit', 'in');
  await page.fill('#cut-kerf', '1/8');
  check('a size in another unit shows what it comes to in millimetres (1/8 in = 3.175 mm)', clean(await page.textContent('#cut-kerf-hint')) === '= 3.175 mm', clean(await page.textContent('#cut-kerf-hint')));
  await page.selectOption('#cut-kerf-unit', 'mm');
  check('in millimetres there is nothing to add', clean(await page.textContent('#cut-kerf-hint')) === '');
  await page.fill('#cut-kerf', '3');

  await openTab(page, 'parts');
  check('the Parts table has a unit list on the length and on the width of each part', (await page.locator('#cut-part-1-length-unit').count()) === 1 && (await page.locator('#cut-part-1-width-unit').count()) === 1);
  await page.fill('#cut-part-1-width', '60cm');
  await page.locator('#cut-part-1-width').blur();
  check('typing the unit after the number (60cm) moves it into the list', (await page.inputValue('#cut-part-1-width')) === '60' && (await page.inputValue('#cut-part-1-width-unit')) === 'cm');
  await page.fill('#cut-part-1-length', `5'3"`);
  await page.locator('#cut-part-1-length').blur();
  check('feet and inches (5\'3") become 63 in', (await page.inputValue('#cut-part-1-length')) === '63' && (await page.inputValue('#cut-part-1-length-unit')) === 'in', `${await page.inputValue('#cut-part-1-length')} ${await page.inputValue('#cut-part-1-length-unit')}`);
  await page.fill('#cut-part-1-length', '1 1/2');
  check('a mixed fraction (1 1/2 in) is read: 38.1 mm', /38\.1 mm/.test((await page.getAttribute('#cut-part-1-length', 'title')) ?? ''), (await page.getAttribute('#cut-part-1-length', 'title')) ?? '');
  await page.click('#cut-add-row');
  check('a new row starts in the units of the row above it', (await page.inputValue('#cut-part-2-length-unit')) === 'in' && (await page.inputValue('#cut-part-2-width-unit')) === 'cm');
  await page.click('#cut-clear-rows');
  check('clearing the parts keeps the units of the last row', (await page.inputValue('#cut-part-1-length-unit')) === 'in' && (await page.inputValue('#cut-part-1-width-unit')) === 'cm');
  const sheetLine = clean(await page.textContent('#cut-parts-sheet'));
  check('the Parts tab names the sheet with its units', sheetLine === 'Sheet: 2440 mm × 1220 mm', sheetLine);

  // A job typed in inches gives the same cutting as the same job typed in millimetres.
  const figures = async () => ({ sheets: await summaryRow(page, 'sheets'), cutLength: await summaryRow(page, 'cutLength'), cutCount: await summaryRow(page, 'cutCount'), remains: await summaryRow(page, 'remains'), used: await summaryRow(page, 'parts') });
  const setUnit = async (id, value, unit) => { await page.selectOption(`#cut-${id}-unit`, unit); await page.fill(`#cut-${id}`, value); };
  await openTab(page, 'parameters');
  await chooseMethod(page, 'by-width');
  await setUnit('sheet-length', '96', 'in');
  await setUnit('sheet-width', '48', 'in');
  await setUnit('kerf', '1/8', 'in');
  await setUnit('margin', '3/8', 'in');
  await openTab(page, 'parts');
  await page.selectOption('#cut-part-1-length-unit', 'in');
  await page.selectOption('#cut-part-1-width-unit', 'in');
  await setPart(page, 1, 20, 10, 12);
  const sheetLineIn = clean(await page.textContent('#cut-parts-sheet'));
  check('the Parts tab shows an inch sheet with its millimetres', sheetLineIn === 'Sheet: 96 in × 48 in = 2,438.4 × 1,219.2 mm', sheetLineIn);
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const inchJob = await figures();
  await openTab(page, 'parameters');
  await setUnit('sheet-length', '2438.4', 'mm');
  await setUnit('sheet-width', '1219.2', 'mm');
  await setUnit('kerf', '3.175', 'mm');
  await setUnit('margin', '9.525', 'mm');
  await openTab(page, 'parts');
  await page.selectOption('#cut-part-1-length-unit', 'mm');
  await page.selectOption('#cut-part-1-width-unit', 'mm');
  await setPart(page, 1, 508, 254, 12);
  await draw(page);
  await page.waitForSelector('#cut-summary');
  const metricJob = await figures();
  check('a job typed in inches gives exactly the cutting of the same job in millimetres', JSON.stringify(inchJob) === JSON.stringify(metricJob) && inchJob.used === '12', `${JSON.stringify(inchJob)} vs ${JSON.stringify(metricJob)}`);
  await openTab(page, 'results');
  check('the drawn result is up to date', await page.locator('#cut-stale').isHidden());
  await openTab(page, 'parameters');
  await page.selectOption('#cut-kerf-unit', 'cm');
  await openTab(page, 'results');
  check('changing only a unit makes the drawn result out of date (3.175 cm is not 3.175 mm)', await page.locator('#cut-stale').isVisible());
  await openTab(page, 'parameters');
  await page.selectOption('#cut-kerf-unit', 'mm');
  await openTab(page, 'results');
  check('putting the unit back clears the note', await page.locator('#cut-stale').isHidden());

  // Sizes above 100 m are refused as a probable wrong unit.
  await openTab(page, 'parts');
  await page.selectOption('#cut-part-1-length-unit', 'm');
  await page.fill('#cut-part-1-length', '500');
  await draw(page);
  await page.waitForSelector('.form-message.error');
  check('a size of 500 m is refused with a hint to check the unit', /larger than 100 m\. Check the unit/.test(await page.textContent('.form-message.error')), await page.textContent('.form-message.error'));
  await page.selectOption('#cut-part-1-length-unit', 'mm');
  await page.fill('#cut-part-1-length', '508');

  // A saved layout comes back in the units it was typed in.
  await openTab(page, 'parameters');
  await setUnit('sheet-length', '96', 'in');
  await setUnit('sheet-width', '48', 'in');
  await setUnit('kerf', '1/8', 'in');
  await setUnit('margin', '3/8', 'in');
  await openTab(page, 'parts');
  await page.selectOption('#cut-part-1-length-unit', 'in');
  await page.selectOption('#cut-part-1-width-unit', 'in');
  await setPart(page, 1, 20, 10, 12);
  await draw(page);
  await page.waitForSelector('#cut-summary');
  await page.fill('#cut-save-name', 'Inch job');
  await page.click('#cut-save');
  await page.waitForSelector('#cut-save-card .form-message.success');
  await page.reload();
  await page.waitForSelector('.method-group');
  await openTab(page, 'saved');
  await page.waitForSelector('#cut-saved .saved-list li');
  await page.locator('#cut-saved .saved-list li', { hasText: 'Inch job' }).locator('button').first().click();
  await page.waitForSelector('#cut-summary');
  check('a saved layout shows the same figures when it is opened', JSON.stringify(await figures()) === JSON.stringify(inchJob), JSON.stringify(await figures()));
  await openTab(page, 'parameters');
  check('it opens with the sheet, the blade and the offset in inches', JSON.stringify([await page.inputValue('#cut-sheet-length'), ...(await unitsOf(SIZE_IDS))]) === JSON.stringify(['96', 'in', 'in', 'in', 'in', 'mm']), JSON.stringify([await page.inputValue('#cut-sheet-length'), ...(await unitsOf(SIZE_IDS))]));
  check('and the blade as it was typed (1/8)', (await page.inputValue('#cut-kerf')) === '1/8' && (await page.inputValue('#cut-margin')) === '3/8');
  await openTab(page, 'parts');
  check('and the part as it was typed (20 in x 10 in)', JSON.stringify([await page.inputValue('#cut-part-1-length'), await page.inputValue('#cut-part-1-length-unit'), await page.inputValue('#cut-part-1-width'), await page.inputValue('#cut-part-1-width-unit')]) === JSON.stringify(['20', 'in', '10', 'in']));
  await openTab(page, 'results');
  check('opening it does not mark it out of date', await page.locator('#cut-stale').isHidden());

  // The unit chosen in Settings is where every size starts.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'en', theme: 'light', numerals: 'western', unit: 'in' })), PREF);
  await page.reload();
  await page.waitForSelector('.method-group');
  check('with inches chosen in Settings the sketch starts as a 96 in x 48 in sheet', JSON.stringify([await page.inputValue('#cut-sheet-length'), await page.inputValue('#cut-sheet-width'), ...(await unitsOf(SIZE_IDS))]) === JSON.stringify(['96', '48', 'in', 'in', 'in', 'in', 'in']), JSON.stringify([await page.inputValue('#cut-sheet-length'), ...(await unitsOf(SIZE_IDS))]));
  check('with the blade, the offset and the smallest leftover in inches too (1/8, 3/8, 4)', JSON.stringify([await page.inputValue('#cut-kerf'), await page.inputValue('#cut-margin'), await page.inputValue('#cut-min-remnant')]) === JSON.stringify(['1/8', '3/8', '4']));
  await openTab(page, 'parts');
  check('and the first part starts in inches', (await page.inputValue('#cut-part-1-length-unit')) === 'in' && (await page.inputValue('#cut-part-1-width-unit')) === 'in');
  await page.goto(BASE + '#/timber');
  await page.waitForSelector('#calc-rectangular-length-unit');
  check('the timber calculator starts its lengths in inches', JSON.stringify(await Promise.all(['length', 'width', 'height'].map((k) => page.inputValue(`#calc-rectangular-${k}-unit`)))) === '["in","in","in"]');
  await page.goto(BASE + '#/log-calculator');
  await page.waitForSelector('#calc-log-length-unit');
  check('and so does the log calculator, which otherwise uses m and cm', (await page.inputValue('#calc-log-length-unit')) === 'in');
  // Through the Settings page: choose feet, save, and the untouched sketch follows.
  await page.goto(BASE + '#/settings');
  await page.waitForSelector('#pref-unit');
  check('Settings lists the usual unit of each tool and the five units', (await page.locator('#pref-unit option').allTextContents()).join('|') === 'The usual unit of each tool|Millimetres (mm)|Centimetres (cm)|Metres (m)|Inches (in)|Feet (ft)');
  await page.selectOption('#pref-unit', 'ft');
  await page.click('form.card.form button[type="submit"]');
  await page.waitForTimeout(400);
  await page.goto(BASE + '#/cutting-optimization');
  await openTab(page, 'parameters'); // the page opens on the tab that was open when it was left
  check('after saving feet in Settings the untouched sketch starts in feet (8 ft x 4 ft)', JSON.stringify([await page.inputValue('#cut-sheet-length'), await page.inputValue('#cut-sheet-width'), await page.inputValue('#cut-sheet-length-unit')]) === JSON.stringify(['8', '4', 'ft']));
  // Back to the usual units for the rest of the run.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'en', theme: 'light', numerals: 'western' })), PREF);
  await page.reload();
  await page.waitForSelector('.method-group');
  check('with "the usual unit of each tool" the sketch is back in millimetres', (await page.inputValue('#cut-sheet-length')) === '2440' && (await page.inputValue('#cut-sheet-length-unit')) === 'mm');

  // ---------- phone ----------
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ locale: 'en', theme: 'light', numerals: 'western' })), PREF);
  const mobile = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
  const mp = await mobile.newPage();
  mp.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
  await mp.goto(BASE + '#/cutting-optimization');
  await mp.waitForSelector('.method-group');
  check('phone: Parameters has no sideways page scroll', await noSideScroll(mp));
  const phoneBoxes = await mp.locator('.method-card').evaluateAll((list) => list.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }));
  check('phone: the three methods sit in one row and are all in the first screen', phoneBoxes.every((b) => Math.abs(b.top - phoneBoxes[0].top) < 2 && b.bottom < 800 && b.left >= 0 && b.right <= 390), JSON.stringify(phoneBoxes.map((b) => [Math.round(b.left), Math.round(b.right)])));
  await mp.click('label.method:has(#cut-method-by-width)');
  check('phone: the sentence of the chosen method is shown under the buttons', /across the sheet width/.test(clean(await mp.textContent('#cut-method-chosen'))), clean(await mp.textContent('#cut-method-chosen')));
  await openTab(mp, 'parts');
  await setPart(mp, 1, 500, 500, 50);
  check('phone: Parts has no sideways page scroll', await noSideScroll(mp));
  const stacked = await mp.evaluate(() => { const w = document.querySelector('.parts-table').closest('.table-wrap'); return { rows: getComputedStyle(document.querySelector('.parts-table tbody tr')).display, scrolls: w.scrollWidth > w.clientWidth + 1 }; });
  check('phone: each part is a block of two lines, so the table does not need to scroll', stacked.rows === 'grid' && stacked.scrolls === false, JSON.stringify(stacked));
  const boxWidths = await mp.evaluate(() => ['#cut-part-1-length', '#cut-part-1-width', '#cut-part-1-quantity'].map((sel) => Math.round(document.querySelector(sel).getBoundingClientRect().width)));
  check('phone: the length, width and amount boxes are wide enough to read a size like 2438.5', boxWidths.every((w) => w >= 56), boxWidths.join(','));
  check('phone: the length and the width sit on the same line, the amount below them', await mp.evaluate(() => { const top = (sel) => document.querySelector(sel).getBoundingClientRect().top; return Math.abs(top('#cut-part-1-length') - top('#cut-part-1-width')) < 2 && top('#cut-part-1-quantity') > top('#cut-part-1-length') + 30; }));
  check('phone: the unit lists are still there and usable', (await mp.locator('#cut-part-1-length-unit').isVisible()) && (await mp.locator('#cut-part-1-width-unit').isVisible()));
  await draw(mp);
  await mp.waitForSelector('#cut-summary');
  check('phone: Results has no sideways page scroll', await noSideScroll(mp));
  check('phone: the length of cuts fits its readout plate on one line', await mp.evaluate(() => { const line = document.querySelectorAll('.results-plates .readout-line')[1]; return line.getBoundingClientRect().height < 50; }));
  await mp.screenshot({ path: SP + '/shot-phone-results.png' });

  check('no console or page errors', errors.length === 0, errors.join(' || '));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
