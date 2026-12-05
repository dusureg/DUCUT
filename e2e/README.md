# Browser checks

These scripts drive the production build in Chromium (Playwright) and are run by hand: they are **not** part of `npm test` or the CI workflows.

```bash
e2e/run-all.sh
```

| Script | Checks |
|---|---|
| `cutting-sketch.cjs` | The cutting sketch page: Web Worker, SVG/CSV/JSON output, saved layouts, Arabic and dark themes, print to PDF, phone width |
| `parts-and-imports.cjs` | Parts: project code, numbering, duplicates and merge, CSV/Excel/JSON import (good and bad files), totals, bulk edit, hand-off to the cutting sketch |
| `labels-codes-edge-banding.cjs` | Cut list report and downloads; labels in every template; **printing to PDF (page count and size) and scanning the printed QR codes and barcodes back with an independent decoder**; piece lookup; barcode and QR pages; edge-banding figures |
| `arabic-and-mobile.cjs` | All Phase 4 pages in Arabic (right-to-left, no English text left, Arabic label), and at phone width in both languages |

`bounds.cjs` is used by the last two: it checks that no text on a label lies outside the label. `seed.cjs` fills the database with a small project, materials and parts. Output (downloads, PDFs, screenshots) goes to `e2e/out/` or `E2E_OUT`.
