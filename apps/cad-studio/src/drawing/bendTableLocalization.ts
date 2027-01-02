import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export interface DrawingTableColumnLike {
  readonly key: string;
  readonly label: string;
  readonly unit?: string;
  readonly digits?: number;
  readonly align?: string;
}

export interface DrawingTableContentLike {
  readonly title?: string;
  readonly columns?: readonly DrawingTableColumnLike[];
  readonly rows?: readonly (readonly unknown[])[];
  readonly notes?: readonly string[];
}

const RAW_BEND_ID_RE = /^(?:b\d+(?:_part\d+)?\s+)?(?:n\d+(?:_p\d+)?\.)?bend\d*$/i;
const RAW_NODE_PREFIX_RE = /^(?:b\d+(?:_part\d+)?\s+)?n\d+(?:_p\d+)?\.[A-Za-z0-9_.-]+$/i;

/**
 * Maps internal kernel bend identifiers (`n2.bend`, `n3.bend`, `n4.bend`, `b0 n2.bend`, `bend0`)
 * to clean sequential user-facing labels (`B1`, `B2`, `B3` in EN; `굽힘 1`, `굽힘 2`, `굽힘 3` in KO) (#1782).
 */
export function formatDrawingBendId(rawId: unknown, rowIndex: number, locale: StudioLocale): string {
  const n = Math.max(1, Math.floor(rowIndex) + 1);
  if (typeof rawId !== 'string') {
    return studioT(locale, 'drawWs.bendTable.bendSeq', { n });
  }
  const trimmed = rawId.trim();
  if (!trimmed || RAW_BEND_ID_RE.test(trimmed) || RAW_NODE_PREFIX_RE.test(trimmed)) {
    return studioT(locale, 'drawWs.bendTable.bendSeq', { n });
  }
  return trimmed;
}

function localizeBendTableNote(note: string, locale: StudioLocale): string {
  const trimmed = note.trim();
  const kEstMatch = /^(?:[^:]+:\s*)?T\s+([0-9.]+)\s*mm;\s*K\s+([0-9.]+)\s+for every bend\s*\(an estimate[^)]*\)$/i.exec(trimmed);
  if (kEstMatch) {
    return studioT(locale, 'drawWs.bendTable.noteKFactorEstimate', { t: kEstMatch[1]!, k: kEstMatch[2]! });
  }
  const kMatch = /^(?:[^:]+:\s*)?T\s+([0-9.]+)\s*mm;\s*K\s+([0-9.]+)\s+for every bend$/i.exec(trimmed);
  if (kMatch) {
    return studioT(locale, 'drawWs.bendTable.noteKFactor', { t: kMatch[1]!, k: kMatch[2]! });
  }
  const tblMatch = /^(?:[^:]+:\s*)?T\s+([0-9.]+)\s*mm;\s*K\s+from the bend table,\s*by bend$/i.exec(trimmed);
  if (tblMatch) {
    return studioT(locale, 'drawWs.bendTable.noteFromTable', { t: tblMatch[1]! });
  }
  return note;
}

function isEmptyTableCell(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' || trimmed === '—' || trimmed === '-';
  }
  return false;
}

/**
 * Localizes and compacts a drawing Bend Table (`from: 'bends'`):
 * - Translates title, headers, direction (`UP`/`DOWN`), and footer notes into the active locale.
 * - Replaces internal bend IDs (`n2.bend`, `n3.bend`, `n4.bend`) with sequential labels (`B1` / `굽힘 1`).
 * - Drops the trailing `TABLE ROWS` column when every row uses a scalar K-factor (all cells empty),
 *   reclaiming horizontal sheet width so the bend table stays clear of the `FLAT PATTERN` view (#1782).
 */
export function localizeBendTableContent<T extends DrawingTableContentLike>(content: T, locale: StudioLocale): T {
  const columns = Array.isArray(content.columns) ? content.columns : [];
  const rows = Array.isArray(content.rows) ? content.rows : [];
  const isBendTable =
    content.title === 'BEND TABLE'
    || (columns.some(col => col.key === 'bend') && columns.some(col => col.key === 'ba' || col.key === 'k'));
  if (!isBendTable) return content;

  const bendColIdx = columns.findIndex(col => col.key === 'bend');
  const dirColIdx = columns.findIndex(col => col.key === 'dir');
  const tableColIdx = columns.findIndex(col => col.key === 'table');
  const dropEmptyTableCol =
    tableColIdx >= 0
    && rows.length > 0
    && rows.every(row => !Array.isArray(row) || isEmptyTableCell(row[tableColIdx]));

  const keptIndices: number[] = [];
  const nextColumns: DrawingTableColumnLike[] = [];
  for (let i = 0; i < columns.length; i++) {
    if (dropEmptyTableCol && i === tableColIdx) continue;
    keptIndices.push(i);
    const col = columns[i]!;
    let label = col.label;
    if (col.key === 'bend') label = studioT(locale, 'drawWs.bendTable.colBend');
    else if (col.key === 'dir') label = studioT(locale, 'drawWs.bendTable.colDir');
    else if (col.key === 'angle') label = studioT(locale, 'drawWs.bendTable.colAngle');
    else if (col.key === 'included') label = studioT(locale, 'drawWs.bendTable.colIncluded');
    else if (col.key === 'table') label = studioT(locale, 'drawWs.bendTable.colTableRows');
    nextColumns.push(label === col.label ? col : { ...col, label });
  }

  const nextRows = rows.map((row, rowIdx) => {
    if (!Array.isArray(row)) return row;
    return keptIndices.map(origIdx => {
      const cell = row[origIdx];
      if (origIdx === bendColIdx) {
        return formatDrawingBendId(cell, rowIdx, locale);
      }
      if (origIdx === dirColIdx && typeof cell === 'string') {
        const upper = cell.trim().toUpperCase();
        if (upper === 'UP') return studioT(locale, 'flatPattern.direction.up');
        if (upper === 'DOWN') return studioT(locale, 'flatPattern.direction.down');
      }
      return cell;
    });
  });

  const nextNotes = Array.isArray(content.notes)
    ? content.notes.map(note => localizeBendTableNote(note, locale))
    : content.notes;

  return {
    ...content,
    title: content.title === 'BEND TABLE' ? studioT(locale, 'drawWs.bendTable.title') : content.title,
    columns: nextColumns,
    rows: nextRows,
    ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
  } as T;
}
