const { chromium } = require('playwright');
const seed = require('./seed.cjs');
const SP = require('./out-dir.cjs');
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed += 1; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + extra : '')); };
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|fonts\.g/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());

  await page.goto(BASE + '#/');
  await page.waitForSelector('h1');
  await seed(page);
  await page.goto(BASE + '#/parts-management');
  await page.reload();
  await page.waitForSelector('#pick-project');

  check('parts page title', (await page.textContent('h1')) === 'Parts management');
  check('nav marks the page as available (no Phase badge)', (await page.locator('a[href="#/parts-management"] .badge').count()) === 0);

  // project without a code
  await page.selectOption('#pick-project', { label: 'No code project' });
  await page.waitForSelector('.warning[role=alert]');
  check('project without code shows the warning', /no code yet/i.test(await page.textContent('.warning[role=alert]')));
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('#outlet').getByLabel('Name', { exact: false }).first().fill('X');
  await page.locator('#outlet').getByLabel('Length (mm)').fill('100');
  await page.locator('#outlet').getByLabel('Width (mm)').first().fill('100');
  await page.locator('#outlet').getByLabel('Thickness (mm)').first().fill('18');
  await page.locator('#outlet').getByLabel('Material', { exact: false }).first().selectOption({ label: 'Birch ply 18 (Plywood)' });
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(300);
  const formText = (await page.locator('.entity-form').textContent()).replace(/\s+/g, ' ');
  check('saving a part into a project without code is refused with a message', /no code yet/i.test(formText), formText.slice(-160));

  // the real project
  await page.selectOption('#pick-project', { label: 'Kitchen Ahmed (KIT)' });
  await page.waitForTimeout(300);
  check('no warning for a project with a code', (await page.locator('.warning[role=alert]').count()) === 0);
  const addPart = async (name, l, w, t, q, grain) => {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.locator('#outlet').getByLabel('Name', { exact: false }).first().fill(name);
    await page.locator('#outlet').getByLabel('Length (mm)').fill(String(l));
    await page.locator('#outlet').getByLabel('Width (mm)').first().fill(String(w));
    await page.locator('#outlet').getByLabel('Thickness (mm)').first().fill(String(t));
    await page.locator('#outlet').getByLabel('Quantity').fill(String(q));
    await page.locator('#outlet').getByLabel('Material', { exact: false }).first().selectOption({ label: 'Birch ply 18 (Plywood)' });
    if (grain) await page.locator('#outlet').getByLabel('Grain direction').selectOption(grain);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(400);
  };
  await addPart('Side panel', 720, 560, 18, 4, 'along');
  let rows = await page.locator('table.entity-table tbody tr, .entity-list tbody tr').allTextContents().catch(() => []);
  const body = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('first part gets code KIT-001', /KIT-001/.test(body));
  await addPart('Side panel', 720, 560, 18, 4, 'along');
  const body2 = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('second part gets code KIT-002', /KIT-002/.test(body2));
  check('identical lines are reported as duplicates', (await page.locator('section[aria-label="Duplicate parts"]').count()) === 1);
  await page.locator('section[aria-label="Duplicate parts"] button').click();
  await page.waitForTimeout(600);
  const body3 = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('merge removes KIT-002 and keeps KIT-001 with quantity 8', !/KIT-002/.test(body3) && /KIT-001/.test(body3) && /\b8\b/.test(body3));
  check('duplicates panel is gone after the merge', (await page.locator('section[aria-label="Duplicate parts"]').count()) === 0);
  await addPart('Top', 800, 560, 18, 1, '');
  const body4 = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('a deleted code is not reissued: next part is KIT-003', /KIT-003/.test(body4) && !/KIT-002/.test(body4));

  // summary
  const summary = (await page.textContent('section[aria-label="Summary"]')).replace(/\s+/g, ' ');
  check('summary counts 2 lines and 9 pieces', /Part lines: 2/.test(summary) && /Pieces: 9/.test(summary), summary.slice(0, 120));
  // area: 8 * 0.4032 + 0.448 = 3.6736
  check('summary area is 3.674 m²', /3\.674 m²/.test(summary), summary.match(/Finished area: [^ ]+ [^ ]+/)?.[0]);

  // CSV import via the list's own button
  await page.setInputFiles('input[type=file][accept*="csv"]', SP + '/fx/parts.csv');
  await page.waitForTimeout(800);
  const afterCsv = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('CSV import adds KIT-004 and KIT-005', /KIT-004/.test(afterCsv) && /KIT-005/.test(afterCsv), afterCsv.match(/Imported[^.]*\./)?.[0]);

  // Excel import
  await page.setInputFiles('#parts-file', SP + '/fx/bad.xlsx');
  await page.waitForSelector('section:has(#parts-file) .notice.error');
  const badText = (await page.textContent('section:has(#parts-file) .notice.error')).replace(/\s+/g, ' ');
  check('bad Excel: nothing imported, error names sheet row 3 and the material', /Row 3/.test(badText) && /Nonexistent board/.test(badText) && /Nothing was imported/.test(badText), badText.slice(0, 220));
  await page.selectOption('#parts-default-band', { label: 'ABS oak 22x2' });
  await page.setInputFiles('#parts-file', SP + '/fx/good.xlsx');
  await page.waitForSelector('section:has(#parts-file) .notice.success');
  const goodText = (await page.textContent('section:has(#parts-file) .notice.success')).replace(/\s+/g, ' ');
  check('good Excel imports 3 lines', /Imported 3 part lines/.test(goodText), goodText);
  await page.waitForFunction(() => /KIT-008/.test(document.querySelector('main').textContent), null, { timeout: 8000 }).catch(() => {});
  const afterXlsx = (await page.textContent('main')).replace(/\s+/g, ' ');
  check('Excel rows got KIT-006..KIT-008', /KIT-006/.test(afterXlsx) && /KIT-007/.test(afterXlsx) && /KIT-008/.test(afterXlsx));
  check('Arabic part name survived the import', /باب خزانة/.test(afterXlsx));
  // JSON import
  await page.setInputFiles('#parts-file', SP + '/fx/parts.json');
  await page.waitForSelector('section:has(#parts-file) .notice.success');
  const jsonText = (await page.textContent('section:has(#parts-file) .notice.success')).replace(/\s+/g, ' ');
  check('JSON imports 2 lines', /Imported 2 part lines/.test(jsonText), jsonText);
  // checks panel: Back panel is MDF 12 -> ok; part with thickness mismatch? none expected
  const checksPanel = await page.locator('section[aria-label="Data checks"]').count();
  check('no data-check problems for consistent data', checksPanel === 0, String(checksPanel));

  // bulk edit
  await page.locator('#outlet').getByLabel('Select all', { exact: false }).first().check();
  const bulkVisible = await page.locator('.bulk-panel').count();
  check('bulk panel appears when rows are selected', bulkVisible === 1);

  // hand-off to the cutting sketch
  const sketchButtons = page.locator('button.open-sketch');
  const nJobs = await sketchButtons.count();
  check('cutting jobs: one per material and thickness (Birch 18, MDF 12)', nJobs === 2, String(nJobs));
  await sketchButtons.first().click();
  await page.waitForSelector('#cut-calculate');
  const handoffMsg = (await page.textContent('.form-message.success')).replace(/\s+/g, ' ');
  check('sketch page opens with the hand-off message', /Loaded/.test(handoffMsg) && /part lines/.test(handoffMsg), handoffMsg);
  check('sketch page opens on Parameters, with the three cutting methods first', (await page.locator('.tab[aria-selected="true"]').textContent()) === 'Parameters' && (await page.locator('input.method-input').count()) === 3 && (await page.evaluate(() => document.querySelector('.tab-panel section.card')?.id)) === 'cut-method-card');
  const sheetL = await page.inputValue('#cut-sheet-length').catch(() => null);
  check('sheet size from the material (2440)', sheetL === '2440', String(sheetL));
  await page.locator('.tab').nth(1).click();
  await page.waitForSelector('.parts-table');
  const rowsInSketch = await page.locator('.parts-table tbody tr').count();
  check('sketch has the part rows', rowsInSketch >= 5, String(rowsInSketch));
  await page.click('#cut-calculate');
  await page.waitForSelector('.sheet-figure svg', { timeout: 15000 });
  check('the sketch can be calculated from the hand-off', (await page.locator('.sheet-figure').count()) >= 1);
  // hand-off is one-time
  await page.goto(BASE + '#/parts-management');
  await page.goto(BASE + '#/cutting-optimization');
  await page.waitForSelector('.tab');
  check('hand-off is not applied twice', (await page.locator('.form-message.success').count()) === 0 || !/Loaded/.test(await page.locator('.form-message.success').first().textContent()));

  await page.screenshot({ path: SP + '/p4-parts.png', fullPage: false });
  check('no page or console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
