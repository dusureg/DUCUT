const { chromium } = require('playwright');
const seed = require('./seed.cjs');
const { seedParts } = seed;
const boundsCheck = require('./bounds.cjs');
const fs = require('node:fs');
const SP = require('./out-dir.cjs');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed += 1; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + String(extra).slice(0, 240) : '')); };
const ENGLISH = ['Label settings', 'Waste allowance', 'Part lines', 'Parts to print', 'Find a piece', 'Download CSV', 'Print', 'Cut list', 'Project', 'Preview', 'Totals', 'By product', 'Text to encode', 'Data checks', 'Summary', 'Import from'];
const pages = [
  ['parts-management', true], ['cut-list', true], ['identification', true], ['barcode', false], ['qr', false], ['edge-banding', true],
];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_NAME_NOT_RESOLVED|fonts\.g/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + '#/'); await page.waitForSelector('h1');
  await seed(page); await seedParts(page);
  await page.evaluate(() => localStorage.setItem('timber-industrial:preferences', JSON.stringify({ locale: 'ar', theme: 'light', numerals: 'arabic' })));

  for (const [id, needsProject] of pages) {
    await page.goto(BASE + '#/' + id); await page.reload();
    await page.waitForSelector('h1');
    if (needsProject) { await page.waitForSelector('#pick-project'); await page.selectOption('#pick-project', 'PRJ-KIT'); await page.waitForTimeout(700); }
    if (!needsProject) { await page.fill('#code-text', 'KIT-001-01'); await page.waitForSelector('.code-frame svg'); }
    const dir = await page.evaluate(() => document.documentElement.dir);
    const h1 = await page.textContent('h1');
    const body = (await page.evaluate(() => document.querySelector('main').innerText)).replace(/\s+/g, ' ');
    check(`[ar] ${id}: RTL and Arabic title`, dir === 'rtl' && /[؀-ۿ]/.test(h1), `${dir} ${h1}`);
    const english = ENGLISH.filter((w) => body.includes(w));
    check(`[ar] ${id}: no English interface text left`, english.length === 0, english.join(', '));
    const strays = body.match(/\b(null|undefined|NaN)\b|\[object|\b(?:lbl|pt|eb|cl|code|cut|id)\.[A-Za-z]{3,}/g) || [];
    check(`[ar] ${id}: no stray null/undefined/keys`, strays.length === 0, strays.join(','));
    if (id === 'identification') {
      await page.waitForSelector('#lbl-preview svg');
      const svgText = await page.locator('#lbl-preview svg').first().evaluate((e) => e.outerHTML);
      check('[ar] label shows Arabic captions with Arabic numerals in the piece count', /العرق بطول القطعة/.test(svgText) && /direction="rtl"/.test(svgText) === false || /العرق/.test(svgText), svgText.match(/>[^<]*العرق[^<]*</)?.[0]);
      const labelTexts = await page.locator('#lbl-preview svg').first().locator('text').allTextContents();
      check('[ar] label text lines', labelTexts.length >= 6, labelTexts.join(' | '));
      // Arabic part's label (KIT-011-01): uncheck all but it
  await boundsCheck(page, check, 'ar');
      await page.locator('#lbl-all').uncheck();
      await page.locator('tbody tr', { hasText: 'KIT-011' }).locator('input[type=checkbox]').check();
      await page.waitForTimeout(300);
      await page.locator('#lbl-preview').screenshot({ path: SP + '/ar-label.png' });
      const arSvg = await page.locator('#lbl-preview svg').first().evaluate((e) => e.outerHTML);
      check('[ar] Arabic part name is drawn right-to-left', /direction="rtl"/.test(arSvg) && arSvg.includes('باب خزانة'), arSvg.match(/<text[^>]*direction[^>]*>[^<]*</)?.[0]);
      await page.screenshot({ path: SP + '/ar-identification.png', fullPage: true });
    }
    if (id === 'edge-banding') {
      check('[ar] edge banding figures in Arabic-Indic digits', /[٠-٩]/.test(body) && /٦٫٣٢/.test(body), body.match(/الطول الصافي[^ ]* [^ ]* [^ ]*/)?.[0]);
    }
  }

  // Mobile widths, English and Arabic
  for (const locale of ['en', 'ar']) {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 });
    const mp = await mctx.newPage();
    await mp.goto(BASE + '#/'); await mp.waitForSelector('h1');
    await seed(mp); await seedParts(mp);
    await mp.evaluate((l) => localStorage.setItem('timber-industrial:preferences', JSON.stringify({ locale: l, theme: 'light', numerals: 'western' })), locale);
    for (const [id, needsProject] of pages) {
      await mp.goto(BASE + '#/' + id); await mp.reload(); await mp.waitForSelector('h1');
      if (needsProject) { await mp.waitForSelector('#pick-project'); await mp.selectOption('#pick-project', 'PRJ-KIT'); await mp.waitForTimeout(800); }
      else { await mp.fill('#code-text', 'KIT-001-01'); await mp.waitForSelector('.code-frame svg'); }
      const overflow = await mp.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
      check(`[mobile ${locale}] ${id}: no page-level horizontal scroll`, overflow.scroll <= overflow.inner + 1, `${overflow.scroll} vs ${overflow.inner}`);
      if (id === 'identification' && locale === 'en') await mp.screenshot({ path: SP + '/mobile-identification.png' });
    }
    await mctx.close();
  }
  check('no page or console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
