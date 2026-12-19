import { BRAND_COLORS } from './mark.js';

/**
 * The brand files that live in public/ and how each one is drawn from the mark (src/brand/mark.js).
 * build/make-icons.cjs writes them; tests/brand-assets.test.js checks that the SVG files are exactly what the mark
 * produces and that every file the manifest and index.html point to exists with the size that is declared.
 *
 * kind: 'svg' (written as text), 'png' (rendered to size x size pixels), 'ico' (PNG images of several sizes in one file).
 * Icons that cover the whole square (the maskable one, the iOS one) have a backdrop; the others keep the cut corners transparent.
 * The maskable icon keeps the tile inside the central 80 % circle that Android may crop to; iOS rounds the corners itself.
 */
export const BRAND_FILES = Object.freeze([
  { file: 'favicon.svg', kind: 'svg', options: { variant: 'small' } },
  { file: 'favicon.ico', kind: 'ico', sizes: [16, 32, 48], options: { variant: 'small' } },
  { file: 'apple-touch-icon.png', kind: 'png', size: 180, options: { variant: 'full', background: BRAND_COLORS.night, scale: 0.72 } },
  { file: 'icons/mark.svg', kind: 'svg', options: { variant: 'full' } },
  { file: 'icons/icon-192.png', kind: 'png', size: 192, options: { variant: 'full', scale: 0.94 } },
  { file: 'icons/icon-512.png', kind: 'png', size: 512, options: { variant: 'full', scale: 0.94 } },
  { file: 'icons/icon-maskable-512.png', kind: 'png', size: 512, options: { variant: 'full', background: BRAND_COLORS.night, scale: 0.58 } },
]);
