# Timber & Industrial Material Intelligence

A browser-based engineering toolkit for furniture factories and joinery workshops: timber calculations, panel and plywood databases, cutting optimisation, production labelling, edge-banding, costing and project records.

**Current status: Phase 1 (foundation), data exchange and repository sync, the cutting sketch (the first part of Phase 5), and the Phase 2 material databases.** The other modules are declared but not implemented. See [Implementation status](#implementation-status).

## Architecture

```
src/
  app/        Start-up, shell (sidebar + workspace), route table, appearance, refresh
  config/     Module registry, user preferences (localStorage), repository and Dusur link settings
  core/       Hash router; entity definitions and record validation (one definition drives forms, tables, checks and CSV)
  database/   IndexedDB: schema + versioned migrations, Database wrapper (single and multi-store transactions)
  i18n/       English and Arabic tables, t(), RTL direction, Western/Arabic-Indic numerals
  data/       Record-type definitions (entities) and the timber reference data
  engines/    Pure calculation code with no browser dependency: packing (cutting layouts), SVG drawing, layered materials, input parsing
  modules/    settings/ (preferences, data exchange, repository sync, Dusur clients), cutting-optimization/ (the cutting sketch page), dashboard/, planned/
  services/   data-exchange (JSON export/import), records (save, delete protection, CSV), github-api (REST client), repo-sync, dusur-clients
  ui/         Generic list/form page for any entity, tabs
  utils/      DOM helper (text is never inserted as HTML), SHA-256, number parsing (Arabic digits), CSV, file download
  styles/     Design tokens (light and dark) and layout
tests/        Vitest suites (17 files, 377 tests) and a fake GitHub API helper
docs/         DUSUR_PORTAL_PROMPT.md: Claude context for the Dusur portal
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

Open **Cutting sketch** (كروكي القص). Enter the sheet size, the saw kerf, the trim on each edge and the parts (name, length, width, quantity, whether the part may be turned 90°). You can type the parts into the table or paste a list (comma, semicolon or tab separated; Arabic digits are accepted). Press **Draw the cutting sketch**.

The app places the parts on as few sheets as it can and draws every sheet with each part's name and size. All dimensions are in **millimetres**.

- **Kerf and trim.** Every part keeps one kerf of space to its right and below it. The last part against an edge does not waste a kerf. The trim is never used.
- **Turning parts.** A part with "May turn" off keeps its length along the sheet length (use this for grain direction). A part that fits only if turned is reported, not silently turned.
- **Methods.** Free layout (MaxRects: best short side, best area) and guillotine layout (every cut runs edge to edge, so a panel saw can make it). *Automatic* runs every method with four sort orders (16 runs) and keeps the best: fewest unplaced parts, then fewest sheets, then the emptiest last sheet (the biggest reusable remainder).
- **Checks.** Every result is checked by a separate function before it is shown (no overlaps, nothing outside the trim, gap of at least one kerf, every piece accounted for). An invalid result is discarded with an error, never drawn.
- **Honest numbers.** The result shows the fewest sheets possible by area alone. The real minimum is usually a little higher because of kerf and shapes. The result is a good heuristic, not a proof of the optimum.
- **Output.** Download each sheet as SVG, the placements as CSV, or the whole job as JSON. **Print / save as PDF** gives one sheet per landscape page.
- **Saved layouts.** Save a layout to the local database (store `cuttingLayouts`). It is included in the JSON export and the repository sync. A saved layout is re-checked when it is opened.
- If you edit any input after drawing, the sketch is marked as out of date until you draw again.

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

## Testing

`npm test` runs all 17 suites (377 tests):

| Suite | Covers |
|---|---|
| `db.test.js` | Store creation, CRUD, index queries, invalid input, migrations, upgrade with data kept, failing migration |
| `db-batch.test.js` | Multi-store writes are all-or-nothing, replace touches only listed stores, consistent multi-store reads |
| `exchange.test.js` | Export shape and sorting, JSON round trip, strict validation, merge and replace imports, invalid files change nothing |
| `github-api.test.js` | Auth header, base64 with Arabic text, file and repo 404 handling, conflict (409), token never in errors |
| `repo-sync.test.js` | First push, update, conflict detection, forced push, race during write, pull, local change detection, branch checks |
| `dusur-clients.test.js` | CryptoJS decryption, wrong key, wrapper layouts, unknown layouts, unsafe client IDs, key not kept in results |
| `repo-config.test.js` | Settings validation (traversal, bad names), saved settings, sync state, session token, link storage |
| `router.test.js` | Path normalisation, parameters, duplicate routes, lazy loading, retry after failure, stale-render discard |
| `i18n.test.js` | Translation parity (en/ar), placeholders, fallback, RTL, numeral sets |
| `preferences.test.js` | Preference load/save validation, corrupt JSON, unavailable storage |
| `config.test.js` | Every module named in the specification is registered, with unique paths and valid phases; a module is marked implemented exactly when it has a real page |
| `packing.test.js` | Input validation; hand-checked layouts (exact tilings, kerf at edges, trim, rotation rules, sheet limit); 150 seeded random requests checked for overlap, bounds, kerf gaps and lost pieces; determinism; the layout checker catches overlap, short gaps, missing parts and wrong sizes |
| `number-csv.test.js` | Number parsing (Western, Arabic-Indic, decimal comma, thousands separators, rejected input); CSV quoting, delimiters, BOM, formula-injection guard |
| `entity.test.js` | Entity definitions are validated; every field type's rules and error codes (required, number, range, integer, option, reference, date, list) |
| `records.test.js` | Save and update with timestamps, unique names, reference integrity, delete protection (also inside lists), seeding that never overwrites edits, CSV round trip and all-or-nothing import |
| `entities.test.js` | Every record type has English and Arabic labels; the timber reference data passes validation; layered-material maths (hand-checked weight and cost, balance); sheet stock and plywood rules |
| `sketch-job.test.js` | SVG escaping and validity, text placement on parts, form-to-engine conversion with row-level errors, pasted-list parsing, CSV output |

IndexedDB comes from `fake-indexeddb` and GitHub from `tests/helpers/fake-github.js`. The fake returns the same status codes the real API uses (404, 409, 422). Browser behaviour was also checked with Playwright against the production build, with the GitHub API mocked at network level: connection test, token storage, client lookup, export download, and the Arabic layout. The database pages were checked the same way (39 checks: add, validation errors, duplicate names, delete protection, CSV export and a bad and a good import, reference-data load, search and sort, the layer editor, sheet stock, Arabic layout, phone width, and a guard against stray "null" text). The cutting sketch was checked the same way (26 checks): Web Worker used, every SVG parses as XML, SVG/CSV/JSON downloads, save and reopen, Arabic and dark themes, a print-to-PDF run with one sheet per page, and no horizontal scroll at phone width.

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
| Records (projects, materials, parts, cutting layouts, …) | IndexedDB `timber-industrial` | Schema version 1, 15 stores |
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
- **Cutting sketch limits.** Dimensions are in millimetres only. Parts are typed or pasted; they are not yet read from the cut-list, parts or sheet-inventory stores, and a saved layout has no project yet. There is no manual dragging of parts with undo and redo, no offcut reuse and no automatic cut sequence for the panel saw. Layout quality is checked for validity and compared with an area lower bound, but there is no benchmark data set. Free (MaxRects) layouts are valid for a CNC router or hand marking, but not every one can be cut edge to edge on a panel saw: choose a guillotine method for that.
- Apart from the cutting sketch, the modules are not built yet: the calculators, costing, reports, and the parts and materials screens do not exist. Until the materials (Phase 2) and parts (Phase 4) screens exist, the `materials` and `parts` lists in exports are empty.
- The Dusur client file layout has not been checked against a real file. Client lookup supports the CryptoJS passphrase format, optionally wrapped in a JSON field named `data`, `ciphertext`, `encrypted`, `payload` or `content`. Anything else fails with an error.
- The repository sync writes one file through the GitHub Contents API. GitHub limits apply to the size of a file. The app reports GitHub's error if a snapshot is too large. Large data sets will need a different approach.
- The app does not yet check the portal repository's own data, and it does not write to the portal's client files.
- The PWA manifest and offline service worker are not added yet. The app's data already lives in the browser, but the app shell is not cached for offline use.
- Fonts load from Google Fonts. Without network access the system fonts are used.
- The dev-only tooling (Vite 5, Vitest 2) has npm audit advisories. The production build has no known vulnerabilities (`npm audit --omit=dev`).

## Implementation status

| Phase | Scope | Status |
|---|---|---|
| 1 | Repository structure, Vite, app shell, routing, IndexedDB, i18n (en/ar, RTL), settings, CI/CD, Codespaces | **Done** |
| 1+ | JSON export and import, GitHub repository sync, Dusur client lookup | **Done**, client file layout unverified |
| 2 | Plywood, industrial panels, layered materials, sheet inventory, materials entry | **Done** (with the limits above) |
| 3 | Timber calculator, log formulas, unit conversion | Not started (the timber species database from Phase 2 is available) |
| 4 | Cut lists, parts entry, identification, QR, barcodes, edge-banding | Not started |
| 5 | MaxRects, Guillotine, layout editor, offcut reuse | **Partly done.** Done: MaxRects (two heuristics) and guillotine (two split rules), kerf, trim, rotation, sheet limit, Web Worker, SVG/CSV/JSON/print output, saved layouts, tests. Not done: layout editor (drag, undo/redo), offcut reuse, link to parts and sheet stock |
| 6 | Projects, costing (direct cost from materials), versioning, suppliers, reports | **Partly done.** Done: project records, materials catalog, suppliers. Not done: cost calculation, direct-cost records, versions, comparison, reports |
| 7 | Backup and restore, advanced import/export, performance | Not started |

The Dusur portal's Claude context prompt is in `docs/DUSUR_PORTAL_PROMPT.md`. It depends on the parts and materials data from Phases 2 and 4.
