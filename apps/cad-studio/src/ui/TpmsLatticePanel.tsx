import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { TpmsKind, TpmsSolidMode } from '@barocss/plugin-lattice-3mf';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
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
import { stripDuplicateMeshPrefix } from './designPluginsModel';
import { Icon } from './atoms';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import {
  TPMS_KINDS,
  TPMS_LATTICE_BOUNDS,
  TPMS_LATTICE_DEFAULTS,
  TPMS_SOLID_MODES,
  appendTpmsLatticeToDoc,
  buildThreeMfZipArchive,
  clampTpmsLatticeParams,
  formatByteSizeCompact,
  resolveSingleBodyTpmsLattice,
  runTpmsLatticeWorkflow,
  validateTpmsLatticeParams,
  type BodyMeshBoundsLike,
  type TpmsLatticeParams,
  type TpmsPrintabilityGuidanceKey,
  type TpmsPrintabilitySeverity,
  type TpmsValidationField,
} from './tpmsLatticeModel';

export interface TpmsLatticePanelProps {
  readonly doc: StudioDoc;
  readonly selectedBodyBounds?: BodyMeshBoundsLike | null;
  readonly selectedBodyName?: string | null;
  readonly onCommitDoc?: (nextDoc: StudioDoc) => boolean;
  readonly onNotify?: (title: string, hint?: string) => void;
  readonly onClose?: () => void;
}

const FAMILY_I18N: Readonly<Record<TpmsKind, StudioI18nKey>> = Object.freeze({
  gyroid: 'tpmsLattice.family.gyroid',
  'schwarz-p': 'tpmsLattice.family.schwarz-p',
  'schwarz-d': 'tpmsLattice.family.schwarz-d',
  lidinoid: 'tpmsLattice.family.lidinoid',
});

const MODE_I18N: Readonly<Record<TpmsSolidMode, StudioI18nKey>> = Object.freeze({
  sheet: 'tpmsLattice.mode.sheet',
  network: 'tpmsLattice.mode.network',
});

const SEVERITY_I18N: Readonly<Record<TpmsPrintabilitySeverity, StudioI18nKey>> = Object.freeze({
  pass: 'tpmsLattice.printability.severity.pass',
  warn: 'tpmsLattice.printability.severity.warn',
  fail: 'tpmsLattice.printability.severity.fail',
});

const GUIDANCE_I18N: Readonly<Record<TpmsPrintabilityGuidanceKey, StudioI18nKey>> = Object.freeze({
  pass: 'tpmsLattice.printability.guidance.pass',
  overhangWarn: 'tpmsLattice.printability.guidance.overhangWarn',
  multiComponentWarn: 'tpmsLattice.printability.guidance.multiComponentWarn',
  fail: 'tpmsLattice.printability.guidance.fail',
});

function triggerBinaryDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function severityBadgeVariant(
  severity: TpmsPrintabilitySeverity,
): 'secondary' | 'outline' | 'destructive' {
  if (severity === 'fail') return 'destructive';
  if (severity === 'warn') return 'outline';
  return 'secondary';
}

export function TpmsLatticePanel({
  doc,
  selectedBodyBounds,
  selectedBodyName,
  onCommitDoc,
  onNotify,
  onClose,
}: TpmsLatticePanelProps) {
  const t = useStudioT();
  const [draft, setDraft] = useState<TpmsLatticeParams>(TPMS_LATTICE_DEFAULTS);
  const [committedParams, setCommittedParams] = useState<TpmsLatticeParams>(TPMS_LATTICE_DEFAULTS);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const cleanSelectedBodyName = selectedBodyName ? stripDuplicateMeshPrefix(selectedBodyName) : null;

  const result = useMemo(
    () =>
      runTpmsLatticeWorkflow(committedParams, {
        bodyBounds: selectedBodyBounds,
        partTitle: cleanSelectedBodyName ? `${cleanSelectedBodyName}-tpms-${committedParams.kind}` : undefined,
      }),
    [committedParams, selectedBodyBounds, cleanSelectedBodyName],
  );

  const boundsSize = [
    +(result.bounds[3] - result.bounds[0]).toFixed(1),
    +(result.bounds[4] - result.bounds[1]).toFixed(1),
    +(result.bounds[5] - result.bounds[2]).toFixed(1),
  ] as const;

  const validationIssues = useMemo(
    () => validateTpmsLatticeParams(draft, { checkFallbackBox: !result.usedSelectedBody }),
    [draft, result.usedSelectedBody],
  );
  const hasValidationError = validationIssues.length > 0;

  const formatValidationField = (field: TpmsValidationField): string => {
    if (field === 'cellSizeMM') return t('tpmsLattice.cellSizeLabel');
    if (field === 'isoThreshold') return t('tpmsLattice.isoThresholdLabel');
    if (field === 'resolution') return t('tpmsLattice.resolutionLabel');
    if (field === 'maxOverhangDeg') return t('tpmsLattice.overhangLimitLabel');
    return t('tpmsLattice.boxDimsLabel');
  };

  const handleGenerate = () => {
    if (hasValidationError) return;
    setStatusMessage(null);
    setCommittedParams({ ...draft });
  };

  const handleApplySafeValues = () => {
    const safe = clampTpmsLatticeParams(draft);
    setDraft(safe);
    setStatusMessage(null);
  };

  const handleAddToScene = () => {
    if (hasValidationError || !onCommitDoc || !result.valid || !result.lattice) return;
    const meshName = cleanSelectedBodyName
      ? `${cleanSelectedBodyName} TPMS (${t(FAMILY_I18N[result.lattice.kind])})`
      : `TPMS ${t(FAMILY_I18N[result.lattice.kind])}`;
    const resolved = resolveSingleBodyTpmsLattice(
      result.params,
      result.bounds,
      result.lattice,
      result.printability,
    );
    const nextDoc = appendTpmsLatticeToDoc(doc, resolved.lattice, meshName);
    if (onCommitDoc(nextDoc)) {
      const triangles = resolved.lattice.triangleCount.toLocaleString('en-US');
      const hint = resolved.switchedToNetwork
        ? t('tpmsLattice.addedToSceneSwitchedModeHint', {
            name: meshName,
            triangles,
            count: resolved.originalComponents,
          })
        : resolved.adjustedThreshold !== null
          ? t('tpmsLattice.addedToSceneAdjustedHint', {
              name: meshName,
              triangles,
              from: result.params.isoThreshold,
              to: resolved.adjustedThreshold,
              count: resolved.originalComponents,
            })
          : t('tpmsLattice.addedToSceneHint', {
              name: meshName,
              triangles,
            });
      setStatusMessage(hint);
      onNotify?.(t('tpmsLattice.addedToSceneTitle'), hint);
    }
  };

  const handleExport3mf = async () => {
    if (!result.valid || !result.threeMfPackage || !result.packageSummary || exporting) return;
    setExporting(true);
    try {
      const zipBytes = await buildThreeMfZipArchive(result.threeMfPackage);
      const baseName = (selectedBodyName?.trim() || `tpms-${result.params.kind}`)
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-');
      const fileName = `${baseName}.3mf`;
      triggerBinaryDownload(zipBytes, fileName, 'model/3mf');
      const hint = t('tpmsLattice.export3mf.downloadedHint', {
        fileName,
        count: result.packageSummary.entryCount,
        size: formatByteSizeCompact(zipBytes.byteLength),
      });
      setStatusMessage(hint);
      onNotify?.(t('tpmsLattice.export3mf.downloadedTitle'), hint);
    } catch {
      const msg = t('tpmsLattice.export3mf.errorTitle');
      setStatusMessage(msg);
      onNotify?.(msg);
    } finally {
      setExporting(false);
    }
  };

  const updateBoxDim = (axis: 0 | 1 | 2, raw: string) => {
    const parsed = raw.trim() === '' ? Number.NaN : Number(raw);
    const next: [number, number, number] = [
      draft.fallbackBoxMM[0],
      draft.fallbackBoxMM[1],
      draft.fallbackBoxMM[2],
    ];
    next[axis] = parsed;
    setDraft(prev => ({ ...prev, fallbackBoxMM: next }));
  };

  const diag = result.diagnosis;
  const printability = result.printability;

  return (
    <div
      className="flex flex-col gap-2.5 p-2.5 text-[12px]"
      data-tpms-lattice-panel="true"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-[13px] text-foreground">
            <Icon name="cad-lattice" small />
            <span className="truncate">{t('tpmsLattice.title')}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
            {t('tpmsLattice.subtitle')}
          </p>
        </div>
        {onClose && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label={t('tpmsLattice.closeAria')}
            onClick={onClose}
          >
            <Icon name="close" small />
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-border/70 bg-muted/30 px-2 py-1.5">
        <span className="text-[12px] font-medium text-foreground">
          {result.usedSelectedBody && cleanSelectedBodyName
            ? t('tpmsLattice.boundsFromBody', { name: cleanSelectedBodyName })
            : t('tpmsLattice.boundsFallback')}
        </span>
        <Badge variant="outline" className="font-mono text-[11px]">
          {t('tpmsLattice.boundsSizeSummary', {
            x: boundsSize[0],
            y: boundsSize[1],
            z: boundsSize[2],
          })}
        </Badge>
      </div>

      <InspectorSection title={t('tpmsLattice.sectionParams')}>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.familyLabel')}</span>
              <Select
                value={draft.kind}
                onValueChange={val => setDraft(prev => ({ ...prev, kind: val as TpmsKind }))}
              >
                <SelectTrigger
                  className="h-7 text-[12px]"
                  aria-label={t('tpmsLattice.familyLabel')}
                  data-tpms-field="kind"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TPMS_KINDS.map(kind => (
                    <SelectItem key={kind} value={kind}>
                      {t(FAMILY_I18N[kind])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.modeLabel')}</span>
              <Select
                value={draft.mode}
                onValueChange={val => setDraft(prev => ({ ...prev, mode: val as TpmsSolidMode }))}
              >
                <SelectTrigger
                  className="h-7 text-[12px]"
                  aria-label={t('tpmsLattice.modeLabel')}
                  data-tpms-field="mode"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TPMS_SOLID_MODES.map(mode => (
                    <SelectItem key={mode} value={mode}>
                      {t(MODE_I18N[mode])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.cellSizeLabel')}</span>
              <Input
                type="number"
                min={TPMS_LATTICE_BOUNDS.cellSizeMM.min}
                max={TPMS_LATTICE_BOUNDS.cellSizeMM.max}
                step={1}
                value={Number.isFinite(draft.cellSizeMM) ? draft.cellSizeMM : ''}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    cellSizeMM: e.target.value.trim() === '' ? Number.NaN : Number(e.target.value),
                  }))
                }
                className="h-7 px-2 font-mono text-[12px]"
                data-tpms-field="cell-size"
              />
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.isoThresholdLabel')}</span>
              <Input
                type="number"
                min={TPMS_LATTICE_BOUNDS.isoThreshold.min}
                max={TPMS_LATTICE_BOUNDS.isoThreshold.max}
                step={0.05}
                value={Number.isFinite(draft.isoThreshold) ? draft.isoThreshold : ''}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    isoThreshold: e.target.value.trim() === '' ? Number.NaN : Number(e.target.value),
                  }))
                }
                className="h-7 px-2 font-mono text-[12px]"
                data-tpms-field="iso-threshold"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.resolutionLabel')}</span>
              <Input
                type="number"
                min={TPMS_LATTICE_BOUNDS.resolution.min}
                max={TPMS_LATTICE_BOUNDS.resolution.max}
                step={2}
                value={Number.isFinite(draft.resolution) ? draft.resolution : ''}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    resolution: e.target.value.trim() === '' ? Number.NaN : Number(e.target.value),
                  }))
                }
                className="h-7 px-2 font-mono text-[12px]"
                data-tpms-field="resolution"
              />
            </label>

            <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
              <span>{t('tpmsLattice.overhangLimitLabel')}</span>
              <Input
                type="number"
                min={TPMS_LATTICE_BOUNDS.maxOverhangDeg.min}
                max={TPMS_LATTICE_BOUNDS.maxOverhangDeg.max}
                step={5}
                value={Number.isFinite(draft.maxOverhangDeg) ? draft.maxOverhangDeg : ''}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    maxOverhangDeg: e.target.value.trim() === '' ? Number.NaN : Number(e.target.value),
                  }))
                }
                className="h-7 px-2 font-mono text-[12px]"
                data-tpms-field="overhang-limit"
              />
            </label>
          </div>

          {!result.usedSelectedBody && (
            <div className="flex flex-col gap-1">
              <span className="text-[12px] text-muted-foreground">
                {t('tpmsLattice.boxDimsLabel')}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([0, 1, 2] as const).map(axis => (
                  <label key={axis} className="flex items-center gap-1 text-[12px] text-muted-foreground">
                    <span className="w-3 font-mono">
                      {axis === 0
                        ? t('tpmsLattice.dimXLabel')
                        : axis === 1
                          ? t('tpmsLattice.dimYLabel')
                          : t('tpmsLattice.dimZLabel')}
                    </span>
                    <Input
                      type="number"
                      min={TPMS_LATTICE_BOUNDS.boxDimMM.min}
                      max={TPMS_LATTICE_BOUNDS.boxDimMM.max}
                      step={5}
                      value={Number.isFinite(draft.fallbackBoxMM[axis]) ? draft.fallbackBoxMM[axis] : ''}
                      onChange={e => updateBoxDim(axis, e.target.value)}
                      className="h-7 px-1.5 font-mono text-[12px]"
                      data-tpms-field={`box-${axis}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {hasValidationError && (
            <div
              role="alert"
              data-tpms-validation-error="true"
              className="flex flex-col gap-1.5 rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-[12px] text-foreground"
            >
              <div className="font-semibold text-destructive">
                {t('tpmsLattice.validation.outOfRangeTitle')}
              </div>
              <ul className="list-disc space-y-0.5 pl-4 text-[11.5px] leading-snug text-muted-foreground">
                {validationIssues.map(issue => (
                  <li key={issue.field}>
                    {t('tpmsLattice.validation.rangeItem', {
                      field: formatValidationField(issue.field),
                      min: issue.min,
                      max: issue.max,
                    })}
                  </li>
                ))}
              </ul>
              <div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-tpms-action="apply-safe"
                  onClick={handleApplySafeValues}
                >
                  {t('tpmsLattice.validation.applySafeBtn')}
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={hasValidationError}
              data-tpms-action="generate"
              onClick={handleGenerate}
            >
              {t('tpmsLattice.generateBtn')}
            </Button>
            {onCommitDoc && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={hasValidationError || !result.valid || !result.lattice}
                data-tpms-action="add-to-scene"
                onClick={handleAddToScene}
              >
                {t('tpmsLattice.addToSceneBtn')}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={hasValidationError || !result.valid || !result.threeMfPackage || exporting}
              data-tpms-action="export-3mf"
              onClick={handleExport3mf}
            >
              <Icon name="download" small />
              {t('tpmsLattice.export3mfBtn')}
            </Button>
          </div>
        </div>
      </InspectorSection>

      {!result.valid && (
        <div
          className="rounded-md border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-[12px] text-foreground"
          role="alert"
          data-tpms-error="true"
        >
          {t('tpmsLattice.emptyMeshError')}
        </div>
      )}

      {result.valid && result.lattice && (
        <InspectorSection title={t('tpmsLattice.metrics.title')}>
          <MetricGrid>
            <MetricCard
              label={t('tpmsLattice.metrics.triangles')}
              value={result.lattice.triangleCount.toLocaleString('en-US')}
            />
            <MetricCard
              label={t('tpmsLattice.metrics.vertices')}
              value={result.lattice.vertexCount.toLocaleString('en-US')}
            />
            <MetricCard
              label={t('tpmsLattice.metrics.volumeFraction')}
              value={`${(result.lattice.estimatedVolumeFraction * 100).toFixed(1)}%`}
            />
            <MetricCard
              label={t('tpmsLattice.metrics.surfaceArea')}
              value={`${result.lattice.surfaceAreaMM2.toFixed(0)} mm²`}
            />
          </MetricGrid>
        </InspectorSection>
      )}

      {result.valid && printability && diag && (
        <InspectorSection
          title={t('tpmsLattice.printability.title')}
          meta={
            <div className="flex items-center gap-1.5">
              <Badge
                variant={severityBadgeVariant(diag.severity)}
                className="text-[11px]"
                data-tpms-severity={diag.severity}
              >
                {t(SEVERITY_I18N[diag.severity])}
              </Badge>
              <span className="font-mono text-[11px] text-muted-foreground">
                {t('tpmsLattice.printability.score', {
                  score: Math.round(printability.printabilityScore),
                })}
              </span>
            </div>
          }
        >
          <div className="flex flex-col gap-2" data-tpms-printability="true">
            <MetricGrid>
              <MetricCard
                label={t('tpmsLattice.printability.overhangRatio')}
                value={`${diag.overhangPct.toFixed(1)}%`}
              />
              <MetricCard
                label={t('tpmsLattice.printability.supportVolume')}
                value={`${printability.estimatedSupportVolumeMM3.toFixed(1)} mm³`}
              />
              <MetricCard
                label={t('tpmsLattice.printability.buildHeight')}
                value={`${printability.buildHeightMM.toFixed(1)} mm`}
              />
              <MetricCard
                label={t('tpmsLattice.printability.components')}
                value={String(printability.indexedComponentCount)}
              />
            </MetricGrid>
            <div className="text-[12px] text-muted-foreground">
              {printability.connectivity === 'single-indexed-component'
                ? t('tpmsLattice.printability.connectivity.single')
                : printability.connectivity === 'multiple-indexed-components'
                  ? t('tpmsLattice.printability.connectivity.multiple', {
                      count: printability.indexedComponentCount,
                    })
                  : t('tpmsLattice.printability.connectivity.empty')}
            </div>
            <div className="flex flex-col gap-1">
              {diag.guidanceKeys.map(key => (
                <p key={key} className="text-[12px] leading-snug text-foreground">
                  {t(GUIDANCE_I18N[key])}
                </p>
              ))}
            </div>
          </div>
        </InspectorSection>
      )}

      {result.valid && result.packageSummary && (
        <InspectorSection
          title={t('tpmsLattice.export3mf.sectionTitle')}
          meta={
            <Badge variant="outline" className="font-mono text-[11px]">
              {t('tpmsLattice.export3mf.readySummary', {
                count: result.packageSummary.entryCount,
                size: formatByteSizeCompact(result.packageSummary.totalXmlBytes),
              })}
            </Badge>
          }
        >
          <div className="flex flex-wrap gap-1 font-mono text-[11px] text-muted-foreground" data-tpms-3mf-entries="true">
            {result.packageSummary.entryNames.map(entry => (
              <span
                key={entry}
                className="rounded border border-border/60 bg-muted/40 px-1.5 py-0.5"
              >
                {entry}
              </span>
            ))}
          </div>
        </InspectorSection>
      )}

      {statusMessage && (
        <div
          className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[12px] text-foreground"
          role="status"
          data-tpms-status="true"
        >
          {statusMessage}
        </div>
      )}
    </div>
  );
}
