// The frame of the application and the tab bar, in a real browser: the collapsible menu on a wide screen and the drawer on
// a narrow one, the language and theme buttons, tab shifting by click, buttons, keys and swipe, and the same in Arabic.
const { chromium } = require('playwright');
const seed = require('./seed.cjs');
const { seedParts } = seed;
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173/';
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed += 1;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  -> ' + String(extra).slice(0, 240) : ''));
};
const PREFS = 'timber-industrial:preferences';
const UI = 'timber-industrial:ui';
const FULL_MENU = 288; // --sidebar-width in src/styles/tokens.css

async function open(browser, { viewport, prefs, touch = false }) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE + '#/');
  await page.waitForSelector('h1');
  await seed(page);
  await seedParts(page);
  await page.evaluate(([key, value, ui]) => { localStorage.setItem(key, JSON.stringify(value)); localStorage.removeItem(ui); }, [PREFS, prefs, UI]);
  return { ctx, page, errors };
}

const go = async (page, hash) => {
  await page.goto(BASE + hash);
  await page.reload();
  await page.waitForSelector('h1');
  await page.waitForTimeout(250);
};

const width = (page, selector) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, selector);
const activeKey = (page) => page.evaluate(() => document.activeElement?.dataset?.focusKey ?? document.activeElement?.id ?? document.activeElement?.tagName);

/** Where the cursor is drawn against where the open tab is drawn, in screen coordinates. */
const laserOffset = (page) =>
  page.evaluate(() => {
    const laser = document.querySelector('.tab-laser').getBoundingClientRect();
    const tab = document.querySelector('.tab[aria-selected="true"]').getBoundingClientRect();
    return { left: Math.abs(laser.left - tab.left), right: Math.abs(laser.right - tab.right) };
  });

const selectedTab = (page) => page.evaluate(() => document.querySelector('.tab[aria-selected="true"]')?.id ?? null);

// A finger swipe as the browser sees it: a touch that moves in small steps, one every frame (16 ms). Without the pauses the
// browser takes the movement for a flick and swallows the next tap.
async function swipe(client, from, to, steps = 10) {
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i += 1) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] });
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

(async () => {
  const browser = await chromium.launch();

  // ---------------------------------------------------------------------------------------------------------------------
  // Wide screen, English, dark
  // ---------------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 1440, height: 900 }, prefs: { locale: 'en', theme: 'dark', numerals: 'western' } });
    await go(page, '#/parts-management');
    await page.waitForSelector('#pick-project');
    await page.selectOption('#pick-project', 'PRJ-KIT');
    await page.waitForTimeout(500);

    const toggle = page.locator('.menu-toggle');
    check('[wide] menu button says it collapses the menu and the menu is open', (await toggle.getAttribute('aria-label')) === 'Collapse the menu' && (await toggle.getAttribute('aria-expanded')) === 'true');
    check('[wide] menu is full width (288px)', Math.abs((await width(page, '.sidebar')) - FULL_MENU) < 2);
    check('[wide] drawer-only controls are hidden (close button, brand in top bar)', await page.evaluate(() => getComputedStyle(document.querySelector('.drawer-close')).display === 'none' && getComputedStyle(document.querySelector('.topbar-brand')).display === 'none'));

    await page.fill('input[type=search]', 'abc');
    await page.evaluate(() => { document.querySelector('input[type=search]').__mark = 'same-node'; });
    await toggle.click();
    await page.waitForTimeout(500);
    check('[wide] collapsing leaves a strip of icons (76px)', Math.abs((await width(page, '.sidebar')) - 76) < 2, await width(page, '.sidebar'));
    check('[wide] button now says it expands the menu', (await toggle.getAttribute('aria-label')) === 'Expand the menu' && (await toggle.getAttribute('aria-expanded')) === 'false');
    check('[wide] collapsing does not rebuild the page: typed text and the same field are still there', await page.evaluate(() => { const el = document.querySelector('input[type=search]'); return el.value === 'abc' && el.__mark === 'same-node'; }));
    check('[wide] the choice is stored', (await page.evaluate((k) => localStorage.getItem(k), UI)) === '{"sidebar":"collapsed"}');
    check('[wide] collapsed links keep their names for screen readers and tooltips', (await page.getByRole('link', { name: 'Plywood database' }).count()) === 1 && (await page.locator('a[href="#/plywood"]').getAttribute('title')) === 'Plywood database');
    check('[wide] collapsed: no label is visible', await page.evaluate(() => [...document.querySelectorAll('.nav-label, .nav-group-title, .badge')].every((el) => el.getBoundingClientRect().width <= 1)));

    await page.reload();
    await page.waitForSelector('h1');
    check('[wide] a reload keeps the menu collapsed', (await page.locator('.app-shell').getAttribute('data-sidebar')) === 'collapsed');
    await page.locator('.menu-toggle').click();
    await page.waitForTimeout(500);
    check('[wide] expanding again restores the full menu and stores it', Math.abs((await width(page, '.sidebar')) - FULL_MENU) < 2 && (await page.evaluate((k) => localStorage.getItem(k), UI)) === '{"sidebar":"expanded"}');

    // Quick buttons keep what was typed. (The project choice does not survive the reload above, so it is made again.)
    await page.waitForSelector('#pick-project');
    await page.selectOption('#pick-project', 'PRJ-KIT');
    await page.waitForTimeout(500);
    await page.fill('input[type=search]', 'xyz');
    await page.evaluate(() => { document.querySelector('input[type=search]').__mark = 'same-node'; });
    await page.locator('.theme-toggle').click();
    await page.waitForTimeout(200);
    check('[wide] theme button switches to the light theme and stores it', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light' && (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).theme, PREFS)) === 'light');
    check('[wide] theme button does not rebuild the page', await page.evaluate(() => { const el = document.querySelector('input[type=search]'); return el.value === 'xyz' && el.__mark === 'same-node'; }));
    check('[wide] theme button now offers the dark theme', (await page.locator('.theme-toggle').getAttribute('aria-label')) === 'Switch to the dark theme');
    check('[wide] the browser bar colour follows the forced theme', (await page.evaluate(() => document.head.querySelector('meta[data-forced-theme-color]')?.getAttribute('content'))) === '#e3e8ec');
    await page.locator('.theme-toggle').click();
    check('[wide] and back to dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');

    await page.locator('.lang-toggle').click();
    await page.waitForTimeout(400);
    check('[wide] language button switches to Arabic, right-to-left', await page.evaluate(() => document.documentElement.lang === 'ar' && document.documentElement.dir === 'rtl'));
    check('[wide] the language button keeps the keyboard focus after the rebuild', (await activeKey(page)) === 'lang-toggle', await activeKey(page));
    check('[wide] language choice is stored', (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).locale, PREFS)) === 'ar');
    check('[wide] no "settings saved" notice for the quick buttons', (await page.locator('.notice').count()) === 0);
    check('[wide] menu is on the right in a right-to-left page', await page.evaluate(() => document.querySelector('.sidebar').getBoundingClientRect().left > window.innerWidth / 2));
    await page.locator('.lang-toggle').click();
    await page.waitForTimeout(400);
    check('[wide] and back to English', await page.evaluate(() => document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr'));

    // The menu keeps its place when the page changes.
    await page.evaluate(() => { const nav = document.querySelector('.sidebar-nav'); nav.scrollTop = nav.scrollHeight; });
    await page.locator('a[href="#/settings"]').click();
    await page.waitForSelector('h1');
    await page.waitForTimeout(300);
    check('[wide] after opening Settings the menu is still scrolled and the open entry is visible', await page.evaluate(() => {
      const nav = document.querySelector('.sidebar-nav');
      const a = document.querySelector('.sidebar a[aria-current="page"]').getBoundingClientRect();
      const box = document.querySelector('.sidebar').getBoundingClientRect();
      return nav.scrollTop > 0 && a.top >= box.top && a.bottom <= box.bottom;
    }));
    check('[wide] the open page is named in the tab title', (await page.title()).startsWith('Settings'), await page.title());

    // Skip link
    await go(page, '#/');
    await page.keyboard.press('Tab');
    check('[wide] the first Tab stop is the skip link', await page.evaluate(() => document.activeElement.classList.contains('skip-link')));
    await page.keyboard.press('Enter');
    check('[wide] using it moves the focus to the page content', (await page.evaluate(() => document.activeElement.id)) === 'outlet');

    check('[wide] no browser errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Tabs, wide screen: English then Arabic
  // ---------------------------------------------------------------------------------------------------------------------
  for (const locale of ['en', 'ar']) {
    const rtl = locale === 'ar';
    const { ctx, page, errors } = await open(browser, { viewport: { width: 1280, height: 800 }, prefs: { locale, theme: 'light', numerals: 'western' } });
    await go(page, '#/cut-list');
    const tag = `[tabs ${locale}]`;
    check(`${tag} two tabs, the first is open`, (await page.locator('[role=tab]').count()) === 2 && (await page.locator('[role=tab]').first().getAttribute('aria-selected')) === 'true');
    check(`${tag} tab bar is labelled and panels point at their tabs`, await page.evaluate(() => {
      const list = document.querySelector('[role=tablist]');
      const tab = document.querySelector('[role=tab][aria-selected=true]');
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      return !!list.getAttribute('aria-label') && panel?.getAttribute('role') === 'tabpanel' && panel.getAttribute('aria-labelledby') === tab.id;
    }));
    const prev = page.locator('.tab-step').nth(0);
    const next = page.locator('.tab-step').nth(1);
    check(`${tag} at the first tab "previous" is disabled and "next" is not`, (await prev.isDisabled()) && !(await next.isDisabled()));
    let off = await laserOffset(page);
    check(`${tag} the cursor starts exactly under the first tab`, off.left < 1.5 && off.right < 1.5, JSON.stringify(off));

    const firstId = await selectedTab(page);
    await next.click();
    await page.waitForTimeout(500);
    const secondId = await selectedTab(page);
    check(`${tag} "next" opens the second tab`, secondId !== firstId && secondId.endsWith('lists'), secondId);
    check(`${tag} the second tab's content is shown`, (await page.locator('#tabs-cut-list-panel-lists').count()) === 1 && (await page.locator('#tabs-cut-list-panel-report').count()) === 0);
    off = await laserOffset(page);
    check(`${tag} the cursor slid under the second tab`, off.left < 1.5 && off.right < 1.5, JSON.stringify(off));
    check(`${tag} at the last tab "next" is disabled`, (await next.isDisabled()) && !(await prev.isDisabled()));
    check(`${tag} the focus moved to the button that still works`, await page.evaluate(() => document.activeElement === document.querySelectorAll('.tab-step')[0]));
    check(`${tag} the incoming content slides from the side the tab lies on`, await page.evaluate(() => document.querySelector('.tab-panel').dataset.shift === 'forward'));

    await prev.click();
    await page.waitForTimeout(400);
    check(`${tag} "previous" goes back`, (await selectedTab(page)) === firstId && (await page.evaluate(() => document.querySelector('.tab-panel').dataset.shift)) === 'backward');

    // Keys on the tab bar
    await page.locator('.tab[aria-selected="true"]').focus();
    const forwardKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    await page.keyboard.press(forwardKey);
    await page.waitForTimeout(300);
    check(`${tag} ${forwardKey} opens the next tab and the focus follows`, (await selectedTab(page)) === secondId && (await page.evaluate(() => document.activeElement.getAttribute('aria-selected'))) === 'true');
    await page.keyboard.press(forwardKey);
    await page.waitForTimeout(300);
    check(`${tag} the arrow wraps from the last tab to the first`, (await selectedTab(page)) === firstId);
    await page.keyboard.press(backKey);
    await page.waitForTimeout(300);
    check(`${tag} ${backKey} wraps from the first tab to the last`, (await selectedTab(page)) === secondId);
    await page.keyboard.press('Home');
    await page.waitForTimeout(300);
    check(`${tag} Home opens the first tab`, (await selectedTab(page)) === firstId);
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    check(`${tag} End opens the last tab`, (await selectedTab(page)) === secondId);
    await page.keyboard.press('Alt+' + backKey);
    await page.waitForTimeout(200);
    check(`${tag} Alt+arrow (the browser's own back and forward) does not shift tabs`, (await selectedTab(page)) === secondId);
    check(`${tag} only the open tab is in the Tab order`, await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].filter((t) => t.tabIndex === 0).length === 1));

    // The open tab survives a rebuild of the page (language change).
    await page.locator('.lang-toggle').click();
    await page.waitForTimeout(500);
    check(`${tag} after changing the language the same tab is still open`, (await selectedTab(page)).endsWith('lists'));
    off = await laserOffset(page);
    check(`${tag} and the cursor is under it`, off.left < 1.5 && off.right < 1.5, JSON.stringify(off));
    check(`${tag} no browser errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Phone: drawer and swipe
  // ---------------------------------------------------------------------------------------------------------------------
  for (const locale of ['en', 'ar']) {
    const rtl = locale === 'ar';
    const tag = `[phone ${locale}]`;
    const { ctx, page, errors } = await open(browser, { viewport: { width: 390, height: 844 }, prefs: { locale, theme: 'dark', numerals: 'western' }, touch: true });
    const client = await ctx.newCDPSession(page);
    await go(page, '#/cut-list');
    await page.waitForSelector('#pick-project');
    await page.selectOption('#pick-project', 'PRJ-KIT');
    await page.waitForTimeout(500);

    const toggle = page.locator('.menu-toggle');
    const label = (await toggle.getAttribute('aria-label')).length > 0;
    check(`${tag} menu is a drawer: closed, hidden, and labelled as "open"`, label && (await toggle.getAttribute('aria-expanded')) === 'false' && (await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).visibility)) === 'hidden');
    check(`${tag} no sideways scrolling`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));

    await toggle.tap();
    await page.waitForTimeout(450);
    check(`${tag} the menu button opens the drawer over the page`, (await page.locator('.app-shell').getAttribute('data-drawer')) === 'open' && (await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).visibility)) === 'visible');
    check(`${tag} the page behind is inert and does not scroll`, await page.evaluate(() => document.querySelector('.workspace').hasAttribute('inert') && document.documentElement.classList.contains('drawer-open')));
    check(`${tag} the focus is inside the drawer`, await page.evaluate(() => document.querySelector('.sidebar').contains(document.activeElement)));
    const drawerBox = await page.evaluate(() => { const r = document.querySelector('.sidebar').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; });
    check(`${tag} the drawer comes from the ${rtl ? 'right' : 'left'} edge and leaves room for the page`, rtl ? Math.abs(drawerBox.right - 390) < 2 && drawerBox.width < 360 : Math.abs(drawerBox.left) < 2 && drawerBox.width < 360, JSON.stringify(drawerBox));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check(`${tag} Escape closes it and the focus goes back to the menu button`, (await page.locator('.app-shell').getAttribute('data-drawer')) === 'closed' && (await activeKey(page)) === 'menu-toggle');
    await toggle.tap();
    await page.waitForTimeout(400);
    await page.touchscreen.tap(rtl ? 20 : 370, 600);
    await page.waitForTimeout(400);
    check(`${tag} tapping the dimmed page closes it`, (await page.locator('.app-shell').getAttribute('data-drawer')) === 'closed');
    await toggle.tap();
    await page.waitForTimeout(400);
    await page.locator('.drawer-close').tap();
    await page.waitForTimeout(400);
    check(`${tag} the close button closes it`, (await page.locator('.app-shell').getAttribute('data-drawer')) === 'closed');

    // Following a link
    await toggle.tap();
    await page.waitForTimeout(400);
    await page.locator('a[href="#/plywood"]').tap();
    await page.waitForSelector('h1');
    await page.waitForTimeout(500);
    check(`${tag} choosing a page goes there and leaves the drawer closed`, (await page.evaluate(() => location.hash)) === '#/plywood' && (await page.locator('.app-shell').getAttribute('data-drawer')) === 'closed' && (await page.evaluate(() => !document.documentElement.classList.contains('drawer-open'))));
    check(`${tag} the focus is not left inside the closed drawer`, !(await page.evaluate(() => document.querySelector('.sidebar').contains(document.activeElement))), await activeKey(page));

    // Swipe between tabs
    await go(page, '#/cut-list');
    await page.waitForSelector('#pick-project');
    await page.selectOption('#pick-project', 'PRJ-KIT');
    await page.waitForTimeout(500);
    const firstId = await selectedTab(page);
    const forward = rtl ? { from: { x: 120, y: 300 }, to: { x: 320, y: 305 } } : { from: { x: 320, y: 300 }, to: { x: 120, y: 305 } };
    const backward = { from: forward.to, to: forward.from };
    // The report's card is the first thing under the tab bar; start on the project picker card's empty area.
    const area = await page.evaluate(() => { const r = document.querySelector('.tab-content').getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width }; });
    const y = Math.round(area.top + 12);
    const edge = (sx, ex) => ({ from: { x: sx, y }, to: { x: ex, y: y + 4 } });
    await swipe(client, edge(rtl ? 60 : 330, rtl ? 330 : 60).from, edge(rtl ? 60 : 330, rtl ? 330 : 60).to);
    await page.waitForTimeout(500);
    const afterForward = await selectedTab(page);
    check(`${tag} swiping ${rtl ? 'right' : 'left'} opens the next tab`, afterForward !== firstId && afterForward.endsWith('lists'), afterForward);
    check(`${tag} the cursor followed`, await (async () => { const o = await laserOffset(page); return o.left < 1.5 && o.right < 1.5; })());
    await swipe(client, edge(rtl ? 330 : 60, rtl ? 60 : 330).from, edge(rtl ? 330 : 60, rtl ? 60 : 330).to);
    await page.waitForTimeout(500);
    check(`${tag} swiping the other way goes back`, (await selectedTab(page)) === firstId);
    await swipe(client, { x: 330, y }, { x: 300, y: y + 4 });
    await page.waitForTimeout(400);
    check(`${tag} a short swipe does nothing`, (await selectedTab(page)) === firstId);
    await swipe(client, { x: 330, y: y }, { x: 200, y: y + 220 });
    await page.waitForTimeout(400);
    check(`${tag} a mostly vertical drag (scrolling) does nothing`, (await selectedTab(page)) === firstId);
    await swipe(client, edge(rtl ? 60 : 330, rtl ? 330 : 60).from, edge(rtl ? 60 : 330, rtl ? 330 : 60).to);
    await page.waitForTimeout(400);
    await swipe(client, edge(rtl ? 60 : 330, rtl ? 330 : 60).from, edge(rtl ? 60 : 330, rtl ? 330 : 60).to);
    await page.waitForTimeout(400);
    check(`${tag} swiping past the last tab does nothing`, (await selectedTab(page)).endsWith('lists'));
    check(`${tag} no sideways scrolling after the slide`, await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
    void forward; void backward;

    // A swipe that starts in a wide table belongs to the table: it scrolls, and the tab stays.
    await page.locator('.tab').first().tap();
    await page.waitForTimeout(500);
    check(`${tag} (back on the first tab before the table test)`, (await selectedTab(page)) === firstId);
    await page.evaluate(() => document.querySelector('.table-wrap')?.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const table = await page.evaluate(() => {
      const wrap = document.querySelector('.table-wrap');
      if (!wrap) return null;
      const r = wrap.getBoundingClientRect();
      return { scrolls: wrap.scrollWidth > wrap.clientWidth + 1, y: r.top + 40, before: wrap.scrollLeft };
    });
    if (table && table.scrolls) {
      await swipe(client, { x: rtl ? 60 : 330, y: table.y }, { x: rtl ? 330 : 60, y: table.y + 2 });
      await page.waitForTimeout(600);
      const moved = await page.evaluate(() => Math.abs(document.querySelector('.table-wrap').scrollLeft));
      check(`${tag} a swipe that starts in a table that scrolls sideways scrolls the table, not the tabs`, (await selectedTab(page)) === firstId && moved > Math.abs(table.before), `selected ${await selectedTab(page)}, scrollLeft ${moved}`);
    } else {
      check(`${tag} the report has a table that scrolls sideways at this width`, false, JSON.stringify(table));
    }
    check(`${tag} no browser errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Crossing the breakpoint, tablet width, printing
  // ---------------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 820, height: 1180 }, prefs: { locale: 'en', theme: 'dark', numerals: 'western' }, touch: true });
    await go(page, '#/');
    check('[tablet 820px] uses the drawer', (await page.locator('.menu-toggle').getAttribute('aria-label')) === 'Open the menu');
    await page.locator('.menu-toggle').tap();
    await page.waitForTimeout(400);
    check('[tablet 820px] drawer is open', (await page.locator('.app-shell').getAttribute('data-drawer')) === 'open');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(500);
    check('[tablet -> wide] growing the window closes the drawer and releases the page', await page.evaluate(() => document.querySelector('.app-shell').dataset.drawer === 'closed' && !document.querySelector('.workspace').hasAttribute('inert') && !document.documentElement.classList.contains('drawer-open')));
    check('[tablet -> wide] and the menu is docked beside the page, offering to collapse', (await page.locator('.menu-toggle').getAttribute('aria-label')) === 'Collapse the menu' && Math.abs((await width(page, '.sidebar')) - FULL_MENU) < 2);
    check('[tablet] no browser errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await open(browser, { viewport: { width: 1280, height: 800 }, prefs: { locale: 'en', theme: 'dark', numerals: 'western' } });
    await go(page, '#/');
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => {
      const visible = (selector) => { const el = document.querySelector(selector); return el && getComputedStyle(el).display !== 'none'; };
      const plate = document.querySelector('.readout');
      return {
        body: getComputedStyle(document.body).color,
        background: getComputedStyle(document.body).backgroundColor,
        menu: visible('.sidebar'),
        topbar: visible('.topbar'),
        plateText: getComputedStyle(plate.querySelector('.readout-value')).color,
        plateBackground: getComputedStyle(plate).backgroundColor,
      };
    });
    check('[print, dark theme] paper stays white with black text', printed.body === 'rgb(0, 0, 0)' && printed.background === 'rgb(255, 255, 255)', JSON.stringify(printed));
    check('[print] the menu and the top bar are left out', !printed.menu && !printed.topbar);
    check('[print] readout plates print as plain black figures', printed.plateText === 'rgb(0, 0, 0)' && printed.plateBackground === 'rgba(0, 0, 0, 0)', JSON.stringify(printed));
    check('[print] no browser errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} check(s) FAILED.`);
  process.exit(failed === 0 ? 0 : 1);
})();
