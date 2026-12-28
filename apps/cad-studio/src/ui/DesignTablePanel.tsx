import { useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type {
  DesignConfigurationRow,
  DesignTableEnvelopeAudit,
  DesignTableEvaluationReport,
} from '@barocss/cad-model/engine';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  InspectorDisclosure,
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { StudioNotice } from '../app/studioNotice';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  createBlankConfigurationRow,
  DESIGN_TABLE_MATERIAL_PRESETS,
  exportRowsToCsv,
  extractSuppressibleFeatures,
  formatBboxMM,
  formatSignedDelta,
  generateQuickFamilyRows,
  parseDesignTableCsvChecked,
  type DesignTableCsvErrorCode,
  materializeDesignRow,
  resolveDesignRowEffectiveParameters,
  runDesignTableEvaluation,
  safeDiffConfigurations,
  seedDesignTableRows,
  setRowParameterValue,
  syncRowsToDocDesignTable,
  toggleRowFeatureSuppression,
} from './designTablePanelModel';

export interface DesignTablePanelProps {
  readonly doc: StudioDoc;
  readonly busy?: boolean;
  readonly modelUnavailable?: boolean;
  readonly resetScopeKey?: number | string;
  readonly onApplyDoc: (next: StudioDoc) => boolean | void;
  readonly onNotice?: (notice: StudioNotice) => void;
}

function resolvePersistedActiveName(doc: StudioDoc): string | null {
  const activeId = doc.designTable?.activeConfigurationId;
  if (!activeId) return null;
  const matched = doc.designTable?.rows?.find(
    (r) => r.rowId === activeId || r.id === activeId || r.name === activeId,
  );
  return matched ? matched.name : null;
}

export function DesignTablePanel({
  doc,
  busy = false,
  modelUnavailable = false,
  resetScopeKey = 0,
  onApplyDoc,
  onNotice,
}: DesignTablePanelProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [panelOpen, setPanelOpen] = useState(false);
  const [rows, setRows] = useState<DesignConfigurationRow[]>(() => seedDesignTableRows(doc));
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({});
  const [expandedRowIdx, setExpandedRowIdx] = useState<number | null>(null);
  const [pendingDeleteIdx, setPendingDeleteIdx] = useState<number | null>(null);
  const [report, setReport] = useState<DesignTableEvaluationReport | null>(null);
  const [audit, setAudit] = useState<DesignTableEnvelopeAudit | null>(null);
  const [maxMassText, setMaxMassText] = useState('');
  const [activeAppliedName, setActiveAppliedName] = useState<string | null>(() => resolvePersistedActiveName(doc));
  const [overriddenExprKeysByRow, setOverriddenExprKeysByRow] = useState<Record<string, readonly string[]>>({});
  const [compareBase, setCompareBase] = useState<string>('');
  const [compareTarget, setCompareTarget] = useState<string>('');
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<DesignTableCsvErrorCode | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const lastScopeRef = useRef(resetScopeKey);

  const persistedConfigSig = useMemo(
    () => JSON.stringify({ dt: doc.designTable ?? null, cfg: doc.configurations ?? null }),
    [doc.designTable, doc.configurations],
  );

  useEffect(() => {
    if (lastScopeRef.current !== resetScopeKey) {
      lastScopeRef.current = resetScopeKey;
      setRows(seedDesignTableRows(doc));
      setReport(null);
      setAudit(null);
      setActiveAppliedName(resolvePersistedActiveName(doc));
      setExpandedRowIdx(null);
      setNameDrafts({});
      setPendingDeleteIdx(null);
      setErrorText(null);
      return;
    }
    // Keep Design Table rows in sync with Parameters > Configurations Single Source of Truth (#1465).
    const unified = seedDesignTableRows(doc);
    setRows((prev) => (JSON.stringify(prev) === JSON.stringify(unified) ? prev : unified));
    // Preserve/clear applied badge across workspace switches & Undo (#1708, #1872).
    setActiveAppliedName(resolvePersistedActiveName(doc));
  }, [doc, resetScopeKey, persistedConfigSig]);

  // Open Design Table panel when triggered from Ctrl+K Command Palette (#1465).
  useEffect(() => {
    const onOpenDesignTable = () => setPanelOpen(true);
    window.addEventListener('barocss:open-design-table', onOpenDesignTable);
    return () => window.removeEventListener('barocss:open-design-table', onOpenDesignTable);
  }, []);

  const paramKeys = useMemo(() => Object.keys(doc.parameters), [doc.parameters]);
  const features = useMemo(() => extractSuppressibleFeatures(doc, locale), [doc, locale]);

  const persistRows = (nextRows: DesignConfigurationRow[], activeName?: string | null) => {
    const applied = onApplyDoc(syncRowsToDocDesignTable(doc, nextRows, activeName ?? activeAppliedName));
    if (applied === false) return false;
    setRows(nextRows);
    return true;
  };

  const variantByName = useMemo(() => {
    const map = new Map<string, DesignTableEvaluationReport['variants'][number]>();
    if (report) {
      for (const v of report.variants) map.set(v.name, v);
    }
    return map;
  }, [report]);

  const diffReport = useMemo(
    () => safeDiffConfigurations(report, compareBase, compareTarget),
    [report, compareBase, compareTarget],
  );

  const parsedMaxMass = useMemo(() => {
    const trimmed = maxMassText.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }, [maxMassText]);

  const handleAddRow = () => {
    const nextRow = createBlankConfigurationRow(doc, rows, t('designTable.defaultConfigName'));
    const nextIdx = rows.length;
    if (persistRows([...rows, nextRow])) {
      setExpandedRowIdx(nextIdx);
      setPendingDeleteIdx(null);
      setErrorText(null);
    }
  };

  const handleGenerateFamily = () => {
    const extra = generateQuickFamilyRows(doc, rows);
    if (extra.length === 0) {
      setErrorText(t('designTable.familyNeedsParamOrFeature'));
      return;
    }
    const nextRows = [...rows, ...extra];
    persistRows(nextRows);
    setErrorText(null);
    try {
      const evaluated = runDesignTableEvaluation(doc, nextRows, parsedMaxMass);
      setReport(evaluated.report);
      setAudit(evaluated.audit);
      if (nextRows.length >= 2) {
        setCompareBase(nextRows[0].name);
        setCompareTarget(nextRows[1].name);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  };

  const handleEvaluateAll = () => {
    setErrorText(null);
    try {
      const evaluated = runDesignTableEvaluation(doc, rows, parsedMaxMass);
      setReport(evaluated.report);
      setAudit(evaluated.audit);
      if (rows.length >= 2 && (!compareBase || !compareTarget || compareBase === compareTarget)) {
        setCompareBase(rows[0].name);
        setCompareTarget(rows[1].name);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  };

  const handleApplyRow = (row: DesignConfigurationRow) => {
    setErrorText(null);
    try {
      const overrides = new Set(overriddenExprKeysByRow[row.name] ?? []);
      const { effectiveParams, formulaKeys } = resolveDesignRowEffectiveParameters(doc, row, overrides);
      const materialized = materializeDesignRow(doc, row, overrides);
      const syncedRows = formulaKeys.size > 0
        ? rows.map((r) => {
            if (r.name !== row.name) return r;
            const nextParams = { ...r.parameters };
            for (const key of formulaKeys) {
              if (!overrides.has(key) && Number.isFinite(effectiveParams[key])) {
                nextParams[key] = effectiveParams[key]!;
              }
            }
            return { ...r, parameters: nextParams };
          })
        : rows;
      const nextDoc = syncRowsToDocDesignTable(materialized, syncedRows, row.name);
      const applied = onApplyDoc(nextDoc);
      if (applied === false) return;
      if (syncedRows !== rows) setRows(syncedRows);
      setActiveAppliedName(row.name);
      // Release focus from any Design Table input/button so immediate Ctrl+Z / Cmd+Z
      // invokes global document Undo cleanly (#1707).
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-cad-panel="design-table"]')) {
        document.activeElement.blur();
      }
      onNotice?.({
        title: t('designTable.appliedTitle', { name: row.name === 'Baseline' ? t('designTable.baselineName') : row.name }),
        hint: t('designTable.appliedHint'),
        detail: '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
    }
  };

  const handleRenameRow = (index: number, rawName: string): boolean => {
    const trimmed = rawName.trim();
    const prevName = rows[index]?.name;
    if (!trimmed) {
      setErrorText(t('designTable.errorEmptyName'));
      setNameDrafts((cur) => {
        const next = { ...cur };
        delete next[index];
        return next;
      });
      return false;
    }
    if (rows.some((r, i) => i !== index && r.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setErrorText(t('designTable.errorDuplicateName', { name: trimmed }));
      setNameDrafts((cur) => {
        const next = { ...cur };
        delete next[index];
        return next;
      });
      return false;
    }
    setErrorText(null);
    setNameDrafts((cur) => {
      const next = { ...cur };
      delete next[index];
      return next;
    });
    if (prevName === trimmed) return true;
    const nextRows = rows.map((r, i) => (i === index ? { ...r, name: trimmed } : r));
    const nextActive = activeAppliedName !== null && activeAppliedName === prevName ? trimmed : activeAppliedName;
    if (persistRows(nextRows, nextActive) && nextActive !== activeAppliedName) {
      setActiveAppliedName(nextActive);
    }
    return true;
  };

  const handleRemoveRow = (index: number) => {
    if (rows.length <= 1) return;
    const removedName = rows[index]?.name;
    const nextRows = rows.filter((_, i) => i !== index);
    const nextActive = activeAppliedName === removedName ? null : activeAppliedName;
    if (persistRows(nextRows, nextActive)) {
      if (nextActive !== activeAppliedName) setActiveAppliedName(nextActive);
      setPendingDeleteIdx(null);
      setExpandedRowIdx((cur) => {
        if (cur === null) return null;
        if (cur === index) return null;
        return cur > index ? cur - 1 : cur;
      });
    }
  };

  const handleParamChange = (index: number, param: string, raw: string) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    const nextRows = rows.map((r, i) => (i === index ? setRowParameterValue(r, param, val) : r));
    persistRows(nextRows);
  };

  const handleToggleExprOverride = (rowName: string, param: string, nextOverride: boolean, computedValue: number) => {
    setOverriddenExprKeysByRow((prev) => {
      const cur = new Set(prev[rowName] ?? []);
      if (nextOverride) cur.add(param);
      else cur.delete(param);
      return { ...prev, [rowName]: [...cur] };
    });
    if (nextOverride) {
      const nextRows = rows.map((r) => (r.name === rowName ? setRowParameterValue(r, param, computedValue) : r));
      persistRows(nextRows);
    }
  };

  const handleMaterialChange = (index: number, materialId: string) => {
    const preset = materialId ? DESIGN_TABLE_MATERIAL_PRESETS.find((m) => m.id === materialId) : undefined;
    const nextRows = rows.map((r, i) => {
      if (i !== index) return r;
      if (!preset) {
        const rest = { ...r };
        delete rest.material;
        delete rest.densityGPerCm3;
        return rest;
      }
      return { ...r, material: preset.label, densityGPerCm3: preset.densityGPerCm3 };
    });
    persistRows(nextRows);
  };

  const handleToggleFeature = (index: number, featureKey: string, defaultSuppressed: boolean) => {
    const nextRows = rows.map((r, i) =>
      i === index ? toggleRowFeatureSuppression(r, featureKey, defaultSuppressed) : r,
    );
    persistRows(nextRows);
  };

  const handleOpenCsv = () => {
    if (!csvOpen) {
      setCsvText(exportRowsToCsv(rows, report));
      setCsvOpen(true);
    } else {
      setCsvOpen(false);
    }
  };

  const applyImportedCsvText = (rawCsv: string) => {
    setErrorText(null);
    setErrorCode(null);
    const parsed = parseDesignTableCsvChecked(rawCsv);
    if (!parsed.ok) {
      setErrorCode(parsed.error.code);
      setErrorText(`[${parsed.error.code}] ${parsed.error.message}`);
      return false;
    }
    const imported = [...parsed.rows];
    setRows(imported);
    try {
      const evaluated = runDesignTableEvaluation(doc, imported, parsedMaxMass);
      setReport(evaluated.report);
      setAudit(evaluated.audit);
      if (imported.length >= 2) {
        setCompareBase(imported[0].name);
        setCompareTarget(imported[1].name);
      }
      setCsvOpen(false);
      onNotice?.({
        title: t('designTable.csvImportedTitle', { count: imported.length }),
        hint: t('designTable.csvImportedHint'),
        detail: '',
      });
      return true;
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const handleImportCsv = () => {
    applyImportedCsvText(csvText);
  };

  const handleDownloadCsv = () => {
    const content = exportRowsToCsv(rows, report);
    setCsvText(content);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'configuration-table.csv';
    anchor.click();
    URL.revokeObjectURL(url);
    onNotice?.({
      title: t('designTable.csvExportedTitle'),
      hint: t('designTable.csvExportedHint', { count: rows.length }),
      detail: '',
    });
  };

  const handleUploadCsvFile = async (file: File) => {
    const text = await file.text();
    setCsvText(text);
    setCsvOpen(true);
    applyImportedCsvText(text);
  };

  const summaryBadge = report ? (
    <Badge
      variant={audit && !audit.passed ? 'destructive' : 'secondary'}
      className="font-mono text-[10px]"
    >
      {t('designTable.badgeOk', { passed: report.passedCount, total: report.totalCount })}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-mono text-[10px]">
      {rows.length === 1 ? t('designTable.badgeRowOne') : t('designTable.badgeRows', { count: rows.length })}
    </Badge>
  );

  return (
    <div
      data-cad-panel="design-table"
      className="min-w-0"
    >
      <InspectorDisclosure
        title={t('tree.designTableHead')}
        summaryValue={summaryBadge}
        open={panelOpen}
        onToggle={() => setPanelOpen((v) => !v)}
        toggleDataAttr={{ 'data-cad-toggle': 'design-table' }}
      >
        <div className="flex min-w-0 flex-col gap-2">
          <p className="m-0 break-keep text-xs leading-snug text-muted-foreground">
            {t('designTable.desc')}
          </p>

          {/* Compact 2-column action bar */}
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="default"
              className="w-full truncate"
              disabled={busy || rows.length === 0}
              onClick={handleEvaluateAll}
              data-cad-action="design-table-evaluate"
            >
              {t('designTable.evaluate')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="w-full truncate"
              disabled={busy}
              onClick={handleGenerateFamily}
              data-cad-action="design-table-family"
              title={t('designTable.addFamilyTip')}
            >
              {t('designTable.addFamily')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="w-full truncate"
              disabled={busy}
              onClick={handleAddRow}
              data-cad-action="design-table-add"
            >
              {t('designTable.addRow')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={csvOpen ? 'secondary' : 'outline'}
              className="w-full truncate"
              disabled={busy}
              onClick={handleOpenCsv}
              data-cad-action="design-table-csv"
            >
              {t('designTable.csv')}
            </Button>
          </div>

          {errorText && (
            <div
              role="alert"
              data-cad-csv-error-code={errorCode ?? undefined}
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
            >
              {errorText}
            </div>
          )}

          {/* Envelope summary & optional Max Mass cap */}
          {report && (
            <InspectorSection
              title={t('designTable.envelopeTitle')}
              meta={
                audit && (
                  <Badge
                    variant={audit.passed ? 'secondary' : 'destructive'}
                    className="font-mono text-[10px]"
                  >
                    {audit.passed
                      ? t('designTable.envelopePass')
                      : t('designTable.envelopeViolations', { count: audit.violations.length })}
                  </Badge>
                )
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('designTable.validLabel')}
                  value={`${report.passedCount} / ${report.totalCount}`}
                />
                <MetricCard
                  label={t('designTable.massRangeLabel')}
                  value={
                    report.minMassG !== null && report.maxMassG !== null
                      ? `${report.minMassG.toFixed(1)}–${report.maxMassG.toFixed(1)} g`
                      : '—'
                  }
                  wide
                />
              </MetricGrid>
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">{t('designTable.maxMassCapLabel')}</span>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  placeholder={t('designTable.optionalPlaceholder')}
                  value={maxMassText}
                  onChange={(e) => setMaxMassText(e.target.value)}
                  className="h-6 w-24 shrink-0 px-2 font-mono text-[11px]"
                  data-cad-field="design-table-max-mass"
                />
              </label>
              {audit && audit.violations.length > 0 && (
                <ul className="m-0 flex flex-col gap-1 pl-3.5 text-[10.5px] text-destructive">
                  {audit.violations.slice(0, 4).map((v) => (
                    <li key={`${v.configuration}-${v.ruleId}`}>
                      <b>{v.configuration}:</b> {v.message}
                    </li>
                  ))}
                </ul>
              )}
            </InspectorSection>
          )}

          {/* Configuration rows */}
          <InspectorSection title={t('designTable.configurationsTitle')}>
            <div className="flex flex-col gap-1.5">
              {rows.map((row, idx) => {
                const evaluated = variantByName.get(row.name);
                const isExpanded = expandedRowIdx === idx;
                const isApplied = activeAppliedName === row.name;
                const isFailed = evaluated?.ok === false || (isApplied && modelUnavailable);
                const showAppliedBadge = isApplied && !isFailed;
                const suppressedCount = Object.values(row.suppressed ?? {}).filter(Boolean).length;
                const isPendingDelete = pendingDeleteIdx === idx;
                const displayRowName = row.name === 'Baseline' ? t('designTable.baselineName') : row.name;

                return (
                  <div
                    key={idx}
                    data-cad-design-row={row.name}
                    className="rounded-md border border-border/60 bg-background/60 p-1.5"
                  >
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setExpandedRowIdx(isExpanded ? null : idx)}
                        className="h-6 min-w-0 flex-1 justify-start gap-1 px-1 text-left text-xs font-medium text-foreground"
                        title={t('designTable.expandRowTip')}
                      >
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {isExpanded ? '▾' : '▸'}
                        </span>
                        <span className="truncate">{displayRowName}</span>
                      </Button>
                      {showAppliedBadge && (
                        <Badge variant="default" className="shrink-0 px-1 py-0 text-[9px]">
                          {t('designTable.activeBadge')}
                        </Badge>
                      )}

                      {evaluated ? (
                        <span
                          className={`shrink-0 font-mono text-[10.5px] tabular-nums ${
                            evaluated.ok ? 'text-muted-foreground' : 'text-destructive'
                          }`}
                        >
                          {evaluated.ok && evaluated.massG !== null
                            ? `${evaluated.massG.toFixed(1)} g`
                            : t('designTable.failBadge')}
                        </span>
                      ) : isFailed ? (
                        <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-destructive">
                          {t('designTable.failBadge')}
                        </span>
                      ) : null}

                      <Button
                        type="button"
                        size="xs"
                        variant={isApplied ? 'secondary' : 'outline'}
                        disabled={busy || showAppliedBadge}
                        onClick={() => handleApplyRow(row)}
                        className="h-5 shrink-0 px-1.5 text-[10.5px]"
                        data-cad-apply-row={row.name}
                      >
                        {t('designTable.applyBtn')}
                      </Button>

                      {rows.length > 1 && (
                        <Button
                          type="button"
                          variant={isPendingDelete ? 'destructive' : 'ghost'}
                          size="xs"
                          onClick={() => setPendingDeleteIdx(isPendingDelete ? null : idx)}
                          aria-label={t('designTable.removeRowAria', { name: displayRowName })}
                          className="size-5 shrink-0 p-0 text-xs text-muted-foreground"
                        >
                          ×
                        </Button>
                      )}
                    </div>

                    {isPendingDelete && (
                      <div
                        role="alertdialog"
                        aria-label={t('designTable.confirmDeletePrompt', { name: displayRowName })}
                        data-cad-design-row-confirm-delete={idx}
                        className="mt-1.5 flex items-center justify-between gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px]"
                      >
                        <span className="min-w-0 flex-1 truncate text-destructive">
                          {t('designTable.confirmDeletePrompt', { name: displayRowName })}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="destructive"
                            className="h-5 px-1.5 text-[10.5px]"
                            data-cad-confirm-delete-row={idx}
                            onClick={() => handleRemoveRow(idx)}
                          >
                            {t('designTable.confirmDeleteBtn')}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="h-5 px-1.5 text-[10.5px]"
                            onClick={() => setPendingDeleteIdx(null)}
                          >
                            {t('designTable.cancelDeleteBtn')}
                          </Button>
                        </div>
                      </div>
                    )}

                    {!isExpanded && suppressedCount > 0 && (
                      <div className="mt-1 pl-2 text-[10.5px] text-muted-foreground">
                        {t('designTable.suppressedCount', { count: suppressedCount })}
                      </div>
                    )}

                    {isExpanded && (
                      <div className="mt-2 flex flex-col gap-2 border-t border-border/50 pt-2">
                        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="shrink-0">{t('designTable.nameLabel')}</span>
                          <Input
                            value={nameDrafts[idx] ?? row.name}
                            onChange={(e) => {
                              const v = e.target.value;
                              setNameDrafts((cur) => ({ ...cur, [idx]: v }));
                            }}
                            onBlur={() => {
                              if (Object.hasOwn(nameDrafts, idx)) {
                                handleRenameRow(idx, nameDrafts[idx] ?? row.name);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleRenameRow(idx, e.currentTarget.value);
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                setNameDrafts((cur) => {
                                  const next = { ...cur };
                                  delete next[idx];
                                  return next;
                                });
                                setErrorText(null);
                                e.currentTarget.blur();
                              }
                            }}
                            className="h-6 min-w-0 flex-1 px-1.5 text-xs"
                          />
                        </label>

                        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="shrink-0">{t('designTable.materialLabel')}</span>
                          <Select
                            value={DESIGN_TABLE_MATERIAL_PRESETS.find((m) => m.label === row.material)?.id ?? '__default__'}
                            onValueChange={(v) => handleMaterialChange(idx, v === '__default__' ? '' : v)}
                          >
                            <SelectTrigger
                              aria-label={`${displayRowName} ${t('designTable.materialLabel')}`}
                              data-cad-design-row-material={row.name}
                              className="h-6 min-w-0 flex-1 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__default__">{t('designTable.materialDefault')}</SelectItem>
                              {DESIGN_TABLE_MATERIAL_PRESETS.map((m) => (
                                <SelectItem key={m.id} value={m.id}>
                                  {m.label} ({m.densityGPerCm3.toFixed(2)} g/cm³)
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </label>

                        {paramKeys.length > 0 && (() => {
                          const rowOverrides = new Set(overriddenExprKeysByRow[row.name] ?? []);
                          const { effectiveParams, formulaKeys } = resolveDesignRowEffectiveParameters(doc, row, rowOverrides);
                          const exprs = doc.parameterExpressions ?? {};
                          return (
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                                {t('designTable.parametersHead')}
                              </span>
                              {paramKeys.map((p) => {
                                const isFormula = formulaKeys.has(p);
                                const isOverridden = rowOverrides.has(p);
                                const isReadOnlyFormula = isFormula && !isOverridden;
                                const exprStr = exprs[p] ?? '';
                                const shownVal = isReadOnlyFormula
                                  ? (effectiveParams[p] ?? doc.parameters[p] ?? 0)
                                  : (row.parameters[p] ?? doc.parameters[p] ?? 0);
                                return (
                                  <div
                                    key={p}
                                    className="flex items-center justify-between gap-1.5 text-xs text-foreground/85"
                                  >
                                    <span className="flex min-w-0 items-center gap-1 truncate font-mono">
                                      <span className="truncate">{p}</span>
                                      {isFormula && (
                                        <Badge
                                          variant={isReadOnlyFormula ? 'secondary' : 'outline'}
                                          className="h-4 shrink-0 px-1 font-mono text-[9.5px]"
                                          title={t('designTable.formulaReadonlyTip', { expr: exprStr })}
                                        >
                                          {t('designTable.formulaBadge')}
                                        </Badge>
                                      )}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1">
                                      {isFormula && (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant={isOverridden ? 'secondary' : 'ghost'}
                                          className="h-5 px-1 text-[10px]"
                                          data-cad-design-override-btn={`${row.name}:${p}`}
                                          title={isOverridden ? t('designTable.useFormulaTip') : t('designTable.overrideFormulaTip')}
                                          onClick={() => handleToggleExprOverride(row.name, p, !isOverridden, shownVal)}
                                        >
                                          {isOverridden ? t('designTable.useFormulaBtn') : t('designTable.overrideFormulaBtn')}
                                        </Button>
                                      )}
                                      <Input
                                        type="number"
                                        step="0.5"
                                        readOnly={isReadOnlyFormula}
                                        aria-readonly={isReadOnlyFormula || undefined}
                                        aria-label={`${displayRowName} ${p}`}
                                        data-cad-design-param={`${row.name}:${p}`}
                                        value={shownVal}
                                        title={isReadOnlyFormula ? t('designTable.formulaReadonlyTip', { expr: exprStr }) : undefined}
                                        onChange={(e) => {
                                          if (!isReadOnlyFormula) handleParamChange(idx, p, e.target.value);
                                        }}
                                        className={`h-6 w-20 shrink-0 px-1.5 font-mono text-[11px] ${isReadOnlyFormula ? 'bg-muted/50 text-muted-foreground' : ''}`}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {features.length > 0 && (
                          <div className="flex flex-col gap-1">
                            <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                              {t('designTable.featureStateHead')}
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {features.map((f) => {
                                const isSup = row.suppressed?.[f.key] ?? f.defaultSuppressed;
                                return (
                                  <Button
                                    key={f.key}
                                    type="button"
                                    size="xs"
                                    variant={isSup ? 'destructive' : 'secondary'}
                                    onClick={() => handleToggleFeature(idx, f.key, f.defaultSuppressed)}
                                    className={`h-5 px-1.5 text-[10.5px] ${isSup ? 'line-through' : ''}`}
                                    title={isSup ? t('designTable.unsuppressTip') : t('designTable.suppressTip')}
                                  >
                                    {f.label}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {evaluated?.ok && evaluated.bboxMM && (
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {t('designTable.boundsLabel', { bounds: formatBboxMM(evaluated.bboxMM) })}
                          </div>
                        )}
                        {evaluated && !evaluated.ok && evaluated.error && (
                          <div className="text-[10.5px] text-destructive">{evaluated.error}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </InspectorSection>

          {/* 2-Variant Comparison */}
          {report && report.variants.length >= 2 && (
            <InspectorSection title={t('designTable.compareTitle')}>
              <div className="grid grid-cols-2 gap-1.5">
                <Select value={compareBase} onValueChange={setCompareBase}>
                  <SelectTrigger className="h-7 w-full text-xs" aria-label={t('designTable.compareBaseAria')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {report.variants.map((v) => (
                      <SelectItem key={v.name} value={v.name}>
                        {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={compareTarget} onValueChange={setCompareTarget}>
                  <SelectTrigger className="h-7 w-full text-xs" aria-label={t('designTable.compareTargetAria')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {report.variants.map((v) => (
                      <SelectItem key={v.name} value={v.name}>
                        {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {diffReport && (
                <MetricGrid>
                  <MetricCard
                    label={t('designTable.deltaMassLabel')}
                    value={formatSignedDelta(diffReport.deltaMassG, 'g', diffReport.deltaMassPct)}
                    wide
                  />
                  <MetricCard
                    label={t('designTable.deltaVolumeLabel')}
                    value={formatSignedDelta(diffReport.deltaVolumeMM3, 'mm³', diffReport.deltaVolumePct)}
                    wide
                  />
                </MetricGrid>
              )}
            </InspectorSection>
          )}

          {/* Configuration Table CSV External Round-Trip (#759 / ASM-22) */}
          {csvOpen && (
            <InspectorSection title={t('designTable.csvSectionTitle')}>
              <Textarea
                variant="code"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={5}
                spellCheck={false}
                className="text-[10.5px]"
                data-cad-field="design-table-csv-text"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  className="w-full truncate"
                  onClick={handleImportCsv}
                  data-cad-action="design-table-csv-import"
                >
                  {t('designTable.importCsv')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full truncate"
                  onClick={handleDownloadCsv}
                  data-cad-action="design-table-csv-download"
                >
                  {t('designTable.downloadCsv')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full truncate"
                  onClick={() => csvFileInputRef.current?.click()}
                  data-cad-action="design-table-csv-upload"
                >
                  {t('designTable.uploadCsv')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full truncate"
                  onClick={() => setCsvText(exportRowsToCsv(rows, report))}
                >
                  {t('designTable.refreshCsv')}
                </Button>
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  aria-label={t('designTable.csvFileAria')}
                  data-cad-field="design-table-csv-file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadCsvFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
            </InspectorSection>
          )}
        </div>
      </InspectorDisclosure>
    </div>
  );
}
