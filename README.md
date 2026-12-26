# Timber & Industrial Material Intelligence

A browser-based engineering toolkit for furniture factories and joinery workshops: timber calculations, panel and plywood databases, cutting optimisation, production labelling, edge-banding, costing and project records.

**Current status: Phase 1 (foundation), data exchange and repository sync, the Phase 2 material databases, Phase 3 (timber calculator, log calculator, unit converter, saved calculations), Phase 4 (parts, cut lists, identification labels, barcodes and QR codes, edge banding), and the cutting sketch (the first part of Phase 5), plus a new logo and an installable app that works offline (the browser side of Phase 7).** The interface has been redesigned (industrial control-panel look, light and dark, side menu that collapses, tabs that can be shifted, phone, tablet and desktop layouts) and uses the Tajawal font; see [Interface](#interface). The calculators are documented in [docs/CALCULATIONS.md](docs/CALCULATIONS.md). The rest of Phase 5, Phase 6 (costing, versions, reports) and the rest of Phase 7 (backup and restore, integrity checks) are not built. See [Installing and offline use](#installing-and-offline-use). See [Implementation status](#implementation-status).

## Architecture

```
src/
  app/        Start-up, shell (side menu + top bar + workspace), menu model, remembered menu state, route table, appearance (theme, language), refresh, and pwa.js (registers the service worker; install prompt, connection state, updates)
  brand/      The logo mark as data (mark.js) and the list of brand files (assets.js)
  config/     Module registry, user preferences (localStorage), repository and Dusur link settings
  core/       Hash router; entity definitions and record validation (one definition drives forms, tables, checks and CSV)
  database/   IndexedDB: schema + versioned migrations, Database wrapper (single and multi-store transactions)
  i18n/       English and Arabic tables, t(), RTL direction, Western/Arabic-Indic numerals
  data/       Record-type definitions (entities) and the timber reference data
  engines/    Pure calculation code with no browser dependency: packing (cutting layouts), SVG drawing, layered materials, input parsing, parts (sizes, checks, duplicates, cutting jobs), edge banding, piece codes, Code 128 and QR drawing, labels, label paper layout, cut-list files, part import (Excel/JSON/table), unit conversion, timber volume and weight, log volume, material quantity and cost
  modules/    settings/, cutting-optimization/ (the cutting sketch), parts-management/, cut-list/, identification/ (labels and printing), code-tools/ (barcode and QR pages), edge-banding/, timber/ (the timber calculators), log-calculator/, dashboard/, planned/
  services/   data-exchange (JSON export/import), records (save, delete protection, CSV, bulk update), parts (part codes, import, merge), handoff, github-api (REST client), repo-sync, dusur-clients, calculations (saved calculations), calc-forms / calc-layouts / calc-session (typed text to engine input, which fields each calculator shows, work kept while moving around), unit-table (the converter)
  ui/         Generic list/form page for any entity (with bulk edit and project scope), production pages (project and cut-list picker), tabs (with the rules for keys and swipes kept apart in tab-logic.js), icons, readout plates and status chips, the calculator screens (calc-kit, calc-fields, calc-results, calc-units, calc-saved)
  utils/      DOM helper (text is never inserted as HTML), SHA-256, number parsing (Arabic digits), CSV, file download
  styles/     fonts.css (Tajawal), tokens.css (colours for light, dark and paper, sizes), base, shell (menu, top bar), components, pages, calc (calculator pages), print
build/        Vite plugins (THIRD_PARTY_NOTICES.md, and the service worker with the list of files to save), the service worker template, and make-icons.cjs (writes the favicon and app icons)
public/       Favicon, app icons and the web app manifest, copied as they are into the build
tests/        Vitest suites (50 files, 1413 tests) and helpers (a fake GitHub API, a small CSS reader)
e2e/          Browser checks (Playwright, run by hand): see e2e/README.md
docs/         DESIGN.md (interface design and its rules), CALCULATIONS.md (every formula, assumption and limit of the calculators), DUSUR_PORTAL_PROMPT.md (Claude context for the Dusur portal)
.github/workflows/  test.yml (every push and PR), deploy.yml (main → GitHub Pages)
.devcontainer/      GitHub Codespaces configuration
```

Design rules followed in code:

- Each module is lazy-loaded (`import()`), so unused modules are not downloaded.
- Modules that are not implemented show a planned-page view that states their phase and offers no controls.
- The database rejects unknown store names, invalid record ids and malformed records with coded `DatabaseError`s.
- Imports and sync pulls validate the whole file before anything is written, and write in one transaction. A bad file changes nothing.
- Invalid preferences and settings are reported, never silently replaced.
- Schema changes are made by adding a new migration. Existing migrations are never edited.

## Settings: data and repository

All of this is in **Settings**.

### Data exchange (JSON)

- **Export JSON** downloads every business store (projects, materials, parts, cut lists, offcuts, suppliers, cost records, and so on) as one file. The Settings store is not included.
- **Import** reads a file made by this app and shows the record counts before anything changes. Two modes:
  - *Merge* adds new records and updates records with the same id.
  - *Replace* empties the current data first. It asks for confirmation.

The export format is documented in `src/services/data-exchange.js`. It has `format`, `formatVersion`, `schemaVersion`, `exportedAt` and a `stores` object.

### Repository sync (GitHub)

Enter the owner, repository, branch, file path and a GitHub token, then:

- **Test connection** checks that the repository exists, the token can see it, the branch exists, and whether the token can write.
- **Push to repository** writes the snapshot to the file path. If that file changed on GitHub since this app last synced it, the push is refused. You can overwrite only after a second confirmation.
- **Pull from repository** replaces local data with the file. It asks for confirmation first.
- The status line shows the last sync time and whether there are local changes that have not been pushed.

The repository settings (owner, repo, branch, paths) are saved in this browser. **The token is never saved in localStorage.** It is kept only in memory, or in sessionStorage if you tick "keep the token until this browser tab closes".

### Dusur portal clients

Enter a client ID (for example `DS-CL-1234`) and that client's secret key, then **Open client**. The app:

1. Reads `<clients folder>/<ID>.json` from the repository.
2. Decrypts it with CryptoJS AES, the format the portal uses. The key is used for that request and then cleared from the form.
3. Shows the decrypted fields. It does not store them. Only the client ID is remembered in the **Linked clients** list.

Status: the CryptoJS round trip is tested. The real layout of the portal's client files has not been checked against a sample yet. A file with an unrecognised layout fails with a clear message instead of guessing.

## Cutting sketch

Open **Cutting sketch** (كروكي القص). The page follows the layout of SketchCut, the Android app it takes as its reference, in four tabs: **Parameters**, **Parts**, **Results** and **Saved**. **Every size has its own unit list** (mm, cm, m, inch, feet; see [Units](#units-for-every-size)); the drawing and the results are in millimetres and metres.

**1. Parameters.** The first thing on the first tab is the cutting method, as three large buttons, each drawn as the pattern of cuts it makes (the cuts the saw makes first are amber):

- **By length** cuts the sheet into strips along its length, and then cuts each strip across into parts.
- **By width** does the same with the strips across the sheet's width.
- **Optimal** (the default) tries both strip methods and both guillotine rules with every part order and, for the strips, both ways of turning parts and first-fit or best-fit strips. It keeps the best: fewest unplaced parts, then fewest sheets, then the emptiest last sheet (the biggest reusable leftover), then a layout that can be cut edge to edge, then the shortest total cut. It is the best of everything that was tried, not a proof of the optimum.

The older methods stay available under **Other methods (advanced)**: free layout (MaxRects: best short side, best area), the two guillotine rules alone, and *Automatic* (everything, including free layouts that a panel saw may not be able to cut). Below the methods: sheet length and width, blade width (the saw kerf), the offset from the edge (trimmed all round), the number of sheets available (empty = no limit), whether parts may be turned 90°, the starting corner (the layout is mirrored so the first part is in that corner) and the smallest leftover to keep as a "new remain" (100 mm by default). The sheet size, the blade width, the offset and the smallest leftover each have a unit list.

**2. Parts.** A table with the columns *#, length, ×, width, amount, may turn, name*, **Add row** and **Clear all parts**, a live total (number of parts and their area), and a box to paste a list (comma, semicolon or tab separated; Arabic digits are accepted; a size may carry its own unit, and the sizes that carry none are read in the unit chosen next to the box). The length and the width of every part have their own unit list, and a new row starts in the units of the row above it. Where the table does not have room (a phone, or a laptop with the menu open) each part becomes a block of two lines, length × width first and then amount, may turn and name, instead of a row that scrolls sideways. Parts sent from the parts and cut-list pages arrive here, and the page opens on **Parameters** so the method is checked first.

**3. Results.** Press **Draw the cutting sketch** (on the first or the second tab). The result shows the figures SketchCut shows: sheet size, number of sheets, area of a sheet, area of all sheets, **length of cuts**, number of cuts, number of parts, area of parts, **area and number of new remains**, **area of waste**, and the share of material used, then every sheet drawn with its parts and **hatched leftovers with their sizes in red**. Areas and lengths are cut off after the third decimal, as SketchCut does, not rounded. The page also states the fewest sheets possible by area, which method won and how many layouts were tried. A layout that a saw cannot cut edge to edge (a free layout) shows "not available" for the cut figures instead of an invented number. The 50-part example from a SketchCut Results screen (50 parts of 500 × 500 on 2440 × 1220 sheets, kerf 3, edge offset 10, by width) gives the same figures: 7 sheets, 105.735 m of cuts, 7.663 m² of new remains and 0.674 m² of waste (this is a test and a browser check).

**4. Saved.** Save a layout to the local database (store `cuttingLayouts`); it is included in the JSON export and the repository sync. A saved layout is checked again when it is opened, and one saved before the cut analysis existed is upgraded when it is opened. A layout is saved together with what was typed, so it opens in the units it was typed in; a layout saved before units existed opens in millimetres.

### Units for every size

A number and its unit belong together, so every size box of the cutting sketch, the timber calculators and the log calculator has its own list: **mm, cm, m, in, ft** (the calculators have a few more, such as the units of volume). Nothing is read in a unit you did not choose.

- **What can be typed.** Decimals (a decimal comma and Arabic digits are accepted), fractions (`3/4`), mixed numbers (`1 1/2`, `1-1/2`), the vulgar fractions `½ ¼ ¾ ⅛ ⅜ ⅝ ⅞ ⅓ ⅔`, and the unit after the number: `90cm`, `2.5 m`, `3/4"`, `12 in`, `5'3"`, `5 ft 3 in` (also `سم`, `مم`, `م`, `متر`, `بوصة`, `قدم`). A unit typed after the number moves into the list when you leave the box; feet and inches are added together into inches.
- **Changing the list keeps the number you typed**: the list says what the number means. Under a size in any unit but mm the page shows what it comes to (`= 3.175 mm`), and a change of unit marks a drawn sketch as out of date.
- **Exact conversion.** The factors are exact (1 in = 25.4 mm, 1 ft = 304.8 mm). Results are rounded to 12 significant digits to remove binary noise, so 96 in is exactly 2438.4 mm. The cutting engine works in millimetres only; a job typed in inches gives the same cutting as the same job typed in millimetres (a test compares them for every method except *Automatic*, which only picks among the others, and a browser check compares the two results).
- **A guard against a wrong unit.** A size above 100 m is refused with "Check the unit".
- **First values.** The sheet, the blade, the offset and the smallest leftover start as 2440 × 1220 mm, 3 mm, 10 mm and 100 mm; the same job in another unit starts as 244 × 122 cm, 2.44 × 1.22 m or 96 × 48 in (blade 1/8 in, offset 3/8 in, smallest leftover 4 in) or 8 × 4 ft.
- **Default unit (Settings).** *Unit that every size starts in* is **The usual unit of each tool** (the default: sheets in mm, logs in m and cm), or mm, cm, m, in or ft. With a unit chosen, every size box of the sketch and of the calculators starts in it, including the log and irregular-timber forms; boxes that are not lengths (volume, density, area, price) keep their units. Sizes you have already typed keep their unit; a page with nothing typed in it follows a change of the setting.
- **Not done yet.** Results, CSV, SVG and print are always in mm and m; there is no display-unit choice for results. The number boxes of the other pages (plywood, panels, layered materials, sheet stock, parts, labels, edge banding) are still in the fixed units written on their labels, mostly millimetres.

How the numbers are worked out:

- **Kerf and trim.** Every part keeps one kerf of space to its right and below it. The last part against an edge does not waste a kerf. The trim is never used.
- **Turning parts.** A part with "May turn" off keeps its length along the sheet length (use this for grain direction). A part that fits only if turned is reported, not silently turned.
- **Cut analysis.** For a layout that can be cut edge to edge, the engine recovers the saw cuts and the leftover rectangles of every sheet. The length of cuts is counted the way SketchCut counts it: the four edge trims of every used sheet plus half of the difference between the outlines of all parts and leftovers and the outline of the trimmed sheet. A leftover is a "new remain" when its smaller side is at least the smallest leftover; waste is the rest of the sheet. A layout whose parts cannot be separated by edge-to-edge cuts (a pinwheel, or parts closer than one kerf) is reported as not cuttable.
- **Checks.** Every result is checked by a separate function before it is shown: no overlaps, nothing outside the trim, a gap of at least one kerf, every piece accounted for, and the leftovers and totals agree with the parts. An invalid result is discarded with an error, never drawn.
- **Honest numbers.** The real minimum number of sheets is usually a little higher than the area bound because of kerf and shapes. The result is a good heuristic, not a proof of the optimum.
- **Output.** Download each sheet as SVG, the placements as CSV, or the whole job as JSON. **Print / save as PDF** gives one sheet per landscape page.
- If you edit any input after drawing, the result is marked as out of date until you draw again.

**What SketchCut has and this page does not.** There is no stock of remains to cut from ("used remains"), no layout editor to drag parts, no *Edging & Grooves* tab (edge banding is a separate page here), no DXF export, and no material, order or date fields on the result. These are listed again under [Implementation status](#implementation-status).

## Timber and log calculators (Phase 3)

**Timber** (`#/timber`) has five tabs: *Volume and weight* (rectangular, round, and irregular pieces measured at stations), *Buy and cost* (solid timber and sheet materials with waste, weight and price), *Unit converter*, *Saved calculations* and *Timber species*. **Log calculator** (`#/log-calculator`) gives Smalian, Huber, Newton and Hoppus side by side, with bark deduction and a comparison with Newton's formula. Highlights:

- Every measurement has its own unit list (mm, cm, m, in, ft; board feet and litres for volume; and so on); nothing is read in a unit you did not choose.
- Every result shows *how it was worked out* (the formula, then the formula with your numbers) and *how far to trust it* (the limits that apply). A missing density or price leaves that figure out; it is never a zero. Unusual sizes (over 30 m, under 1 cm) are calculated but flagged as probably a wrong unit.
- Work is kept while you move between tabs. A calculation can be saved with a name, notes and a project, opened again, updated, saved as a new one, and deleted. Printing gives an A4 landscape page with the inputs, results, warnings and steps.
- In the stations table, **Enter** moves down the column and starts a new row from the last one.
- Arabic digits can be typed; results can be shown in Arabic digits; the pages mirror in Arabic. The layout follows the width of the page content, so it is two columns with the menu folded away and one column with the menu docked on the same screen.

All formulas, conventions and limits are in [docs/CALCULATIONS.md](docs/CALCULATIONS.md).

## Material databases (Phase 2)

These pages share one generic list-and-form page (`src/ui/entity-page.js`) driven by the record definitions in `src/data/entities.js`:

| Page | Records |
|---|---|
| Plywood | name, manufacturer, face veneer, grade, glue, thickness, sheet size, plies, density, price, supplier |
| Industrial panels | MDF, HDF, particleboard, OSB, melamine-faced board, HPL, blockboard: size, thickness, density, price, supplier |
| Layered materials | A stack of layers (name, thickness, density, price per m², grain). Shows total thickness, weight per m², cost per m² and whether the stack is a mirror image (balanced) |
| Sheet stock | Which plywood, panel or layered material, sheet size, quantity, status (available, reserved, used), location |
| Timber species (in *Timber*) | Density, Janka hardness, origin, price. **Load reference data** adds 17 species |
| Materials catalog and Suppliers (in *Costing*) | Hardware, edge banding, adhesives and so on with unit price; supplier contacts |
| Projects | Name, client, Dusur client ID, status, dates |

What every page does:

- **Checks before saving.** Required fields, number ranges, whole numbers, dates, options, and references to records that must exist. Numbers can be typed with Arabic digits. Errors appear under the field. Nothing is saved while a field is wrong.
- **Unique names**, ignoring case and spaces.
- **Delete protection.** A supplier used by a plywood record, or a plywood record that has sheet stock, cannot be deleted. The message says which records use it.
- **Search, sort, 20 rows per page.**
- **CSV export and import.** Import is all-or-nothing: if any row is wrong, nothing is changed and every problem is listed with its line number. Rows with a matching `id` update that record. Text that a spreadsheet would run as a formula is protected on export.

**The timber reference values are approximate.** Density comes from the EngineeringToolbox wood-density table (seasoned, dry wood; moisture content not stated) and hardness from the Wikipedia Janka table. Where a range was given, the midpoint is stored with the range. Hardness is left out where the species did not clearly match. These are not certified data: check with the supplier before ordering or engineering with them. Loading the reference data never overwrites records you edited.

The layered-material weight and balance are simple sums and a mirror-image check. They are not a structural or warping analysis.

## Parts, labels and edge banding (Phase 4)

Six pages work together. Choose a **project** (and optionally a **cut list**) at the top of each.

| Page | What it does |
|---|---|
| Parts management | One project's parts: add, edit, search, bulk edit, CSV / Excel / JSON import and CSV export. Totals by material, thickness and size; data checks; duplicate lines with a one-click merge; one cutting job per material and thickness, opened in the cutting sketch with one click |
| Cut lists | The cut-list records, and a report of a project or cut list grouped by material and thickness: print, CSV, JSON, open in the cutting sketch |
| Part identification | Labels with a QR code and a Code 128 barcode for every piece. Four sizes or a custom size; one label per page (label printer) or several per A4 page. Preview, print, CSV of piece codes, and a lookup box for scanned or typed codes |
| Barcodes, QR codes | A Code 128 barcode or QR code for any printable ASCII text up to 80 characters, as SVG or print |
| Edge-banding | Metres of edge band by product, material, thickness and colour, with a waste allowance and the cost |

### Conventions (they matter when you read a cut list or a label)

- **Sizes are in millimetres.** The part length runs west to east. The north and south edges are the **long** edges (they use the length); the east and west edges are the **short** edges (they use the width).
- **Grain.** `along` means along the part length, `across` along its width, `none` no direction. A part with grain keeps its direction on the sheet (the sheet's grain runs along the sheet length); only parts with no grain may be turned.
- **Cut size** = finished size + cutting allowance + machining allowance, added once to each dimension. A part with grain `across` is given to the cutting sketch with its width as its length.
- **Part codes** are `<project code>-<number>`: `KIT-001`, `KIT-002`… Numbers are per project and **a code is never issued twice**, even after the part was deleted, merged or imported over. Changing a project's code starts the numbering again under the new code. A project needs a code before it can have parts.
- **Piece codes.** A part line with a quantity of 4 is four pieces, and each gets its own code on its label: `KIT-003-01` … `KIT-003-04` (at least two digits; as many as the quantity needs above 99). The QR code and the barcode both encode exactly this text, and it is printed in words as well. Looking a piece up requires exactly this form.
- **Edge-band products** are records of the materials catalog (Costing page) with the category `edge-banding`: product code, band material, colour, thickness, waste percent, unit (metres) and price per metre. The default waste allowance is 10 %. A product with no price, or priced per something other than metres, is counted in metres but has no cost, and the total is marked **incomplete**. Currencies are never added together.
- **Duplicates** are lines of one project with the same name, material, size, grain, face, colour, edges and allowances (notes are not compared). Merging keeps the lowest code, adds the quantities and deletes the others. Labels already printed for deleted lines no longer match a part.

### Importing parts

- **CSV** (the Import CSV button of the list): this app's own columns. Without a `projectId` column the rows go into the chosen project; a row that names another project, or an `id` that belongs to another project, is refused.
- **Excel (.xlsx, first sheet) and JSON** (the card below the list): the first row holds column names, in English or Arabic (name, length, width, thickness, quantity, material, grain, face, colour, edges, allowances, notes, cut list). Materials, edge bands and cut lists are found by name, product code or id. A name that matches nothing, or more than one record, is an error with its sheet row: nothing is guessed. A "yes" or "x" in an edge column uses the default edge band chosen on the page. A missing quantity column (or a JSON item with no `quantity`) means one piece. Every part gets a new code. Files over 5 MB or 5000 rows are refused.
- Everything is all or nothing: if any row has a problem, nothing is imported and every problem is listed.

### Printing labels

Labels are drawn as SVG in millimetres, black on white. In the print dialog choose margins "none" and scale "100 % / actual size". **One label per page** makes the page exactly the label size; **A4 sheet** places labels in a grid on A4 and you cut them apart. Pre-cut sticker sheets with their own grid are not supported.

The label drawing warns when the narrowest bar of a barcode is under 0.2 mm, the smallest QR square under 0.3 mm, or when a line of text does not fit. These limits are rules of thumb: **test with your own scanner and printer before using labels in production.** Printing asks for confirmation if any label has such a problem.

**How it was verified.** The label SVG was printed to PDF by Chromium (page count and page size checked: 21 labels gave 21 pages of 100 × 60 mm, an A4 sheet layout gave 6 A4 pages), rasterised at 200 to 300 dpi and decoded with an independent decoder (zxing-cpp). Every QR code and barcode tested decoded to the exact piece code, in English and Arabic pages. A check also confirms that no text of any label template lies outside its label, and that Arabic text is right-to-left. This was done with the scripts in `e2e/`; it needs a real printer test for the paper side.

## Interface

The design is described, with its rules and the things that were **not** checked, in [`docs/DESIGN.md`](docs/DESIGN.md). In short:

- **Look.** A machine control-panel style: an always-dark side menu with an amber marker, figures on recessed "readout plates", tab bars drawn as a measuring scale. Light and dark themes (follow the system, or choose in Settings or with the button in the top bar); both are checked for contrast by a test.
- **Side menu.** On screens 1024px and wider it is docked and a button collapses it to an icon rail; the choice is remembered on the device. On phones and tablets it is a drawer.
- **Tabs.** Pages with several tabs (costing, cut lists, timber) can be moved between by clicking, with the previous and next buttons, with the arrow keys, Home and End, or by swiping sideways on a touch screen. Everything is mirrored in Arabic.
- **Font.** Tajawal (Google Fonts, SIL Open Font License) for both Arabic and English, bundled with the app, so it also works without a network. Its licence notice is in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and is published next to the built app as `THIRD_PARTY_NOTICES.txt`.

## Development

Requirements: Node.js 20 or newer and npm.

```bash
npm ci            # install exactly what package-lock.json specifies
npm run dev       # Vite dev server on http://localhost:5173
npm test          # Vitest, once
npm run test:watch
npm run build     # production build into dist/
```

### GitHub Codespaces

Open the repository in Codespaces. `.devcontainer/devcontainer.json` installs dependencies and forwards port 5173. Run `npm run dev` and open the forwarded port.

## Installing and offline use

**Logo and icons.** The mark is a piece of timber's flat-sawn grain (nested arches) cut across by one saw line, with the lower part slid sideways so the grain reads like a barcode, on the chamfered plate that the interface uses everywhere. It is defined once as data in `src/brand/mark.js`; the menu logo is built from it, and `build/make-icons.cjs` writes `public/favicon.svg`, `favicon.ico` (16, 32 and 48 px), `apple-touch-icon.png`, `icons/icon-192.png`, `icon-512.png`, a maskable 512 px icon and `icons/mark.svg` from it (needs Playwright, run by hand; the SVG files are checked by `tests/brand-assets.test.js` to be exactly what the mark produces). A simpler two-arch drawing is used for the favicon so it reads at 16 px.

**Installable.** `public/manifest.webmanifest` names the app (short name "Timber Intel"), opens it as its own window, and lists the icons and four shortcuts (cutting sketch, timber calculators, log calculator, parts). Every address in it is relative, so it works under any base path (GitHub Pages serves `/<repository>/`). Chromium's own check (`Page.getInstallabilityErrors`) reports no errors for the built app. On Android and desktop Chrome or Edge, use the browser's "Install app" option; on iPhone and iPad use Share, then "Add to Home Screen".

**Offline.** The build writes `dist/sw.js` from `build/sw-template.js` (plugin `build/service-worker.js`): it lists every file of the build (pages, scripts, styles, fonts, icons: 53 files, about 770 kB) with a version that changes whenever any file changes. On the first visit the worker saves all of them in one cache; if any file cannot be saved the install fails as a whole, so a half-saved app never runs. From then on the app's own files come from that copy, so the app starts and works with no connection, in both languages. Requests to other sites (GitHub) are never touched. A new version installs in the background and waits; it takes over only when asked or when the app is next opened with no other window of it open, and then the old saved files are deleted. Only a production build registers the worker (`src/app/pwa.js`), so development is never served from a saved copy. Workers need https or localhost: on a plain http address the app works, but not offline.

**How it was verified (Chromium, by running it).** `tests/service-worker.test.js` runs the real worker in a sandbox with stand-ins for the cache and the network (22 tests, and five rules were broken on purpose to confirm tests catch them); `tests/pwa.test.js` covers the page side (31 tests); `e2e/offline.cjs` loads the built app, checks that the worker saved exactly the files in its list, switches the network off, reloads, opens nine pages in English and the timber page in Arabic with the Arabic font from the saved copy, calculates and saves a record offline, checks that a request to GitHub fails at once and is not answered from the saved copy, simulates a new version (installs and waits, then takes over and removes the old files), and asks the browser whether the manifest is installable.

## Testing

`npm test` runs all 50 suites (1413 tests). The main ones:

| Suite | Covers |
|---|---|
| `parts-model.test.js` | Part, cut-list and project-code records: field rules, references to materials and edge bands, cut list belongs to the part's project, bulk update is all-or-nothing |
| `parts-engines.test.js` | Cut sizes with allowances, areas and volumes, summaries, duplicate detection, data checks (missing material, thickness mismatch, bigger than the sheet), cutting jobs per material and thickness, edge-banding lengths, waste, cost, currencies, incomplete totals, piece codes and strict lookup |
| `codes-labels.test.js` | Code 128 symbol structure (start, stop, 11-module symbols) and QR finder patterns and sizes, quiet zones, density warnings, label text fitting, Arabic direction, the always left-to-right root. That the codes really read back is checked in the browser scripts with an independent decoder |
| `parts-service.test.js` | Code issue (never twice), numbering under a changed code, CSV import in a project scope, JSON/Excel rows, merging, the hand-off to the cutting sketch, atomic multi-store writes |
| `parts-import.test.js` | Excel/JSON table reading: English and Arabic columns, Arabic digits, materials and bands by name or id, ambiguous and unknown names, row numbers, limits, real `.xlsx` files |
| `cutlist-export.test.js`, `edge-banding-csv.test.js`, `label-print.test.js` | Cut-list and piece CSV/JSON files, edge-banding CSV, A4 layout and page counts, print style rules, standalone barcode and QR pictures, file names |
| `units.test.js`, `timber-volume.test.js`, `log-volume.test.js`, `material-calc.test.js` | Unit conversion (exact factors, round trips, refused category changes); timber volume and weight worked by hand in metric, imperial and mixed units; log formulas checked against shapes with a known exact volume (cylinder, cone, paraboloid), Hoppus in the old imperial measure, bark, which formula needs which measurement; waste, weight and price with missing values left out rather than zero; every input error by field. Each formula was also broken on purpose to confirm the tests catch it |
| `calculations.test.js` | Saved calculations: save, open, replace, list, delete; validation; a project with saved calculations cannot be deleted; export and import including an old export without them; the database upgrade from version 1 keeps all data |
| `calc-forms.test.js`, `calc-layouts.test.js`, `calc-session.test.js`, `unit-table.test.js` | The layer between typed text and the engines: typed text (Arabic digits, decimal comma, blanks, nonsense) becomes engine input, every error and warning code the engines can return has a field to show it on, the fields each calculator shows for each choice, work kept per calculator and what counts as unsaved, the converter table (exact values, round trip, refusals) |
| `styles.test.js` | The design rules, read from the stylesheets: the two dark blocks are identical and light and dark define the same colours; WCAG contrast of 37 colour pairs in each theme and of the colours used on paper; printing redefines every themed colour; Tajawal files exist and only existing weights are used; no left/right hard-wiring (the page mirrors in Arabic); every `var(--x)` is declared and every token is used; touch targets, reduced motion. Ten deliberate breaks were made to confirm each kind of mistake is caught |
| `tab-logic.test.js`, `ui-state.test.js`, `appearance.test.js`, `icons.test.js` | Which tab a key or swipe leads to (mirrored in Arabic, wrapping, thresholds); the remembered menu state (corrupt or unavailable storage); theme and language choice, the theme-color tag; every icon used exists and is built without HTML strings |
| `notices.test.js` | `THIRD_PARTY_NOTICES.md` lists every shipped package with the installed version and licence, carries the licence texts as the packages ship them, and is published with the build |
| `i18n-usage.test.js` | Every `t('key')` used in the source exists in English and Arabic, the computed key families are complete (including every code the calculators can produce), and Arabic uses the same `{placeholders}` |
| `db.test.js` | Store creation, CRUD, index queries, invalid input, migrations, upgrade with data kept, failing migration |
| `db-batch.test.js` | Multi-store writes are all-or-nothing, replace touches only listed stores, consistent multi-store reads |
| `exchange.test.js` | Export shape and sorting, JSON round trip, strict validation, merge and replace imports, invalid files change nothing |
| `github-api.test.js` | Auth header, base64 with Arabic text, file and repo 404 handling, conflict (409), token never in errors |
| `repo-sync.test.js` | First push, update, conflict detection, forced push, race during write, pull, local change detection, branch checks |
| `dusur-clients.test.js` | CryptoJS decryption, wrong key, wrapper layouts, unknown layouts, unsafe client IDs, key not kept in results |
| `repo-config.test.js` | Settings validation (traversal, bad names), saved settings, sync state, session token, link storage |
| `router.test.js` | Path normalisation, parameters, duplicate routes, lazy loading, retry after failure, stale-render discard |
| `i18n.test.js` | Translation parity (en/ar), placeholders, fallback, RTL, numeral sets |
| `preferences.test.js` | Preference load/save validation (language, theme, numerals, unit), corrupt JSON, unavailable storage, preferences saved before the unit existed |
| `dimension.test.js`, `job-units.test.js`, `sketch-state.test.js` | Units on every size: decimals, fractions, mixed numbers, a unit typed after the number, feet and inches, Arabic digits, exact conversion, the 100 m guard; a job in inches or feet gives the cutting of its millimetre twin; a new row inherits the units above it; a saved layout reopens in its own units and a damaged saved draft is not trusted; the page starts in the unit chosen in Settings only while nothing has been typed |
| `config.test.js` | Every module named in the specification is registered, with unique paths and valid phases; a module is marked implemented exactly when it has a real page |
| `packing.test.js` | Input validation; hand-checked layouts (exact tilings, kerf at edges, trim, rotation rules, sheet limit); 150 seeded random requests checked for overlap, bounds, kerf gaps and lost pieces; determinism; the layout checker catches overlap, short gaps, missing parts and wrong sizes. The three cutting methods: by length and by width on the same job, the SketchCut example above, optimal never worse than the other four or than automatic, always cuttable over 40 random jobs and every corner, one hand-made job for each part of the search (so removing any part of it fails a test), the rule for which layout is better, the starting corner, and the cut analysis of an older saved result |
| `cuts.test.js` | The saw cuts of a sheet worked out by hand: a 4 × 2 grid cut by width (16 cuts) and by length (14), the SketchCut cut length for each, a single part, parts a blade apart or less, the edge trims, a pinwheel and parts closer than a kerf (not cuttable), leftovers that never overlap parts and keep a blade width, a mirrored layout |
| `number-csv.test.js` | Number parsing (Western, Arabic-Indic, decimal comma, thousands separators, rejected input); CSV quoting, delimiters, BOM, formula-injection guard |
| `entity.test.js` | Entity definitions are validated; every field type's rules and error codes (required, number, range, integer, option, reference, date, list) |
| `records.test.js` | Save and update with timestamps, unique names, reference integrity, delete protection (also inside lists), seeding that never overwrites edits, CSV round trip and all-or-nothing import |
| `entities.test.js` | Every record type has English and Arabic labels; the timber reference data passes validation; layered-material maths (hand-checked weight and cost, balance); sheet stock and plywood rules |
| `sketch-job.test.js` | SVG escaping and validity, text placement on parts, form-to-engine conversion with row-level errors, pasted-list parsing, CSV output, the total of a parts table, and the drawing of leftovers (hatched, red sizes only on reusable ones, none for a layout that cannot be cut edge to edge) |
| `cut-summary.test.js` | The figures of the Results table: cut off after the third decimal like SketchCut (including values such as 1.005 that binary arithmetic stores just below), the 50-part SketchCut example, "not available" for a layout that cannot be cut edge to edge |
| `method-icons.test.js` | The three method buttons are drawn from the same data as the methods: every method has an icon, the first cuts are marked only for the strip methods, and the drawing is valid SVG |

IndexedDB comes from `fake-indexeddb` and GitHub from `tests/helpers/fake-github.js`. The fake returns the same status codes the real API uses (404, 409, 422). Browser behaviour was also checked with Playwright against the production build, with the GitHub API mocked at network level: connection test, token storage, client lookup, export download, and the Arabic layout. The database pages were checked the same way (39 checks: add, validation errors, duplicate names, delete protection, CSV export and a bad and a good import, reference-data load, search and sort, the layer editor, sheet stock, Arabic layout, phone width, and a guard against stray "null" text). The cutting sketch was checked the same way (`e2e/cutting-sketch.cjs`, 111 checks): the three methods are the first thing on the first tab and can be chosen with the mouse and the arrow keys; the 50-part SketchCut example gives the figures of the SketchCut screen on the page (7 sheets, 105.735 m, 103 cuts, 7.663 m² in 32 new remains, 0.674 m² of waste, 60% used) with the hatched leftovers and red sizes drawn; by length, by width, optimal, an advanced method and each starting corner give their own valid layouts; Web Worker used, every SVG parses as XML, SVG/CSV/JSON downloads, saving, reloading and opening (including a layout saved before the cut analysis existed), field-level error messages on the right tab, the out-of-date note, Arabic (right to left, Arabic digits, no English words) and dark themes, a print-to-PDF run (one summary page, then one page per sheet), phone width (the three methods in one row, no sideways page scroll, each part laid out as two lines with readable number boxes), and units: a unit list on every size, `60cm` and `5'3"` moving into the list, an inch job giving exactly the cutting of its millimetre twin, a change of unit marking the sketch out of date, a size of 500 m refused, a saved layout reopening in inches, and the unit chosen in Settings reaching the sketch, the timber calculator and the log calculator.

The Phase 4 pages were checked the same way (see `e2e/`, 150 checks): adding and numbering parts, a deleted code not reissued, duplicate merge, CSV / Excel / JSON import with good and bad files, the hand-off to the cutting sketch, the cut-list report and its downloads, labels in every size, print to PDF and scanning the printed codes back, piece lookup, barcode and QR pages, edge-banding figures, Arabic right-to-left pages with Arabic labels, phone width, and a guard against stray "null" text. The new interface was checked the same way (`e2e/shell-and-tabs.cjs`, 120 checks): the menu docked, collapsed to icons and as a drawer on phones and tablets (focus, scroll lock, closing, mirrored in Arabic), the language and theme buttons, tabs shifted by click, buttons, keys and touch swipes in both languages (with swipes ignored in text fields and in tables that scroll sideways), no sideways page scroll, and the print layout from the dark theme. The Phase 3 pages were checked the same way (`e2e/calculators.cjs`, 142 checks, with every expected number worked out by hand): the three timber shapes, units typed in mixed systems, every error and warning, Enter-key entry in the stations table, buy and cost for timber and sheets, the converter, saving, opening, updating and deleting, the log formulas with bark, girth and swapped ends, Arabic digits typed and shown, right-to-left layout, phone width, the container-width layout, light-theme contrast, and print to PDF read back as text. These browser scripts are run by hand and are not part of CI.

The test and deploy workflows run `npm test` before building. Deployment stops if any test fails.

## Deployment (GitHub Pages)

1. Push the repository to GitHub.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Push to `main`. `deploy.yml` runs the tests, builds with `VITE_BASE=/<repository-name>/`, and deploys.

`vite.config.js` reads `VITE_BASE`, so the same build works at the site root during development and under `/<repo>/` on Pages.

## Environment configuration

No environment variables are required. `VITE_BASE` is set by the deploy workflow. Do not add secrets to `.env` files that are committed.

## Data storage

| Data | Where | Notes |
|---|---|---|
| Records (projects, materials, parts, cutting layouts, …) | IndexedDB `timber-industrial` | Schema version 2, 16 stores (version 2 added `calculations`) |
| Preferences | localStorage | Validated on load and save |
| Repository settings, sync state, linked client IDs | localStorage | No tokens, no client keys |
| GitHub token | Memory, or sessionStorage if opted in | Cleared when the tab closes |
| Export and sync snapshot | JSON file in the GitHub repository | Written only on explicit push |

## Security limitations

- **The token is typed into a browser app.** Anyone with access to this browser session can use it while it is in memory or sessionStorage. Scripts on this page can read it. Use a fine-grained token limited to one repository with *Contents: read and write*, and revoke it when it is no longer needed. The stronger option is a GitHub OAuth flow through a separate authorisation service, which is not built yet.
- **GitHub Pages is static hosting.** There is no backend, so the app cannot enforce access control. Anyone who can open the site can use the local data. Data is private only because it stays in each user's browser.
- **The repository is not a database.** Pushes overwrite one JSON file. Git keeps the history, but there is no locking beyond the sha check.
- **Client data is encrypted with the portal's scheme, not a stronger one.** CryptoJS AES with a passphrase uses an MD5-based key derivation. This app reads that format for compatibility only. It does not create new client files.
- **Browser storage is per origin and per browser.** It can be cleared by the user or the browser, and it is not backed up automatically. Use the export file for backups.

## Known limitations

- **Material databases.** Sheet stock is a record only: it is not yet reserved or reduced by a cutting layout. Prices are stored as typed with a currency code; there is no currency conversion. Timber reference values are approximate (see above). There is no import of a supplier price list in a vendor format, only this app's CSV.
- **Cutting sketch limits.** What you type can be in mm, cm, m, inch or feet, but results, CSV and SVG are in millimetres and metres only. Parts can now be sent from the parts and cut-list pages (one job per material and thickness), but a saved layout has no project yet, and sheet stock is not reduced by a layout. There is no manual dragging of parts with undo and redo, no offcut reuse and no automatic cut sequence for the panel saw. Layout quality is checked for validity and compared with an area lower bound, but there is no benchmark data set. Free (MaxRects) layouts are valid for a CNC router or hand marking, but not every one can be cut edge to edge on a panel saw: choose *Optimal*, *by length*, *by width* or a guillotine method for that. *Optimal* is a search over a fixed set of methods and orders, so it is not guaranteed to find the fewest possible sheets; the result shows the fewest sheets possible by area for comparison. The cut length and the leftovers follow SketchCut's definitions and were compared with one SketchCut result (the 50-part example); SketchCut chooses its own strips, so on other jobs its number of sheets or its leftovers can differ from this page's. There is no stock of remains to cut from ("used remains"), no DXF export and no Edging & Grooves tab like SketchCut's.
- **Parts, labels and edge banding.**
  - Part numbers are per project. Numbering by material (for example one series for each board type) is not built.
  - Scanning works with a barcode scanner that types into the page (a keyboard-style scanner pressing Enter after the code). **Camera scanning on a phone is not built.**
  - Labels use the built-in templates or a custom size. Saved custom templates, logos and fonts are not built. Label text is Arial-style; Arabic uses the system's Arabic font.
  - Printing was checked as a PDF, not on a real label printer. Pre-cut sticker sheets are not supported.
  - Edge banding is counted on the finished size: cutting and machining allowances are not added to the band length. Corner or radius edges are not handled.
  - Part import reads the first sheet of an .xlsx file only; .xls and .csv-in-Excel-dialects other than this app's own are not read. The Barcode and QR pages create one code at a time (no list of codes).
  - A part's material must come from the plywood, industrial panels, layered materials or timber species lists. Only plywood and panels have a sheet size: a job for a layered material or timber opens in the cutting sketch with the default sheet size and a warning to enter the real one.
- Apart from the cutting sketch, the calculators and the Phase 4 pages, the modules are not built yet: costing, reports and offcuts do not exist. The `costRecords`, `cuttingLayouts` (except saved sketches), `offcuts` and `projectVersions` lists in exports stay empty until those modules exist.
- **Calculators.** Geometric volume only (no nominal sizes, no moisture correction, no defects). The board foot is a unit (144 in³), not a log scale: Doyle, Scribner and International rules are not implemented. Hoppus is a trade measure of about 78.5 % of the true volume. The log formulas assume a regular shape. A sheet count worked out from an area is a minimum (no kerf, no part shapes). The irregular calculator takes round or rectangular sections at stations only. Prices are not converted between currencies and are not yet written to costing records. Screen readers, Safari, iOS, Firefox, a real phone's keyboard and a real printer were not used to check these pages. The complete list is in `docs/CALCULATIONS.md`.
- The Dusur client file layout has not been checked against a real file. Client lookup supports the CryptoJS passphrase format, optionally wrapped in a JSON field named `data`, `ciphertext`, `encrypted`, `payload` or `content`. Anything else fails with an error.
- The repository sync writes one file through the GitHub Contents API. GitHub limits apply to the size of a file. The app reports GitHub's error if a snapshot is too large. Large data sets will need a different approach.
- The app does not yet check the portal repository's own data, and it does not write to the portal's client files.
- **Offline and install.** The service worker, the manifest and the icons exist and were checked in Chromium (see [Installing and offline use](#installing-and-offline-use)). Not done yet: the install button, offline indicator and "new version" banner inside the app (the browser's own install option works, and a new version takes over the next time the app is opened with no other window of it open). Safari, iOS, Firefox and a real phone's install flow were not used to check any of this. The data is stored only in the browser: clearing the site's data deletes it, and there is no backup and restore yet (Phase 7); use Export JSON or the repository sync regularly.
- **Interface.** Tajawal's figures are proportional (it has no tabular figures), so numbers in a column line up at the end of the cell and by decimals, not digit by digit. Safari and iOS browsers ignore the font metric overrides, so text sits about 2 to 3px higher than centred in buttons there. The interface was checked in Chromium only (desktop, phone and tablet sizes, English and Arabic, light and dark); Safari, iOS and Firefox, a real phone's touch screen and a screen reader were not used. There is no automated visual comparison, only screenshots looked at by eye.
- The exported cutting sketch (an SVG file) names Tajawal first and Arial second; on a computer without Tajawal installed, the file shows its text in Arial or the system's Arabic font.
- The dev-only tooling (Vite 5, Vitest 2) has npm audit advisories. The production build has no known vulnerabilities (`npm audit --omit=dev`).

## Implementation status

| Phase | Scope | Status |
|---|---|---|
| 1 | Repository structure, Vite, app shell, routing, IndexedDB, i18n (en/ar, RTL), settings, CI/CD, Codespaces | **Done** |
| 1+ | JSON export and import, GitHub repository sync, Dusur client lookup | **Done**, client file layout unverified |
| 2 | Plywood, industrial panels, layered materials, sheet inventory, materials entry | **Done** (with the limits above) |
| UI | Redesign: control-panel look, light/dark/paper themes, collapsible side menu, drawer on phones, shiftable tabs, Tajawal font, Arabic mirroring | **Done** (checks and limits in `docs/DESIGN.md`) |
| 3 | Timber calculator, log formulas, unit conversion | **Done** (with the limits above): unit conversion, volume and weight of rectangular, round and irregular (measured at stations) timber, the four log formulas (Smalian, Huber, Newton, Hoppus) with bark deduction, solid-timber and sheet-material weight and cost, the converter, saved calculations (database version 2, with the upgrade from version 1 tested), printing, English and Arabic |
| 4 | Cut lists, parts entry, identification, QR, barcodes, edge-banding | **Done** (with the limits above): parts with project codes and piece codes, bulk edit, Excel/JSON/CSV import, cut-list report, labels with QR and Code 128 (printed and scanned back), lookup by code, edge-banding quantities and cost |
| Units | Unit list (mm, cm, m, in, ft) on every size of the cutting sketch and the calculators; default unit in Settings | **Partly done**: the sketch (sheet, blade, offset, leftover, every part), the timber and log calculators and the converter. The other pages still use fixed units (see [Units](#units-for-every-size)) |
| 5 | MaxRects, Guillotine, layout editor, offcut reuse | **Partly done.** Done: by length, by width and optimal (best of everything tried), MaxRects (two heuristics) and guillotine (two split rules), kerf, trim, rotation, starting corner, sheet limit, cut count, cut length and leftovers per sheet (on the Results tab, with hatched leftovers in the drawing), a SketchCut-style page with the three methods first, Web Worker, SVG/CSV/JSON/print output, saved layouts, jobs sent from the parts pages, tests. Not done: layout editor (drag, undo/redo), stock of remains to cut from ("used remains"), offcut reuse, cut sequence, link to sheet stock, DXF, a SketchCut-style Edging & Grooves tab |
| 6 | Projects, costing (direct cost from materials), versioning, suppliers, reports | **Partly done.** Done: project records, materials catalog, suppliers. Not done: cost calculation, direct-cost records, versions, comparison, reports |
| 7 | Backup and restore, advanced import/export, performance | Not started |

The Dusur portal's Claude context prompt is in `docs/DUSUR_PORTAL_PROMPT.md`. It now describes the parts, piece codes and material counts as they exist. **Direct cost is not available yet**: it needs the Phase 6 cost records, which nothing writes today, and the prompt says so.
