import { TOOLS, defaultState, restoreState, INPUT_UNITS } from './calc-forms.js';
import { packState, unpackState } from './calculations.js';
import { AUTO_UNIT } from '../engines/dimension.js';

/**
 * What the calculator pages remember while the app is open (in memory only; nothing here is saved anywhere).
 *
 * Moving to another tab draws that tab again from scratch, and so does changing the language, so what was typed lives
 * here and not in the page. There is one session for each calculator: the typed text and chosen units (`state`, the
 * same shape that is saved with a saved calculation) and the details of the saved calculation it belongs to, if any
 * (`meta`: its id, name, project and notes, and what the state looked like when it was saved, to tell whether it has
 * changed since).
 */

/** Calculators that share the "Volume & weight" tab, and the ones that share the "Materials" tab. */
export const VOLUME_TOOLS = Object.freeze(['rectangular', 'cylindrical', 'irregular']);
export const MATERIAL_TOOLS = Object.freeze(['material-timber', 'material-sheet']);
const GROUPS = Object.freeze({ volume: VOLUME_TOOLS, materials: MATERIAL_TOOLS });

const sessions = new Map();
const chosen = { volume: VOLUME_TOOLS[0], materials: MATERIAL_TOOLS[0] };
let startUnit = AUTO_UNIT; // the unit chosen in Settings for every length box, or AUTO_UNIT for the usual unit of each calculator

/** The state as it would be saved, as one string: two states with the same key are the same state. */
export const stateKey = (state) => JSON.stringify(packState(state));

const blankMeta = () => ({ id: null, name: '', projectId: '', notes: '', savedKey: null });

function assertTool(tool) {
  if (!TOOLS.includes(tool)) throw new RangeError(`Unknown calculator: ${String(tool)}`);
}

/** The live session of a calculator. Changing `state.values`, `state.rows` or `meta` changes the session. */
export function getSession(tool) {
  assertTool(tool);
  if (!sessions.has(tool)) sessions.set(tool, { state: defaultState(tool, startUnit), meta: blankMeta() });
  return sessions.get(tool);
}

const isEmpty = ({ state, meta }, tool, unit) => meta.id === null && meta.name === '' && meta.projectId === '' && meta.notes === '' && stateKey(state) === stateKey(defaultState(tool, unit));

/** The unit every length box starts in (AUTO_UNIT: the usual unit of each calculator). */
export const getStartUnit = () => startUnit;

/**
 * Sets the unit every length box starts in: the person's choice in Settings. A calculator with nothing typed in it starts
 * again in the new unit; one that has been used keeps the units it was used in, because a number and its unit belong together.
 * Anything that is not AUTO_UNIT or a length unit counts as AUTO_UNIT.
 */
export function setStartUnit(unit) {
  const next = unit !== AUTO_UNIT && INPUT_UNITS.length.includes(unit) ? unit : AUTO_UNIT;
  if (next === startUnit) return;
  for (const [tool, session] of sessions) {
    if (isEmpty(session, tool, startUnit)) session.state = defaultState(tool, next);
  }
  startUnit = next;
}

/** Starts the calculator again from nothing. */
export function resetSession(tool) {
  assertTool(tool);
  sessions.delete(tool);
  return getSession(tool);
}

/** True when nothing has been typed or chosen yet and no saved calculation is open, so replacing the session loses nothing. */
export function isPristine(tool) {
  return isEmpty(getSession(tool), tool, startUnit);
}

/**
 * True when replacing the session would lose something: typed inputs that were never saved, or a saved calculation that was
 * changed after it was saved. A session that is empty, or that matches the saved calculation it was opened from, loses nothing.
 */
export function hasUnsavedWork(tool) {
  const { meta } = getSession(tool);
  if (isPristine(tool)) return false;
  return meta.id === null ? true : isChangedSinceSaved(tool);
}

/** Puts a saved calculation into its calculator's session (the figures are worked out again from the inputs). */
export function openSaved(record) {
  assertTool(record?.tool);
  const session = {
    state: restoreState(record.tool, unpackState(record), startUnit),
    meta: { id: record.id, name: record.name ?? '', projectId: record.projectId ?? '', notes: record.notes ?? '', savedKey: null },
  };
  session.meta.savedKey = stateKey(session.state);
  sessions.set(record.tool, session);
  for (const [group, tools] of Object.entries(GROUPS)) if (tools.includes(record.tool)) chosen[group] = record.tool;
  return session;
}

/** Remembers that the session was saved as `record`, with the inputs it had at that moment. */
export function markSaved(tool, record) {
  const session = getSession(tool);
  session.meta = { id: record.id, name: record.name, projectId: record.projectId ?? '', notes: record.notes ?? '', savedKey: stateKey(session.state) };
  return session;
}

/** Forgets the link with a saved calculation (it was deleted, or the person wants to save the inputs as a new one). */
export function detachSaved(tool) {
  const session = getSession(tool);
  session.meta = { ...session.meta, id: null, savedKey: null };
  return session;
}

/** True when a saved calculation is open and its inputs have changed since it was saved. */
export function isChangedSinceSaved(tool) {
  const { state, meta } = getSession(tool);
  return meta.id !== null && meta.savedKey !== null && stateKey(state) !== meta.savedKey;
}

/** Which calculator a shared tab shows ('volume': rectangular, round or irregular; 'materials': solid timber or sheets). */
export function chosenTool(group) {
  if (!Object.hasOwn(GROUPS, group)) throw new RangeError(`Unknown group: ${String(group)}`);
  return chosen[group];
}

export function chooseTool(group, tool) {
  if (!Object.hasOwn(GROUPS, group)) throw new RangeError(`Unknown group: ${String(group)}`);
  if (!GROUPS[group].includes(tool)) throw new RangeError(`${String(tool)} is not in the group ${group}`);
  chosen[group] = tool;
}

/** Test helper: forgets everything. */
export function forgetEverything() {
  sessions.clear();
  startUnit = AUTO_UNIT;
  chosen.volume = VOLUME_TOOLS[0];
  chosen.materials = MATERIAL_TOOLS[0];
}
