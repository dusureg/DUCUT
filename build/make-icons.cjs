'use strict';
/*
 * Writes the favicon and the app icons into public/ from the mark in src/brand/mark.js.
 * Run it by hand when the mark changes (it needs Playwright, which is not a dependency of the app):
 *
 *   NODE_PATH="$(npm root -g)" node build/make-icons.cjs
 *
 * The SVG files are plain text and the same on every run. The PNG files are rendered by Chromium, so their bytes can differ
 * between Chromium versions; only their sizes are checked by the tests.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');

/** A .ico file holding PNG images (supported since Windows Vista and by every browser). */
function makeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, data } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2); // colours in the palette (none)
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

async function main() {
  const { chromium } = require('playwright');
  const { markSvg } = await import(pathToFileURL(path.join(root, 'src/brand/mark.js')).href);
  const { BRAND_FILES } = await import(pathToFileURL(path.join(root, 'src/brand/assets.js')).href);

  const browser = await chromium.launch();
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await context.newPage();

  async function render(svg, size) {
    await page.setViewportSize({ width: size, height: size });
    const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent"><img src="${url}" width="${size}" height="${size}" style="display:block"></body></html>`);
    await page.evaluate(() => document.querySelector('img').decode());
    return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }

  for (const entry of BRAND_FILES) {
    const target = path.join(root, 'public', entry.file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const svg = markSvg(entry.options);
    if (entry.kind === 'svg') {
      fs.writeFileSync(target, svg);
    } else if (entry.kind === 'png') {
      fs.writeFileSync(target, await render(svg, entry.size));
    } else if (entry.kind === 'ico') {
      const images = [];
      for (const size of entry.sizes) images.push({ size, data: await render(svg, size) });
      fs.writeFileSync(target, makeIco(images));
    }
    console.log('wrote', path.relative(root, target));
  }
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
