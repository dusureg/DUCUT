import { describe, it, expect } from 'vitest';
import { tabForKey, neighbourTab, swipeTab, shiftDirection, SWIPE_MIN_DISTANCE, SWIPE_DOMINANCE } from '../src/ui/tab-logic.js';

describe('tabForKey', () => {
  it('moves right with ArrowRight and left with ArrowLeft in a left-to-right page', () => {
    expect(tabForKey({ key: 'ArrowRight', index: 1, count: 4 })).toBe(2);
    expect(tabForKey({ key: 'ArrowLeft', index: 1, count: 4 })).toBe(0);
  });

  it('wraps around at both ends (the WAI-ARIA tabs pattern)', () => {
    expect(tabForKey({ key: 'ArrowRight', index: 3, count: 4 })).toBe(0);
    expect(tabForKey({ key: 'ArrowLeft', index: 0, count: 4 })).toBe(3);
  });

  it('mirrors the arrows in a right-to-left page, where the next tab is on the left', () => {
    expect(tabForKey({ key: 'ArrowLeft', index: 1, count: 4, dir: 'rtl' })).toBe(2);
    expect(tabForKey({ key: 'ArrowRight', index: 1, count: 4, dir: 'rtl' })).toBe(0);
    expect(tabForKey({ key: 'ArrowLeft', index: 3, count: 4, dir: 'rtl' })).toBe(0);
  });

  it('jumps to the first and last tab with Home and End, in both directions', () => {
    for (const dir of ['ltr', 'rtl']) {
      expect(tabForKey({ key: 'Home', index: 2, count: 4, dir })).toBe(0);
      expect(tabForKey({ key: 'End', index: 1, count: 4, dir })).toBe(3);
    }
  });

  it('ignores every other key', () => {
    for (const key of ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'a', 'Tab', 'PageDown']) {
      expect(tabForKey({ key, index: 1, count: 4 })).toBeNull();
    }
  });

  it('refuses a position that does not exist', () => {
    expect(tabForKey({ key: 'ArrowRight', index: 4, count: 4 })).toBeNull();
    expect(tabForKey({ key: 'ArrowRight', index: -1, count: 4 })).toBeNull();
    expect(tabForKey({ key: 'ArrowRight', index: 0, count: 0 })).toBeNull();
    expect(tabForKey({ key: 'ArrowRight', index: 0.5, count: 4 })).toBeNull();
    expect(tabForKey({ key: 'ArrowRight', index: 0, count: NaN })).toBeNull();
  });

  it('stays on the only tab when there is one', () => {
    expect(tabForKey({ key: 'ArrowRight', index: 0, count: 1 })).toBe(0);
  });
});

describe('neighbourTab', () => {
  it('gives the next and the previous tab', () => {
    expect(neighbourTab({ index: 1, count: 4, step: 1 })).toBe(2);
    expect(neighbourTab({ index: 1, count: 4, step: -1 })).toBe(0);
  });

  it('does not wrap: there is nothing before the first or after the last tab', () => {
    expect(neighbourTab({ index: 0, count: 4, step: -1 })).toBeNull();
    expect(neighbourTab({ index: 3, count: 4, step: 1 })).toBeNull();
  });

  it('only accepts a step of one tab', () => {
    expect(neighbourTab({ index: 1, count: 4, step: 2 })).toBeNull();
    expect(neighbourTab({ index: 1, count: 4, step: 0 })).toBeNull();
    expect(neighbourTab({ index: 1, count: 4 })).toBeNull();
  });

  it('refuses nonsense positions', () => {
    expect(neighbourTab({ index: 'a', count: 4, step: 1 })).toBeNull();
    expect(neighbourTab({ index: 0, count: 0, step: 1 })).toBeNull();
  });
});

describe('swipeTab', () => {
  it('dragging left opens the next tab in a left-to-right page, dragging right the previous', () => {
    expect(swipeTab({ dx: -120, dy: 5, index: 1, count: 3 })).toBe(2);
    expect(swipeTab({ dx: 120, dy: -5, index: 1, count: 3 })).toBe(0);
  });

  it('is mirrored in a right-to-left page', () => {
    expect(swipeTab({ dx: 120, dy: 5, index: 1, count: 3, dir: 'rtl' })).toBe(2);
    expect(swipeTab({ dx: -120, dy: 5, index: 1, count: 3, dir: 'rtl' })).toBe(0);
  });

  it('does not wrap: a swipe past the first or last tab does nothing', () => {
    expect(swipeTab({ dx: -120, dy: 0, index: 2, count: 3 })).toBeNull();
    expect(swipeTab({ dx: 120, dy: 0, index: 0, count: 3 })).toBeNull();
    expect(swipeTab({ dx: 120, dy: 0, index: 2, count: 3, dir: 'rtl' })).toBeNull();
  });

  it('needs a minimum distance, and the minimum itself counts', () => {
    expect(swipeTab({ dx: -(SWIPE_MIN_DISTANCE - 1), dy: 0, index: 0, count: 3 })).toBeNull();
    expect(swipeTab({ dx: -SWIPE_MIN_DISTANCE, dy: 0, index: 0, count: 3 })).toBe(1);
  });

  it('treats a mostly vertical drag as scrolling, not as a swipe', () => {
    expect(swipeTab({ dx: -100, dy: 100, index: 0, count: 3 })).toBeNull();
    expect(swipeTab({ dx: -100, dy: 70, index: 0, count: 3 })).toBeNull();
  });

  it('accepts a drag that is exactly as sideways as the limit, and rejects one just short of it', () => {
    const dy = 50;
    const edge = SWIPE_DOMINANCE * dy;
    expect(swipeTab({ dx: -edge, dy, index: 0, count: 3 })).toBe(1);
    expect(swipeTab({ dx: -(edge - 0.5), dy, index: 0, count: 3 })).toBeNull();
  });

  it('refuses numbers that are not numbers', () => {
    expect(swipeTab({ dx: NaN, dy: 0, index: 0, count: 3 })).toBeNull();
    expect(swipeTab({ dx: -100, dy: undefined, index: 0, count: 3 })).toBeNull();
    expect(swipeTab({ dx: Infinity, dy: 0, index: 0, count: 3 })).toBeNull();
  });
});

describe('shiftDirection', () => {
  it('says which way the content should slide', () => {
    expect(shiftDirection(0, 2)).toBe('forward');
    expect(shiftDirection(2, 0)).toBe('backward');
    expect(shiftDirection(1, 1)).toBe('none');
  });
});
