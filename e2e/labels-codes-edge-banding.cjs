const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const seed = require('./seed.cjs');
const { seedParts } = seed;
const boundsCheck = require('./bounds.cjs');
const SP = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed += 1; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + String(extra).slice(0, 260) : '')); };
const text = async (page, sel = 'main') => (await page.textContent(sel)).replace(/\s+/g, ' ');
const strays = async (page) => (await page.evaluate(() => document.body.innerText)).match(/\b(null|undefined|NaN)\b|\[object|\b(?:lbl|pt|eb|cl|code|cut|id)\.[A-Za-z]{3,}/g) || [];
const decode = (...files) => JSON.parse(execFileSync('python3', [__dirname + '/decode.py', ...files]).toString());


(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|fonts\.g/.test(m.text())) errors.push('console: ' + m.text()); });
  let lastDialog = null;
  page.on('dialog', async (d) => { lastDialog = d.message(); await d.accept(); });

  await page.goto(BASE + '#/'); await page.waitForSelector('h1');
  await seed(page); await seedParts(page);

  /* ---------------- cut list report ---------------- */
  await page.goto(BASE + '#/cut-list'); await page.reload(); await page.waitForSelector('#pick-project');
  await page.selectOption('#pick-project', { label: 'Kitchen Ahmed (KIT)' });
  await page.waitForSelector('.report-group');
  const groups = await page.locator('.report-group h2').allTextContents();
  check('report groups by material and thickness', groups.length === 2 && groups[0].startsWith('Birch ply 18') && groups[1].startsWith('MDF 12'), groups.join(' | '));
  const rep = await text(page);
  check('report totals: 5 lines, 21 pieces', /Part lines: 5/.test(rep) && /Pieces: 21/.test(rep), rep.match(/Part lines: \d+Pieces: \d+/)?.[0]);
  check('edge text in the report', /N\+S PVC white 22x1/.test(rep) && /E ABS oak 22x2/.test(rep));
  const dlCsv = page.waitForEvent('download');
  await page.click('#cl-csv');
  const csvFile = await dlCsv; const csvPath = SP + '/dl-' + csvFile.suggestedFilename(); await csvFile.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8');
  check('CSV file name is the project code', csvFile.suggestedFilename() === 'KIT.csv', csvFile.suggestedFilename());
  check('CSV has BOM, English header and 5 rows', csv.charCodeAt(0) === 0xfeff && csv.split(/\r?\n/)[0].includes('code,name,material,thickness') && csv.trim().split(/\r?\n/).length === 6, csv.split(/\r?\n/).slice(0, 3).join(' // '));
  check('CSV holds Arabic name and cut sizes', csv.includes('باب خزانة') && csv.includes('KIT-001,Side panel,Birch ply 18,18,720,560,720,560,4,along,top,Oak,PVC white 22x1,PVC white 22x1,,,Base units'), csv.split(/\r?\n/)[1]);
  const dlJson = page.waitForEvent('download');
  await page.click('#cl-json');
  const jf = await dlJson; await jf.saveAs(SP + '/dl-cl.json');
  const j = JSON.parse(fs.readFileSync(SP + '/dl-cl.json', 'utf8'));
  check('JSON export names format and has 5 parts', j.format === 'ducut-cutlist' && j.parts.length === 5 && j.project.code === 'KIT', JSON.stringify(j.project));
  // cut list filter
  await page.selectOption('#pick-cutlist', { label: 'Base units' }).catch(async () => { await page.locator('select').nth(1).selectOption({ label: 'Base units' }); });
  await page.waitForTimeout(400);
  const rep2 = await text(page);
  check('cut list filter shows only its parts (2 lines, 5 pieces)', /Part lines: 2/.test(rep2) && /Pieces: 5/.test(rep2), rep2.match(/Part lines: \d+Pieces: \d+/)?.[0]);
  const dl2 = page.waitForEvent('download'); await page.click('#cl-csv'); const f2 = await dl2;
  check('CSV file name includes the cut list', f2.suggestedFilename() === 'KIT-Base-units.csv', f2.suggestedFilename());
  await page.getByRole('tab', { name: 'Cut lists' }).click().catch(() => {});
  await page.waitForTimeout(500);
  check('cut lists tab lists the seeded cut list', /Base units/.test(await text(page)));
  await page.screenshot({ path: SP + '/p4-cutlist.png' });
  check('cut list page: no stray null/undefined/NaN/keys in the text', (await strays(page)).length === 0, (await strays(page)).join(','));

  /* ---------------- identification: labels ---------------- */
  await page.goto(BASE + '#/identification'); await page.waitForSelector('#pick-project');
  await page.selectOption('#pick-project', { label: 'Kitchen Ahmed (KIT)' });
  await page.waitForSelector('#lbl-preview svg');
  let idText = await text(page);
  check('labels: 21 pieces in total, 21 pages in roll mode', /Labels: 21/.test(idText) && /Pages: 21/.test(idText), idText.match(/Labels: \d+Pages: \d+/)?.[0]);
  const previewCount = await page.locator('#lbl-preview svg').count();
  check('preview shows the first 6 labels (the longest code is already among them)', previewCount === 6, previewCount);
  check('piece codes are listed per part', /KIT-001-01 … KIT-001-04/.test(idText) && /KIT-010-01 … KIT-010-12/.test(idText));
  check('the long name does not produce a warning-free overflow: no BARCODE warnings at standard size', (await page.locator('#lbl-warnings').count()) === 0, await page.locator('#lbl-warnings').textContent().catch(() => ''));
  await page.selectOption('#lbl-mode', 'sheet');
  idText = await text(page);
  check('sheet mode: 4 per page, 6 pages', /Pages: 6/.test(idText) && /Per page: 4/.test(idText), idText.match(/Labels: \d+Pages: \d+Per page: \d+/)?.[0]);
  await page.selectOption('#lbl-mode', 'roll');
  // untick the 12-piece shelf
  await page.locator('tbody tr', { hasText: 'KIT-010' }).locator('input[type=checkbox]').uncheck();
  idText = await text(page);
  check('unticking a part removes its pieces (9 labels)', /Labels: 9(?!\d)/.test(idText), idText.match(/Labels: \d+/)?.[0]);
  await page.locator('tbody tr', { hasText: 'KIT-010' }).locator('input[type=checkbox]').check();
  // custom size
  await page.selectOption('#lbl-template', 'custom');
  await page.fill('#lbl-width', '25'); 
  check('custom size out of range shows an error and no labels', (await page.locator('#lbl-preview').count()) === 0 && /must be between/.test(await text(page)));
  await page.fill('#lbl-width', '80'); await page.fill('#lbl-height', '50');
  await page.waitForSelector('#lbl-preview svg');
  check('custom 80 x 50 label is drawn', /width="80mm"/.test(await page.locator('#lbl-preview svg').first().evaluate((e) => e.outerHTML)));
  // mini template -> qr only; with the very long code there should be no warnings
  await page.selectOption('#lbl-template', 'mini');
  await page.waitForSelector('#lbl-preview svg');
  const miniWarn = await page.locator('#lbl-warnings').textContent().catch(() => '');
  console.log('INFO  mini template warnings: ' + (miniWarn || 'none').replace(/\s+/g, ' ').slice(0, 300));
  await page.selectOption('#lbl-template', 'standard');
  await page.selectOption('#lbl-codes', 'both');

  await boundsCheck(page, check, 'en');
  // ---- print: stub window.print, build PDF from the print layout and decode it ----
  await page.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints += 1; }; });
  await page.click('#lbl-print');
  await page.waitForTimeout(400);
  const printInfo = await page.evaluate(() => ({
    prints: window.__prints,
    pages: document.querySelectorAll('#label-print .label-page').length,
    svgs: document.querySelectorAll('#label-print svg').length,
    cls: document.body.classList.contains('printing-labels'),
    css: document.getElementById('label-print-style')?.textContent.split('\n')[0],
  }));
  check('print builds 21 label pages with the right @page size', printInfo.prints === 1 && printInfo.pages === 21 && printInfo.svgs === 21 && printInfo.cls && printInfo.css === '@page { size: 100mm 60mm; margin: 0; }', JSON.stringify(printInfo));
  await page.emulateMedia({ media: 'print' });
  const appInPrint = await page.evaluate(() => getComputedStyle(document.getElementById('app')).display);
  check('the app itself is hidden while printing labels', appInPrint === 'none', appInPrint);
  await page.pdf({ path: SP + '/labels-roll.pdf', preferCSSPageSize: true, printBackground: true });
  const cleaned = await page.evaluate(() => ({ host: !!document.getElementById('label-print'), style: !!document.getElementById('label-print-style'), cls: document.body.classList.contains('printing-labels') }));
  check('after printing (afterprint event) the label container, style and class are removed', !cleaned.host && !cleaned.style && !cleaned.cls, JSON.stringify(cleaned));
  const info = execFileSync('pdfinfo', [SP + '/labels-roll.pdf']).toString();
  const pagesInPdf = Number(info.match(/Pages:\s+(\d+)/)[1]);
  const size = info.match(/Page size:\s+([\d.]+) x ([\d.]+) pts/);
  const mmW = Number(size[1]) / 72 * 25.4, mmH = Number(size[2]) / 72 * 25.4;
  check('PDF has 21 pages of 100 x 60 mm', pagesInPdf === 21 && Math.abs(mmW - 100) < 0.5 && Math.abs(mmH - 60) < 0.5, `${pagesInPdf} pages ${mmW.toFixed(1)} x ${mmH.toFixed(1)} mm`);
  execFileSync('pdftoppm', ['-r', '300', '-png', '-f', '1', '-l', '2', SP + '/labels-roll.pdf', SP + '/pdf-label']);
  const files = fs.readdirSync(SP).filter((f) => /^pdf-label-.*\.png$/.test(f)).sort().map((f) => SP + '/' + f);
  const dec = decode(...files);
  const p1 = dec[0].codes.map((c) => c.join(':'));
  check('page 1 of the PDF decodes to QR and Code128 of KIT-001-01', p1.includes('QR Code:KIT-001-01') && p1.includes('Code 128:KIT-001-01'), p1.join(', '));
  const p2 = dec[1].codes.map((c) => c.join(':'));
  check('page 2 decodes to KIT-001-02', p2.includes('QR Code:KIT-001-02') && p2.includes('Code 128:KIT-001-02'), p2.join(', '));
  await page.emulateMedia({ media: 'screen' });

  // sheet mode PDF
  await page.selectOption('#lbl-mode', 'sheet');
  await page.click('#lbl-print'); await page.waitForTimeout(300);
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: SP + '/labels-sheet.pdf', preferCSSPageSize: true, printBackground: true });
  const info2 = execFileSync('pdfinfo', [SP + '/labels-sheet.pdf']).toString();
  const sz2 = info2.match(/Page size:\s+([\d.]+) x ([\d.]+) pts/);
  check('A4 sheet PDF: 6 pages of A4', Number(info2.match(/Pages:\s+(\d+)/)[1]) === 6 && Math.abs(Number(sz2[1]) - 595.3) < 2 && Math.abs(Number(sz2[2]) - 841.9) < 2, `${info2.match(/Pages:\s+(\d+)/)[1]} pages ${sz2[1]} x ${sz2[2]}`);
  execFileSync('pdftoppm', ['-r', '300', '-png', '-f', '1', '-l', '1', SP + '/labels-sheet.pdf', SP + '/pdf-sheet']);
  const decSheet = decode(SP + '/pdf-sheet-1.png')[0].codes.map((c) => c.join(':'));
  const wanted = ['KIT-001-01', 'KIT-001-02', 'KIT-001-03', 'KIT-001-04'];
  check('sheet page 1 decodes all four labels (QR and barcode)', wanted.every((w) => decSheet.includes('QR Code:' + w) && decSheet.includes('Code 128:' + w)), decSheet.join(', '));
  await page.emulateMedia({ media: 'screen' });
  await page.selectOption('#lbl-mode', 'roll');

  // ---- piece list CSV ----
  const dlp = page.waitForEvent('download'); await page.click('#lbl-csv'); const pf = await dlp; await pf.saveAs(SP + '/dl-pieces.csv');
  const pcsv = fs.readFileSync(SP + '/dl-pieces.csv', 'utf8').trim().split(/\r?\n/);
  check('piece CSV: header + 21 rows, codes unique', pcsv.length === 22 && new Set(pcsv.slice(1).map((l) => l.split(',')[0])).size === 21 && pcsv[1].startsWith('KIT-001-01,KIT-001,1,4,KIT,Side panel'), pcsv[1]);

  // ---- lookup ----
  const look = async (code) => { await page.fill('#lbl-lookup', code); await page.press('#lbl-lookup', 'Enter'); await page.waitForTimeout(250); return text(page, '#lbl-found'); };
  let r = await look('kit-001-02');
  check('lookup finds a piece (case-insensitive) with its label', /KIT-001-02/.test(r) && /Side panel/.test(r) && /piece 2 of 4/.test(r) && (await page.locator('#lbl-found svg').count()) === 1, r);
  r = await look('KIT-010-07');
  check('lookup finds piece 7 of 12', /KIT-010-07/.test(r) && /piece 7 of 12/.test(r), r);
  r = await look('KIT-001-5');
  check('piece number beyond the quantity is refused', /no piece with this number/.test(r), r);
  r = await look('KIT-001-2');
  check('unpadded number is refused (strict padding)', /no piece with this number/.test(r), r);
  r = await look('KIT-099-01');
  check('unknown part is reported', /No part has this code/.test(r), r);
  r = await look('   ');
  check('empty lookup asks for a code', /Enter or scan/.test(r), r);
  r = await look('  KIT-003-02\r\n');
  check('scanner whitespace is ignored', /KIT-003-02/.test(r) && /Back/.test(r), r);
  await page.click('#lbl-svg-one').catch(() => {});
  await page.screenshot({ path: SP + '/p4-identification.png', fullPage: true });
  check('identification page: no stray null/undefined/NaN/keys in the text', (await strays(page)).length === 0, (await strays(page)).join(','));

  /* ---------------- barcode and QR tool pages ---------------- */
  await page.goto(BASE + '#/barcode'); await page.waitForSelector('#code-text');
  check('barcode page asks for text first', /Enter the text/.test(await text(page)));
  await page.fill('#code-text', 'KIT-001-01');
  await page.waitForSelector('.code-frame svg');
  await page.locator('.code-frame').screenshot({ path: SP + '/code-barcode.png' });
  await page.fill('#code-text', 'باب');
  check('non-ASCII text is refused with a message', /Only printable ASCII/.test(await text(page)) && (await page.locator('.code-frame').count()) === 0);
  await page.fill('#code-text', 'KIT-001-01');
  await page.fill('#code-width', '10');
  check('barcode size out of range is refused', /must be 20–200 mm wide/.test(await text(page)), (await text(page)).match(/The barcode must[^.]*\./)?.[0]);
  await page.fill('#code-width', '60');
  const dlb = page.waitForEvent('download'); await page.click('#code-svg'); const bf = await dlb; await bf.saveAs(SP + '/dl-barcode.svg');
  const bsvg = fs.readFileSync(SP + '/dl-barcode.svg', 'utf8');
  check('SVG download is a standalone svg file', bsvg.startsWith('<?xml') && bsvg.includes('<svg') && bf.suggestedFilename() === 'barcode-KIT-001-01.svg', bf.suggestedFilename());
  const hi = await browser.newContext({ viewport: { width: 600, height: 300 }, deviceScaleFactor: 4 });
  const hp = await hi.newPage();
  await hp.goto('file://' + SP + '/dl-barcode.svg');
  await hp.screenshot({ path: SP + '/code-barcode.png' });
  await hi.close();
  const decB = decode(SP + '/code-barcode.png')[0].codes.map((c) => c.join(':'));
  check('the downloaded barcode SVG (rendered at 4x) decodes to the typed text', decB.includes('Code 128:KIT-001-01'), decB.join(', '));
  await page.fill('#code-text', 'A'.repeat(81).slice(0, 81));
  check('text over 80 characters cannot be typed (maxlength)', (await page.inputValue('#code-text')).length === 80);

  await page.goto(BASE + '#/qr'); await page.waitForSelector('#code-text');
  await page.fill('#code-text', 'https://example.com/p?id=KIT-001-01&x=1');
  await page.selectOption('#code-level', 'H');
  await page.waitForSelector('.code-frame svg');
  await page.locator('.code-frame').screenshot({ path: SP + '/code-qr.png' });
  const decQ = decode(SP + '/code-qr.png')[0].codes.map((c) => c.join(':'));
  check('QR page picture decodes to the typed URL (level H)', decQ.includes('QR Code:https://example.com/p?id=KIT-001-01&x=1'), decQ.join(', '));
  await page.fill('#code-size', '10');
  await page.fill('#code-text', 'KIT-001-01-EXTRA-LONG-CODE-0123456789');
  check('QR page: no stray text', (await strays(page)).length === 0, (await strays(page)).join(','));
  check('dense QR gets a warning', /smallest square/.test(await text(page)), (await text(page)).slice(0, 200));

  /* ---------------- edge banding ---------------- */
  await page.goto(BASE + '#/edge-banding'); await page.waitForSelector('#pick-project');
  await page.selectOption('#pick-project', { label: 'Kitchen Ahmed (KIT)' });
  await page.waitForSelector('#eb-cost');
  let eb = await text(page);
  check('edge banding totals: net 6.32 m, to buy 6.95 m', /Net length: 6\.32 m/.test(eb) && /Length to buy: 6\.95 m/.test(eb), eb.match(/Net length: [^A-Z]*/)?.[0] + ' | ' + eb.match(/Length to buy: [^A-Z]*/)?.[0]);
  check('cost: 25.34 EGP and flagged incomplete (ABS has no price)', /25\.34 EGP/.test(await text(page, '#eb-cost')) && /incomplete: 1 product/.test(await text(page, '#eb-cost')), await text(page, '#eb-cost'));
  check('product table lists both products with their waste', /PVC white 22x1/.test(eb) && /ABS oak 22x2/.test(eb) && /W-22/.test(eb));
  check('warning for the product without price', /ABS oak 22x2" has no unit price/.test(eb));
  await page.fill('#eb-waste', '20');
  await page.waitForTimeout(200);
  check('waste 20% changes cost to 27.65 EGP', /27\.65 EGP/.test(await text(page, '#eb-cost')), await text(page, '#eb-cost'));
  await page.fill('#eb-waste', 'abc');
  check('invalid waste shows an error and no figures', /between 0 and 100/.test(await text(page)) && (await page.locator('#eb-cost').count()) === 0);
  await page.fill('#eb-waste', '10');
  const dle = page.waitForEvent('download'); await page.click('#eb-csv'); const ef = await dle; await ef.saveAs(SP + '/dl-edge.csv');
  const ecsv = fs.readFileSync(SP + '/dl-edge.csv', 'utf8').trim().split(/\r?\n/);
  check('edge CSV: header + 2 products, empty price cells for ABS', ecsv.length === 3 && ecsv[0].includes('product,productCode') && ecsv.some((l) => l.startsWith('ABS oak 22x2') && l.endsWith(',,,')), ecsv.join(' // '));
  await page.screenshot({ path: SP + '/p4-edge.png', fullPage: true });
  check('edge banding page: no stray null/undefined/NaN/keys in the text', (await strays(page)).length === 0, (await strays(page)).join(','));
  await page.selectOption('#pick-cutlist', { label: 'Base units' }).catch(() => {});
  // project with no parts
  await page.selectOption('#pick-project', { label: 'No code project' });
  await page.waitForTimeout(300);
  check('project without parts links to the parts page', /no parts here yet/i.test(await text(page)));

  check('no page or console errors (English)', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
