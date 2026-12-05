import { t } from '../../i18n/index.js';
import { normalizeTable, normalizeJson } from '../../engines/parts-import.js';
import { createParts, loadProduction } from '../../services/parts.js';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_SHOWN = 12;

/**
 * Reads an Excel (.xlsx) or JSON file of parts and saves them to a project, all or nothing.
 * @returns {Promise<{ok: boolean, text: string, details: string[]}>} text and details are ready to show
 */
export async function importPartsFile(db, file, { projectId, fmt, defaultMaterialId = '', defaultBandId = '' }) {
  const fail = (text, details = []) => ({ ok: false, text, details });
  const name = file.name.toLocaleLowerCase();
  const isXlsx = name.endsWith('.xlsx');
  const isJson = name.endsWith('.json');
  if (!isXlsx && !isJson) return fail(t('pt.imp.TYPE'));
  if (file.size > MAX_FILE_BYTES) return fail(t('pt.imp.TOO_BIG', { max: fmt(MAX_FILE_BYTES / 1024 / 1024, 0) }));

  try {
    const data = await loadProduction(db);
    const context = {
      materials: data.materialChoices,
      bands: [...data.bands.values()].filter((record) => record.category === 'edge-banding'),
      cutLists: data.cutLists.filter((list) => list.projectId === projectId),
      defaultMaterialId: defaultMaterialId || undefined,
      defaultBandId: defaultBandId || undefined,
    };

    let parsed;
    if (isXlsx) {
      // Loaded only when someone imports a spreadsheet, so the reader is not part of every page.
      const { readSheet } = await import('read-excel-file/browser');
      parsed = normalizeTable(await readSheet(file), context);
    } else parsed = normalizeJson(await file.text(), context);

    const problem = (error, rowOf = (row) => row) => {
      const where = error.row > 0 ? t('pt.imp.row', { row: fmt(rowOf(error.row), 0) }) : '';
      const field = error.field ? t(`pt.imp.field.${error.field}`) : '';
      return [where, field, t(`pt.imp.${error.code}`, { ...(error.params ?? {}), field })].filter(Boolean).join(' — ');
    };
    const summarize = (errors, rowOf) => {
      const lines = errors.slice(0, MAX_SHOWN).map((error) => problem(error, rowOf));
      if (errors.length > MAX_SHOWN) lines.push(t('ep.importMore', { count: fmt(errors.length - MAX_SHOWN, 0) }));
      return lines;
    };

    if (!parsed.ok) return fail(t('pt.imp.failed', { count: fmt(parsed.errors.length, 0) }), summarize(parsed.errors));

    const saved = await createParts(db, parsed.rows.map((row) => row.input), { defaults: { projectId } });
    if (!saved.ok) {
      // createParts counts rows in the order given; show the row number the person sees in the sheet.
      const rowOf = (n) => parsed.rows[n - 1]?.row ?? n;
      const errors = saved.errors.map((error) => ({ ...error, row: error.row }));
      const lines = errors.slice(0, MAX_SHOWN).map((error) => {
        const field = error.field ? t(`pt.imp.field.${error.field}`) : '';
        const message = error.code === 'PROJECT_NO_CODE' ? t('err.PROJECT_NO_CODE') : t(`err.${error.code}`, error.params ?? {});
        return [t('pt.imp.row', { row: fmt(rowOf(error.row), 0) }), field, message].filter(Boolean).join(' — ');
      });
      if (errors.length > MAX_SHOWN) lines.push(t('ep.importMore', { count: fmt(errors.length - MAX_SHOWN, 0) }));
      return fail(t('pt.imp.failed', { count: fmt(saved.errors.length, 0) }), lines);
    }
    const details = parsed.ignored.length > 0 ? [t('pt.imp.ignored', { columns: parsed.ignored.join(', ') })] : [];
    return { ok: true, text: t('pt.imp.done', { count: fmt(saved.created, 0) }), details };
  } catch (error) {
    return fail(t('ep.failed', { message: error.message }));
  }
}
