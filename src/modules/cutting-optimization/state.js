import { defaultDraft } from '../../engines/job.js';

/** The database store of saved layouts. */
export const STORE = 'cuttingLayouts';

/**
 * What the cutting page remembers. It lives at module level so the entries survive a change of language and moving to
 * another page and back; nothing is written to the database until the person saves a layout.
 */
export const state = {
  draft: defaultDraft(),
  input: null, // the request the drawn result was calculated from
  result: null,
  messages: [], // shown once, by the tab that is open
  busy: false,
  calcKey: null, // identifies the draft the result was drawn from
  pasteText: '',
  saved: null,
  damaged: 0,
};

/** Identifies the inputs a sketch was drawn from. The name of the layout is not part of the calculation. */
export const draftKey = (draft) => JSON.stringify({ ...draft, name: undefined });

/** A drawn sketch belongs to the inputs it was calculated from; any edit after that makes it out of date. */
export const isStale = () => state.result !== null && draftKey(state.draft) !== state.calcKey;
