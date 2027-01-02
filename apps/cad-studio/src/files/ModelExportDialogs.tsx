import './stl-export-dialog.css';
import { Icon } from '../ui/atoms';
import { AuditDisclosure } from '../ui/AuditDisclosure';
import { InfoTip } from '../ui/InfoTip';
import { cadContractAttrs } from '../ui/cadContract';
import { STL_EXPORT_UNITS } from './stlApproximation';
import { validateExportFileStem } from './exportFilename';
import { formatByteSize } from './exportToastFormat';
import type { ModelExportController } from './useModelExports';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { StudioMessageKey } from '../i18n/studioI18n';
/** Export options presented by the model export controller. */
export function ModelExportDialogs({ controller }: { controller: ModelExportController }) {
  const t = useStudioT();
  const activeKeymap = useActiveKeymap();
  const printFaceShortcut = getShortcutLabel('model.printFace', activeKeymap) ?? '⌘B';
  const {
    exportFileStem = '',
    changeExportFileStem,
    stlAsk,
    stlQuality,
    stlFormat = 'binary',
    stlOrientToBed = false,
    stlHasBedOrientation = false,
    stlIncludeSourceSidecar = false,
    changeStlIncludeSourceSidecar,
    stlTarget = 'all',
    stlTargetOptions,
    stlUnit = 'mm',
    stlBusy,
    stlLossHint,
    stlApproximation,
    stlTargets,
    stlCancelButton,
    changeStlQuality,
    changeStlFormat,
    changeStlOrientToBed,
    changeStlTarget,
    changeStlUnit,
    cancelStlExport,
    exportStl,
    exportPrintPackage,
    printPackageBusy = false,
    dxfAsk = false,
    dxfPlane = 'XY',
    dxfEstimate = null,
    cancelDxfExport,
    changeDxfPlane,
    exportDxf,
  } = controller;
  const hiddenCount = stlTargets.filter(body => body.hidden).length;
  const hasOpen = stlTargets.some(body => body.open);
  const compatIds = [
    ...(hiddenCount > 0 ? ['includes-hidden-roots'] : []),
    ...(hasOpen ? ['open-surface'] : []),
    ...(stlUnit !== 'mm' ? [`unit-${stlUnit}`] : []),
    ...(stlFormat === 'ascii-named-faces' ? ['ascii-named-faces'] : []),
    ...(stlOrientToBed ? ['print-bed-oriented'] : []),
  ];
  const targetOptions = stlTargetOptions ?? [
    { value: 'all', label: t('stlExport.targetAll', { count: stlTargets.length }) },
    { value: 'visible', label: t('stlExport.targetVisible', { count: stlTargets.length - hiddenCount }) },
  ];
  const fileStemValidation = typeof changeExportFileStem === 'function' ? validateExportFileStem(exportFileStem) : ({ ok: true as const, stem: '' });
  const fileStemInvalid = !fileStemValidation.ok;
  const fileStemErrorMessage = !fileStemValidation.ok
    ? t(fileStemValidation.reason === 'empty' ? 'export.fileNameErrorEmpty' : 'export.fileNameErrorReserved')
    : null;
  return <>
      {stlAsk && <div className="toast card recovery stl-export-dialog" role="dialog" aria-modal="true" aria-label={t('stlExport.title')} data-stl-export-dialog="true" {...cadContractAttrs({ status: stlBusy ? 'busy' : 'ready', scope: stlTarget, compatIds })} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); cancelStlExport(); } }}>
        <Icon name="download" className="text-primary" />
        <div><div className="toast-title cad-scope-row justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span>{t('stlExport.title')}</span>
            <InfoTip
              title={t('stlExport.qualityTipTitle')}
              desc={t('stlExport.qualityTipDesc')}
              auditId="stl-quality-help"
            />
          </span>
          <Button type="button" variant="ghost" size="xs" className="h-6 w-6 shrink-0 p-0" aria-label={t('stepExport.close')} title={t('stepExport.close')} onClick={cancelStlExport}>×</Button>
        </div>
          {changeExportFileStem && (
            <div className="flex flex-col gap-1">
              <label className="kv">
                <span>{t('export.fileNameLabel')}</span>
                <Input
                  type="text"
                  aria-label={t('export.fileNameAria')}
                  aria-invalid={fileStemInvalid || undefined}
                  data-export-filename-input="stl"
                  className={`h-7 min-w-0 flex-1 px-2 text-[12px] ${
                    fileStemInvalid ? 'border-destructive focus-visible:border-destructive' : ''
                  }`}
                  value={exportFileStem}
                  disabled={stlBusy}
                  onChange={e => changeExportFileStem(e.target.value)}
                />
              </label>
              {fileStemErrorMessage && (
                <p
                  role="alert"
                  data-export-filename-error={!fileStemValidation.ok ? fileStemValidation.reason : undefined}
                  className="text-[11px] leading-snug text-destructive"
                >
                  {fileStemErrorMessage}
                </p>
              )}
            </div>
          )}
          <label className="kv"><span>{t('stlExport.target')}</span>
            <Select value={stlTarget} disabled={stlBusy} onValueChange={v => changeStlTarget?.(v)}>
              <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('stlExport.target')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targetOptions.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <label className="kv"><span>{t('stlExport.format')}</span>
            <Select value={stlFormat} disabled={stlBusy} onValueChange={v => changeStlFormat?.(v)}>
              <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('stlExport.format')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="binary">{t('stlExport.formatBinary')}</SelectItem>
                <SelectItem value="ascii-named-faces">{t('stlExport.formatAsciiNamed')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="kv"><span>{t('stlExport.units')}</span>
            <Select value={stlUnit} disabled={stlBusy} onValueChange={v => changeStlUnit?.(v)}>
              <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('stlExport.units')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STL_EXPORT_UNITS.map(unit => (
                  <SelectItem key={unit.value} value={unit.value}>
                    {t(`stlExport.unit.${unit.value}` as StudioMessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="kv"><span>{t('stlExport.quality')}</span>
            <Select value={stlQuality} disabled={stlBusy} onValueChange={v => changeStlQuality(v)}>
              <SelectTrigger autoFocus size="sm" className="min-w-0 flex-1" aria-label={t('stlExport.quality')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="automatic">{t('stlExport.qualityAuto')}</SelectItem>
                <SelectItem value="8">{t('stlExport.qualityDraft')}</SelectItem>
                <SelectItem value="16">{t('stlExport.qualityStandard')}</SelectItem>
                <SelectItem value="32">{t('stlExport.qualityFine')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          {changeStlOrientToBed && (
            <label className="kv" title={stlHasBedOrientation ? t('stlExport.orientBedTitleReady') : t('stlExport.orientBedTitleDisabledShortcut', { shortcut: printFaceShortcut })}>
              <span>{t('stlExport.printBed')}</span>
              <Checkbox aria-label={t('stlExport.orientBedAria')} checked={stlOrientToBed} disabled={stlBusy || !stlHasBedOrientation} onCheckedChange={checked => changeStlOrientToBed(checked)} />
            </label>
          )}
          {changeStlIncludeSourceSidecar && (
            <label className="kv">
              <span>{t('stlExport.includeSourceSidecar')}</span>
              <Checkbox
                aria-label={t('stlExport.includeSourceSidecar')}
                data-stl-include-sidecar="true"
                checked={stlIncludeSourceSidecar}
                disabled={stlBusy}
                onCheckedChange={checked => changeStlIncludeSourceSidecar(checked)}
              />
            </label>
          )}
          <div className="toast-hint">
            {stlTargets.length === 1 ? t('stlExport.bodyCountOne') : t('stlExport.bodyCountMany', { count: stlTargets.length })}
            {hiddenCount > 0 ? t('stlExport.hiddenSuffix', { count: hiddenCount }) : ''}
            {hasOpen ? t('stlExport.openSurfaceSuffix') : ''}
            {stlFormat === 'ascii-named-faces' ? t('stlExport.namedPatchesSuffix') : ''}
            {stlOrientToBed ? t('stlExport.bedOrientedSuffix') : ''}
            {(() => {
              const estTriangles = stlTargets.reduce((sum, body) => {
                const count = (body as { triangleCount?: number }).triangleCount;
                return sum + (typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0);
              }, 0);
              if (estTriangles <= 0) return null;
              const estBytes = stlFormat === 'ascii-named-faces' ? estTriangles * 260 : 84 + estTriangles * 50;
              const estSize = estBytes >= 1024 * 1024
                ? `${(estBytes / (1024 * 1024)).toFixed(2)} MB`
                : estBytes >= 1024
                  ? `${(estBytes / 1024).toFixed(1)} KB`
                  : `${estBytes} B`;
              return (
                <span className="font-mono" data-stl-export-estimate="true">
                  {' · '}{t('stlExport.estMeshSize', { triangles: estTriangles.toLocaleString(), size: estSize })}
                </span>
              );
            })()}
            {stlApproximation ? ` · ${[
              `${t(stlApproximation.format === 'ascii-stl' ? 'stlExport.compact.formatAscii' : 'stlExport.compact.formatBinary')} ${t('stlExport.compact.unitless', { unit: stlApproximation.unit })}`,
              t('stlExport.compact.sampling', { seg: stlApproximation.segmentsPerQuarter, step: stlApproximation.angularStepDeg }),
              stlApproximation.maxCircularSagittaInUnit !== null && stlApproximation.maxRadiusMM !== null
                ? t('stlExport.compact.chordAnalytic', {
                    sag: stlApproximation.maxCircularSagittaInUnit.toFixed(5).replace(/\.?0+$/, ''),
                    r: String(Math.round(stlApproximation.maxRadiusMM * stlApproximation.unitScaleFactor * 1000) / 1000),
                    unit: stlApproximation.unit,
                  })
                : stlApproximation.maxCircularSagittaInUnit === 0
                  ? t('stlExport.compact.chordPlanar', { unit: stlApproximation.unit })
                  : stlApproximation.hasFreeformCurved
                    ? t('stlExport.compact.chordFreeform')
                    : stlApproximation.hasFacetedBody
                      ? t('stlExport.compact.chordFaceted')
                      : null,
              stlApproximation.boundsInUnit
                ? `${stlApproximation.boundsInUnit.size.map(v => String(Math.round(v * 1000) / 1000)).join(' × ')} ${stlApproximation.unit}`
                : null,
            ].filter(Boolean).join(' · ')}` : ''}
          </div>
          <AuditDisclosure
            auditId="stl-export-targets"
            kind="scope"
            summary={t('stlExport.includedNotes', { count: stlTargets.length })}
            count={hasOpen ? 1 : undefined}
            compatIds={compatIds}
          >
            {stlLossHint && <div className="cad-audit-item">{stlLossHint}</div>}
            {stlApproximation && <div className="cad-audit-item" aria-label={t('stlExport.approxReportAria')}>
              <div>{t(stlApproximation.format === 'ascii-stl' ? 'stlExport.approx.formatAscii' : 'stlExport.approx.formatBinary', { unit: stlApproximation.unit })}</div>
              <div>{t(stlApproximation.mayFallbackToDisplayMesh ? 'stlExport.approx.samplingAuto' : 'stlExport.approx.samplingFixed', {
                seg: stlApproximation.segmentsPerQuarter,
                circle: 4 * stlApproximation.segmentsPerQuarter,
                step: stlApproximation.angularStepDeg,
              })}</div>
              <div>{stlApproximation.maxCircularSagittaInUnit !== null && stlApproximation.maxRadiusMM !== null
                ? t('stlExport.approx.chordAnalytic', {
                    sag: stlApproximation.maxCircularSagittaInUnit.toFixed(5).replace(/\.?0+$/, ''),
                    r: String(Math.round(stlApproximation.maxRadiusMM * stlApproximation.unitScaleFactor * 1000) / 1000),
                    unit: stlApproximation.unit,
                    faces: stlApproximation.analyticRadiusCount,
                  })
                : stlApproximation.maxCircularSagittaInUnit === 0
                  ? t('stlExport.approx.chordPlanar', { unit: stlApproximation.unit })
                  : stlApproximation.hasFreeformCurved
                    ? t('stlExport.approx.chordFreeform')
                    : t('stlExport.approx.chordFaceted')}</div>
              {stlApproximation.boundsInUnit && <div>{t('stlExport.approx.bounds', {
                size: stlApproximation.boundsInUnit.size.map(v => String(Math.round(v * 1000) / 1000)).join(' × '),
                unit: stlApproximation.unit,
                ulp: stlApproximation.float32HalfUlpInUnit >= 1e-4 ? stlApproximation.float32HalfUlpInUnit.toFixed(5).replace(/\.?0+$/, '') : stlApproximation.float32HalfUlpInUnit.toExponential(2),
              })}</div>}
              <div>{t('stlExport.approx.disclaimer')}</div>
            </div>}
            <div className="cad-audit-item" aria-label={t('stlExport.audit.targetBoundariesAria')}>
              {t('stlExport.audit.selectedTargets', { count: stlTargets.length, hidden: hiddenCount })}
              <ul className="max-h-32 overflow-y-auto">{stlTargets.map(body => <li key={body.key}>{body.name}{body.hidden ? ` [${t('stlExport.audit.hiddenTag')}]` : ''}: {body.type} · {body.boundaries}</li>)}</ul>
              {t('stlExport.audit.nativeBoundaryNote')}{hasOpen ? ` ${t('stlExport.audit.openSurfaceWarn')}` : ''}
            </div>
          </AuditDisclosure>
          <div className="row-actions">
            <Button variant="default" size="sm" className="primary" disabled={stlBusy || stlTargets.length === 0 || fileStemInvalid} onClick={() => void exportStl()}>{stlBusy ? t('stlExport.preparing') : t('stlExport.exportBtn')}</Button>
            {exportPrintPackage && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-primary/50 text-[12px] text-foreground hover:border-primary hover:bg-primary/10"
                data-stl-export-print-package="true"
                disabled={stlBusy || printPackageBusy || stlTargets.length === 0 || fileStemInvalid}
                onClick={() => void exportPrintPackage()}
              >
                {printPackageBusy ? t('mfg.print.package.exportingBtn') : t('mfg.print.package.stlDialogBtn')}
              </Button>
            )}
            <Button ref={stlCancelButton} variant="outline" size="sm" onClick={cancelStlExport}>{t('stlExport.cancelBtn')}</Button>
          </div>
        </div>
      </div>}
      {dxfAsk && <div className="toast card recovery stl-export-dialog" role="dialog" aria-modal="true" aria-label={t('dxfExport.title')} data-dxf-export-dialog="true" onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); cancelDxfExport?.(); } }}>
        <Icon name="polyline" className="text-primary" />
        <div>
          <div className="toast-title cad-scope-row justify-between gap-2">
            <span>{t('dxfExport.title')}</span>
            <Button type="button" variant="ghost" size="xs" className="h-6 w-6 shrink-0 p-0" aria-label={t('stepExport.close')} title={t('stepExport.close')} onClick={cancelDxfExport}>×</Button>
          </div>
          {changeExportFileStem && (
            <div className="flex flex-col gap-1">
              <label className="kv">
                <span>{t('export.fileNameLabel')}</span>
                <Input
                  type="text"
                  aria-label={t('export.fileNameAria')}
                  aria-invalid={fileStemInvalid || undefined}
                  data-export-filename-input="dxf"
                  className={`h-7 min-w-0 flex-1 px-2 text-[12px] ${
                    fileStemInvalid ? 'border-destructive focus-visible:border-destructive' : ''
                  }`}
                  value={exportFileStem}
                  onChange={e => changeExportFileStem(e.target.value)}
                />
              </label>
              {fileStemErrorMessage && (
                <p
                  role="alert"
                  data-export-filename-error={!fileStemValidation.ok ? fileStemValidation.reason : undefined}
                  className="text-[11px] leading-snug text-destructive"
                >
                  {fileStemErrorMessage}
                </p>
              )}
            </div>
          )}
          <label className="kv">
            <span>{t('dxfExport.projectionPlane')}</span>
            <Select value={dxfPlane} onValueChange={v => changeDxfPlane?.(v)}>
              <SelectTrigger autoFocus size="sm" className="min-w-0 flex-1" aria-label={t('dxfExport.projectionPlaneAria')} data-dxf-projection-plane="true">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="XY">{t('dxfExport.planeXY')}</SelectItem>
                <SelectItem value="XZ">{t('dxfExport.planeXZ')}</SelectItem>
                <SelectItem value="YZ">{t('dxfExport.planeYZ')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          {dxfEstimate && (
            <div className="kv min-w-0 gap-2" data-dxf-export-estimate="true">
              <span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('dxfExport.estimatedSize')}</span>
              <b className="min-w-0 font-mono text-right text-[12px]">
                {dxfEstimate.entityCount > 0 && dxfEstimate.estimatedBytes > 0
                  ? t('dxfExport.estimateValue', { entities: dxfEstimate.entityCount.toLocaleString(), size: formatByteSize(dxfEstimate.estimatedBytes) })
                  : t('dxfExport.estimateEmpty')}
              </b>
            </div>
          )}
          <div className="toast-hint">{t('dxfExport.planeHint')}</div>
          <div className="row-actions">
            <Button variant="default" size="sm" className="primary" disabled={fileStemInvalid} onClick={() => void exportDxf()}>{t('stlExport.exportBtn')}</Button>
            <Button variant="outline" size="sm" onClick={cancelDxfExport}>{t('stlExport.cancelBtn')}</Button>
          </div>
        </div>
      </div>}
  </>;
}
