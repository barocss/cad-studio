import { AuditDisclosure } from '../ui/AuditDisclosure';
import { InfoTip } from '../ui/InfoTip';
import { cadContractAttrs } from '../ui/cadContract';
import type { StepFaceAssociation } from '@barocss/cad-model/engine/editableStepEvidence';
import type { ModelExportController } from './useModelExports';
import { validateExportFileStem } from './exportFilename';
import { formatByteSize } from './exportToastFormat';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
const roleLabelKeys: Record<StepFaceAssociation['role'], StudioMessageKey> = {
  'x-min': 'editableStep.role.xMin', 'x-max': 'editableStep.role.xMax',
  'y-min': 'editableStep.role.yMin', 'y-max': 'editableStep.role.yMax',
  bottom: 'editableStep.role.bottom', top: 'editableStep.role.top', bore: 'editableStep.role.bore',
  'first-end': 'editableStep.role.firstEnd', 'first-seat': 'editableStep.role.firstSeat', shoulder: 'editableStep.role.shoulder',
  'second-seat': 'editableStep.role.secondSeat', 'second-end': 'editableStep.role.secondEnd',
};
const featureLabelKeys: Record<StepFaceAssociation['feature']['kind'], StudioMessageKey> = {
  extrude: 'editableStep.feature.extrude',
  hole: 'editableStep.feature.hole',
  shaft: 'editableStep.feature.shaft',
};

function EditableStepCopyPanel({ controller, preview }: { controller: ModelExportController; preview: NonNullable<ModelExportController['editablePreview']> }) {
  const t = useStudioT();
  const { clearStepAsk, saveEditableCopy } = controller;
  const sourceFaceCount = preview.stage === 'ready'
    ? preview.evidence.regions.reduce((count, region) => count + region.sourceFaces.length, 0)
    : 0;
  return <section className="card box-border flex min-w-0 max-w-full flex-col overflow-x-hidden !gap-2.5 !p-3" aria-label={t('stepExp.editableCopyAria')} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearStepAsk(); } }}>
    <div className="card-title min-w-0">{t('editableStep.title')}</div>
    <div className="kv min-w-0 gap-2"><span className="shrink-0">{t('editableStep.file')}</span><b className="min-w-0 break-all text-right">{preview.name}</b></div>
    {preview.stage === 'checking' && <p role="status" {...cadContractAttrs({ status: 'busy' })}>{t('editableStep.checking')}</p>}
    {preview.stage === 'error' && <p role="alert" {...cadContractAttrs({ status: 'invalid' })}>{preview.error}</p>}
    <form onSubmit={event => {
      event.preventDefault();
      saveEditableCopy(new FormData(event.currentTarget).has('named'));
    }}>
      {preview.stage === 'ready' && <>
        <div className="kv min-w-0 gap-2"><span>{t('editableStep.newFeatures')}</span><b className="cad-scope-row">{preview.features}<InfoTip title={t('editableStep.geometryOnlyTitle')} desc={t('editableStep.geometryOnlyDesc')} auditId="editable-step-scope" /></b></div>
        <AuditDisclosure auditId="editable-step-faces" kind="evidence" summary={t('editableStep.mappedFacesSummary', { count: sourceFaceCount })} count={sourceFaceCount || undefined}>
          {preview.evidence.regions.map(region => <div className="kv min-w-0 gap-2" key={region.role}>
            <span>{t(roleLabelKeys[region.role])}</span>
            <b>{t(featureLabelKeys[region.feature.kind])}{region.trimmedBy ? ` · ${t('editableStep.holeTrim')}` : ''}</b>
          </div>)}
        </AuditDisclosure>
        {preview.parameterNames.length > 0 && <label className="kv min-w-0 gap-2">
          <span>{t('editableStep.namedThicknessHole')}</span> <Checkbox name="named" />
        </label>}
      </>}
      <div className="row-actions min-w-0 flex-wrap">
        <Button type="submit" variant="default" size="sm" className="primary" disabled={preview.stage !== 'ready'}>{t('editableStep.saveCopy')}</Button>
        <Button type="button" variant="outline" size="sm" onClick={clearStepAsk}>{t('stepExport.cancelBtn')}</Button>
      </div>
    </form>
  </section>;
}

/** Localizes known kernel STEP loss messages while keeping unknown messages intact (#1417). */
export function localizeStepLoss(loss: string, t: StudioTranslateFn): string {
  const trimmed = loss.trim();
  if (/^Native feature history is not included;\s*STEP contains the resulting geometry\.?$/i.test(trimmed)) {
    return t('stepExport.loss.noNativeHistory');
  }
  if (/^Native parameters and expressions are not included\.?$/i.test(trimmed)) {
    return t('stepExport.loss.noNativeParameters');
  }
  if (/^Bounding-box validation is not included in this STEP file\.?$/i.test(trimmed)) {
    return t('stepExport.loss.noBboxValidation');
  }
  return loss;
}

/** One preparation panel in the existing right dock; only Export downloads. */
export function StepExportPanel({ controller, explodePct = 0 }: { controller: ModelExportController; explodePct?: number }) {
  const t = useStudioT();
  const { editablePreview, stepPreview: step, exportFileStem, changeExportFileStem, clearStepAsk, exportStepFile, downloadStep } = controller;
  if (editablePreview) return <EditableStepCopyPanel controller={controller} preview={editablePreview} />;
  if (!step) return null;
  const scope = step.scope;
  const excluded = scope?.excludedHiddenRootBodies ?? 0;
  const hasOccurrences = (scope?.occurrences ?? 0) > 0 || (scope?.placedBodies ?? 0) > 0;
  const summary = scope && (step.rootScope === 'visible'
    ? (hasOccurrences
      ? t('stepExport.summaryVisible', {
          total: scope.rootBodies + scope.placedBodies,
          roots: scope.rootBodies,
          excluded,
          placed: scope.placedBodies,
        })
      : t('stepExport.summaryVisibleNoInstances', {
          total: scope.rootBodies + scope.placedBodies,
          roots: scope.rootBodies,
          excluded,
        }))
    : (hasOccurrences
      ? t('stepExport.summaryAll', {
          total: scope.rootBodies + scope.placedBodies,
          roots: scope.rootBodies,
          hidden: scope.hiddenRootBodies,
          placed: scope.placedBodies,
          occurrences: scope.occurrences,
        })
      : t('stepExport.summaryAllNoInstances', {
          total: scope.rootBodies + scope.placedBodies,
          roots: scope.rootBodies,
          hidden: scope.hiddenRootBodies,
        })));
  const omittedCount = step.omittedRootDatums?.length ?? 0;
  const compatIds = [
    ...(step.losses.length ? ['has-losses'] : []),
    ...(omittedCount ? ['omitted-root-datums'] : []),
    ...(step.hasMeshes ? ['mesh-bodies'] : []),
  ];
  const fileStemValidation = typeof changeExportFileStem === 'function' ? validateExportFileStem(exportFileStem) : ({ ok: true as const, stem: '' });
  const fileStemInvalid = !fileStemValidation.ok;
  const fileStemErrorMessage = !fileStemValidation.ok
    ? t(fileStemValidation.reason === 'empty' ? 'export.fileNameErrorEmpty' : 'export.fileNameErrorReserved')
    : null;
  return <section className="card box-border flex min-w-0 max-w-full flex-col overflow-x-hidden break-keep !gap-2.5 !p-3" data-step-export-panel="true" aria-label={t('stepExp.exportAria')} {...cadContractAttrs({ status: step.stage === 'ready' ? 'ready' : step.stage === 'error' ? 'invalid' : 'busy', scope: step.rootScope, compatIds })} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearStepAsk(); } }}>
    <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-0.5 flex min-w-0 flex-col gap-0.5 border-b border-border/60 bg-[var(--panel-solid,var(--card))] px-3 py-2" data-step-export-header="true">
      <div className="card-title flex min-w-0 items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.panelTitle')}</span>
        <Button variant="ghost" size="xs" className="h-6 w-6 shrink-0 p-0" aria-label={t('stepExport.close')} title={t('stepExport.close')} onClick={clearStepAsk}>×</Button>
      </div>
      {step.stage === 'ready' && (
        <div
          className="muted min-w-0 text-[11.5px] leading-snug font-normal break-words [word-break:keep-all]"
          data-step-profile-subtitle="true"
          title={step.profile}
        >
          {step.profile}
        </div>
      )}
    </div>
    <div className="flex min-w-0 flex-col gap-1">
      <div className="kv min-w-0 gap-2">
        <span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.file')}</span>
        {changeExportFileStem ? (
          <span className="flex min-w-0 flex-1 items-center gap-1">
            <Input
              type="text"
              aria-label={t('export.fileNameAria')}
              aria-invalid={fileStemInvalid || undefined}
              data-export-filename-input="step"
              className={`h-7 min-w-0 flex-1 px-2 text-left text-[12px] ${
                fileStemInvalid ? 'border-destructive focus-visible:border-destructive' : ''
              }`}
              value={exportFileStem}
              onChange={e => changeExportFileStem(e.target.value)}
              onKeyDown={e => e.stopPropagation()}
            />
            <span className="shrink-0 whitespace-nowrap text-[12px] text-muted-foreground">.step</span>
          </span>
        ) : (
          <b className="min-w-0 break-all text-right" title={`${step.name}.step`}>{step.name}.step</b>
        )}
      </div>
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
    <div className="kv min-w-0 gap-2"><span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.units')}</span><b className="min-w-0 break-words text-right">{t('stepExport.unitsValue')}</b></div>
    {explodePct > 0 && (
      <div
        role="note"
        data-step-explode-coord-notice="true"
        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11.5px] leading-snug text-foreground"
      >
        {t('stepExport.explodeAssembledNote', { pct: Math.round(explodePct) })}
      </div>
    )}
    <div className="kv min-w-0 gap-2"><span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.rootBodies')}</span>
      <Select value={step.rootScope} onValueChange={val => void exportStepFile(step.meshes, val as typeof step.rootScope)}>
        <SelectTrigger size="sm" className="h-7 min-w-0 max-w-[160px] flex-1 text-[12px]" aria-label={t('stepExport.rootBodies')}>
          <SelectValue>{step.rootScope === 'visible' ? t('stepExport.rootVisible') : t('stepExport.rootAll')}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t('stepExport.rootAll')}</SelectItem>
          <SelectItem value="visible">{t('stepExport.rootVisible')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
    {step.hasMeshes && <div className="kv min-w-0 gap-2"><span className="cad-scope-row shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.meshBodies')} <InfoTip title={t('stepExport.meshTipTitle')} desc={t('stepExport.meshTipDesc')} auditId="step-mesh-auto-help" /></span>
      <Select value={step.meshes} onValueChange={val => void exportStepFile(val as typeof step.meshes, step.rootScope)}>
        <SelectTrigger size="sm" className="h-7 min-w-0 max-w-[160px] flex-1 text-[12px]" aria-label={t('stepExport.meshBodies')}>
          <SelectValue>
            {step.meshes === 'tessellated' ? t('stepExport.meshTessellated') : step.meshes === 'planar' ? t('stepExport.meshPlanar') : t('stepExport.meshAuto')}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">{t('stepExport.meshAuto')}</SelectItem>
          <SelectItem value="tessellated">{t('stepExport.meshTessellated')}</SelectItem>
          <SelectItem value="planar">{t('stepExport.meshPlanar')}</SelectItem>
        </SelectContent>
      </Select>
    </div>}
    {step.stage === 'preparing' && <p role="status">{t('stepExport.preparing')}</p>}
    {step.stage === 'error' && <p role="alert">{step.error}</p>}
    {step.stage === 'ready' && <>
      {step.verification && (
        <div
          role="status"
          data-step-verified-roundtrip={step.verification.status}
          className={
            step.verification.ok
              ? 'inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-primary/50 bg-primary/15 px-2 py-1 text-[12px] font-semibold text-[var(--studio-accent-text)]'
              : 'inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-destructive/50 bg-destructive/10 px-2 py-1 text-[12px] font-medium text-foreground'
          }
        >
          <span>
            {step.verification.ok
              ? t('stepExport.verifiedRoundTrip')
              : step.verification.status === 'warning'
                ? t('stepExport.verifiedWarning', { count: step.verification.issues.length })
                : t('stepExport.verifiedFailed', { count: step.verification.issues.length })}
          </span>
        </div>
      )}
      {typeof step.size === 'number' && Number.isFinite(step.size) && step.size > 0 && (
        <div className="kv min-w-0 gap-2" data-step-export-estimate="true">
          <span className="shrink-0 whitespace-nowrap [word-break:keep-all]">{t('stepExport.estimatedSize')}</span>
          <b className="min-w-0 font-mono text-right">{formatByteSize(step.size)}</b>
        </div>
      )}
      {summary && <div className="muted small break-words" aria-label={t('stepExp.includedBodiesAria')}>{summary}</div>}
      {step.losses.length > 0 && <>
        <div className="ol-head">{t('stepExport.caveats', { count: step.losses.length })}</div>
        <ul aria-label={t('stepExp.lossReportAria')}>{step.losses.map(loss => <li key={loss}>{localizeStepLoss(loss, t)}</li>)}</ul>
      </>}
      <AuditDisclosure
        auditId="step-export-notes"
        kind="compat"
        summary={t('stepExport.notesSummary')}
        count={omittedCount || undefined}
        compatIds={compatIds}
      >
        {omittedCount > 0 && <div className="cad-audit-item">
          <strong>{t('stepExport.omittedDatums', { count: omittedCount })}</strong>
          <ul aria-label={t('stepExp.omittedDatumsAria')}>
            {step.omittedRootDatums!.map(datum => <li key={datum.id}>{datum.name || datum.id} · {datum.kind}</li>)}
          </ul>
        </div>}
        {step.source && <p className="cad-audit-item" aria-label={t('stepExp.sourceRevAria')}>{t('stepExport.sourceRevisionNote', { source: step.source })}</p>}
        <p className="cad-audit-item">{t('stepExport.schemaAutoNote')}</p>
        <p className="cad-audit-item">{t('stepExport.geometryProfileNote')}</p>
        <p className="cad-audit-item" aria-label={t('stepExp.continuityAria')}>{t('stepExport.continuityNotice')}</p>
      </AuditDisclosure>
    </>}
    <div className="row-actions min-w-0 flex-wrap pt-1"><Button variant="default" size="sm" className="primary whitespace-nowrap [word-break:keep-all]" disabled={step.stage !== 'ready' || fileStemInvalid} onClick={downloadStep}>{t('stepExport.exportBtn')}</Button><Button variant="outline" size="sm" className="whitespace-nowrap [word-break:keep-all]" onClick={clearStepAsk}>{t('stepExport.cancelBtn')}</Button></div>
  </section>;
}
