import { useState } from 'react';
import {
  MATERIALS_DATA,
  processProfile,
  type CustomPrinterInput,
  type PrintBedPlacementAssessment,
  type PrinterProfile,
  type ThreeMfObjectsMode,
} from '@barocss/cad-model/mfg';
import { PrintLayerHeight } from './PrintLayerHeight';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { humanizeBrepFaceLabel } from '../ui/brepFaceLabel';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { PrintOptions, PrintState } from './usePrintLayers';
import {
  PRINT_TOLERANCE_MODES,
  SINGLE_PLA_DEFAULT_PRESET,
  computeToleranceCompensation,
  estimatePlaPrintMetrics,
  getPrintToleranceProfile,
  loadPrintToleranceMode,
  savePrintToleranceMode,
  type PrintPreviewPatch,
  type PrintToleranceMode,
} from './printSettings';
import {
  MAKER_STARTER_TEMPLATES,
  type MakerStarterTemplateId,
} from '../app/quickstartTemplates';

const directions: { label: string; value: Vec3 }[] = [
  { label: '+Z', value: [0, 0, 1] }, { label: '+X', value: [1, 0, 0] }, { label: '+Y', value: [0, 1, 0] },
  { label: '−Z', value: [0, 0, -1] }, { label: '−X', value: [-1, 0, 0] }, { label: '−Y', value: [0, -1, 0] },
];
export interface PrintFaceEntryView {
  readonly bodyKey: string;
  readonly bodyName: string;
  readonly face: string;
  readonly normal: readonly [number, number, number];
  readonly seated?: boolean;
  readonly faceBedZ?: number;
  readonly obstructedBy?: readonly string[];
}

export interface PrintFaceControls {
  readonly activeFaces: readonly PrintFaceEntryView[];
  readonly placementStatus?: 'none' | 'seated' | 'obstructed' | 'conflict' | 'invalid' | 'pending';
  readonly placementMessage?: string;
  readonly canApplySelection: boolean;
  readonly selectedFaceLabel?: string;
  onApplySelection(): void;
  onReset(bodyKey?: string): void;
}

export interface PrintPrinterControls {
  readonly process?: string;
  readonly printerId?: string;
  readonly printers: readonly PrinterProfile[];
  readonly objectsMode: ThreeMfObjectsMode;
  onSelectPrinter(printerId: string | null): void;
  onAddPrinter(input: CustomPrinterInput): PrinterProfile;
  onObjectsMode(mode: ThreeMfObjectsMode): void;
}

const ADDITIVE_PROCESSES = MATERIALS_DATA.profiles.filter(p => p.additive);

function formatDimsMm(bounds: readonly [number, number, number]): string {
  return `${bounds.map(v => +(Math.round(v * 100) / 100)).join(' × ')} mm`;
}

function placementStatusBadge(
  placement: PrintBedPlacementAssessment,
  t: StudioTranslateFn,
): { text: string; tone: 'partial' | 'warn' | 'muted' } {
  if (placement.validity === 'pending') return { text: t('mfg.print.status.pending'), tone: 'muted' };
  if (placement.facePlacement?.status === 'conflict') return { text: t('mfg.print.status.faceConflict'), tone: 'warn' };
  if (placement.facePlacement?.status === 'invalid') return { text: t('mfg.print.status.faceMissing'), tone: 'warn' };
  if (placement.bedFitStatus === 'exceeds') return { text: t('mfg.print.status.exceedsBed'), tone: 'warn' };
  if (placement.bedFitStatus === 'fits') {
    return placement.facePlacement?.status === 'obstructed'
      ? { text: t('mfg.print.status.fitsObstructed'), tone: 'warn' }
      : { text: t('mfg.print.status.currentFits'), tone: 'partial' };
  }
  if (placement.bedFitStatus === 'no-geometry') return { text: t('mfg.print.status.noSolidBody'), tone: 'muted' };
  return { text: t('mfg.print.status.noPrinter'), tone: 'muted' };
}

/** Localizes well-known English bed-fit verdict strings returned by `@barocss/cad-model/mfg` (#1417). */
export function localizePrintBedFitMessage(raw: string, t: StudioTranslateFn): string {
  if (!raw) return raw;
  const allFit = /^All (\d+) bodies fit\b(.*)$/i.exec(raw.trim());
  if (allFit) {
    return t('mfg.print.bedFit.allBodiesFit', { count: allFit[1]! });
  }
  const namedFitsPrinter = /^(.+?)\s*\(([^)]+)\)\s+fits\s+(.+)$/i.exec(raw.trim());
  if (namedFitsPrinter) {
    return t('mfg.print.bedFit.namedFitsPrinter', {
      body: namedFitsPrinter[1]!,
      dims: namedFitsPrinter[2]!,
      printer: namedFitsPrinter[3]!,
    });
  }
  const namedExceedsPrinter = /^(.+?)\s*\(([^)]+)\)\s+exceeds\s+(.+)$/i.exec(raw.trim());
  if (namedExceedsPrinter) {
    return t('mfg.print.bedFit.namedExceedsPrinter', {
      body: namedExceedsPrinter[1]!,
      dims: namedExceedsPrinter[2]!,
      printer: namedExceedsPrinter[3]!,
    });
  }
  if (/^Fits(?: on)?(?: the)?(?: printer)? bed\b/i.test(raw.trim()) || /^Body fits\b/i.test(raw.trim())) {
    return t('mfg.print.bedFit.singleFits');
  }
  const exceedsCount = /^(\d+) of (\d+) bodies exceed\b/i.exec(raw.trim());
  if (exceedsCount) {
    return t('mfg.print.bedFit.someExceed', { exceeded: exceedsCount[1]!, total: exceedsCount[2]! });
  }
  const exceedsWithDetail = /^Exceeds\s+(.+)$/i.exec(raw.trim());
  if (exceedsWithDetail) {
    return t('mfg.print.bedFit.exceedsDetail', { detail: exceedsWithDetail[1]! });
  }
  if (/^Exceeds\b/i.test(raw.trim())) {
    return t('mfg.print.bedFit.exceeds');
  }
  if (/^No printer\b|^Select a printer\b/i.test(raw.trim())) {
    return t('mfg.print.bedFit.noPrinter');
  }
  if (/^No solid\b|^No visible solid\b/i.test(raw.trim())) {
    return t('mfg.print.bedFit.noSolid');
  }
  return raw;
}

/** Localizes well-known English scope summary strings returned by `@barocss/cad-model/mfg` (#1417, #1917). */
export function localizePrintScopeSummary(raw: string, t: StudioTranslateFn, locale?: StudioLocale): string {
  if (!raw) return raw;
  const trimmed = raw.trim();
  const checkedVisible = /^Checked:\s*(\d+)\s+visible\s+made\s+bod(?:y|ies)\s*(\([^)]+\))?(?:\s*·\s*Mode:\s*(.+))?$/i.exec(trimmed);
  if (checkedVisible) {
    const count = checkedVisible[1]!;
    const rawNames = checkedVisible[2]
      ? checkedVisible[2]
          .slice(1, -1)
          .split(',')
          .map(part => {
            const p = part.trim();
            return locale ? formatTreeFeatureLabel(p, locale) : p;
          })
          .join(', ')
      : '';
    const names = rawNames ? ` (${rawNames})` : '';
    const rawMode = checkedVisible[3]?.trim();
    if (rawMode) {
      const mode = /^per body$/i.test(rawMode)
        ? t('mfg.print.perBody')
        : /^component group$/i.test(rawMode)
          ? t('mfg.print.componentGroup')
          : rawMode;
      return t('mfg.print.scope.checkedVisibleMadeWithMode', { count, names, mode });
    }
    return t('mfg.print.scope.checkedVisibleMade', { count, names });
  }
  const checked = /^(\d+) of (\d+) bodies checked\b/i.exec(trimmed);
  if (checked) {
    return t('mfg.print.scope.checkedOfTotal', { checked: checked[1]!, total: checked[2]! });
  }
  const single = /^1 body checked\b/i.exec(trimmed);
  if (single) {
    return t('mfg.print.scope.singleChecked');
  }
  const allChecked = /^(\d+) bodies checked\b/i.exec(trimmed);
  if (allChecked) {
    return t('mfg.print.scope.manyChecked', { count: allChecked[1]! });
  }
  return raw;
}

export interface PrintPackageExportControls {
  readonly busy?: boolean;
  onExport(mode: PrintToleranceMode): void;
}

export interface PrintStarterTemplateControls {
  onLoadTemplate(id: MakerStarterTemplateId): void;
}

export function PrintPanel({
  options,
  onOptions,
  onDirection,
  state,
  reason,
  warnings = [],
  scopeHint,
  resetKey,
  printFace,
  placement,
  printerControls,
  toleranceMode: controlledToleranceMode,
  onToleranceModeChange,
  packageExport,
  starterTemplates,
}: {
  options: PrintOptions; resetKey?: unknown;
  onOptions(value: PrintPreviewPatch): void; onDirection(value: Vec3 | undefined): void; state: PrintState; reason?: string; warnings?: readonly string[]; scopeHint?: string;
  printFace?: PrintFaceControls;
  placement?: PrintBedPlacementAssessment;
  printerControls?: PrintPrinterControls;
  toleranceMode?: PrintToleranceMode;
  onToleranceModeChange?(mode: PrintToleranceMode): void;
  packageExport?: PrintPackageExportControls;
  starterTemplates?: PrintStarterTemplateControls;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const activeKeymap = useActiveKeymap();
  const printFaceShortcut = getShortcutLabel('model.printFace', activeKeymap) ?? '⌘B';
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProcess, setNewProcess] = useState(() =>
    printerControls?.process && processProfile(printerControls.process)?.additive ? printerControls.process : 'fdm',
  );
  const [newX, setNewX] = useState('180');
  const [newY, setNewY] = useState('180');
  const [newZ, setNewZ] = useState('180');
  const [newLayer, setNewLayer] = useState('0.2');
  const [addError, setAddError] = useState<string | null>(null);
  const [internalToleranceMode, setInternalToleranceMode] = useState<PrintToleranceMode>(() => loadPrintToleranceMode());
  const activeToleranceMode = controlledToleranceMode ?? internalToleranceMode;
  const activeProfile = getPrintToleranceProfile(activeToleranceMode);
  const activeCompensation = computeToleranceCompensation(activeToleranceMode);
  const [infillPct, setInfillPct] = useState<15 | 20 | 30 | 40 | 100>(() => activeProfile.infillPct);

  const selectToleranceMode = (nextMode: PrintToleranceMode) => {
    const nextProfile = getPrintToleranceProfile(nextMode);
    setInternalToleranceMode(nextMode);
    savePrintToleranceMode(nextMode);
    setInfillPct(nextProfile.infillPct);
    onOptions({ layerHeight: nextProfile.layerHeightMm });
    onToleranceModeChange?.(nextMode);
  };

  const d = !reason && state.stage === 'ready' ? state.display : null, max = Math.max(0, (state.count ?? d?.summary.count ?? 1) - 1), shown = Math.min(options.layer, max);
  const direction = options.direction ? directions.findIndex(x => x.value.every((v, i) => v === options.direction![i])) : -1;
  const estimatedHeight = +(d?.summary.layerHeight.value ?? 0.2).toFixed(4);
  const statusBadge = placement ? placementStatusBadge(placement, t) : null;
  const unknownSelectedPrinter = printerControls?.printerId && !printerControls.printers.some(p => p.id === printerControls.printerId);

  const handleSaveCustomPrinter = () => {
    if (!printerControls) return;
    const x = Number(newX), y = Number(newY), z = Number(newZ);
    const layer = newLayer.trim() ? Number(newLayer) : undefined;
    try {
      printerControls.onAddPrinter({
        label: newName,
        process: newProcess,
        buildVolume: [x, y, z],
        ...(layer !== undefined ? { layerHeight: layer } : {}),
      });
      setAddError(null);
      setNewName('');
      setAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    }
  };

  return <div className="flex flex-col gap-2" aria-label={t('printPanel.aria.layers')}>
    <div role="status">
      {(() => {
        const rawStatus = reason ?? state.error;
        if (rawStatus) {
          const trimmed = rawStatus.trim();
          if (/^No visible solid mesh to preview\.?$/i.test(trimmed)) {
            return t('mfg.print.noVisibleSolidMesh');
          }
          if (/Print layers currently support root part solids\. Placed assemblies are not supported\./i.test(trimmed)) {
            return t('mfg.print.rootPartOnly');
          }
          if (/^Print layers are available in Model view\.?$/i.test(trimmed)) {
            return t('mfg.print.modelViewOnly');
          }
          if (/^Hide reference parts and keep-outs to preview print layers/i.test(trimmed)) {
            return t('mfg.print.hideReferenceParts');
          }
          if (/^Finish the current edit to preview print layers\.?$/i.test(trimmed)) {
            return t('mfg.print.finishEdit');
          }
          if (/^Close Section view to preview print layers/i.test(trimmed)) {
            return t('mfg.print.closeSection');
          }
          if (/^Close the current analysis or direct-geometry display to preview print layers\.?$/i.test(trimmed)) {
            return t('mfg.print.closeAnalysis');
          }
          if (/^Pending\s*·\s*waiting for current geometry\.?$/i.test(trimmed)) {
            return t('mfg.print.layersPending');
          }
          return rawStatus;
        }
        return state.stage !== 'ready'
          ? t('mfg.print.layersPending')
          : t('mfg.print.bedZContours', { z: d!.layer.z.toFixed(3), count: d!.layer.contours.length });
      })()}
      {!reason && state.stage === 'ready' && warnings.length > 0 && <span className="warn" aria-label={t('printPanel.aria.contourWarning')}> {warnings.join(' ')}</span>}
      {scopeHint && <span aria-label={t('printPanel.aria.sourceScope')}> {localizePrintScopeSummary(scopeHint, t, locale)}</span>}
    </div>
    <section
      className="flex flex-col gap-2 rounded-md border border-border/70 bg-card/40 p-2.5"
      aria-label={t('mfg.print.pla.cardTitle')}
      data-print-pla-preset={SINGLE_PLA_DEFAULT_PRESET.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[12px] font-semibold text-foreground">{t('mfg.print.pla.cardTitle')}</span>
        <span className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-primary">
          {t('mfg.print.pla.defaultBadge')}
        </span>
      </div>
      <div
        className="grid grid-cols-3 gap-1"
        role="radiogroup"
        aria-label={t('mfg.print.tolerance.groupAria')}
        data-print-tolerance-mode={activeToleranceMode}
      >
        {PRINT_TOLERANCE_MODES.map(modeId => {
          const isActive = activeToleranceMode === modeId;
          const labelKey = modeId === 'precision-fit'
            ? 'mfg.print.tolerance.precisionLabel'
            : modeId === 'kid-safe-durability'
              ? 'mfg.print.tolerance.durabilityLabel'
              : 'mfg.print.tolerance.standardLabel';
          const shortKey = modeId === 'precision-fit'
            ? 'mfg.print.tolerance.precisionShort'
            : modeId === 'kid-safe-durability'
              ? 'mfg.print.tolerance.durabilityShort'
              : 'mfg.print.tolerance.standardShort';
          return (
            <Button
              key={modeId}
              type="button"
              role="radio"
              aria-checked={isActive}
              size="sm"
              variant="outline"
              data-print-tolerance-option={modeId}
              className={
                isActive
                  ? 'h-auto flex-col items-start gap-0.5 border-primary bg-primary/15 px-2 py-1.5 text-left text-[12px] font-semibold text-foreground shadow-xs hover:bg-primary/20'
                  : 'h-auto flex-col items-start gap-0.5 border-border/70 bg-transparent px-2 py-1.5 text-left text-[12px] font-normal text-muted-foreground hover:border-border hover:text-foreground'
              }
              onClick={() => selectToleranceMode(modeId)}
            >
              <span className="w-full truncate text-[12px] leading-tight">{t(labelKey)}</span>
              <span className="w-full truncate font-mono text-[10.5px] leading-tight text-muted-foreground">
                {t(shortKey)}
              </span>
            </Button>
          );
        })}
      </div>
      <div className="flex flex-col gap-0.5 rounded border border-border/50 bg-background/40 px-2 py-1.5 text-[12px] leading-snug text-foreground">
        <div className="font-mono text-[11.5px]" data-print-tolerance-layer-spec="true">
          {t('mfg.print.tolerance.layerSpec', {
            layer: activeProfile.layerHeightMm.toFixed(2),
            walls: activeProfile.perimeters,
            infill: activeProfile.infillPct,
            pattern: activeProfile.infillPattern,
          })}
        </div>
        <div className="font-mono text-[11.5px] text-primary" data-print-tolerance-clearance-spec="true">
          {t('mfg.print.tolerance.clearanceSpec', {
            xy: activeCompensation.xyClearanceMm.toFixed(2),
            bore: activeCompensation.diametralClearanceMm.toFixed(2),
          })}
        </div>
        {activeToleranceMode === 'kid-safe-durability' && (
          <div className="text-[11.5px] text-muted-foreground" data-print-tolerance-corner-spec="true">
            {t('mfg.print.tolerance.durabilityCornerSpec', {
              fillet: activeCompensation.recommendedOuterFilletMm.toFixed(1),
              snap: activeCompensation.snapJointClearanceMm.toFixed(2),
            })}
          </div>
        )}
      </div>
      {packageExport && (
        <Button
          type="button"
          size="sm"
          variant="default"
          className="w-full text-[12px] font-medium"
          data-print-export-package="true"
          disabled={Boolean(packageExport.busy)}
          onClick={() => packageExport.onExport(activeToleranceMode)}
        >
          {packageExport.busy ? t('mfg.print.package.exportingBtn') : t('mfg.print.package.exportBtn')}
        </Button>
      )}
      {starterTemplates && (
        <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2" data-print-starter-templates="true">
          <div className="flex flex-col gap-0.5">
            <span className="text-[12px] font-semibold text-foreground">{t('mfg.print.starter.title')}</span>
            <span className="text-[11.5px] text-muted-foreground">{t('mfg.print.starter.subtitle')}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MAKER_STARTER_TEMPLATES.map(tpl => (
              <Button
                key={tpl.id}
                type="button"
                size="xs"
                variant="outline"
                data-print-starter-template={tpl.id}
                className="h-auto flex-col items-start gap-0.5 border-border/70 px-2 py-1.5 text-left text-[12px] hover:border-primary/60 hover:bg-primary/10"
                onClick={() => {
                  starterTemplates.onLoadTemplate(tpl.id);
                  selectToleranceMode(tpl.recommendedMode);
                }}
              >
                <span className="w-full truncate text-[12px] font-medium text-foreground">{t(tpl.titleKey)}</span>
                <span className="w-full truncate text-[10.5px] text-muted-foreground">{t(tpl.subtitleKey)}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
    {(printerControls || placement) && (
      <section className="print-placement-box" aria-label={t('print.aria.printerBedPlacement')}>
        <div className="print-placement-header">
          <span style={{ fontSize: 12, fontWeight: 600 }}>{t('mfg.print.printerBedPlacement')}</span>
          {statusBadge && (
            <span className={`mass-badge ${statusBadge.tone}`} aria-label={t('print.aria.placementStatus')}>
              {statusBadge.text}
            </span>
          )}
        </div>
        {printerControls && (
          <>
            <div className="print-printer-row">
              <label>
                <span>{t('mfg.print.printerLabel')}</span>
                <Select
                  value={printerControls.printerId ?? '__none__'}
                  onValueChange={v => printerControls.onSelectPrinter(v === '__none__' ? null : v)}
                >
                  <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('mfg.print.aria.printer')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t('mfg.print.notChosen')}</SelectItem>
                    {unknownSelectedPrinter && printerControls.printerId && (
                      <SelectItem value={printerControls.printerId} disabled>
                        {t('mfg.print.unavailablePrinter', { id: printerControls.printerId })}
                      </SelectItem>
                    )}
                    {printerControls.printers.map(p => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label} ({p.buildVolume.join('×')}){p.source === 'user' ? ` · ${t('mfg.print.customSuffix')}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={t('mfg.print.aria.addPrinter')}
                onClick={() => {
                  setAddError(null);
                  if (!addOpen && printerControls.process && processProfile(printerControls.process)?.additive) {
                    setNewProcess(printerControls.process);
                  }
                  setAddOpen(open => !open);
                }}
              >
                {addOpen ? t('mfg.print.closeBtn') : t('mfg.print.addPrinterBtn')}
              </Button>
            </div>
            {addOpen && (
              <div className="print-printer-form" aria-label={t('printPanel.aria.newCustomPrinter')}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <label style={{ flex: '1 1 120px', fontSize: 11, minWidth: 0 }}>
                    {t('mfg.print.customName')}
                    <Input
                      type="text"
                      className="w-full"
                      aria-label={t('printPanel.aria.printerName')}
                      placeholder="Custom 180"
                      value={newName}
                      onChange={e => setNewName(e.target.value)}
                    />
                  </label>
                  <label style={{ flex: '0 0 92px', fontSize: 11 }}>
                    {t('mfg.print.customProcess')}
                    <Select
                      value={newProcess}
                      onValueChange={v => setNewProcess(v)}
                    >
                      <SelectTrigger size="sm" className="w-full" aria-label={t('printPanel.aria.printerProcess')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ADDITIVE_PROCESSES.map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.id.toUpperCase()}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                </div>
                <div className="print-printer-grid">
                  <label>
                    X (mm)
                    <Input type="number" step="1" min="1" className="w-full px-1.5 font-mono" aria-label={t('printPanel.aria.buildWidthX')} value={newX} onChange={e => setNewX(e.target.value)} />
                  </label>
                  <label>
                    Y (mm)
                    <Input type="number" step="1" min="1" className="w-full px-1.5 font-mono" aria-label={t('printPanel.aria.buildDepthY')} value={newY} onChange={e => setNewY(e.target.value)} />
                  </label>
                  <label>
                    Z (mm)
                    <Input type="number" step="1" min="1" className="w-full px-1.5 font-mono" aria-label={t('printPanel.aria.buildHeightZ')} value={newZ} onChange={e => setNewZ(e.target.value)} />
                  </label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                    {t('mfg.print.customLayer')}
                    <Input type="number" step="0.01" min="0.01" className="w-16 px-1.5 font-mono" aria-label={t('printPanel.aria.customLayerHeight')} value={newLayer} onChange={e => setNewLayer(e.target.value)} />
                  </label>
                  <div style={{ display: 'inline-flex', gap: 4 }}>
                    <Button type="button" size="xs" variant="secondary" aria-label={t('printPanel.aria.savePrinter')} onClick={handleSaveCustomPrinter}>
                      {t('mfg.print.savePrinterBtn')}
                    </Button>
                    <Button type="button" size="xs" variant="outline" onClick={() => { setAddError(null); setAddOpen(false); }}>
                      {t('mfg.print.cancelBtn')}
                    </Button>
                  </div>
                </div>
                {addError && (
                  <div className="warn" role="alert" aria-label={t('printPanel.aria.customPrinterError')} style={{ fontSize: 11 }}>
                    {addError}
                  </div>
                )}
              </div>
            )}
            <div className="print-printer-row">
              <label>
                <span>{t('mfg.print.groupingLabel')}</span>
                <Select
                  value={printerControls.objectsMode}
                  onValueChange={v => printerControls.onObjectsMode(v as ThreeMfObjectsMode)}
                >
                  <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('mfg.print.aria.placementGrouping')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="body">{t('mfg.print.perBody')}</SelectItem>
                    <SelectItem value="component">{t('mfg.print.componentGroup')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>
          </>
        )}
        {placement && (
          <>
            <div
              className={`print-bed-verdict ${placement.bedFitStatus === 'exceeds' ? 'warn' : placement.bedFitStatus === 'fits' ? 'ok' : 'muted'}`}
              aria-label={t('printPanel.aria.bedFitResult')}
            >
              {localizePrintBedFitMessage(placement.bedFitMessage, t)}
            </div>
            <div className="muted" aria-label={t('printPanel.aria.partScope')} style={{ fontSize: 11 }}>
              {localizePrintScopeSummary(placement.scopeSummary, t, locale)}
            </div>
            {placement.validity === 'valid' && placement.scopeBodies.length > 0 && (
              <ul className="print-scope-list" aria-label={t('printPanel.aria.checkedBodies')}>
                {placement.scopeBodies.map(body => (
                  <li
                    key={body.key}
                    className={`print-scope-item${body.status !== 'included' ? ' excluded' : ''}`}
                  >
                    <span>
                      <strong>{formatTreeFeatureLabel(body.name, locale)}</strong>
                      {body.hasPrintFace && body.printFaceName ? ` · ${t('mfg.print.printFaceTag', { face: body.printFaceName })}` : ''}
                    </span>
                    <span className={body.fitsBed === false ? 'warn' : 'muted'}>
                      {body.status === 'hidden-excluded'
                        ? t('mfg.print.bodyStatus.hidden')
                        : body.status === 'bought-excluded'
                          ? t('mfg.print.bodyStatus.bought')
                          : body.status === 'empty-mesh'
                            ? t('mfg.print.bodyStatus.emptyMesh')
                            : `${body.boundsMm ? formatDimsMm(body.boundsMm) : t('mfg.print.bodyStatus.included')}${body.fitsBed === true ? ` · ${t('mfg.print.bodyStatus.fits')}` : body.fitsBed === false ? ` · ${t('mfg.print.bodyStatus.exceeds', { mm: +(Math.round((body.maxExcessMm ?? 0) * 100) / 100) })}` : ''}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    )}
    <div className="print-layer-row">
      <label className="print-direction-field">
        <span>{t('mfg.print.directionLabel')}</span>
        <Select
          value={!options.direction ? '__default__' : direction >= 0 ? String(direction) : '__custom__'}
          onValueChange={v => onDirection(v === '__default__' ? undefined : directions[Number(v)].value)}
        >
          <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('mfg.print.aria.printDirection')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__default__">{t('mfg.print.defaultDirZ')}</SelectItem>
            {directions.map((x, i) => <SelectItem key={x.label} value={String(i)}>{x.label}</SelectItem>)}
            {direction < 0 && options.direction && <SelectItem value="__custom__" disabled>{t('mfg.print.givenDir', { vec: options.direction.join(', ') })}</SelectItem>}
          </SelectContent>
        </Select>
      </label>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Checkbox aria-label={t('mfg.print.aria.setLayerHeight')} checked={options.layerHeight !== undefined} onCheckedChange={checked => onOptions({ layerHeight: checked ? estimatedHeight : undefined })} /> {t('mfg.print.setHeightLabel')}</label>
      {options.layerHeight !== undefined
        ? (() => {
            const includedHeights = (placement?.scopeBodies ?? [])
              .filter(b => b.status === 'included' && b.boundsMm)
              .map(b => b.boundsMm![2])
              .filter(h => Number.isFinite(h) && h > 0);
            const partHeightMm = includedHeights.length > 0 ? Math.max(...includedHeights) : undefined;
            return <PrintLayerHeight value={options.layerHeight} resetKey={resetKey} partHeightMm={partHeightMm} onCommit={layerHeight => onOptions({ layerHeight })} />;
          })()
        : <span className="muted" aria-label={t('printPanel.aria.autoLayerHeight')}>{t('mfg.print.autoHeight', { mm: estimatedHeight })}</span>}
    </div>
    <div className="print-layer-row">
      <label className="print-slider-field">
        <span>{t('mfg.print.layerLabel')}</span>
        <Slider className="min-w-0 flex-1" aria-label={t('mfg.print.aria.printLayer')} min={0} max={max} step={1} value={shown} disabled={!state.count || !!reason} onValueChange={layer => onOptions({ layer })} />
      </label>
      {d && <span className="print-layer-count mono" aria-label={t('printPanel.aria.selectedLayer')}>{t('mfg.print.layerOfCount', { current: d.layer.k + 1, total: d.summary.count })}</span>}
    </div>
    {printFace && (
      <div className="print-face-controls" aria-label={t('printPanel.aria.printFace')} style={{ display: 'flex', flexDirection: 'column', gap: 5, padding: '8px 0 6px', borderTop: '1px solid var(--line-soft)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
          <span>{t('mfg.print.printFaceHeader')}</span>
          <div style={{ display: 'inline-flex', gap: 4 }}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-label={t('mfg.print.aria.setPrintFace')}
              disabled={!printFace.canApplySelection}
              title={printFace.canApplySelection
                ? t('printFace.applyTipShortcut', { shortcut: printFaceShortcut })
                : t('printFace.pickTipShortcut', { shortcut: printFaceShortcut })}
              onClick={printFace.onApplySelection}
            >
              {printFace.selectedFaceLabel
                ? t('mfg.print.useFace', { face: humanizeBrepFaceLabel(printFace.selectedFaceLabel) })
                : t('mfg.print.useSelectedFace')}
            </Button>
            {printFace.activeFaces.length > 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-label={t('print.aria.resetFace')}
                onClick={() => printFace.onReset()}
              >
                {t('mfg.print.resetBtn')}
              </Button>
            )}
          </div>
        </div>
        {printFace.activeFaces.length > 0 ? (
          <>
            <div className="muted" aria-label={t('print.aria.activeFaces')} style={{ fontSize: 12 }}>
              {printFace.activeFaces.map(f => {
                if (printFace.placementStatus === 'pending') {
                  return t('mfg.print.faceState.pending', { body: f.bodyName, face: f.face });
                }
                if (printFace.placementStatus === 'conflict') {
                  return t('mfg.print.faceState.conflict', { body: f.bodyName, face: f.face });
                }
                if (printFace.placementStatus === 'invalid') {
                  return t('mfg.print.faceState.invalid', { body: f.bodyName, face: f.face });
                }
                if (f.seated === false) {
                  const blocker = f.obstructedBy?.length
                    ? t('mfg.print.faceState.obstructedBy', { names: f.obstructedBy.join(', ') })
                    : t('mfg.print.faceState.aboveBed', { mm: Math.round((f.faceBedZ ?? 0) * 1000) / 1000 });
                  return t('mfg.print.faceState.groupOnly', { body: f.bodyName, face: f.face, blocker });
                }
                return t('mfg.print.faceState.seated', { body: f.bodyName, face: f.face });
              }).join(' · ')}
            </div>
            {printFace.placementStatus && printFace.placementStatus !== 'none' && printFace.placementStatus !== 'seated' && printFace.placementMessage ? (
              <div
                className="alert warn"
                role="alert"
                aria-label={t('print.aria.placementWarning')}
                style={{ fontSize: 12, marginTop: 4 }}
              >
                {printFace.placementMessage}
              </div>
            ) : null}
          </>
        ) : (
          <div className="muted" style={{ fontSize: 12 }}>{t('print.faceHintShortcut', { shortcut: printFaceShortcut })}</div>
        )}
      </div>
    )}
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--line-soft)' }}>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Checkbox aria-label={t('mfg.print.aria.printedUpToLayer')} checked={options.printed} onCheckedChange={printed => onOptions({ printed })} /> {t('mfg.print.printedUpToLayer')}</label>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Checkbox aria-label={t('mfg.print.aria.printSupports')} checked={options.supports} onCheckedChange={supports => onOptions({ supports })} /> {t('mfg.print.supportsLabel')}</label>
    </div>
    {d && (() => {
      const layerH = Math.max(0.05, d.summary.layerHeight.value || activeProfile.layerHeightMm);
      const firstBounds = placement?.scopeBodies.find(b => b.boundsMm)?.boundsMm;
      const dims: readonly [number, number, number] = firstBounds ?? [40, 40, Math.max(1, d.top)];
      const metrics = estimatePlaPrintMetrics({
        boundsMm: dims,
        profile: activeProfile,
        infillPctOverride: infillPct,
        layerHeightOverrideMm: layerH,
        supports: options.supports,
        supportVolumeMm3: d.summary.supportVolume,
      });
      const isWatertight = warnings.length === 0;
      return (
        <div
          className="mt-1 flex flex-col gap-2 border-t border-border/60 pt-2.5 text-[11.5px]"
          data-print-slicing-summary="true"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">{t('mfg.print.slicing.title')}</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                isWatertight
                  ? 'border border-[color-mix(in_srgb,var(--studio-ok)_40%,transparent)] bg-[color-mix(in_srgb,var(--studio-ok)_14%,transparent)] text-[var(--studio-ok)]'
                  : 'border border-[color-mix(in_srgb,var(--studio-warn)_45%,transparent)] bg-[color-mix(in_srgb,var(--studio-warn)_14%,transparent)] text-[var(--studio-warn)]'
              }`}
              data-print-manifold-status={isWatertight ? 'watertight' : 'warning'}
            >
              {isWatertight
                ? t('mfg.print.slicing.manifoldPass')
                : t('mfg.print.slicing.manifoldWarn', { count: warnings.length })}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{t('mfg.print.slicing.infillLabel')}</span>
            <div className="flex items-center gap-1" role="radiogroup" aria-label={t('mfg.print.slicing.infillLabel')}>
              {([15, 20, 30, 40, 100] as const).map(pct => (
                <Button
                  key={pct}
                  type="button"
                  role="radio"
                  aria-checked={infillPct === pct}
                  size="xs"
                  variant="outline"
                  data-print-infill={pct}
                  className={
                    infillPct === pct
                      ? 'h-6 border-primary bg-primary/15 px-2 font-mono text-[11px] font-semibold text-foreground'
                      : 'h-6 px-2 font-mono text-[11px] text-muted-foreground'
                  }
                  onClick={() => setInfillPct(pct)}
                >
                  {pct}%
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border/40 pt-1.5">
            <div className="min-w-0">
              <div className="text-[11px] text-muted-foreground">{t('mfg.print.slicing.estTimeLabel')}</div>
              <div className="font-mono text-[12px] font-semibold text-foreground" data-print-est-time="true">{metrics.estimatedTimeLabel}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-muted-foreground">{t('mfg.print.slicing.filamentMassLabel')}</div>
              <div className="font-mono text-[12px] font-semibold text-foreground" data-print-filament-mass="true">{metrics.filamentMassG.toFixed(1)} g</div>
            </div>
          </div>
        </div>
      );
    })()}
    {d && <div className="mt-1.5 text-[11.5px] leading-[1.45]">{t('mfg.print.topHeight', { mm: d.top.toFixed(3) })} · <span className="whitespace-nowrap">{t('mfg.print.supportColumnsCount', { count: d.summary.supportColumns.length })}</span> · <span className="whitespace-nowrap">{d.summary.supportVolume.toFixed(3)} mm³</span>
      <details style={{ marginTop: 4 }}><summary>{t('mfg.print.modelToBedMatrix')}</summary><code>{[0, 1, 2, 3].map(row => [0, 1, 2, 3].map(col => d.summary.modelToBed[col * 4 + row].toFixed(3)).join(' ')).join('\n')}</code></details>
    </div>}
    {/* (G12c / #63: state the layer position, auto height, and production limit once; keep non-redundant caveats in Details.) */}
    {d && <div className="legend-chips" style={{ marginTop: 6 }}><span className="legend-chip"><i style={{ background: '#38bdf8' }} />{t('mfg.print.legend.contours')}</span><span className="legend-chip"><i style={{ background: '#f59e0b' }} />{t('mfg.print.legend.overhang')}</span><span className="legend-chip"><i style={{ background: '#34d399' }} />{t('mfg.print.legend.support')}</span></div>}
    <div role="note" style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}><span className="nfp-chip">{t('cam.notForProduction')}</span> <span className="muted">{t('mfg.print.displayMeshEstimate')}</span></div>
    <details className="panel-details"><summary>{t('mfg.print.detailsSummary')}</summary>{t('mfg.print.detailsBody')}</details>
  </div>;
}
