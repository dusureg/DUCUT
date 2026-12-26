import { DEFAULT_UNIT } from '../../engines/dimension.js';
import { defaultDraft } from '../../engines/job.js';

/** The database store of saved layouts. */
export const STORE = 'cuttingLayouts';

/**
 * What the cutting page remembers. It lives at module level so the entries survive a change of language and moving to
 * another page and back; nothing is written to the database until the person saves a layout.
 */
export const state = {
  draft: defaultDraft(DEFAULT_UNIT),
  seedUnit: DEFAULT_UNIT, // the unit the draft was started in, while nothing has been typed yet (see seedDraft)
  input: null, // the request the drawn result was calculated from
  result: null,
  calcDraft: null, // a copy of the draft the result was calculated from; a saved layout keeps it, so its units survive
  messages: [], // shown once, by the tab that is open
  busy: false,
  calcKey: null, // identifies the draft the result was drawn from
  pasteText: '',
  pasteUnit: null, // the unit of pasted sizes that have none; follows the unit of the sheet until the person chooses
  saved: null,
  damaged: 0,
};

/** Identifies the inputs a sketch was drawn from. The name of the layout is not part of the calculation. */
export const draftKey = (draft) => JSON.stringify({ ...draft, name: undefined });

/** A drawn sketch belongs to the inputs it was calculated from; any edit after that makes it out of date. */
export const isStale = () => state.result !== null && draftKey(state.draft) !== state.calcKey;

/**
 * Starts the page in the unit a person has chosen in Settings. Only a draft that has not been touched follows the choice;
 * once something is typed (or a layout is opened) the sizes keep the units they were typed in.
 */
export function seedDraft(unit) {
  if (state.seedUnit === unit) return;
  const untouched = draftKey(state.draft) === draftKey(defaultDraft(state.seedUnit));
  if (untouched) {
    state.draft = { ...defaultDraft(unit), name: state.draft.name };
    state.pasteUnit = null;
  }
  state.seedUnit = unit;
}
