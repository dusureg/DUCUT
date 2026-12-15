# Calculations: formulas, assumptions, limits and how they were checked

This is the reference for the Phase 3 calculators: **Timber** (volume and weight, buy and cost, unit converter, saved calculations, species) and **Log calculator**. Everything here is also visible in the app: every result has a *How it was worked out* section that shows the formula and the numbers put into it, and a *How far to trust this* section that lists the limits below that apply to that result.

The calculation code is in `src/engines/` (pure functions, no browser needed). The text-to-number layer is `src/services/calc-forms.js`, the screen is `src/ui/calc-*.js`.

## Rules that apply to every calculator

- **SI inside.** Every measurement is converted to metres, square metres, cubic metres, kilograms or kg/m³ before any calculation, and shown in the unit you pick afterwards. Conversion factors are exact by definition (international inch 0.0254 m, foot 0.3048 m, avoirdupois pound 0.45359237 kg). Results are rounded to 12 significant digits to remove floating-point noise, far beyond what a tape measure gives. The readout plates show 4 significant digits and the step tables 6.
- **A unit is always chosen, never guessed.** Each measurement has its own unit list next to the box. A number is never read in a unit you did not choose.
- **Typed numbers.** Western and Arabic-Indic digits (٠-٩, ۰-۹) are accepted. A decimal point or a single decimal comma (`12,5` is 12.5) is accepted. `1,234` is read as 1234 (thousands). Exponent notation (`1e3`), several separators in odd places (`1,2,5`) and text are refused with the reason, not guessed.
- **A blank is not zero.** A missing density, price or measurement leaves the figure that needs it out and says what is missing. It never produces a 0.
- **Mistakes are written at the box**, in red, in the language of the page, and no result is shown while a box is wrong. A warning is different: the result is shown and the warning says what to check (for example a length over 30 m, which usually means a wrong unit).
- **Limits.** At most 1,000,000 pieces, any length up to 1,000 m, at most 200 stations; timber density 50-1500 kg/m³ (panels 50-3000). These are typing-mistake guards, not engineering limits.
- **Work is kept while you move around the page** (in memory, per calculator) and is lost when the page is reloaded unless saved.

## Timber: volume and weight

| Shape | Formula | Inputs |
|---|---|---|
| Rectangular | V = L × W × H per piece | length, width, height (thickness), number of pieces, optional density |
| Round | V = π/4 × D² × L per piece | diameter, length, number of pieces, optional density |
| Irregular (stations) | sum over the segments between neighbouring stations | positions along the piece (metres or any length unit) and the size at each station: diameter, or width and height; number of pieces; optional density |

Weight per piece = V × density. Totals multiply by the number of pieces.

**Irregular pieces.** Each segment between two stations (length *l*, end areas *A₁* and *A₂*) is worked out in one of two ways, chosen on the page:

- *Straight taper* (default): the prismoidal rule for a frustum, V = l/3 × (A₁ + A₂ + √(A₁A₂)). This is exact for a straight cone or a straight tapered rectangular piece when width and height both taper in proportion.
- *Smalian between stations*: V = l × (A₁ + A₂)/2, which reads slightly high when the size changes.

Areas come from the diameter (π/4 × d²) or the width times the height. Positions must increase from one station to the next; a station that is not beyond the one above is refused at its row. If the first station is not at 0, or the last is short of the piece, only the stretch between the first and last station is counted and the page says so with the two positions.

## Buy and cost

**Solid timber.** To buy = net volume × (1 + waste ÷ 100). Weight to buy = volume to buy × density. Cost = volume to buy × price per unit, where the price may be per m³, per ft³ or per board foot and is converted. The currency is a three-letter code (shown in capitals). Choosing a species from the saved list fills the density, and the price and currency if the species has them; typing over the density forgets the species. **Use the volume from the Volume and weight tab** copies the figure and its unit.

**Sheet materials.** Sheet area = length × width. Either enter the *number of sheets*, or an *area to cover* with a waste allowance: sheets to buy = ⌈area × (1 + waste ÷ 100) ÷ sheet area⌉. Volume = total area × thickness. Weight from a density, or from kg/m² (not both). Price per sheet or per m² (not both).

## Unit converter

Five categories: length, area, volume, mass, density. Type a value, pick its unit, and every unit of the category is shown. A value of up to 10¹² is accepted; negative numbers are refused. It converts within a category only; it never turns a volume into a weight (that needs a density: use the calculators). Notable exact values: 1 ft = 304.8 mm; 1 board foot = 144 in³ = 0.002359737216 m³.

## Log calculator

Areas are A = π/4 × d²; *A₁* and *A₂* belong to the small and large ends, *Aₘ* to the middle, *L* is the length.

| Formula | Volume per log | Needs |
|---|---|---|
| Smalian | (A₁ + A₂)/2 × L | both end diameters |
| Huber | Aₘ × L | middle diameter or girth |
| Newton | (A₁ + 4Aₘ + A₂)/6 × L | both ends and the middle |
| Hoppus | (G/4)² × L, G = girth at the middle | middle diameter or girth |

Whatever can be worked out from what you measured is shown; the rest says which measurement it lacks (never a zero). Each formula is compared with Newton's, which is exact for the cylinder, the cone and the paraboloid.

- The middle may be a diameter or a girth (G = π × d).
- **Bark** is the thickness on one side; twice that is taken off every diameter. A bark that would remove a whole diameter is refused.
- **Warnings:** ends entered the wrong way round (same volume, check for a mix-up); a middle diameter outside both ends (a bulging log or a measuring slip).
- Diameters are asked in centimetres and the length in metres by default; the unit lists let you change that.

## What these figures are not

These limits are printed with every result that they apply to.

- **Geometric volume only.** Timber sold by nominal size (a "2×4" is really smaller) is priced from the nominal size, which gives a larger volume than the real one.
- **No moisture correction.** Use the density of the timber as it is now; the same species varies from tree to tree and with moisture.
- **A "board foot" here is only a unit** (144 in³). It is **not** one of the log scales (Doyle, Scribner, International ¼-inch) that mills use to estimate lumber from a log, and no such rule is implemented.
- **Hoppus is a trade measure**, about 78.5 % of the true volume (π/4 of the cylinder at the middle girth). Compare it only with other Hoppus figures.
- **The four log formulas assume a regular shape.** None knows the real shape of a real log. Defects (rot, sweep, hollow centres) are not deducted.
- **A sheet count worked out from an area is a minimum.** It ignores kerf and the shapes of the parts; use the cutting sketch for a real layout.
- **The irregular calculator** handles round or rectangular sections measured at stations. Anything else (oval, tapered on one side only) needs more stations or another method.
- **Prices** are used as typed in the currency typed; there is no conversion between currencies. Nothing is written to costing records yet (Phase 6).

## Saving, opening, printing

- **Save** stores the inputs, the headline figures, a name, optional notes and an optional project in the local database (store `calculations`, in the JSON export and the repository sync). Saving a calculation that was opened from a record **updates** it; **Save as a new calculation** makes another record. Opening a record replaces the work in that calculator after asking, if there are unsaved changes.
- **Print** (the Print button, or the browser's print) gives one A4 landscape page set with the title, name, date, every input with its unit, the results, the warnings and the *How far to trust this* list, and the step tables opened. The form, tabs and save bar are left off.

## How it was checked

- **Unit tests (Vitest)** in `tests/`: `units.test.js`, `timber-volume.test.js`, `log-volume.test.js`, `material-calc.test.js`, `calculations.test.js`, `calc-forms.test.js`, `calc-layouts.test.js`, `calc-session.test.js`, `unit-table.test.js`, plus the translation tests that check every code the calculators can produce has an English and an Arabic text with the same placeholders. The formulas were also broken on purpose to confirm the tests catch it. The log formulas are checked against shapes with a known exact volume (cylinder, cone, paraboloid).
- **Browser checks (Playwright)**, `e2e/calculators.cjs`, 142 checks against the production build in Chromium. Expected numbers were worked out by hand, not copied from the page: for example 2400 × 100 × 50 mm × 10 pieces = 0.12 m³ and 72 kg at 600 kg/m³; a 300 mm × 3 m round piece = 0.2121 m³; four stations (0, 300), (1, 280), (2, 260), (3.5, 240) = 0.19703 m³ by the prismoidal rule; a 3.5 m log with ends 25 and 35 cm and middle 30 cm = Smalian 0.254273, Huber 0.247400, Newton 0.249691 and Hoppus 0.194308 m³. The checks also cover typing in other units, every error and warning, Enter-key entry in the stations table, saving, updating, opening and deleting, Arabic digits typed and shown, right-to-left layout, phone width (no sideways scrolling, 44 px touch targets, 16 px text), the layout answering to the width of the content rather than the screen, contrast in the light theme, and a print-to-PDF run read back as text.
- **Not tested:** screen readers; Safari, iOS and Firefox; a real phone's touch screen and on-screen keyboard; a real printer.
