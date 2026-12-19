# Interface design

How the application looks, why, and the rules that keep it consistent. The rules that can be checked by a program are checked
(`tests/styles.test.js`, `tests/tab-logic.test.js`, `tests/ui-state.test.js`, `e2e/shell-and-tabs.cjs`); this page says which
things are not.

## The idea

The people using this work in a workshop: bright windows, dust, gloves, a phone in one hand and a tape measure in the other.
The interface is styled like the control panel of a machine, not like a website:

- the menu on the side is the machine housing: always dark, with an amber bar marking the page you are on;
- every figure that matters (a count, a volume, a result) is shown on a **readout plate**: a recessed dark display with the
  number lit in amber, its two opposite corners cut off. This is the one memorable element; everything else stays quiet;
- the tab bar is drawn as a **measuring scale** (tick marks) with an amber cursor that slides to the open tab;
- warnings and errors use hazard stripes, and nothing else does.

There are no soft shadows, no gradients as decoration, no all-capital labels, and corners are 4 to 6px. Movement happens only
as an answer to something the person did (opening the menu, changing tab); it is switched off by the system setting
"reduce motion".

## Colours

All colours are custom properties in `src/styles/tokens.css`. Colours that change with the theme are written three times:
light (the default), dark when the system asks for it, and dark when the person picked it in the app. A test checks that the
two dark blocks are identical and that both themes define the same names.

| Group | Tokens | Used for |
|---|---|---|
| Surfaces | `bg`, `panel`, `panel-2`, `field` | page, cards, table headers and buttons, text fields |
| Lines | `line`, `line-strong`, `tick`, `tick-strong`, `row-hover` | dividers, edges of controls, scale marks |
| Text | `text`, `muted`, `accent-text` | body text, secondary text, links and icons |
| Signals | `danger`, `warn-text`, `ok-text` and their `-bg` | messages and status chips |
| Focus | `focus` | the keyboard focus ring |
| Same in both themes | `amber`, `amber-hover`, `on-amber`, `plate`, `readout`, `rail-*`, `hazard-*` | primary buttons, readout plates, the side menu |

Contrast is measured, not judged by eye: `tests/styles.test.js` computes the WCAG ratio for 37 pairs in each theme (body text
and secondary text on every surface at least 4.5:1, the edges of controls and the focus ring at least 3:1) and for the
colours used on paper. Adding a colour pair that is used for text means adding it to that list.

Settings offers three choices: follow the system (the default), light, or dark. The top bar also has a button that flips
between light and dark without opening Settings.

## Type

**Tajawal** (Google Fonts, SIL Open Font License) is the only typeface, for Arabic and Latin. It is bundled with the app
(`@fontsource/tajawal`), so it works offline and nothing is requested from another site. See `THIRD_PARTY_NOTICES.md`.

- Weights 400 (text), 500 (labels, buttons, tabs) and 700 (headings, figures, emphasis). Tajawal has no 600; a test fails if a
  stylesheet asks for a weight that is not available, so the browser never fakes bold. Browsers are also told never to fake an
  italic (`font-synthesis: none`), which would break joined Arabic letters.
- Base size is 16px. Tajawal's Latin letters are small for their size (x-height about 0.45 em), so the sizes below the base
  are one step larger than they would be in most fonts: 14px for labels and chips, 15px for field labels.
- Line height 1.55 for English and 1.65 for Arabic. No letter-spacing is ever applied to Arabic (a rule with `!important`).
- **Figures are proportional.** Tajawal has no tabular figures (checked in the font's GSUB table: only `frac` and `liga`), so
  `font-variant-numeric: tabular-nums` would do nothing and is not used. Numbers in tables are right-aligned (left-aligned in
  Arabic, that is, at the end of the line) and a column uses one number of decimals, so decimal points line up to within a
  fraction of a character. Values that change while the person types (a calculator result) sit on a plate whose size does not
  depend on the value.
- **Vertical position.** Tajawal puts 64% of its height above the baseline and 36% below. Measured on the rendered pixels,
  Latin text then sits about 3px too high inside a 38px button, and Arabic about 2px. The font faces in `fonts.css` therefore
  declare `ascent-override: 79%` and `descent-override: 21%` (they add up to 100%, so line heights do not change). After this,
  the same measurement gives Latin −0.5px and Arabic +0.9px on average. **Safari and iOS browsers ignore these descriptors**, so there
  the text sits about 2 to 3px higher than centred. That is a known, accepted limit; nothing breaks.
- Codes such as `KIT-011` are never split over two lines (`.code` cells); a narrow table scrolls sideways instead.

## Layout

| Width | Menu | Notes |
|---|---|---|
| 1024px and wider | docked beside the page, 288px wide; a button in the top bar collapses it to a 76px icon rail and back | the choice is remembered on the device (`localStorage`, key `timber-industrial:ui`); collapsing does not redraw the page |
| below 1024px | a drawer over the page, opened from the top bar | the page behind is inert and does not scroll; Escape, the dimmed area, the close button or choosing a page closes it; the first three return focus to the menu button, choosing a page moves it to the page content |

Growing the window past 1024px with the drawer open closes the drawer. Page content is at most 1360px wide with side gutters of
16 to 40px (12 to 28px in the top bar); both edges also respect the safe areas of the device (a notch, rounded corners).

On touch screens (`pointer: coarse`) buttons and fields are at least 44px tall and text fields are 16px, which stops phones
from zooming in when a field is tapped. Readout plates are 150 to 240px wide, so two sit side by side on a phone.

The top bar has two quick buttons: the other language (shown by its own name) and light/dark. The language button redraws
the page in the other language (focus stays on the button); the light/dark button changes the colours without redrawing the
page, unless Settings is open, where the theme choice is shown.

## Right-to-left

The whole interface mirrors when the language is Arabic: menu on the right, drawer from the right, chevrons turned, the cut
corners of the plates and the direction of tab shifting. Style sheets use logical properties (`margin-inline-start`,
`inset-inline-end`, `text-align: start`); a test fails when a stylesheet uses `margin-left`, `padding-right`, `text-align:
left` and so on. The only exception is the tab cursor, which is positioned from the left edge of the strip in both directions
because it is moved with a transform measured from that edge.

## Tabs

`renderTabs(outlet, ctx, { id, title, note, tabs })` in `src/ui/tabs.js`. Each tab is `{ id, title, render(element, ctx) }`.
To add a tab to a page, add an entry to its `tabs` list; the bar, keys, swipe, memory and mirroring come with it. A page with
one tab gets no bar.

Ways to move: click a tab; the previous and next buttons at the end of the bar (disabled at the ends); on the tab bar, Left and
Right arrows (wrapping; mirrored in Arabic), Home and End; on a touch screen, swipe sideways over the content. A swipe is
ignored when it starts in a text field, in anything marked `data-no-swipe`, or in a table that scrolls sideways (that gesture
scrolls the table), and when it is shorter than 56px or not clearly more sideways than vertical. The open tab of each page is
remembered while the app is open.

The roles are the standard ones (`tablist`, `tab`, `tabpanel`, roving tab index), which lets a screen reader announce the
position; this has not been tried with a real screen reader (see the end of this page).

## Components

| Component | Where | Notes |
|---|---|---|
| `readout({ label, value, unit, small })` | `src/ui/components.js` | `value` is text that is already formatted; the plate adds nothing to it |
| `chip(text, kind)` | same | kinds: neutral, available, partial, planned; "planned" is also dashed, so it does not rely on colour |
| `icon(name)`, `brandMark()` | `src/ui/icons.js` | Lucide icons, drawn with square caps; two icons are custom (standing log, logo mark). The mark's shapes come from `src/brand/mark.js`; its colours from `--amber` and `--on-amber`, and it is not mirrored in right-to-left pages |
| Module board | dashboard | tiles grouped like the menu, with phase and status chips |
| Tables | `.table-wrap` | `.num` aligns to the end, `.code` never wraps |
| Notices | `.notice` and `.form-message` | error and warning carry an icon and a word, not only a colour |

## Logo and icons

The mark is flat-sawn timber grain: three nested pointed arches, cut across by one saw line. The part below the cut is slid sideways, so the legs of the arches no longer continue the lines above and read like the bars of a barcode: timber on one side of the kerf, a labelled part on the other. It sits on the chamfered plate (two cut corners) used for buttons and plates in the interface. Colours are the amber of the interface and its dark ink, on a night background for the app icons.

Two drawings share the idea: *full* (three arches) from 40 px up, and *small* (two heavier arches) for the favicon, so the cut and the grain still read at 16 px. Everything is plain paths on a 64 × 64 grid with no clip paths or ids, so the same shapes serve the menu logo (built as DOM, coloured by tokens) and the files (`public/`, written by `build/make-icons.cjs`). The maskable icon keeps the plate inside the 80 % safe circle; the iOS icon has a night backdrop because iOS rounds the corners itself. `tests/brand-assets.test.js` checks that every shape stays inside the plate and the safe margins, and that the SVG files are exactly what the module produces. Chosen from three rounds of candidates (rings with a cut looked like a target or a prohibition sign; the arches read as wood).

## Printing

Paper is white whatever the screen theme: `print.css` forces every themed colour back to its light value (a test checks that no
token is left out, because a dark theme's pale warning colour on white paper is unreadable), hides the menu, the top bar and
the controls, and prints the readout plates as plain black figures.

## What is checked, and what is not

Checked by programs:

- colour blocks agree and every listed colour pair reaches its ratio, in both themes and on paper (`tests/styles.test.js`);
- fonts exist, only existing weights are used, only Tajawal is named, no left/right hard-wiring, every `var(--x)` is declared and
  every token is used;
- the tab and menu rules (`tests/tab-logic.test.js`, `tests/ui-state.test.js`);
- in Chromium, with a real browser: the menu in every state, focus handling, tabs by click, keys and touch events, both
  languages, phone/tablet/desktop widths, the print layout (`e2e/shell-and-tabs.cjs`, run by hand).

**Not** checked, and worth knowing:

- Safari, iOS and Firefox have not been run. Safari ignores the font metric overrides (see Type).
- Touch swiping was tested with synthetic touch events in Chromium, not on a real phone.
- No screen reader (NVDA, VoiceOver, TalkBack) has been used. The roles and labels are standard, but that is not the same as listening to it.
- Visual quality is judged from screenshots; there is no automated visual-regression test.
