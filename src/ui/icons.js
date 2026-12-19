import Menu from 'lucide/dist/esm/icons/menu.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';
import ChevronLeft from 'lucide/dist/esm/icons/chevron-left.mjs';
import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs';
import Sun from 'lucide/dist/esm/icons/sun.mjs';
import Moon from 'lucide/dist/esm/icons/moon.mjs';
import Languages from 'lucide/dist/esm/icons/languages.mjs';
import PanelLeftClose from 'lucide/dist/esm/icons/panel-left-close.mjs';
import PanelLeftOpen from 'lucide/dist/esm/icons/panel-left-open.mjs';
import Gauge from 'lucide/dist/esm/icons/gauge.mjs';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';
import Layers from 'lucide/dist/esm/icons/layers.mjs';
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs';
import SquareStack from 'lucide/dist/esm/icons/square-stack.mjs';
import Boxes from 'lucide/dist/esm/icons/boxes.mjs';
import Trees from 'lucide/dist/esm/icons/trees.mjs';
import ClipboardList from 'lucide/dist/esm/icons/clipboard-list.mjs';
import Cuboid from 'lucide/dist/esm/icons/cuboid.mjs';
import Tag from 'lucide/dist/esm/icons/tag.mjs';
import Barcode from 'lucide/dist/esm/icons/barcode.mjs';
import QrCode from 'lucide/dist/esm/icons/qr-code.mjs';
import Frame from 'lucide/dist/esm/icons/frame.mjs';
import Scissors from 'lucide/dist/esm/icons/scissors.mjs';
import Recycle from 'lucide/dist/esm/icons/recycle.mjs';
import Coins from 'lucide/dist/esm/icons/coins.mjs';
import FolderKanban from 'lucide/dist/esm/icons/folder-kanban.mjs';
import FileChartColumn from 'lucide/dist/esm/icons/file-chart-column.mjs';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import TriangleAlert from 'lucide/dist/esm/icons/triangle-exclamation-point.mjs';
import CircleAlert from 'lucide/dist/esm/icons/circle-exclamation-point.mjs';
import Info from 'lucide/dist/esm/icons/info.mjs';
import { markGeometry } from '../brand/mark.js';

/**
 * Icons are inline SVG so they take the text colour, work offline and need no request. Most come from Lucide (ISC licence,
 * see THIRD_PARTY_NOTICES.md); the log is drawn here. Every icon is a list of [tag, attributes] shapes on a
 * 24 x 24 grid. Nothing here comes from user input, and the SVG is built with createElementNS, never from a string.
 */
// A log standing on its end: the cut face with its growth rings on top, the bark running down the side.
const LOG = [
  ['ellipse', { cx: 12, cy: 7, rx: 7, ry: 3 }],
  ['ellipse', { cx: 12, cy: 7, rx: 3, ry: 1.2 }],
  ['path', { d: 'M5 7v10' }],
  ['path', { d: 'M19 7v10' }],
  ['path', { d: 'M5 17a7 3 0 0 0 14 0' }],
];

const NODES = Object.freeze({
  menu: Menu,
  close: X,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  sun: Sun,
  moon: Moon,
  language: Languages,
  'menu-collapse': PanelLeftClose,
  'menu-expand': PanelLeftOpen,
  dashboard: Gauge,
  settings: SlidersHorizontal,
  plywood: Layers,
  panels: LayoutGrid,
  layered: SquareStack,
  inventory: Boxes,
  timber: Trees,
  log: LOG,
  cutlist: ClipboardList,
  parts: Cuboid,
  tag: Tag,
  barcode: Barcode,
  qr: QrCode,
  edge: Frame,
  cutting: Scissors,
  offcuts: Recycle,
  costing: Coins,
  projects: FolderKanban,
  reports: FileChartColumn,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleAlert,
  info: Info,
});

/** Which icon stands for which module in the menu and on the dashboard. */
export const MODULE_ICONS = Object.freeze({
  dashboard: 'dashboard',
  settings: 'settings',
  plywood: 'plywood',
  'industrial-panels': 'panels',
  'layered-materials': 'layered',
  'sheet-management': 'inventory',
  timber: 'timber',
  'log-calculator': 'log',
  'cut-list': 'cutlist',
  'parts-management': 'parts',
  identification: 'tag',
  barcode: 'barcode',
  qr: 'qr',
  'edge-banding': 'edge',
  'cutting-optimization': 'cutting',
  offcuts: 'offcuts',
  costing: 'costing',
  projects: 'projects',
  reports: 'reports',
});

export const ICON_NAMES = Object.freeze(Object.keys(NODES));
export const ICON_SHAPES = Object.freeze(['path', 'rect', 'circle', 'line', 'polyline', 'polygon', 'ellipse']);

/** The shapes of an icon, for tests and for drawing outside the page. */
export function iconNodes(name) {
  if (!Object.hasOwn(NODES, name)) throw new RangeError(`Unknown icon: ${name}`);
  return NODES[name];
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function shape(tag, attrs, doc) {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

/**
 * An icon as an SVG element. Square line ends and bevelled corners give the angular, machined look of the design.
 * Icons are decorative: the button or link around them carries the name, so they are hidden from screen readers.
 */
export function icon(name, { size = 20, className = '', doc = globalThis.document } = {}) {
  const svg = shape(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.75,
      'stroke-linecap': 'square',
      'stroke-linejoin': 'bevel',
      'aria-hidden': 'true',
      focusable: 'false',
      class: `icon ${className}`.trim(),
    },
    doc,
  );
  for (const [tag, attrs] of iconNodes(name)) svg.append(shape(tag, attrs, doc));
  return svg;
}

/**
 * The brand mark (see src/brand/mark.js): timber grain cut by a saw line, on a plate with two cut corners.
 * Colours come from the stylesheet (.brand-plate, .brand-grain, .brand-leg), so the mark follows the theme.
 */
export function brandMark({ size = 36, doc = globalThis.document } = {}) {
  const mark = markGeometry('full');
  const svg = shape('svg', { viewBox: `0 0 ${mark.size} ${mark.size}`, width: size, height: size, 'aria-hidden': 'true', focusable: 'false', class: 'brand-mark' }, doc);
  svg.append(
    shape('path', { class: 'brand-plate', d: mark.tile }, doc),
    ...mark.arches.map((d) => shape('path', { class: 'brand-grain', d, fill: 'none', 'stroke-width': mark.strokeWidth, 'stroke-linejoin': 'round' }, doc)),
    ...mark.legs.map((d) => shape('path', { class: 'brand-leg', d }, doc)),
  );
  return svg;
}
