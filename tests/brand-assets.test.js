import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { GRID, TILE_PATH, BRAND_COLORS, MARK_VARIANTS, markGeometry, markSvg } from '../src/brand/mark.js';
import { BRAND_FILES } from '../src/brand/assets.js';
import { MODULES } from '../src/config/modules.js';

const root = resolve(import.meta.dirname, '..');
const publicFile = (name) => resolve(root, 'public', name);
const read = (name) => readFileSync(publicFile(name));

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(buffer) {
  expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Reads the images listed in the header of an .ico file. */
function icoImages(buffer) {
  expect(buffer.readUInt16LE(0)).toBe(0);
  expect(buffer.readUInt16LE(2)).toBe(1);
  const count = buffer.readUInt16LE(4);
  const images = [];
  for (let i = 0; i < count; i += 1) {
    const at = 6 + i * 16;
    const length = buffer.readUInt32LE(at + 8);
    const offset = buffer.readUInt32LE(at + 12);
    const data = buffer.subarray(offset, offset + length);
    images.push({ declared: buffer.readUInt8(at) || 256, data, ...pngSize(data) });
  }
  return images;
}

/** Reads the numbers of a path made of absolute commands, as { command, values } steps. */
function steps(d) {
  return [...d.matchAll(/([MHVLCZ])([^MHVLCZ]*)/g)].map(([, command, rest]) => ({ command, values: rest.trim() === '' ? [] : rest.trim().split(/[\s,]+/).map(Number) }));
}

/** The points of a path, with curves flattened (enough samples to check where the line goes). */
function points(d) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const { command, values } of steps(d)) {
    if (command === 'M' || command === 'L') {
      [x, y] = values;
      out.push([x, y]);
    } else if (command === 'H') {
      x = values[0];
      out.push([x, y]);
    } else if (command === 'V') {
      y = values[0];
      out.push([x, y]);
    } else if (command === 'C') {
      const [x1, y1, x2, y2, x3, y3] = values;
      for (let t = 0.05; t <= 1.0001; t += 0.05) {
        const u = 1 - t;
        out.push([u ** 3 * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3]);
      }
      [x, y] = [x3, y3];
    }
  }
  return out;
}

/** Inside the chamfered tile (corners cut at the top right and bottom left), with an optional margin. */
const insideTile = ([x, y], margin = 0) => x >= margin - 1e-9 && y >= margin - 1e-9 && x <= GRID - margin + 1e-9 && y <= GRID - margin + 1e-9 && x - y <= 52 - margin * Math.SQRT2 + 1e-9 && y - x <= 52 - margin * Math.SQRT2 + 1e-9;

describe('logo mark geometry', () => {
  it('has the two drawings the files and the interface use', () => {
    expect(MARK_VARIANTS).toEqual(['full', 'small']);
    expect(() => markGeometry('huge')).toThrow(RangeError);
  });

  for (const variant of MARK_VARIANTS) {
    describe(`variant "${variant}"`, () => {
      const mark = markGeometry(variant);

      it('keeps every leg below the cut inside the tile, stopping at its edges', () => {
        for (const d of mark.legs) {
          for (const point of points(d)) expect(insideTile(point), `${d} @ ${point}`).toBe(true);
          const ys = points(d).map(([, y]) => y);
          expect(Math.min(...ys)).toBeCloseTo(mark.kerf.bottom, 6);
        }
      });

      it('keeps every arch of grain inside the tile with room for the line width', () => {
        const half = mark.strokeWidth / 2;
        for (const d of mark.arches) {
          for (const [x, y] of points(d)) {
            expect(insideTile([x, y], 0.5), `${d} @ ${x},${y}`).toBe(true);
            // the outer edge of the line, in the worst direction for the cut corner
            expect(x + half - (y - half) <= 52 + 1e-9, `${d} @ ${x},${y}`).toBe(true);
            expect(x - half).toBeGreaterThanOrEqual(0);
            expect(x + half).toBeLessThanOrEqual(GRID);
            expect(y - half).toBeGreaterThanOrEqual(0);
          }
        }
      });

      it('leaves a visible cut between the arches and the legs, and room beside the last leg', () => {
        expect(mark.kerf.bottom - mark.kerf.top).toBeGreaterThanOrEqual(3.5);
        const archBottoms = mark.arches.flatMap((d) => points(d).map(([, y]) => y));
        expect(Math.max(...archBottoms)).toBeCloseTo(mark.kerf.top, 6);
        const rightEdge = Math.max(...mark.legs.flatMap((d) => points(d).map(([x]) => x)));
        expect(GRID - rightEdge).toBeGreaterThanOrEqual(2);
      });

      it('slides the lower part sideways, so the legs do not continue the arch lines', () => {
        expect(mark.slide).toBeGreaterThan(2);
        const sidesOf = (d) => {
          const parts = steps(d);
          return [parts[0].values[0], parts.filter((step) => step.command === 'C').at(-1).values[4]];
        };
        const archSides = mark.arches.flatMap(sidesOf).sort((a, b) => a - b);
        const legCentres = mark.legs.map((d) => {
          const xs = points(d).map(([x]) => x);
          return (Math.min(...xs) + Math.max(...xs)) / 2;
        });
        expect(legCentres).toHaveLength(archSides.length);
        legCentres.forEach((centre, i) => expect(centre - archSides[i]).toBeCloseTo(mark.slide, 3));
      });
    });
  }

  it('draws the tile with the two cut corners', () => {
    expect(TILE_PATH).toBe('M0 0H52L64 12V64H12L0 52Z');
  });

  it('writes an SVG whose shapes are the geometry, with no ids or clip paths', () => {
    const svg = markSvg({ variant: 'full' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"')).toBe(true);
    for (const d of [...markGeometry('full').arches, ...markGeometry('full').legs]) expect(svg).toContain(`d="${d}"`);
    expect(svg).not.toMatch(/id=|clip-path|mask=|<image|<text|NaN|undefined/);
    expect(svg).toContain(BRAND_COLORS.amber);
    expect(svg).toContain(BRAND_COLORS.ink);
  });

  it('puts the tile in the middle of a backdrop for icons that cover the whole square', () => {
    const svg = markSvg({ background: BRAND_COLORS.night, scale: 0.5 });
    expect(svg).toContain(`<rect width="64" height="64" fill="${BRAND_COLORS.night}"/>`);
    expect(svg).toContain('transform="translate(16 16) scale(0.5)"');
  });
});

describe('brand files in public/', () => {
  it('lists every file the manifest and index.html use', () => {
    const files = BRAND_FILES.map((entry) => entry.file);
    expect(files).toEqual(expect.arrayContaining(['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/mark.svg']));
    expect(new Set(files).size).toBe(files.length);
  });

  for (const entry of BRAND_FILES) {
    it(`${entry.file} exists and is what the mark produces`, () => {
      expect(existsSync(publicFile(entry.file)), `${entry.file} is missing; run build/make-icons.cjs`).toBe(true);
      const data = read(entry.file);
      if (entry.kind === 'svg') {
        expect(data.toString('utf8')).toBe(markSvg(entry.options));
      } else if (entry.kind === 'png') {
        expect(pngSize(data)).toEqual({ width: entry.size, height: entry.size });
      } else {
        const images = icoImages(data);
        expect(images.map((image) => image.width)).toEqual(entry.sizes);
        for (const image of images) expect([image.width, image.height, image.declared]).toEqual([image.declared, image.declared, image.width]);
      }
    });
  }

  it('keeps the tile of the maskable icon inside the central circle that Android may crop to', () => {
    const { options } = BRAND_FILES.find((entry) => entry.file === 'icons/icon-maskable-512.png');
    // Half the diagonal of the tile, as a share of the icon, against the 40 % radius of the safe zone (the two cut corners are not at the extremes).
    const reach = (options.scale * Math.SQRT2) / 2;
    expect(reach).toBeLessThanOrEqual(0.42);
    expect(options.background).toBe(BRAND_COLORS.night);
  });
});

describe('web app manifest', () => {
  const manifest = JSON.parse(read('manifest.webmanifest').toString('utf8'));
  const html = readFileSync(resolve(root, 'index.html'), 'utf8');

  it('names the app and keeps the short name short enough for a home screen', () => {
    expect(manifest.name).toBe('Timber & Industrial Material Intelligence');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.description.length).toBeGreaterThan(20);
  });

  it('uses addresses relative to the manifest, so it works under any base path (GitHub Pages serves /<repository>/)', () => {
    for (const key of ['id', 'start_url', 'scope']) expect(manifest[key], key).toBe('./');
    for (const icon of manifest.icons) expect(icon.src, icon.src).toMatch(/^icons\//);
    for (const shortcut of manifest.shortcuts) expect(shortcut.url, shortcut.name).toMatch(/^\.\/#\//);
  });

  it('opens as its own window with the brand colours', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.background_color).toBe(BRAND_COLORS.night);
    expect(manifest.theme_color).toBe(BRAND_COLORS.night);
    expect(html).toContain(`<meta name="theme-color" content="${manifest.theme_color}" media="(prefers-color-scheme: dark)" />`);
  });

  it('declares icons that exist at the sizes it states, including a maskable one', () => {
    const declared = manifest.icons.filter((icon) => icon.type === 'image/png');
    expect(declared.map((icon) => `${icon.sizes} ${icon.purpose}`).sort()).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of declared) {
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(pngSize(read(icon.src)), icon.src).toEqual({ width, height });
    }
    for (const icon of manifest.icons.filter((candidate) => candidate.type === 'image/svg+xml')) expect(existsSync(publicFile(icon.src)), icon.src).toBe(true);
  });

  it('has shortcuts that lead to pages that exist', () => {
    const paths = new Set(MODULES.filter((module) => module.status !== 'planned').map((module) => module.path));
    expect(manifest.shortcuts.length).toBeGreaterThan(0);
    for (const shortcut of manifest.shortcuts) expect(paths.has(shortcut.url.slice(3)), shortcut.url).toBe(true);
  });

  it('is linked from index.html together with the icons', () => {
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml" />');
    expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="48x48" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    expect(html).not.toContain('data:image/svg+xml');
  });
});
