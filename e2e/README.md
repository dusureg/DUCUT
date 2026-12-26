# Browser checks

These scripts drive the production build in Chromium (Playwright) and are run by hand: they are **not** part of `npm test` or the CI workflows.

```bash
e2e/run-all.sh
```

| Script | Checks |
|---|---|
| `cutting-sketch.cjs` | The cutting sketch page (111 checks): the three methods first and usable by mouse and keys, the SketchCut 50-part example (7 sheets, 105.735 m, 7.663 m² of new remains, 0.674 m² of waste) with hatched leftovers, by length / by width / optimal / an advanced method / starting corners, Web Worker, SVG/CSV/JSON output, saving, reloading and opening saved layouts (also one saved before the cut analysis existed), error messages on the right tab, the out-of-date note, Arabic and dark themes, print to PDF (summary page, then one page per sheet; needs `pdfinfo` and `pdftotext`), phone width (each part as two lines), units (a list on every size, `60cm` and `5'3"` typed, an inch job equal to its millimetre twin, saved layouts reopening in their units, the unit chosen in Settings reaching the sketch and the calculators) |
| `parts-and-imports.cjs` | Parts: project code, numbering, duplicates and merge, CSV/Excel/JSON import (good and bad files), totals, bulk edit, hand-off to the cutting sketch |
| `labels-codes-edge-banding.cjs` | Cut list report and downloads; labels in every template; **printing to PDF (page count and size) and scanning the printed QR codes and barcodes back with an independent decoder**; piece lookup; barcode and QR pages; edge-banding figures |
| `shell-and-tabs.cjs` | The page frame and the tabs: side menu (docked, collapsed to icons, drawer on phones and tablets), the language and theme buttons, focus handling, tab shifting by click, buttons, keyboard and touch swipe (English and Arabic), print layout in the dark theme |
| `calculators.cjs` | The timber calculators and the log calculator: all three timber shapes, units typed in mixed systems, errors and warnings, Enter in the stations table, buy and cost (solid and sheets), the converter, saving, opening, updating and deleting, Arabic digits, right-to-left, phone width, the container-width layout, light-theme contrast, print to PDF read back as text. Expected numbers are worked out by hand in the script |
| `offline.cjs` | Install and offline use: the service worker saves exactly its file list; with the network switched off the app reloads and nine pages open (English, and Arabic with its font), calculations run and save, GitHub requests fail fast; a new version waits, then takes over and removes the old files; the browser reports the manifest as installable. Needs `dist/` (it temporarily edits `dist/sw.js` and restores it) |
| `arabic-and-mobile.cjs` | All Phase 4 pages in Arabic (right-to-left, no English text left, Arabic label), and at phone width in both languages |

`bounds.cjs` is used by `labels-codes-edge-banding.cjs` and `arabic-and-mobile.cjs`: it checks that no text on a label lies outside the label. `seed.cjs` fills the database with a small project, materials and parts. Output (downloads, PDFs, screenshots) goes to `e2e/out/` or `E2E_OUT`.
