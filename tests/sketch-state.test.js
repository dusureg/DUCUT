import { describe, it, expect, beforeEach } from 'vitest';
import { state, seedDraft, draftKey, isStale } from '../src/modules/cutting-optimization/state.js';
import { defaultDraft } from '../src/engines/job.js';

/** The page keeps its entries at module level; every test starts from a page that has just been opened for the first time. */
function freshPage() {
  state.draft = defaultDraft('mm');
  state.seedUnit = 'mm';
  state.pasteUnit = null;
  state.result = null;
  state.calcKey = null;
}

describe('the cutting page starts in the unit chosen in Settings', () => {
  beforeEach(freshPage);

  it('an untouched page follows the choice', () => {
    seedDraft('in');
    expect(state.draft).toEqual(defaultDraft('in'));
    expect(state.seedUnit).toBe('in');
  });

  it('and follows it again when the choice changes while still untouched', () => {
    seedDraft('in');
    seedDraft('cm');
    expect(state.draft).toEqual(defaultDraft('cm'));
    seedDraft('mm');
    expect(state.draft).toEqual(defaultDraft('mm'));
  });

  it('a page where something has been typed keeps what was typed', () => {
    state.draft.parts[0].length = '720';
    seedDraft('ft');
    expect(state.draft.parts[0].length).toBe('720');
    expect(state.draft.parts[0].lengthUnit).toBe('mm');
    expect(state.draft.sheet.lengthUnit).toBe('mm');
    expect(state.seedUnit).toBe('ft');
  });

  it('a unit changed by hand counts as typing: the choice in Settings does not undo it', () => {
    state.draft.sheet.lengthUnit = 'cm';
    seedDraft('in');
    expect(state.draft.sheet.lengthUnit).toBe('cm');
  });

  it('the name of the layout survives, and asking again with the same unit changes nothing', () => {
    state.draft.name = 'Kitchen';
    seedDraft('in');
    expect(state.draft.name).toBe('Kitchen');
    expect(state.draft.sheet.lengthUnit).toBe('in');
    const before = state.draft;
    seedDraft('in');
    expect(state.draft).toBe(before);
  });
});

describe('a result belongs to the units it was calculated in', () => {
  beforeEach(freshPage);

  it('changing only a unit makes the drawn result out of date, because the same number now means something else', () => {
    state.draft.parts[0] = { ...state.draft.parts[0], length: '720', width: '560' };
    state.result = { sheets: [] };
    state.calcKey = draftKey(state.draft);
    expect(isStale()).toBe(false);
    state.draft.parts[0].lengthUnit = 'cm';
    expect(isStale()).toBe(true);
    state.draft.parts[0].lengthUnit = 'mm';
    expect(isStale()).toBe(false);
  });

  it('the name of the layout is not part of what the result was drawn from', () => {
    state.result = { sheets: [] };
    state.calcKey = draftKey(state.draft);
    state.draft.name = 'Another name';
    expect(isStale()).toBe(false);
  });
});
