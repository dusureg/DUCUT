/**
 * The decisions behind the tab bar, kept free of the page so they can be tested: which tab a key, a button or a swipe
 * leads to, and which way the content should slide. `dir` is the reading direction of the page ('ltr' or 'rtl'):
 * in a right-to-left page the "next" tab is on the left, so the arrow keys and the swipe flip.
 */
export const SWIPE_MIN_DISTANCE = 56; // px the finger must travel sideways
export const SWIPE_DOMINANCE = 1.6; // sideways travel must be this many times the vertical travel, or it is a scroll

function validCount(count) {
  return Number.isInteger(count) && count > 0;
}

/**
 * The tab to show after `key` was pressed while a tab has focus, or null when the key means nothing here.
 * Arrow keys wrap around at the ends (the WAI-ARIA tabs pattern); Home and End jump to the first and last tab.
 */
export function tabForKey({ key, index, count, dir = 'ltr' }) {
  if (!validCount(count) || !Number.isInteger(index) || index < 0 || index >= count) return null;
  const toward = (step) => (index + step + count) % count;
  const rtl = dir === 'rtl';
  switch (key) {
    case 'ArrowRight':
      return toward(rtl ? -1 : 1);
    case 'ArrowLeft':
      return toward(rtl ? 1 : -1);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** The next (step 1) or previous (step -1) tab for the shift buttons. No wrapping: null at either end. */
export function neighbourTab({ index, count, step }) {
  if (!validCount(count) || !Number.isInteger(index) || (step !== 1 && step !== -1)) return null;
  const target = index + step;
  return target >= 0 && target < count ? target : null;
}

/**
 * The tab a finger swipe leads to, or null when the movement was too short, too diagonal, or has no tab beyond it.
 * The content follows the finger: dragging left shows what lies to the right, which in a left-to-right page is the
 * next tab, and in a right-to-left page the previous one.
 */
export function swipeTab({ dx, dy, index, count, dir = 'ltr' }) {
  if (![dx, dy].every(Number.isFinite)) return null;
  if (Math.abs(dx) < SWIPE_MIN_DISTANCE) return null;
  if (Math.abs(dx) < SWIPE_DOMINANCE * Math.abs(dy)) return null;
  const towardNext = dir === 'rtl' ? dx > 0 : dx < 0;
  return neighbourTab({ index, count, step: towardNext ? 1 : -1 });
}

/** 'forward' when the new tab lies after the old one, 'backward' when before, 'none' when it did not change. */
export function shiftDirection(from, to) {
  if (to === from) return 'none';
  return to > from ? 'forward' : 'backward';
}
