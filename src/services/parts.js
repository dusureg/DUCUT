import { saveRecord, importCsv, RecordError } from './records.js';
import { parseCsv } from '../utils/csv.js';
import { parts as partsEntity } from '../data/entities.js';
import { analyzeLayers } from '../engines/layered.js';
import { findDuplicateParts } from '../engines/parts.js';
import { validateRecord } from '../core/entity.js';

/**
 * Part numbering, merging and loading for the production pages.
 *
 * A part code is the project's code, a hyphen and a number: KIT-001, KIT-002 ... The number only goes up. A code is
 * never issued again, even when its part was deleted: the project remembers the last code it issued, and the next
 * number is one more than the highest of that and of every part code the project currently has. If the project's code
 * is changed, numbering starts again under the new code (old parts keep the codes printed on their labels).
 */
export const CODE_DIGITS = 3;

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const formatPartCode = (projectCode, number) => `${projectCode}-${String(number).padStart(CODE_DIGITS, '0')}`;

/** The number in a part code that belongs to `projectCode`, or null for any other text. */
export function numberOf(projectCode, id) {
  const match = new RegExp(`^${escapeRegex(projectCode)}-(\\d+)$`).exec(String(id ?? ''));
  return match ? Number(match[1]) : null;
}

/**
 * Builds a synchronous id generator for new parts, from the projects and parts as they are now.
 * Use it as `makeId` of saveRecord / importCsv. `issued()` tells which codes it handed out, by project id, so the
 * caller can record them with commitIssuedCodes() once the save has succeeded.
 * `reserved` are ids that are about to be saved with their own code (rows of an import file that name their id): they
 * count as taken, so a generated code never collides with them and numbering continues after the highest of them.
 */
export async function partIdMaker(db, { reserved = [] } = {}) {
  const projects = new Map((await db.getAll('projects')).map((project) => [project.id, project]));
  const taken = new Set([...(await db.getAll('parts')).map((part) => part.id), ...reserved]);
  const next = new Map(); // project code -> next number
  const issued = new Map(); // project id -> last code handed out

  const make = (_prefix, value) => {
    const project = projects.get(value.projectId);
    if (!project?.code) throw new RecordError('The project has no code, so part codes cannot be made.', 'PROJECT_NO_CODE', 'projectId');
    const code = project.code;
    if (!next.has(code)) {
      let highest = 0;
      for (const id of taken) highest = Math.max(highest, numberOf(code, id) ?? 0);
      highest = Math.max(highest, numberOf(code, project.lastPartCode) ?? 0);
      next.set(code, highest + 1);
    }
    let number = next.get(code);
    while (taken.has(formatPartCode(code, number))) number += 1;
    const id = formatPartCode(code, number);
    taken.add(id);
    next.set(code, number + 1);
    issued.set(project.id, id);
    return id;
  };
  return { make, issued: () => new Map(issued) };
}

/** Records the last code issued on each project. Called after the parts were saved. */
export async function commitIssuedCodes(db, issued, { now = new Date() } = {}) {
  const updated = [];
  for (const [projectId, code] of issued) {
    const project = await db.get('projects', projectId);
    if (!project) continue;
    const previous = numberOf(project.code ?? '', project.lastPartCode);
    const number = numberOf(project.code ?? '', code);
    if (number === null || (previous !== null && previous >= number)) continue;
    updated.push({ ...project, lastPartCode: code, updatedAt: now.toISOString() });
  }
  if (updated.length > 0) await db.writeStores({ projects: updated });
}

/** Saves a part. A new part gets the next code of its project; an edited part keeps its code. */
export async function savePart(db, input, { id = null, now = new Date() } = {}) {
  if (id !== null) return saveRecord(db, partsEntity, input, { id, now });
  const maker = await partIdMaker(db);
  const result = await saveRecord(db, partsEntity, input, { now, makeId: maker.make });
  if (result.ok) await commitIssuedCodes(db, maker.issued(), { now });
  return result;
}

/** The ids that rows of a CSV text name explicitly. Unreadable text gives none: the import itself reports it. */
function idsInCsv(csvText) {
  try {
    const [header = [], ...rows] = parseCsv(csvText);
    const column = header.map((cell) => cell.trim()).indexOf('id');
    return column < 0 ? [] : rows.map((row) => (row[column] ?? '').trim()).filter((id) => id !== '');
  } catch {
    return [];
  }
}

/**
 * Imports parts from CSV text. Rows without an id get the next code of their project. All or nothing.
 * With `projectId` the import belongs to that one project: the projectId column becomes optional and rows of another project are refused.
 */
export async function importParts(db, csvText, { now = new Date(), projectId = null } = {}) {
  const maker = await partIdMaker(db, { reserved: idsInCsv(csvText) });
  const scope = projectId ? { field: 'projectId', value: projectId } : null;
  const result = await importCsv(db, partsEntity, csvText, { now, makeId: maker.make, scope });
  if (result.ok) await commitIssuedCodes(db, maker.issued(), { now });
  return result;
}

/**
 * Saves already-parsed rows (from a JSON or Excel file) as new parts, all or nothing. Each row is checked like a form
 * entry. `defaults` (project, cut list) fill in what a row leaves out.
 * @returns {Promise<{ok: true, created: number} | {ok: false, errors: {row: number, field: string, code: string}[]}>}
 */
export async function createParts(db, rows, { defaults = {}, now = new Date() } = {}) {
  const related = {};
  for (const store of ['projects', 'cutLists', 'materials', 'plywood', 'industrialPanels', 'layeredMaterials', 'timberSpecies']) {
    related[store] = new Map((await db.getAll(store)).map((record) => [record.id, record]));
  }
  const refs = Object.fromEntries(Object.entries(related).map(([store, records]) => [store, new Set(records.keys())]));
  const maker = await partIdMaker(db);
  const timestamp = now.toISOString();
  const errors = [];
  const staged = [];
  rows.forEach((row, index) => {
    const checked = validateRecord(partsEntity, { ...defaults, ...row }, { refs });
    for (const error of checked.errors) errors.push({ row: index + 1, ...error });
    if (!checked.valid) return;
    for (const rule of partsEntity.rules) for (const error of rule(checked.value, { related, existing: [], selfId: null })) errors.push({ row: index + 1, ...error });
    staged.push({ row: index + 1, value: checked.value });
  });
  if (errors.length > 0) return { ok: false, errors };

  const records = [];
  for (const { row, value } of staged) {
    try {
      records.push({ id: maker.make('PRT', value), ...value, createdAt: timestamp, updatedAt: timestamp });
    } catch (error) {
      if (!(error instanceof RecordError)) throw error;
      errors.push({ row, field: error.field, code: error.code });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  if (records.length > 0) await db.writeStores({ parts: records });
  await commitIssuedCodes(db, maker.issued(), { now });
  return { ok: true, created: records.length };
}

/**
 * Merges part lines that are the same part entered more than once: the first (by id) takes the total quantity and the
 * others are removed, in one all-or-nothing write. The ids must really be duplicates of each other.
 * Labels already printed for the removed lines no longer match any part, so callers should say so.
 * @returns {Promise<{ok: true, kept: string, removed: string[], quantity: number} | {ok: false, code: string}>}
 */
export async function mergeParts(db, ids, { now = new Date() } = {}) {
  const wanted = [...new Set(ids)];
  if (wanted.length < 2) return { ok: false, code: 'NEED_TWO' };
  const found = [];
  for (const id of wanted) {
    const part = await db.get('parts', id);
    if (!part) return { ok: false, code: 'NOT_FOUND' };
    found.push(part);
  }
  const groups = findDuplicateParts(found);
  if (groups.length !== 1 || groups[0].parts.length !== found.length) return { ok: false, code: 'NOT_DUPLICATES' };
  const [keep, ...rest] = groups[0].parts;
  const quantity = groups[0].totalQuantity;
  const maxQuantity = partsEntity.fields.find((field) => field.key === 'quantity').max;
  if (quantity > maxQuantity) return { ok: false, code: 'QUANTITY_TOO_LARGE' };
  await db.writeChanges({ parts: { put: [{ ...keep, quantity, updatedAt: now.toISOString() }], remove: rest.map((part) => part.id) } });
  return { ok: true, kept: keep.id, removed: rest.map((part) => part.id), quantity };
}

/* ---------- loading for the pages ---------- */

/**
 * Looks materials up for the part checks and the cutting hand-off: id -> { name, kind, thickness|null, sheet|null }.
 * Plywood and panels have a sheet size and thickness; a layered material has a total thickness only; timber has neither.
 */
export async function loadMaterialLookup(db) {
  return (await loadMaterialIndex(db)).lookup;
}

/** The lookup function and the list of every material a part may use ({ id, name, kind }), for matching names in imports. */
export async function loadMaterialIndex(db) {
  const [plywood, panels, layered, timber] = await Promise.all(['plywood', 'industrialPanels', 'layeredMaterials', 'timberSpecies'].map((store) => db.getAll(store)));
  const map = new Map();
  for (const record of plywood) map.set(record.id, { name: record.name, kind: 'plywood', thickness: record.thickness, sheet: { length: record.length, width: record.width } });
  for (const record of panels) map.set(record.id, { name: record.name, kind: 'panel', thickness: record.thickness, sheet: { length: record.length, width: record.width } });
  for (const record of layered) map.set(record.id, { name: record.name, kind: 'layered', thickness: analyzeLayers(record.layers).totalThickness, sheet: null });
  for (const record of timber) map.set(record.id, { name: record.commonName, kind: 'timber', thickness: null, sheet: null });
  return { lookup: (id) => map.get(id) ?? null, choices: [...map].map(([id, material]) => ({ id, name: material.name, kind: material.kind })) };
}

/** Everything the production pages need, read together. */
export async function loadProduction(db) {
  const [projects, cutLists, parts, materials, index] = await Promise.all([
    db.getAll('projects'),
    db.getAll('cutLists'),
    db.getAll('parts'),
    db.getAll('materials'),
    loadMaterialIndex(db),
  ]);
  return {
    projects: projects.sort((a, b) => String(a.name).localeCompare(String(b.name))),
    cutLists,
    parts,
    materials,
    bands: new Map(materials.map((record) => [record.id, record])),
    lookup: index.lookup,
    materialChoices: index.choices.sort((a, b) => a.name.localeCompare(b.name)),
  };
}
