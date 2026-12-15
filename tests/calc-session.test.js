import { describe, it, expect, beforeEach } from 'vitest';
import { TOOLS, defaultState, calculate } from '../src/services/calc-forms.js';
import { packState, packSummary } from '../src/services/calculations.js';
import {
  VOLUME_TOOLS, MATERIAL_TOOLS, stateKey, getSession, resetSession, isPristine, openSaved, markSaved, detachSaved, isChangedSinceSaved, hasUnsavedWork, chosenTool, chooseTool, forgetEverything,
} from '../src/services/calc-session.js';

beforeEach(() => forgetEverything());

const record = (tool, values, extra = {}) => ({
  id: 'CAL-0000000001',
  name: 'Table legs',
  tool,
  projectId: 'PRJ-1',
  notes: 'for the oak table',
  values: Object.entries(values).map(([key, value]) => ({ key, value })),
  rows: [],
  summary: [],
  ...extra,
});

describe('calculator sessions', () => {
  it('start from the defaults of the calculator and are not shared between calculators', () => {
    for (const tool of TOOLS) {
      expect(getSession(tool).state).toEqual(defaultState(tool));
      expect(getSession(tool).meta).toEqual({ id: null, name: '', projectId: '', notes: '', savedKey: null });
    }
    getSession('rectangular').state.values.length = '2400';
    expect(getSession('cylindrical').state.values.length).toBeUndefined();
    expect(getSession('rectangular').state.values.length).toBe('2400'); // the session is live: it is still there when the tab is drawn again
  });

  it('refuse a calculator that does not exist', () => {
    expect(() => getSession('nope')).toThrow(RangeError);
    expect(() => resetSession('nope')).toThrow(RangeError);
    expect(() => openSaved({ tool: 'nope', id: 'x' })).toThrow(RangeError);
    expect(() => openSaved(undefined)).toThrow(RangeError);
  });

  it('start again from nothing on reset', () => {
    getSession('log').state.values.length = '4';
    getSession('log').meta.name = 'x';
    const fresh = resetSession('log');
    expect(fresh.state).toEqual(defaultState('log'));
    expect(fresh.meta.name).toBe('');
  });

  it('know when nothing has been typed or opened, so nothing is lost by replacing it', () => {
    expect(isPristine('rectangular')).toBe(true);
    getSession('rectangular').state.values.length = '2400';
    expect(isPristine('rectangular')).toBe(false);
    getSession('rectangular').state.values.length = '';
    expect(isPristine('rectangular')).toBe(true); // typed and cleared again
    getSession('rectangular').meta.name = 'draft';
    expect(isPristine('rectangular')).toBe(false);
    getSession('irregular').state.rows[0].position = '0';
    expect(isPristine('irregular')).toBe(false);
    getSession('cylindrical').state.values.lengthUnit = 'm'; // a chosen unit is a choice too
    expect(isPristine('cylindrical')).toBe(false);
  });
});

describe('opening and saving', () => {
  it('opening a saved calculation fills the session of its calculator with what was typed, laid over the defaults', () => {
    const session = openSaved(record('rectangular', { length: '2400', width: '100', height: '50', lengthUnit: 'mm', quantity: '3' }));
    expect(session.state.values).toMatchObject({ length: '2400', width: '100', height: '50', quantity: '3', widthUnit: 'mm', volumeOut: 'm3' });
    expect(session.meta).toMatchObject({ id: 'CAL-0000000001', name: 'Table legs', projectId: 'PRJ-1', notes: 'for the oak table' });
    expect(getSession('rectangular')).toBe(session);
    expect(calculate('rectangular', session.state).result.totalVolumeM3).toBeCloseTo(3 * 0.012, 12);
    expect(isChangedSinceSaved('rectangular')).toBe(false);
  });

  it('only the opened calculator changes, and a record from another version still opens', () => {
    getSession('cylindrical').state.values.diameter = '80';
    openSaved(record('log', { length: '4', middle: '25', futureOption: 'x' }, { projectId: undefined, notes: undefined }));
    expect(getSession('cylindrical').state.values.diameter).toBe('80');
    expect(getSession('log').state.values).toMatchObject({ length: '4', middle: '25', middleKind: 'diameter', futureOption: 'x' });
    expect(getSession('log').meta).toMatchObject({ projectId: '', notes: '' });
  });

  it('an option saved with something that is not a choice comes back as the default', () => {
    const session = openSaved(record('material-sheet', { demand: 'both', weightBasis: 'density' }));
    expect(session.state.values).toMatchObject({ demand: 'sheets', weightBasis: 'density' });
  });

  it('opening a calculation of the volume or materials group makes the shared tab show that calculator', () => {
    expect(chosenTool('volume')).toBe('rectangular');
    openSaved(record('irregular', {}));
    expect(chosenTool('volume')).toBe('irregular');
    openSaved(record('material-sheet', {}));
    expect(chosenTool('materials')).toBe('material-sheet');
    openSaved(record('log', {}));
    expect(chosenTool('volume')).toBe('irregular'); // the log calculator has a page of its own
  });

  it('notices a change made after opening, and a change that is undone is no change', () => {
    openSaved(record('rectangular', { length: '2400' }));
    const { state } = getSession('rectangular');
    state.values.length = '2500';
    expect(isChangedSinceSaved('rectangular')).toBe(true);
    state.values.length = '2400';
    expect(isChangedSinceSaved('rectangular')).toBe(false);
    state.values.length = ' 2400 '; // spaces around a typed number are not a change
    expect(isChangedSinceSaved('rectangular')).toBe(false);
  });

  it('markSaved links the session to the record with the inputs it had at that moment', () => {
    const { state } = getSession('cylindrical');
    state.values.diameter = '100';
    expect(isChangedSinceSaved('cylindrical')).toBe(false); // nothing saved, so nothing can have changed since saving
    markSaved('cylindrical', { id: 'CAL-1', name: 'Pole', projectId: undefined, notes: undefined });
    expect(getSession('cylindrical').meta).toEqual({ id: 'CAL-1', name: 'Pole', projectId: '', notes: '', savedKey: stateKey(state) });
    state.values.diameter = '120';
    expect(isChangedSinceSaved('cylindrical')).toBe(true);
    detachSaved('cylindrical');
    expect(getSession('cylindrical').meta).toMatchObject({ id: null, savedKey: null, name: 'Pole' });
    expect(isChangedSinceSaved('cylindrical')).toBe(false);
  });

  it('says whether replacing a session would lose anything', () => {
    expect(hasUnsavedWork('rectangular')).toBe(false); // nothing typed
    getSession('rectangular').state.values.length = '2400';
    expect(hasUnsavedWork('rectangular')).toBe(true); // typed, never saved
    markSaved('rectangular', { id: 'CAL-1', name: 'Leg' });
    expect(hasUnsavedWork('rectangular')).toBe(false); // saved as it is
    getSession('rectangular').state.values.length = '2500';
    expect(hasUnsavedWork('rectangular')).toBe(true); // changed since saving
    openSaved(record('rectangular', { length: '2400' }));
    expect(hasUnsavedWork('rectangular')).toBe(false); // just opened
    detachSaved('rectangular');
    expect(hasUnsavedWork('rectangular')).toBe(true); // no longer saved anywhere, and not empty
  });

  it('the key of a state is the same for the same typing and is what would be saved', () => {
    const a = defaultState('rectangular');
    const b = defaultState('rectangular');
    expect(stateKey(a)).toBe(stateKey(b));
    b.values.length = '1';
    expect(stateKey(a)).not.toBe(stateKey(b));
    expect(stateKey(b)).toBe(JSON.stringify(packState(b)));
    expect(packSummary({})).toEqual([]);
  });
});

describe('the shared tabs', () => {
  it('remember which calculator they show, and only accept their own', () => {
    expect(VOLUME_TOOLS).toEqual(['rectangular', 'cylindrical', 'irregular']);
    expect(MATERIAL_TOOLS).toEqual(['material-timber', 'material-sheet']);
    chooseTool('volume', 'cylindrical');
    expect(chosenTool('volume')).toBe('cylindrical');
    expect(() => chooseTool('volume', 'log')).toThrow(RangeError);
    expect(() => chooseTool('materials', 'rectangular')).toThrow(RangeError);
    expect(() => chooseTool('nope', 'rectangular')).toThrow(RangeError);
    expect(() => chosenTool('nope')).toThrow(RangeError);
    expect(chosenTool('materials')).toBe('material-timber');
  });
});
