import { featureLabel, type ConfigurationDesignTable, type ConfigurationRow, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { syncParametricMadeValues } from '../app/studioParameterActions';
import { evaluateNumericExpressionDetailed } from '../app/mathExpression';
import type { StudioLocale } from '../i18n/studioI18n';
import {
  applyDesignConfiguration,
  auditDesignTableEnvelope,
  diffDesignConfigurations,
  evaluateDesignTable,
  exportDesignTableCsv,
  importDesignTableCsv,
  type ConfigurationDiffReport,
  type DesignConfigurationRow,
  type DesignTable,
  type DesignTableEnvelopeAudit,
  type DesignTableEnvelopeRules,
  type DesignTableEvaluationReport,
} from '@barocss/cad-model/engine';

export interface DesignTableFeatureOption {
  readonly key: string;
  readonly label: string;
  readonly kind: string;
  readonly index: number;
  readonly defaultSuppressed: boolean;
}

const NON_SUPPRESSIBLE_KINDS: ReadonlySet<string> = new Set([
  'sketch',
  'datum-plane',
  'datum-axis',
  'datum-point',
  'plane-along-path',
  'construction-plane',
]);

const QUICK_PARAM_SCALE_PRESETS: readonly { readonly suffix: string; readonly scale: number }[] = [
  { suffix: 'Compact', scale: 0.85 },
  { suffix: 'Heavy', scale: 1.15 },
];

const DEFAULT_TABLE_NAME = 'Studio Design Table';

const EMPTY_SUPPRESSED: Readonly<Record<string, boolean>> = {};

function titleCaseKind(kind: string): string {
  return kind
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Extract user-facing suppressible features from a document for `$STATE@<feature>` toggles. */
export function extractSuppressibleFeatures(
  doc: StudioDoc,
  locale?: StudioLocale,
): readonly DesignTableFeatureOption[] {
  const kindCounts = new Map<string, number>();
  const out: DesignTableFeatureOption[] = [];
  let sawBaseSolid = false;

  for (let index = 0; index < doc.nodes.length; index++) {
    const node = doc.nodes[index] as ModelNode & { readonly name?: string };
    if (NON_SUPPRESSIBLE_KINDS.has(node.kind)) continue;
    if (!sawBaseSolid) {
      // Keep the primary base feature unsuppressed so variants remain valid solids.
      sawBaseSolid = true;
      continue;
    }
    const nextCount = (kindCounts.get(node.kind) ?? 0) + 1;
    kindCounts.set(node.kind, nextCount);
    const customName = typeof node.name === 'string' && node.name.trim().length > 0 ? node.name.trim() : null;
    const rawFallback = locale
      ? formatTreeFeatureLabel(featureLabel(node, index, doc.nodes), locale)
      : `${titleCaseKind(node.kind)} ${nextCount}`;
    const label = customName ?? rawFallback;
    const key = node.id && node.id.trim().length > 0 ? node.id : String(index);
    out.push({
      key,
      label,
      kind: node.kind,
      index,
      defaultSuppressed: Boolean(node.suppressed),
    });
  }
  return out;
}

/**
 * Captures the current document's suppressed feature map (`{ [featureKey]: true }`)
 * using the canonical suppressible feature keys so saving a configuration from the
 * Parameters panel preserves model-tree suppression state (#1675).
 */
export function captureCurrentSuppressedFeatures(
  doc: StudioDoc,
): Record<string, boolean> | undefined {
  const suppressed: Record<string, boolean> = {};
  for (const feat of extractSuppressibleFeatures(doc)) {
    if (feat.defaultSuppressed) suppressed[feat.key] = true;
  }
  return Object.keys(suppressed).length > 0 ? suppressed : undefined;
}

/**
 * Single Source of Truth reader for document configurations (#1465):
 * Reads `doc.designTable.rows` first, migrates legacy `doc.configurations` transparently,
 * and falls back to a single `Baseline` row when neither exists.
 */
export interface DesignTableMaterialPreset {
  readonly id: string;
  readonly label: string;
  readonly densityGPerCm3: number;
}

export const DESIGN_TABLE_MATERIAL_PRESETS: readonly DesignTableMaterialPreset[] = Object.freeze([
  { id: 'al-6061', label: 'Aluminum 6061', densityGPerCm3: 2.7 },
  { id: 'steel-1018', label: 'Mild Steel 1018', densityGPerCm3: 7.85 },
  { id: 'ss-304', label: 'Stainless 304', densityGPerCm3: 8.0 },
  { id: 'brass-c360', label: 'Brass C360', densityGPerCm3: 8.5 },
  { id: 'abs', label: 'ABS', densityGPerCm3: 1.04 },
  { id: 'pa12', label: 'Nylon PA12', densityGPerCm3: 1.01 },
]);

/** Evaluates document `parameterExpressions` topologically against a configuration row (#1708). */
export function resolveDesignRowEffectiveParameters(
  doc: Pick<StudioDoc, 'parameters' | 'parameterExpressions'>,
  row: DesignConfigurationRow,
  overriddenExprKeys?: ReadonlySet<string>,
): {
  readonly effectiveParams: Record<string, number>;
  readonly formulaKeys: ReadonlySet<string>;
} {
  const exprs = doc.parameterExpressions ?? {};
  const formulaKeys = new Set<string>(
    Object.keys(exprs).filter((k) => typeof exprs[k] === 'string' && exprs[k]!.trim().length > 0),
  );
  const resolved: Record<string, number> = {
    ...doc.parameters,
    ...row.parameters,
  };
  const activeExprKeys = [...formulaKeys].filter((k) => !overriddenExprKeys?.has(k));
  const maxPasses = Math.max(1, activeExprKeys.length + 1);
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    for (const key of activeExprKeys) {
      const expr = exprs[key]!;
      const ev = evaluateNumericExpressionDetailed(expr, resolved);
      if (ev.ok && Number.isFinite(ev.value)) {
        const rounded = Math.round(ev.value * 1e6) / 1e6;
        if (resolved[key] !== rounded) {
          resolved[key] = rounded;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return { effectiveParams: resolved, formulaKeys };
}

export function readUnifiedConfigurationRows(doc: StudioDoc): DesignConfigurationRow[] {
  const tableRows = doc.designTable?.rows;
  if (Array.isArray(tableRows) && tableRows.length > 0) {
    return tableRows.map((row) => {
      const propMaterial = typeof row.properties?.material === 'string' ? row.properties.material : undefined;
      const propDensity = typeof row.properties?.densityGPerCm3 === 'number' && Number.isFinite(row.properties.densityGPerCm3) && row.properties.densityGPerCm3 > 0
        ? row.properties.densityGPerCm3
        : undefined;
      return {
        name: row.name,
        ...(propMaterial ? { material: propMaterial } : {}),
        ...(propDensity !== undefined ? { densityGPerCm3: propDensity } : {}),
        parameters: { ...doc.parameters, ...(row.parameters ?? {}) },
        ...(row.suppressedFeatures && Object.keys(row.suppressedFeatures).length > 0
          ? { suppressed: { ...row.suppressedFeatures } }
          : {}),
      };
    });
  }

  const saved = doc.configurations ?? {};
  const savedEntries = Object.entries(saved);
  if (savedEntries.length > 0) {
    return savedEntries.map(([name, params]) => ({
      name,
      parameters: { ...doc.parameters, ...params },
    }));
  }

  const suppressed: Record<string, boolean> = {};
  for (const feat of extractSuppressibleFeatures(doc)) {
    if (feat.defaultSuppressed) suppressed[feat.key] = true;
  }

  return [
    {
      name: 'Baseline',
      parameters: { ...doc.parameters },
      ...(Object.keys(suppressed).length > 0 ? { suppressed } : {}),
    },
  ];
}

/**
 * Writes unified configuration rows to `doc.designTable` AND mirrors `doc.configurations`
 * so both Parameters > Configurations and Design Table stay 100% synchronized (#1465).
 */
export function syncRowsToDocDesignTable(
  doc: StudioDoc,
  rows: readonly DesignConfigurationRow[],
  activeRowName?: string | null,
): StudioDoc {
  const existingByName = new Map<string, ConfigurationRow>();
  for (const r of doc.designTable?.rows ?? []) {
    existingByName.set(r.name, r);
  }
  let nextRowNum = doc.designTable?.nextRowId ?? 1;
  const configRows: ConfigurationRow[] = rows.map((row, idx) => {
    const prev = existingByName.get(row.name);
    const rowId = prev?.rowId ?? `cfg_${nextRowNum++}`;
    const id = prev?.id ?? row.name.trim().replace(/\s+/g, '_') ?? `cfg_${idx + 1}`;
    const nextRow: ConfigurationRow = {
      ...(prev ?? {}),
      rowId,
      id,
      name: row.name,
      parameters: { ...row.parameters },
    };
    if (row.suppressed && Object.keys(row.suppressed).length > 0) {
      nextRow.suppressedFeatures = { ...row.suppressed };
    } else {
      delete nextRow.suppressedFeatures;
    }
    const nextProps: Record<string, string | number | boolean> = { ...(prev?.properties ?? {}) };
    if (row.material) nextProps.material = row.material;
    else delete nextProps.material;
    if (row.densityGPerCm3 !== undefined && Number.isFinite(row.densityGPerCm3) && row.densityGPerCm3 > 0) {
      nextProps.densityGPerCm3 = row.densityGPerCm3;
    } else {
      delete nextProps.densityGPerCm3;
    }
    if (Object.keys(nextProps).length > 0) {
      nextRow.properties = nextProps;
    } else {
      delete nextRow.properties;
    }
    return nextRow;
  });

  const activeRow = activeRowName
    ? configRows.find((r) => r.name === activeRowName || r.id === activeRowName || r.rowId === activeRowName)
    : undefined;
  const activeId = activeRow?.rowId ?? activeRow?.id ?? doc.designTable?.activeConfigurationId;

  const nextDesignTable: ConfigurationDesignTable = {
    ...(doc.designTable ?? { version: 1 as const, rows: [] }),
    version: 1,
    nextRowId: nextRowNum,
    rows: configRows,
    ...(activeId ? { activeConfigurationId: activeId } : {}),
  };

  const mirroredConfigs: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    mirroredConfigs[r.name] = { ...r.parameters };
  }

  return {
    ...doc,
    designTable: nextDesignTable,
    configurations: Object.keys(mirroredConfigs).length > 0 ? mirroredConfigs : undefined,
  };
}

/** Seed initial Design Table rows from `doc.designTable`, legacy `doc.configurations`, or current document state. */
export function seedDesignTableRows(doc: StudioDoc): DesignConfigurationRow[] {
  return readUnifiedConfigurationRows(doc);
}

function uniqueRowName(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let n = 2;
  while (existing.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Create a new editable configuration row cloned from the current document parameters. */
export function createBlankConfigurationRow(
  doc: StudioDoc,
  existingRows: readonly DesignConfigurationRow[],
  baseName = 'Config',
): DesignConfigurationRow {
  const taken = new Set(existingRows.map((r) => r.name));
  return {
    name: uniqueRowName(baseName, taken),
    parameters: { ...doc.parameters },
  };
}

/**
 * Generate quick engineering family variants:
 * - When named parameters exist: Compact (85%) and Heavy (115%) parametric variants.
 * - Otherwise: feature-suppression variants (e.g., `No Hole 1`, `Blank`) so even parameterless parts have instant multi-variant tables.
 */
export function generateQuickFamilyRows(
  doc: StudioDoc,
  existingRows: readonly DesignConfigurationRow[],
): DesignConfigurationRow[] {
  const taken = new Set(existingRows.map((r) => r.name));
  const paramEntries = Object.entries(doc.parameters);
  const generated: DesignConfigurationRow[] = [];

  if (paramEntries.length > 0) {
    for (const preset of QUICK_PARAM_SCALE_PRESETS) {
      const name = uniqueRowName(preset.suffix, taken);
      taken.add(name);
      const scaled: Record<string, number> = {};
      for (const [k, v] of paramEntries) {
        scaled[k] = Number((v * preset.scale).toFixed(2));
      }
      generated.push({ name, parameters: scaled });
    }
    return generated;
  }

  const features = extractSuppressibleFeatures(doc);
  if (features.length > 0) {
    const first = features[0];
    const noFirstName = uniqueRowName(`No ${first.label}`, taken);
    taken.add(noFirstName);
    generated.push({
      name: noFirstName,
      parameters: { ...doc.parameters },
      suppressed: { [first.key]: true },
    });

    if (features.length > 1) {
      const blankName = uniqueRowName('Blank (All Features Off)', taken);
      taken.add(blankName);
      const allSuppressed: Record<string, boolean> = {};
      for (const f of features) allSuppressed[f.key] = true;
      generated.push({
        name: blankName,
        parameters: { ...doc.parameters },
        suppressed: allSuppressed,
      });
    }
  }
  return generated;
}

/** Toggle a `$STATE@<featureKey>` suppression override on a single row immutably. */
export function toggleRowFeatureSuppression(
  row: DesignConfigurationRow,
  featureKey: string,
  defaultSuppressed: boolean,
): DesignConfigurationRow {
  const current = row.suppressed?.[featureKey] ?? defaultSuppressed;
  const nextSuppressed = !current;
  const updated: Record<string, boolean> = { ...(row.suppressed ?? EMPTY_SUPPRESSED) };
  if (nextSuppressed === defaultSuppressed) {
    delete updated[featureKey];
  } else {
    updated[featureKey] = nextSuppressed;
  }
  const copy: DesignConfigurationRow = {
    ...row,
    ...(Object.keys(updated).length > 0 ? { suppressed: updated } : { suppressed: undefined }),
  };
  if (Object.keys(updated).length === 0) {
    const { suppressed: _drop, ...rest } = copy;
    return rest;
  }
  return copy;
}

/** Update a single numeric parameter override on a configuration row immutably. */
export function setRowParameterValue(
  row: DesignConfigurationRow,
  parameter: string,
  value: number,
): DesignConfigurationRow {
  return {
    ...row,
    parameters: {
      ...row.parameters,
      [parameter]: value,
    },
  };
}

/** Build a DesignTable payload from UI rows. */
export function buildDesignTable(
  rows: readonly DesignConfigurationRow[],
  name = DEFAULT_TABLE_NAME,
): DesignTable {
  return { name, rows };
}

/** Evaluate all configuration rows and optionally audit against a max mass envelope. */
export function runDesignTableEvaluation(
  doc: StudioDoc,
  rows: readonly DesignConfigurationRow[],
  maxMassG?: number,
): {
  readonly report: DesignTableEvaluationReport;
  readonly audit: DesignTableEnvelopeAudit;
} {
  const table = buildDesignTable(rows);
  const report = evaluateDesignTable(doc, table, { quality: 6 });
  const rules: DesignTableEnvelopeRules = {
    requireAllValid: true,
    ...(maxMassG !== undefined && Number.isFinite(maxMassG) && maxMassG > 0 ? { maxMassG } : {}),
  };
  const audit = auditDesignTableEnvelope(report, rules);
  return { report, audit };
}

/** Apply a configuration row onto the active StudioDoc (without mutating input), explicitly restoring unsuppressed features. */
export function materializeDesignRow(
  doc: StudioDoc,
  row: DesignConfigurationRow,
  overriddenExprKeys?: ReadonlySet<string>,
): StudioDoc {
  const fullSuppressed: Record<string, boolean> = { ...(row.suppressed ?? EMPTY_SUPPRESSED) };
  for (const feat of extractSuppressibleFeatures(doc)) {
    if (!Object.hasOwn(fullSuppressed, feat.key)) {
      fullSuppressed[feat.key] = false;
    }
  }
  const { effectiveParams } = resolveDesignRowEffectiveParameters(doc, row, overriddenExprKeys);
  const applied = applyDesignConfiguration(doc, {
    ...row,
    parameters: effectiveParams,
    suppressed: fullSuppressed,
  });
  let nextDoc = applied;
  if (overriddenExprKeys && overriddenExprKeys.size > 0) {
    const nextParams = { ...applied.parameters };
    for (const key of overriddenExprKeys) {
      if (Object.hasOwn(row.parameters, key) && Number.isFinite(row.parameters[key]!)) {
        nextParams[key] = row.parameters[key]!;
      }
    }
    nextDoc = { ...applied, parameters: nextParams };
  }
  return syncParametricMadeValues(nextDoc);
}

/** Compare two evaluated configurations cleanly, returning null if either is absent. */
export function safeDiffConfigurations(
  report: DesignTableEvaluationReport | null,
  baseName: string,
  targetName: string,
): ConfigurationDiffReport | null {
  if (!report || !baseName || !targetName || baseName === targetName) return null;
  try {
    return diffDesignConfigurations(report, baseName, targetName);
  } catch {
    return null;
  }
}

export type DesignTableCsvErrorCode =
  | 'CSV_EMPTY'
  | 'CSV_UNCLOSED_QUOTE'
  | 'CSV_MISSING_CONFIGURATION_COLUMN'
  | 'CSV_DUPLICATE_HEADER'
  | 'CSV_DUPLICATE_CONFIGURATION'
  | 'CSV_NO_ROWS'
  | 'CSV_INVALID_DENSITY'
  | 'CSV_INVALID_SUPPRESSION_STATE'
  | 'CSV_INVALID_NUMBER';

export interface DesignTableCsvError {
  readonly code: DesignTableCsvErrorCode;
  readonly message: string;
  readonly line?: number;
  readonly column?: string;
}

export type DesignTableCsvImportResult =
  | { readonly ok: true; readonly rows: readonly DesignConfigurationRow[] }
  | { readonly ok: false; readonly error: DesignTableCsvError };

export class DesignTableCsvValidationError extends Error {
  readonly code: DesignTableCsvErrorCode;
  readonly line?: number;
  readonly column?: string;

  constructor(error: DesignTableCsvError) {
    super(`[${error.code}] ${error.message}`);
    this.name = 'DesignTableCsvValidationError';
    this.code = error.code;
    this.line = error.line;
    this.column = error.column;
  }
}

function parseCsvLineStrict(line: string): { ok: true; cells: string[] } | { ok: false } {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (inQuotes) return { ok: false };
  cells.push(cur);
  return { ok: true, cells };
}

/** Export current rows (plus evaluated metrics if available) as standard Configuration Table CSV. */
export function exportRowsToCsv(
  rows: readonly DesignConfigurationRow[],
  report?: DesignTableEvaluationReport | null,
): string {
  return exportDesignTableCsv(buildDesignTable(rows), report ?? undefined);
}

/**
 * Validate and parse a Configuration Table CSV with structured error codes (#759 / ASM-22).
 * Preserves configuration rows, numeric parameter values, and `$STATE@<feature>` suppression states.
 */
export function parseDesignTableCsvChecked(csv: string): DesignTableCsvImportResult {
  const normalized = csv.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized
    .split('\n')
    .map((text, idx) => ({ text, lineNumber: idx + 1 }))
    .filter((entry) => entry.text.trim().length > 0);

  if (rawLines.length === 0) {
    return {
      ok: false,
      error: { code: 'CSV_EMPTY', message: 'CSV input is empty.', line: 1 },
    };
  }

  const headerParsed = parseCsvLineStrict(rawLines[0].text);
  if (!headerParsed.ok) {
    return {
      ok: false,
      error: { code: 'CSV_UNCLOSED_QUOTE', message: 'Header row contains an unclosed quoted field.', line: rawLines[0].lineNumber },
    };
  }

  const headers = headerParsed.cells.map((h) => h.trim());
  const cfgIdx = headers.findIndex((h) => h.toLowerCase() === 'configuration');
  if (cfgIdx < 0) {
    return {
      ok: false,
      error: {
        code: 'CSV_MISSING_CONFIGURATION_COLUMN',
        message: 'CSV header must include a "Configuration" column.',
        line: rawLines[0].lineNumber,
      },
    };
  }

  const seenHeaders = new Set<string>();
  for (const h of headers) {
    if (!h) continue;
    const key = h.toLowerCase();
    if (seenHeaders.has(key)) {
      return {
        ok: false,
        error: {
          code: 'CSV_DUPLICATE_HEADER',
          message: `Duplicate CSV header column "${h}".`,
          line: rawLines[0].lineNumber,
          column: h,
        },
      };
    }
    seenHeaders.add(key);
  }

  if (rawLines.length < 2) {
    return {
      ok: false,
      error: { code: 'CSV_NO_ROWS', message: 'CSV must include at least one configuration row below the header.' },
    };
  }

  const seenNames = new Set<string>();
  let nonEmptyRows = 0;

  for (let r = 1; r < rawLines.length; r++) {
    const { text, lineNumber } = rawLines[r];
    const parsedLine = parseCsvLineStrict(text);
    if (!parsedLine.ok) {
      return {
        ok: false,
        error: { code: 'CSV_UNCLOSED_QUOTE', message: `Line ${lineNumber} contains an unclosed quoted field.`, line: lineNumber },
      };
    }
    const cells = parsedLine.cells;
    const name = (cells[cfgIdx] ?? '').trim();
    if (!name) continue;
    nonEmptyRows += 1;

    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey)) {
      return {
        ok: false,
        error: {
          code: 'CSV_DUPLICATE_CONFIGURATION',
          message: `Duplicate configuration name "${name}" at line ${lineNumber}.`,
          line: lineNumber,
          column: headers[cfgIdx],
        },
      };
    }
    seenNames.add(nameKey);

    for (let c = 0; c < headers.length; c++) {
      if (c === cfgIdx) continue;
      const h = headers[c];
      if (!h) continue;
      const rawVal = (cells[c] ?? '').trim();
      if (!rawVal) continue;

      if (h === 'PartNumber' || h === 'Material') {
        continue;
      }
      if (h === 'Density_g_cm3') {
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num <= 0) {
          return {
            ok: false,
            error: {
              code: 'CSV_INVALID_DENSITY',
              message: `Row "${name}" has invalid Density_g_cm3 "${rawVal}" (expected positive number).`,
              line: lineNumber,
              column: h,
            },
          };
        }
        continue;
      }
      if (h.startsWith('$STATE@')) {
        const upper = rawVal.toUpperCase();
        if (
          upper !== 'S' && upper !== 'SUPPRESSED' && upper !== 'TRUE' && upper !== '1' &&
          upper !== 'U' && upper !== 'UNSUPPRESSED' && upper !== 'FALSE' && upper !== '0'
        ) {
          return {
            ok: false,
            error: {
              code: 'CSV_INVALID_SUPPRESSION_STATE',
              message: `Row "${name}" column "${h}" expected S/U suppression token, got "${rawVal}".`,
              line: lineNumber,
              column: h,
            },
          };
        }
        continue;
      }
      if (h.startsWith('$')) {
        continue;
      }
      const num = Number(rawVal);
      if (!Number.isFinite(num)) {
        return {
          ok: false,
          error: {
            code: 'CSV_INVALID_NUMBER',
            message: `Row "${name}" parameter "${h}" expected a finite number, got "${rawVal}".`,
            line: lineNumber,
            column: h,
          },
        };
      }
    }
  }

  if (nonEmptyRows === 0) {
    return {
      ok: false,
      error: { code: 'CSV_NO_ROWS', message: 'CSV contained no named configuration rows.' },
    };
  }

  const parsed = importDesignTableCsv(normalized, { name: DEFAULT_TABLE_NAME });
  return { ok: true, rows: parsed.rows };
}

/** Parse a Configuration Table CSV back into DesignConfigurationRow entries, throwing coded validation errors on failure. */
export function importRowsFromCsv(csv: string): readonly DesignConfigurationRow[] {
  const result = parseDesignTableCsvChecked(csv);
  if (!result.ok) {
    throw new DesignTableCsvValidationError(result.error);
  }
  return result.rows;
}

/** Format mass delta string like `+1.02 g (+2.4%)`. */
export function formatSignedDelta(delta: number | null, unit: string, pct?: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return '—';
  const sign = delta > 0 ? '+' : '';
  const main = `${sign}${delta.toFixed(2)} ${unit}`;
  if (pct !== undefined && pct !== null && Number.isFinite(pct)) {
    return `${main} (${sign}${pct.toFixed(1)}%)`;
  }
  return main;
}

/** Format 3D bounding box tuple in mm. */
export function formatBboxMM(bbox: readonly [number, number, number] | null): string {
  if (!bbox) return '—';
  return `${bbox[0].toFixed(1)} × ${bbox[1].toFixed(1)} × ${bbox[2].toFixed(1)} mm`;
}
