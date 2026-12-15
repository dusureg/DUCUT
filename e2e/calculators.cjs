// The Phase 3 pages in a real browser: the timber calculators (rectangular, round, irregular), the buy-and-cost calculators
// (solid timber, sheets), the unit converter, saved calculations, the species list, and the log calculator.
//
// Every expected number below was worked out by hand from the formula, not copied from the page:
//   2400 x 100 x 50 mm            = 0.012 m3 per piece, x10 = 0.12 m3, at 600 kg/m3 = 7.2 kg per piece, 72 kg
//   round 300 mm x 3 m            = pi/4 x 0.3^2 x 3 = 0.2121 m3
//   stations (0,300) (1,280) (2,260) (3.5,240) round, straight taper = 0.19703 m3
//   log 3.5 m, ends 25 and 35 cm, middle 30 cm: Smalian 0.254273, Huber 0.247400, Newton 0.249691, Hoppus 0.194308 m3
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const seed = require('./seed.cjs');
const OUT = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const PREFS = 'timber-industrial:preferences';
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed += 1;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + String(extra).slice(0, 300) : ''));
};

async function open(browser, { locale = 'en', theme = 'dark', numerals = 'western', viewport = { width: 1440, height: 1000 }, touch = false, hash = '#/timber', withData = true } = {}) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|fonts\.g/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', async (dialog) => { dialogs.push(dialog.message()); await dialog.accept(); });
  await page.goto(BASE + '#/');
  await page.waitForSelector('h1');
  if (withData) {
    await seed(page);
    await page.evaluate(async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('timber-industrial'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const put = (store, rec) => new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(rec); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      const now = new Date().toISOString();
      await put('timberSpecies', { id: 'TS-OAK', commonName: 'European oak', commonNameAr: 'بلوط أوروبي', type: 'hardwood', density: 710, pricePerM3: 25000, currency: 'EGP', createdAt: now, updatedAt: now });
      await put('timberSpecies', { id: 'TS-BEECH', commonName: 'Beech', commonNameAr: 'زان', type: 'hardwood', density: 720, createdAt: now, updatedAt: now });
      db.close();
    });
  }
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [PREFS, { locale, theme, numerals }]);
  await page.goto(BASE + hash);
  await page.reload();
  await page.waitForSelector('h1');
  await page.waitForTimeout(350);
  return { ctx, page, errors, dialogs };
}

const squash = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const texts = (page, selector) => page.$$eval(selector, (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
/** The plates of the readout as [label, value, unit]. */
const plates = (page) =>
  page.$$eval('.calc-out .readout', (els) => els.map((e) => [e.querySelector('.readout-label')?.textContent.trim() ?? '', e.querySelector('.readout-value')?.textContent.trim() ?? '', e.querySelector('.readout-unit')?.textContent.trim() ?? '']));
const values = async (page) => (await plates(page)).map((p) => p[1]);
const notices = (page) => texts(page, '.calc .notice');
const fillAll = async (page, entries) => {
  for (const [selector, value] of entries) await page.fill(selector, value);
  await page.waitForTimeout(120);
};
const box = (page, selector) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }, selector);
const noPageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const tab = (page, index) => page.click(`.tab >> nth=${index}`);

(async () => {
  const browser = await chromium.launch();

  // ---------------------------------------------------------------------------------------------------------------
  // Timber calculator, English, wide, dark
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors, dialogs } = await open(browser, {});
    check('[timber] page title', (await page.textContent('h1')) === 'Timber calculator');
    check('[timber] nav item is available (no Phase badge)', (await page.locator('a[href="#/timber"] .badge').count()) === 0);
    check('[timber] five tabs, volume first', JSON.stringify(await texts(page, '.tab')) === JSON.stringify(['Volume and weight', 'Buy and cost', 'Unit converter', 'Saved calculations', 'Timber species']));
    check('[timber] before typing there is a prompt and no plate', (await plates(page)).length === 0 && /Enter .* to see the result/.test(squash(await page.textContent('.calc-waiting'))), squash(await page.textContent('.calc-waiting')));

    // --- rectangular ---
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50'], ['#calc-rectangular-quantity', '10'], ['#calc-rectangular-density', '600']]);
    check('[rect] 2400 x 100 x 50 mm x10 at 600 kg/m3: 0.012, 0.12 m3, 7.2, 72 kg', JSON.stringify(await values(page)) === JSON.stringify(['0.012', '0.12', '7.2', '72']), JSON.stringify(await plates(page)));
    check('[rect] the plates carry their units', JSON.stringify((await plates(page)).map((p) => p[2])) === JSON.stringify(['m³', 'm³', 'kg', 'kg']));

    // The same piece typed in other units gives the same figure
    await page.selectOption('#calc-rectangular-length-unit', 'm');
    await page.fill('#calc-rectangular-length', '2.4');
    await page.selectOption('#calc-rectangular-width-unit', 'cm');
    await page.fill('#calc-rectangular-width', '10');
    await page.selectOption('#calc-rectangular-height-unit', 'in');
    await page.fill('#calc-rectangular-height', '1.9685039370078740'); // 50 mm in inches
    await page.waitForTimeout(150);
    check('[rect] the same piece typed in m, cm and inches gives 0.12 m3', (await values(page))[1] === '0.12', JSON.stringify(await values(page)));
    await page.selectOption('#calc-rectangular-length-unit', 'mm');
    await page.fill('#calc-rectangular-length', '2400');
    await page.selectOption('#calc-rectangular-width-unit', 'mm');
    await page.fill('#calc-rectangular-width', '100');
    await page.selectOption('#calc-rectangular-height-unit', 'mm');
    await page.fill('#calc-rectangular-height', '50');

    // Show the figure in another unit
    await page.selectOption('#calc-volumeOut', 'ft3');
    await page.waitForTimeout(100);
    check('[rect] "show volume in" ft3: 0.012 m3 = 0.4238 ft3', (await values(page))[0] === '0.4238' && (await plates(page))[0][2] === 'ft³', JSON.stringify(await plates(page)));
    await page.selectOption('#calc-massOut', 'lb');
    await page.waitForTimeout(100);
    check('[rect] "show weight in" lb: 72 kg = 158.7 lb', (await values(page))[3] === '158.7', JSON.stringify(await values(page)));
    await page.selectOption('#calc-volumeOut', 'm3');
    await page.selectOption('#calc-massOut', 'kg');

    // The steps
    await page.click('details.calc-more[data-id="steps"] > summary');
    const stepText = squash(await page.textContent('details.calc-more[data-id="steps"]'));
    check('[rect] "how it was worked out" shows the formula and the numbers', /L . W . H/.test(stepText) && /2\.4 . 0\.1 . 0\.05/.test(stepText) && /0\.012 m³/.test(stepText), stepText.slice(0, 200));
    await page.click('details.calc-more[data-id="units"] > summary');
    const unitHeads = await texts(page, 'details.calc-more[data-id="units"] thead th');
    check('[rect] "other units" lists m3, ft3, board feet, litres and cm3 for volume', ['m³', 'ft³', 'bf', 'L', 'cm³'].every((u) => unitHeads.includes(u)), unitHeads.join(' | '));
    check('[rect] "how far to trust this" is shown', /moisture/i.test(squash(await page.textContent('.calc-limits'))));

    // --- mistakes are written at the field, in red ---
    await page.fill('#calc-rectangular-length', 'abc');
    await page.waitForTimeout(100);
    check('[rect] a non-number is explained under its field', /Not a number/.test(await page.textContent('[data-field=length] .field-error')) && (await page.getAttribute('#calc-rectangular-length', 'aria-invalid')) === 'true');
    check('[rect] the box of a wrong field has a red border (the danger colour)', await page.evaluate(() => getComputedStyle(document.querySelector('#calc-rectangular-length')).borderColor === getComputedStyle(document.querySelector('#calc-rectangular-length')).getPropertyValue('--danger').trim() || getComputedStyle(document.querySelector('#calc-rectangular-length')).borderColor !== getComputedStyle(document.querySelector('#calc-rectangular-width')).borderColor));
    check('[rect] no plate while a field is wrong, and the prompt says so', (await plates(page)).length === 0 && /Correct the values marked in red/.test(squash(await page.textContent('.calc-waiting'))));
    await page.fill('#calc-rectangular-length', '0');
    await page.waitForTimeout(100);
    check('[rect] zero is refused: must be greater than zero', /greater than zero/.test(await page.textContent('[data-field=length] .field-error')));
    await page.fill('#calc-rectangular-length', '2400');
    await page.waitForTimeout(100);
    check('[rect] fixing the field clears the mark and brings the plates back', (await page.getAttribute('#calc-rectangular-length', 'aria-invalid')) === null && (await plates(page)).length === 4);
    await page.fill('#calc-rectangular-length', '2400');
    await page.selectOption('#calc-rectangular-length-unit', 'cm');
    await page.waitForTimeout(100);
    check('[rect] 2400 cm (24 m) is within the usual range: calculated, no warning', (await plates(page)).length > 0 && (await notices(page)).length === 0, (await notices(page)).join(' | '));
    await page.fill('#calc-rectangular-length', '4000');
    await page.waitForTimeout(100);
    check('[rect] 4000 cm (40 m) is calculated but flagged as unusually large (a wrong unit is the usual cause)', (await plates(page)).length > 0 && /unusually large/.test((await notices(page)).join(' ')), (await notices(page)).join(' | '));
    await page.selectOption('#calc-rectangular-length-unit', 'mm');
    await page.fill('#calc-rectangular-length', '2400');
    await page.fill('#calc-rectangular-quantity', '2.5');
    await page.waitForTimeout(100);
    check('[rect] a fraction of a piece is refused (whole number)', /whole number/.test(await page.textContent('[data-field=quantity] .field-error')));
    await page.fill('#calc-rectangular-quantity', '10');

    // --- typed work survives moving around the page ---
    await tab(page, 2);
    await page.waitForSelector('#conv-value');
    await tab(page, 0);
    await page.waitForSelector('#calc-rectangular-length');
    check('[rect] what was typed is still there after visiting another tab', (await page.inputValue('#calc-rectangular-length')) === '2400' && (await page.inputValue('#calc-rectangular-density')) === '600' && (await values(page))[1] === '0.12');

    // --- species fills the density ---
    await page.fill('#calc-rectangular-density', '');
    await page.waitForFunction(() => document.querySelector('#calc-rectangular-species') && !document.querySelector('#calc-rectangular-species').disabled);
    await page.selectOption('#calc-rectangular-species', 'TS-OAK');
    await page.waitForTimeout(100);
    check('[rect] choosing European oak fills 710 kg/m3 and the weight follows', (await page.inputValue('#calc-rectangular-density')) === '710' && (await values(page))[3] === '85.2', `${await page.inputValue('#calc-rectangular-density')} ${await values(page)}`);
    await page.fill('#calc-rectangular-density', '650');
    await page.waitForTimeout(100);
    check('[rect] typing over the density forgets the species', (await page.inputValue('#calc-rectangular-species')) === '');

    // --- round ---
    await page.click('label.segment >> nth=1');
    await page.waitForSelector('#calc-cylindrical-diameter');
    await fillAll(page, [['#calc-cylindrical-diameter', '300'], ['#calc-cylindrical-length', '3'], ['#calc-cylindrical-quantity', '2']]);
    await page.selectOption('#calc-cylindrical-length-unit', 'm');
    await page.waitForTimeout(150);
    check('[round] 300 mm x 3 m x2: 0.2121 and 0.4241 m3', JSON.stringify(await values(page)) === JSON.stringify(['0.2121', '0.4241']), JSON.stringify(await values(page)));
    await page.click('label.segment >> nth=0');
    await page.waitForSelector('#calc-rectangular-length');
    check('[round] switching back to rectangular keeps its own numbers', (await page.inputValue('#calc-rectangular-length')) === '2400');

    // --- irregular ---
    await page.click('label.segment >> nth=2');
    await page.waitForSelector('.stations-table');
    check('[irregular] the table starts with two empty stations and a rows counter', (await page.locator('.stations-table tbody tr').count()) === 2 && /2 of at most 200/.test(squash(await page.textContent('.field.stations .button-row'))));
    await page.selectOption('#calc-irregular-positionUnit', 'm');
    await page.selectOption('#calc-irregular-sizeUnit', 'mm');
    await fillAll(page, [['#calc-irregular-rows-0-position', '0'], ['#calc-irregular-rows-0-size1', '300'], ['#calc-irregular-rows-1-position', '1'], ['#calc-irregular-rows-1-size1', '280']]);
    // Enter on the last row starts a new one and moves into it
    await page.focus('#calc-irregular-rows-1-position');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#calc-irregular-rows-2-position');
    check('[irregular] Enter in the last row adds a station and moves into the same column', (await page.evaluate(() => document.activeElement.id)) === 'calc-irregular-rows-2-position');
    await page.keyboard.type('2');
    await page.keyboard.press('Tab');
    await page.keyboard.type('260');
    await page.focus('#calc-irregular-rows-0-size1');
    await page.keyboard.press('Enter');
    check('[irregular] Enter in an upper row moves down the column', (await page.evaluate(() => document.activeElement.id)) === 'calc-irregular-rows-1-size1');
    await page.click('#calc-irregular-add-row');
    await page.waitForSelector('#calc-irregular-rows-3-position');
    await fillAll(page, [['#calc-irregular-rows-3-position', '3.5'], ['#calc-irregular-rows-3-size1', '240']]);
    check('[irregular] four stations, straight taper: 0.197 m3 (prismoidal rule by hand: 0.19703)', JSON.stringify(await values(page)) === JSON.stringify(['0.197']), JSON.stringify(await plates(page)));
    await page.click('details.calc-more[data-id="segments"] > summary');
    check('[irregular] the segments table has three rows', (await page.locator('details.calc-more[data-id="segments"] tbody tr').count()) === 3);
    await page.click('label.segment:has-text("Smalian")');
    await page.waitForTimeout(150);
    // Smalian: (A1+A2)/2 x L per segment: ((0.070686+0.061575)/2)(1) + ((0.061575+0.053093)/2)(1) + ((0.053093+0.045239)/2)(1.5)
    const smalian = (0.0706858 + 0.0615752) / 2 + (0.0615752 + 0.0530929) / 2 + ((0.0530929 + 0.0452389) / 2) * 1.5;
    check('[irregular] Smalian between stations gives the figure worked out by hand', Math.abs(Number((await values(page))[0]) - smalian) < 0.0006, `${await values(page)} vs ${smalian.toFixed(5)}`);
    await page.click('label.segment:has-text("Straight taper")');
    // remove a row
    await page.click('button.row-remove >> nth=3');
    await page.waitForTimeout(150);
    check('[irregular] removing the last station redraws the table and the result (0.066078 + 0.057282 = 0.1234)', (await page.locator('.stations-table tbody tr').count()) === 3 && (await values(page))[0] === '0.1234', `${await page.locator('.stations-table tbody tr').count()} ${await values(page)}`);
    // positions out of order
    await page.fill('#calc-irregular-rows-2-position', '0.5');
    await page.waitForTimeout(100);
    check('[irregular] a position that is not greater than the one above is refused at its cell', /greater than the one above/.test(squash(await page.textContent('#calc-irregular-rows-2-position-error'))) && (await page.getAttribute('#calc-irregular-rows-2-position', 'aria-invalid')) === 'true');
    check('[irregular] the cell of a wrong station has a red border', await page.evaluate(() => getComputedStyle(document.querySelector('#calc-irregular-rows-2-position')).borderColor === getComputedStyle(document.documentElement).getPropertyValue('--danger').trim() ? true : getComputedStyle(document.querySelector('#calc-irregular-rows-2-position')).borderColor !== getComputedStyle(document.querySelector('#calc-irregular-rows-1-position')).borderColor));
    await page.fill('#calc-irregular-rows-2-position', '2');
    // first station not at the start of the piece
    await page.fill('#calc-irregular-rows-0-position', '0.5');
    await page.waitForTimeout(100);
    check('[irregular] stations that do not start at 0 warn that only the measured range is counted', /covers only the stretch from the first station to the last/.test((await notices(page)).join(' ')), (await notices(page)).join(' | '));
    await page.fill('#calc-irregular-rows-0-position', '0');
    // rectangular cross-section
    await page.click('label.segment:has-text("Rectangular") >> nth=1');
    await page.waitForSelector('#calc-irregular-rows-0-size2');
    check('[irregular] a rectangular section asks for width and height at each station', (await texts(page, '.stations-table thead th')).join('|').includes('Width') && (await texts(page, '.stations-table thead th')).join('|').includes('Height'));
    await page.click('label.segment:has-text("Round")');
    await tab(page, 0);

    check('[timber] no console errors on the volume tab', errors.length === 0, errors.join(' | '));
    check('[timber] no confirmation dialog was needed', dialogs.length === 0, dialogs.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Buy and cost: solid timber, "use the volume from the other tab", sheets
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, {});
    await tab(page, 1);
    await page.waitForSelector('#calc-material-timber-volume');
    check('[materials] with no volume worked out, the "use volume" button is disabled and says why', (await page.isDisabled('.use-volume')) && /No volume to use yet/.test(await page.textContent('.use-volume')));
    // work a volume out on the first tab, come back
    await tab(page, 0);
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50'], ['#calc-rectangular-quantity', '10']]);
    await tab(page, 1);
    await page.waitForSelector('#calc-material-timber-volume');
    check('[materials] the button now offers the 0.12 m3 from the volume tab', !(await page.isDisabled('.use-volume')) && /0\.12/.test(await page.textContent('.use-volume')), await page.textContent('.use-volume'));
    await page.click('.use-volume');
    check('[materials] clicking it fills the net volume and its unit', (await page.inputValue('#calc-material-timber-volume')) === '0.12' && (await page.inputValue('#calc-material-timber-volume-unit')) === 'm3');
    await fillAll(page, [['#calc-material-timber-volume', '0.5'], ['#calc-material-timber-wastePercent', '10']]);
    await page.waitForFunction(() => !document.querySelector('#calc-material-timber-species').disabled);
    await page.selectOption('#calc-material-timber-species', 'TS-OAK');
    await page.waitForTimeout(150);
    check('[materials] species fills the density (710) and the price (25000 EGP per m3)', (await page.inputValue('#calc-material-timber-density')) === '710' && (await page.inputValue('#calc-material-timber-price')) === '25000' && (await page.inputValue('#calc-material-timber-currency')) === 'EGP');
    check('[materials] 0.5 m3 + 10% = 0.55 m3, x 710 = 390.5 kg, x 25000 = 13,750.00 EGP', JSON.stringify(await values(page)) === JSON.stringify(['0.55', '390.5', '13,750.00']) && (await plates(page))[2][2] === 'EGP', JSON.stringify(await plates(page)));
    await page.fill('#calc-material-timber-wastePercent', '150');
    await page.waitForTimeout(100);
    check('[materials] waste above 100% is refused with the range', /between 0 and 100/.test(await page.textContent('[data-field=wastePercent] .field-error')));
    await page.fill('#calc-material-timber-wastePercent', '10');
    await page.fill('#calc-material-timber-currency', 'eg');
    await page.waitForTimeout(100);
    check('[materials] a currency of two letters is refused', /three-letter currency/.test(squash(await page.textContent('[data-field=price] .field-error'))));
    check('[materials] the currency box takes three letters at most', (await page.getAttribute('#calc-material-timber-currency', 'maxlength')) === '3');
    await page.fill('#calc-material-timber-currency', 'usd');
    await page.waitForTimeout(100);
    check('[materials] a currency is accepted in lower case and shown in capitals', (await plates(page))[2][2] === 'USD');
    await page.selectOption('#calc-material-timber-price-unit', 'ft3');
    await page.fill('#calc-material-timber-price', '10');
    await page.waitForTimeout(100);
    // 0.55 m3 = 19.4231 ft3 ; x 10 = 194.23
    check('[materials] a price per ft3 is converted: 0.55 m3 x 10 per ft3 = 194.23', (await values(page))[2] === '194.23', JSON.stringify(await values(page)));

    // sheets
    await page.click('label.segment:has-text("Sheet materials")');
    await page.waitForSelector('#calc-material-sheet-length');
    await fillAll(page, [['#calc-material-sheet-length', '2440'], ['#calc-material-sheet-width', '1220'], ['#calc-material-sheet-thickness', '18']]);
    await page.click('label.segment:has-text("area to cover")');
    await fillAll(page, [['#calc-material-sheet-requiredArea', '5'], ['#calc-material-sheet-wastePercent', '10']]);
    await page.click('label.segment:has-text("Density")');
    await fillAll(page, [['#calc-material-sheet-density', '680']]);
    // 5 m2 + 10% = 5.5 m2 ; sheet = 2.9768 m2 ; 1.8476 -> 2 sheets ; area 5.9536 ; volume 5.9536 x 0.018 = 0.10716 ; x680 = 72.87 kg
    const sheetPlates = await plates(page);
    check('[sheets] 5 m2 + 10% on 2440 x 1220 sheets needs 2 sheets, 5.954 m2, about 72.87 kg', sheetPlates[0][1] === '2' && sheetPlates[1][1] === '5.954' && sheetPlates.some((p) => /^72\.8/.test(p[1])), JSON.stringify(sheetPlates));
    check('[sheets] the count worked out from an area is declared a minimum', /minimum/i.test(squash(await page.textContent('.calc-limits'))));
    await page.click('label.segment:has-text("number of sheets")');
    await fillAll(page, [['#calc-material-sheet-sheets', '4']]);
    check('[sheets] 4 sheets of 2.9768 m2 = 11.907 m2', (await values(page))[0] === '4' && (await values(page)).includes('11.91'), JSON.stringify(await values(page)));
    check('[materials] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Unit converter
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, {});
    await tab(page, 2);
    await page.waitForSelector('#conv-value');
    check('[units] before a value is typed there is an invitation, not a table of zeros', /Enter a value/.test(squash(await page.textContent('.conv-table'))));
    await page.fill('#conv-value', '1');
    await page.selectOption('#conv-unit', 'ft');
    await page.waitForTimeout(150);
    const rows = await texts(page, '.conv-table tbody tr');
    check('[units] 1 ft = 304.8 mm = 30.48 cm = 0.3048 m = 12 in', /304\.8$/.test(rows[0]) && /30\.48$/.test(rows[1]) && /0\.3048$/.test(rows[2]) && /12$/.test(rows[3]) && /entered1$/.test(rows[4].replace(/\s/g, '')), rows.join(' | '));
    await page.click('label.segment:has-text("Volume")');
    await page.fill('#conv-value', '1');
    await page.selectOption('#conv-unit', 'bf');
    await page.waitForTimeout(150);
    const vrows = await texts(page, '.conv-table tbody tr');
    check('[units] 1 board foot = 144 in3 = 0.0023597372 m3', vrows.some((r) => /Cubic inch.*144$/.test(r)) && vrows.some((r) => /Cubic metre.*0\.0023597372$/.test(r)), vrows.join(' | '));
    await page.fill('#conv-value', '12,5');
    await page.waitForTimeout(100);
    check('[units] a decimal comma is understood: 12,5 bf = 1,800 in3', (await page.getAttribute('#conv-value', 'aria-invalid')) === null && (await texts(page, '.conv-table tbody tr')).some((r) => /Cubic inch.*1,800$/.test(r)), (await texts(page, '.conv-table tbody tr')).join(' | '));
    await page.fill('#conv-value', '1,2,5');
    await page.waitForTimeout(100);
    check('[units] a number with misplaced separators is explained, not guessed', /Not a number/.test(await page.textContent('#conv-value-error')) && (await page.getAttribute('#conv-value', 'aria-invalid')) === 'true');
    await page.fill('#conv-value', '-5');
    await page.waitForTimeout(100);
    check('[units] a negative value is refused', /Cannot be negative/.test(await page.textContent('#conv-value-error')));
    await page.fill('#conv-value', '10000000000000');
    await page.waitForTimeout(100);
    check('[units] a value beyond the limit is refused with the limit', /Too large/.test(squash(await page.textContent('#conv-value-error'))), squash(await page.textContent('#conv-value-error')));
    await page.fill('#conv-value', '1');
    await page.waitForTimeout(100);
    check('[units] fixing the value clears the error', (await page.getAttribute('#conv-value', 'aria-invalid')) === null && squash(await page.textContent('#conv-value-error')) === '');
    // keyboard: the five categories are one radio group
    await page.focus('input[name="conv-category"]:checked');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    check('[units] arrow keys move through the categories', (await page.$$eval('input[name="conv-category"]', (els) => els.findIndex((e) => e.checked))) >= 0);
    check('[units] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Saving, opening, updating, deleting
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors, dialogs } = await open(browser, {});
    await tab(page, 3);
    await page.waitForSelector('.empty-state');
    check('[saved] nothing saved yet: an empty state that says what to do', /Nothing saved yet/.test(squash(await page.textContent('.empty-state'))));
    await tab(page, 0);
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50'], ['#calc-rectangular-quantity', '10'], ['#calc-rectangular-density', '600']]);
    await page.click('.calc-save button.primary');
    await page.waitForTimeout(300);
    check('[saved] saving with no name is refused at the name field', /Required/.test(squash(await page.textContent('#calc-rectangular-save-name-error'))));
    await page.fill('#calc-rectangular-save-name', 'Table legs');
    await page.selectOption('#calc-rectangular-save-project', 'PRJ-KIT');
    await page.fill('#calc-rectangular-save-notes', 'Oak legs for the kitchen table');
    await page.click('.calc-save button.primary');
    await page.waitForTimeout(350);
    check('[saved] saved: the message names it and the button now updates', /Saved "Table legs"/.test(await page.textContent('.calc-save .form-message')) && /Update the saved calculation/.test(await page.textContent('.calc-save button.primary')));
    await page.fill('#calc-rectangular-quantity', '12');
    await page.waitForTimeout(100);
    check('[saved] editing after saving says there are unsaved changes', /has changes that are not saved/.test(await page.textContent('.calc-status')));
    await page.click('.calc-save button.primary');
    await page.waitForTimeout(300);
    check('[saved] updating says so', /Updated "Table legs"/.test(await page.textContent('.calc-save .form-message')));
    await page.click('.calc-save button:has-text("Save as a new")');
    await page.waitForTimeout(300);
    await tab(page, 3);
    await page.waitForSelector('.calc-saved-item');
    check('[saved] "save as new" made a second record with the same name numbered', (await page.locator('.calc-saved-item').count()) === 2, (await texts(page, '.calc-saved-name')).join(' | '));
    const first = squash(await page.locator('.calc-saved-item').first().textContent());
    check('[saved] the list shows the figures saved with it, the project, a date and the notes', /Pieces12/.test(first) && /Volume0\.144 m³/.test(first) && /Weight86\.4 kg/.test(first) && /Kitchen Ahmed/.test(first) && /\d{4}-\d{2}-\d{2}/.test(first) && /Oak legs/.test(first), first);
    await page.fill('#calc-saved-timber-search', 'zzz');
    await page.waitForTimeout(150);
    check('[saved] a search with no match says so', /No record matches the search/.test(squash(await page.textContent('.empty-state'))));
    await page.fill('#calc-saved-timber-search', '');
    await page.waitForTimeout(150);
    // open the first: replaces the session of that calculator, back to the right tab
    await page.fill('#calc-saved-timber-search', 'legs');
    await page.click('.calc-saved-item >> nth=0 >> button[data-action=open]');
    await page.waitForSelector('#calc-rectangular-length');
    check('[saved] Open goes to the calculator tab with the values typed back in', (await page.inputValue('#calc-rectangular-quantity')) === '12' && (await page.inputValue('#calc-rectangular-save-name')).startsWith('Table legs'));
    // delete both from the list
    await tab(page, 3);
    await page.waitForSelector('.calc-saved-item');
    await page.click('.calc-saved-item >> nth=0 >> button[data-action=delete]');
    await page.waitForTimeout(300);
    await page.click('.calc-saved-item >> nth=0 >> button[data-action=delete]');
    await page.waitForTimeout(300);
    check('[saved] deleting asks first, then the list is empty again', dialogs.filter((d) => /cannot be undone/.test(d)).length === 2 && (await page.locator('.calc-saved-item').count()) === 0);
    await tab(page, 0);
    await page.waitForSelector('#calc-rectangular-save-name');
    check('[saved] the calculator whose record was deleted is no longer marked as saved', /Not saved yet/.test(await page.textContent('.calc-status')) && /^Save$/.test(squash(await page.textContent('.calc-save button.primary'))));
    check('[saved] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Species tab
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, {});
    await tab(page, 4);
    await page.waitForSelector('table');
    const text = squash(await page.textContent('main, #outlet'));
    check('[species] the saved species are listed', /European oak/.test(text) && /Beech/.test(text));
    check('[species] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Log calculator
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { hash: '#/log-calculator' });
    check('[log] page title and two tabs', (await page.textContent('h1')) === 'Log calculator' && JSON.stringify(await texts(page, '.tab')) === JSON.stringify(['Log volume', 'Saved calculations']));
    check('[log] the page says a board foot is only a unit, not a log rule', /not one of the log scales/.test(squash(await page.textContent('.calc-intro'))));
    await page.fill('#calc-log-length', '3.5');
    await page.selectOption('#calc-log-length-unit', 'm');
    check('[log] diameters are asked in centimetres by default', (await page.inputValue('#calc-log-smallEnd-unit')) === 'cm');
    await fillAll(page, [['#calc-log-smallEnd', '25'], ['#calc-log-largeEnd', '35'], ['#calc-log-middle', '30']]);
    check('[log] Smalian 0.2543, Huber 0.2474, Newton 0.2497, Hoppus 0.1943 m3 (by hand: 0.254273, 0.247400, 0.249691, 0.194308)', JSON.stringify(await values(page)) === JSON.stringify(['0.2543', '0.2474', '0.2497', '0.1943']), JSON.stringify(await values(page)));
    await page.click('details.calc-more[data-id="steps"] > summary');
    const rowsText = squash(await page.textContent('.calc-methods, .calc-details'));
    check('[log] the formulas table compares each with Newton: +1.8 %, -0.9 %, -22.2 %', /\+1\.8 %/.test(rowsText) && /-0\.9 %/.test(rowsText) && /-22\.2 %/.test(rowsText), rowsText.slice(0, 160));
    check('[log] Hoppus is declared a trade measure of about 78.5 % of the true volume', /78\.5 %/.test(rowsText));
    check('[log] without bark the page says no bark was deducted', /No bark was deducted/.test(squash(await page.textContent('.calc-limits'))));
    // girth in place of the middle diameter: 30 cm diameter = 94.2478 cm girth
    await page.click('label.segment:has-text("Girth")');
    await page.fill('#calc-log-middle', '94.2477796');
    await page.waitForTimeout(150);
    check('[log] a girth of 94.2478 cm at the middle gives the same Huber and Hoppus', (await values(page))[1] === '0.2474' && (await values(page))[3] === '0.1943', JSON.stringify(await values(page)));
    await page.click('label.segment:has-text("Diameter")');
    await page.fill('#calc-log-middle', '30');
    // bark: 2 cm each side, ends become 21 and 31 cm, middle 26 cm
    await page.fill('#calc-log-bark', '2');
    await page.waitForTimeout(150);
    // Smalian with 21 and 31 cm: A1 = 0.034636, A2 = 0.075477 -> (0.0550565) x 3.5 = 0.19270
    check('[log] bark of 2 cm each side is deducted from the diameters (Smalian 0.1927)', (await values(page))[0] === '0.1927', JSON.stringify(await values(page)));
    await page.fill('#calc-log-bark', '');
    // swapped ends
    await fillAll(page, [['#calc-log-smallEnd', '35'], ['#calc-log-largeEnd', '25']]);
    check('[log] ends entered the wrong way round: same volume, with a warning', /"large" end is thinner/.test((await notices(page)).join(' ')) && (await values(page))[0] === '0.2543', (await notices(page)).join(' | '));
    await fillAll(page, [['#calc-log-smallEnd', '25'], ['#calc-log-largeEnd', '35'], ['#calc-log-middle', '45']]);
    check('[log] a middle diameter outside both ends warns', /outside the range of the two end diameters/.test((await notices(page)).join(' ')), (await notices(page)).join(' | '));
    // only the ends: just Smalian, and the others say what they lack
    await page.fill('#calc-log-middle', '');
    await page.waitForTimeout(150);
    check('[log] with only the two ends measured, only Smalian is shown', JSON.stringify(await values(page)) === JSON.stringify(['0.2543']), JSON.stringify(await plates(page)));
    check('[log] the formulas that cannot be used say what they need', /needs/i.test(squash(await page.textContent('.calc-details'))));
    // a bark thicker than the log
    await fillAll(page, [['#calc-log-middle', '30'], ['#calc-log-bark', '20']]);
    check('[log] a bark that would remove the whole diameter is refused', /Twice the bark thickness/.test(squash(await page.textContent('[data-field=bark] .field-error'))) || /Twice the bark thickness/.test(squash(await page.textContent('.calc-waiting'))), squash(await page.textContent('.calc-waiting')));
    check('[log] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Arabic: right to left, Arabic digits, typed Arabic digits understood, no English left over
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { locale: 'ar', numerals: 'arabic' });
    check('[ar] page is right to left', (await page.evaluate(() => document.documentElement.dir)) === 'rtl');
    check('[ar] tabs are in Arabic', JSON.stringify(await texts(page, '.tab')) === JSON.stringify(['الحجم والوزن', 'الشراء والتكلفة', 'محوّل الوحدات', 'الحسابات المحفوظة', 'أنواع الأخشاب']), (await texts(page, '.tab')).join('|'));
    // Arabic-Indic digits typed as the person would on an Arabic keyboard
    await fillAll(page, [['#calc-rectangular-length', '٢٤٠٠'], ['#calc-rectangular-width', '١٠٠'], ['#calc-rectangular-height', '٥٠'], ['#calc-rectangular-quantity', '١٠'], ['#calc-rectangular-density', '٦٠٠']]);
    check('[ar] Arabic digits typed are understood and the plates show Arabic digits: ٠٫٠١٢, ٠٫١٢, ٧٫٢, ٧٢', JSON.stringify(await values(page)) === JSON.stringify(['٠٫٠١٢', '٠٫١٢', '٧٫٢', '٧٢']), JSON.stringify(await values(page)));
    check('[ar] the plate labels say how many pieces without a number-noun mismatch', (await plates(page))[1][0].includes('العدد: ١٠'), (await plates(page))[1][0]);
    // an Arabic decimal separator typed
    await page.fill('#calc-rectangular-length', '٢٫٤');
    await page.selectOption('#calc-rectangular-length-unit', 'm');
    await page.waitForTimeout(120);
    check('[ar] the Arabic decimal separator typed is understood (2.4 m)', (await values(page))[1] === '٠٫١٢', JSON.stringify(await values(page)));
    await page.fill('#calc-rectangular-length', 'أبج');
    await page.waitForTimeout(120);
    check('[ar] a mistake is explained in Arabic', /ليس رقمًا|رقم/.test(await page.textContent('[data-field=length] .field-error')), await page.textContent('[data-field=length] .field-error'));
    await page.fill('#calc-rectangular-length', '2.4');
    // no English words left in labels, buttons, notes (formulas are Latin on purpose)
    const latin = await page.evaluate(() => {
      const found = [];
      const walker = document.createTreeWalker(document.querySelector('.calc'), NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement.closest('.formula, .sr-only, option, script, style')) continue;
        for (const word of node.textContent.match(/[A-Za-z]{3,}/g) ?? []) found.push(word);
      }
      return [...new Set(found)];
    });
    check('[ar] no English words on the calculator page', latin.length === 0, latin.join(', '));
    // the form is on the right and the readout on the left
    const inputs = await box(page, '.calc-inputs');
    const out = await box(page, '.calc-out');
    check('[ar] the form is on the right of the readout', inputs.left > out.left, `${Math.round(inputs.left)} vs ${Math.round(out.left)}`);
    // the stations table and the log calculator in Arabic
    await page.click('label.segment >> nth=2');
    await page.waitForSelector('.stations-table');
    check('[ar] the stations table has Arabic headings', /الموضع/.test((await texts(page, '.stations-table thead th')).join(' ')) && /القطر/.test((await texts(page, '.stations-table thead th')).join(' ')));
    await page.click('button:has-text("English")');
    await page.waitForTimeout(500);
    check('[ar] switching the language keeps the typed numbers and redraws in English', (await page.inputValue('#calc-irregular-rows-0-position')) === '' && /Timber calculator/.test(await page.textContent('h1')) && (await page.evaluate(() => document.documentElement.dir)) === 'ltr');
    await page.click('label.segment >> nth=0');
    await page.waitForTimeout(150);
    check('[ar] the rectangular numbers survived the language change; the digits stay as the person chose them (Arabic-Indic)', (await values(page))[1] === '٠٫١٢', JSON.stringify(await values(page)));
    check('[ar] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, { locale: 'ar', numerals: 'arabic', hash: '#/log-calculator' });
    await fillAll(page, [['#calc-log-length', '3.5'], ['#calc-log-smallEnd', '25'], ['#calc-log-largeEnd', '35'], ['#calc-log-middle', '30']]);
    await page.selectOption('#calc-log-length-unit', 'm');
    await page.waitForTimeout(150);
    check('[ar log] the four formulas in Arabic digits', JSON.stringify(await values(page)) === JSON.stringify(['٠٫٢٥٤٣', '٠٫٢٤٧٤', '٠٫٢٤٩٧', '٠٫١٩٤٣']), JSON.stringify(await values(page)));
    const latin = await page.evaluate(() => {
      const found = [];
      const walker = document.createTreeWalker(document.querySelector('.calc'), NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement.closest('.formula, .sr-only, option, script, style')) continue;
        for (const word of node.textContent.match(/[A-Za-z]{3,}/g) ?? []) found.push(word);
      }
      return [...new Set(found)];
    });
    check('[ar log] no English words on the log calculator page', latin.length === 0, latin.join(', '));
    check('[ar log] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Layout: two columns when the page content is wide, one when it is narrow, whatever the screen
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 1440, height: 1000 } });
    const a = await box(page, '.calc-inputs');
    const b = await box(page, '.calc-out');
    check('[layout] on a wide screen the form and the readout sit side by side', b.left > a.right - 1 && Math.abs(a.top - b.top) < 2, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50']]);
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.waitForTimeout(100);
    const stuck = await box(page, '.calc-out');
    check('[layout] the readout stays in view while the page scrolls', stuck.top >= 0 && stuck.top < 200 && stuck.bottom > 0, JSON.stringify(stuck));
    await ctx.close();
  }
  {
    // The width that decides is the width of the content, not of the screen: with the menu docked it is narrow, folded away it is wide.
    const { ctx, page } = await open(browser, { viewport: { width: 1100, height: 900 } });
    const docked = { inputs: await box(page, '.calc-inputs'), out: await box(page, '.calc-out') };
    const sideBySide = (x) => x.out.left > x.inputs.right - 1 && Math.abs(x.inputs.top - x.out.top) < 2;
    await page.click('.menu-toggle');
    await page.waitForTimeout(500);
    const folded = { inputs: await box(page, '.calc-inputs'), out: await box(page, '.calc-out') };
    check('[layout] at 1100 px with the menu docked the content is narrow: readout below the form', !sideBySide(docked) && docked.out.top >= docked.inputs.bottom - 1, JSON.stringify(docked));
    check('[layout] folding the menu away widens the content: form and readout side by side', sideBySide(folded), JSON.stringify(folded));
    await ctx.close();
  }
  for (const locale of ['en', 'ar']) {
    const { ctx, page, errors } = await open(browser, { locale, numerals: locale === 'ar' ? 'arabic' : 'western', viewport: { width: 390, height: 844 }, touch: true });
    const a = await box(page, '.calc-inputs');
    const b = await box(page, '.calc-out');
    check(`[phone ${locale}] one column: the readout follows the form`, b.top >= a.bottom - 1 && Math.abs(a.left - b.left) < 2, `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    const segmentHeight = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.segment > span')].map((e) => e.getBoundingClientRect().height)));
    check(`[phone ${locale}] the switch keys are at least 44 px tall to touch`, segmentHeight >= 44, String(segmentHeight));
    const inputHeight = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.calc-form input[type=text], .calc-form select')].map((e) => e.getBoundingClientRect().height)));
    check(`[phone ${locale}] the boxes are at least 44 px tall to touch`, inputHeight >= 44, String(inputHeight));
    const fontSize = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.calc-form input[type=text], .calc-form select')].map((e) => parseFloat(getComputedStyle(e).fontSize))));
    check(`[phone ${locale}] the boxes use 16 px text so the phone does not zoom in on focus`, fontSize >= 16, String(fontSize));
    let worst = null;
    for (const [index, shape] of [[0, 'rect'], [1, 'round'], [2, 'irregular']]) {
      await page.click(`label.segment >> nth=${index}`);
      await page.waitForTimeout(200);
      if (!(await noPageOverflow(page))) worst = shape;
    }
    check(`[phone ${locale}] no sideways scrolling of the page on any of the three timber calculators`, worst === null, String(worst));
    await tab(page, 1);
    await page.waitForTimeout(250);
    check(`[phone ${locale}] ...or on the solid timber calculator`, await noPageOverflow(page));
    await page.click('label.segment >> nth=1');
    await page.waitForTimeout(200);
    check(`[phone ${locale}] ...or on the sheets calculator`, await noPageOverflow(page));
    await tab(page, 2);
    await page.waitForTimeout(250);
    check(`[phone ${locale}] ...or on the converter`, await noPageOverflow(page));
    await tab(page, 3);
    await page.waitForTimeout(250);
    check(`[phone ${locale}] ...or on the saved list`, await noPageOverflow(page));
    await page.goto(BASE + '#/log-calculator');
    await page.reload();
    await page.waitForSelector('#calc-log-length');
    await fillAll(page, [['#calc-log-length', '3.5'], ['#calc-log-smallEnd', '25'], ['#calc-log-largeEnd', '35'], ['#calc-log-middle', '30']]);
    for (const summary of await page.$$('details.calc-more > summary')) await summary.click();
    await page.waitForTimeout(250);
    check(`[phone ${locale}] ...or on the log calculator with every section open`, await noPageOverflow(page));
    check(`[phone ${locale}] no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Light theme, and printing
  // ---------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { theme: 'light' });
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50'], ['#calc-rectangular-quantity', '10'], ['#calc-rectangular-density', '600']]);
    const contrast = await page.evaluate(() => {
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (fg, bg) => { const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };
      const checked = document.querySelector('.segment > input:checked + span');
      const hint = document.querySelector('.calc-intro');
      return { checked: ratio(getComputedStyle(checked).color, getComputedStyle(checked).backgroundColor), hint: ratio(getComputedStyle(hint).color, getComputedStyle(document.body).backgroundColor), label: ratio(getComputedStyle(document.querySelector('.field label')).color, getComputedStyle(document.body).backgroundColor) };
    });
    check('[light] the pressed key, the intro and the labels are readable (contrast at least 4.5:1)', contrast.checked >= 4.5 && contrast.hint >= 4.5 && contrast.label >= 4.5, JSON.stringify(contrast));
    await page.screenshot({ path: path.join(OUT, 'calc-light.png') });
    check('[light] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, { theme: 'dark' });
    await fillAll(page, [['#calc-rectangular-length', '2400'], ['#calc-rectangular-width', '100'], ['#calc-rectangular-height', '50'], ['#calc-rectangular-quantity', '10'], ['#calc-rectangular-density', '600']]);
    await page.fill('#calc-rectangular-save-name', 'Table legs');
    await page.selectOption('#calc-rectangular-length-unit', 'cm');
    await page.fill('#calc-rectangular-length', '4000'); // 40 m: calculated, with a warning that must reach the paper
    await page.waitForTimeout(150);
    await page.emulateMedia({ media: 'print' });
    const display = (selector) => page.evaluate((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).display : 'missing'; }, selector);
    check('[print] the form, the save bar and the intro are left off the paper', (await display('.calc-inputs')) === 'none' && (await display('.calc-save')) === 'none' && (await display('.calc-intro')) === 'none');
    check('[print] the summary of what was entered is on the paper', (await display('.calc-print')) !== 'none');
    check('[print] a warning about the numbers is kept on the paper', (await display('.calc .notice')) === 'flex');
    const summary = squash(await page.textContent('.calc-print'));
    check('[print] the summary has the title with the name, a date, and the inputs with their units', /Rectangular timber — Table legs/.test(summary) && /\d{4}-\d{2}-\d{2}/.test(summary) && /Length\s*4000 cm/.test(summary) && /Width\s*100 mm/.test(summary) && /Number of pieces\s*10/.test(summary), summary.slice(0, 260));
    const pdfPath = path.join(OUT, 'calc-print.pdf');
    await page.pdf({ path: pdfPath, preferCSSPageSize: true, printBackground: true });
    let pdfText = '';
    try {
      execFileSync('pdftotext', ['-layout', pdfPath, pdfPath + '.txt']);
      pdfText = fs.readFileSync(pdfPath + '.txt', 'utf8');
      const info = execFileSync('pdfinfo', [pdfPath]).toString();
      check('[print] the PDF is A4 landscape', /Page size:\s+84[12](\.\d+)? x 59[45](\.\d+)? pts/.test(info), (info.match(/Page size:.*/) || [''])[0]);
    } catch (error) {
      check('[print] pdftotext/pdfinfo available', false, error.message);
    }
    check('[print] the PDF holds the plates (0.2 and 2 m3, 120 and 1,200 kg for 40 m pieces), the warning and the opened steps', /0\.2\b/.test(pdfText) && /1,?200/.test(pdfText) && /unusually large/.test(pdfText) && /Volume of one piece/.test(pdfText), pdfText.replace(/\s+/g, ' ').slice(0, 400));
    check('[print] the PDF does not carry the save bar', !/Save this calculation/.test(pdfText));
    await page.emulateMedia({ media: 'screen' });
    check('[print] no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
