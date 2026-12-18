import './stl-export-dialog.css';
import { Icon } from '../ui/atoms';
import { AuditDisclosure } from '../ui/AuditDisclosure';
import { InfoTip } from '../ui/InfoTip';
import { cadContractAttrs } from '../ui/cadContract';
import { STL_EXPORT_UNITS } from './stlApproximation';
import type { ModelExportController } from './useModelExports';
import { useStudioT } from '../i18n/StudioLocaleContext';

import { NativeSelect } from '@/components/ui/native-select';

import { Button } from '@/components/ui/button';
/** Export options presented by the model export controller. */
export function ModelExportDialogs({ controller }: { controller: ModelExportController }) {
  const t = useStudioT();
  const {
    stlAsk,
    stlQuality,
    stlFormat = 'binary',
    stlOrientToBed = false,
    stlHasBedOrientation = false,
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
  return <>
      {stlAsk && <div className="toast card recovery stl-export-dialog" role="dialog" aria-modal="true" aria-label="STL export" data-stl-export-dialog="true" {...cadContractAttrs({ status: stlBusy ? 'busy' : 'ready', scope: stlTarget, compatIds })} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); cancelStlExport(); } }}>
        <Icon name="download" className="accent" />
        <div><div className="toast-title cad-scope-row">
          <span>{t('stlExport.title')}</span>
          <InfoTip
            title={t('stlExport.qualityTipTitle')}
            desc={t('stlExport.qualityTipDesc')}
            auditId="stl-quality-help"
          />
        </div>
          <label className="kv"><span>{t('stlExport.target')}</span><NativeSelect aria-label="STL export target" value={stlTarget} disabled={stlBusy} onChange={e => changeStlTarget?.(e.target.value)}>
            {targetOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </NativeSelect></label>
          <label className="kv"><span>{t('stlExport.format')}</span><NativeSelect aria-label="STL export format" value={stlFormat} disabled={stlBusy} onChange={e => changeStlFormat?.(e.target.value)}>
            <option value="binary">{t('stlExport.formatBinary')}</option>
            <option value="ascii-named-faces">{t('stlExport.formatAsciiNamed')}</option>
          </NativeSelect></label>
          <label className="kv"><span>{t('stlExport.units')}</span><NativeSelect aria-label="STL export unit" value={stlUnit} disabled={stlBusy} onChange={e => changeStlUnit?.(e.target.value)}>
            {STL_EXPORT_UNITS.map(unit => <option key={unit.value} value={unit.value}>{unit.label}</option>)}
          </NativeSelect></label>
          <label className="kv"><span>{t('stlExport.quality')}</span><NativeSelect autoFocus aria-label="STL export quality" value={stlQuality} disabled={stlBusy} onChange={e => changeStlQuality(e.target.value)}>
            <option value="automatic">{t('stlExport.qualityAuto')}</option><option value="8">{t('stlExport.qualityDraft')}</option><option value="16">{t('stlExport.qualityStandard')}</option><option value="32">{t('stlExport.qualityFine')}</option>
          </NativeSelect></label>
          {changeStlOrientToBed && (
            <label className="kv" title={stlHasBedOrientation ? 'Rotate each body using its Print Face or print direction onto the Z=0 build plate' : 'Set a Print Face (Ctrl+B) or print direction to orient onto Z=0'}>
              <span>{t('stlExport.printBed')}</span>
              <input type="checkbox" aria-label="Orient to Z=0 print bed" checked={stlOrientToBed} disabled={stlBusy || !stlHasBedOrientation} onChange={e => changeStlOrientToBed(e.target.checked)} />
            </label>
          )}
          <div className="toast-hint">
            {stlTargets.length === 1 ? t('stlExport.bodyCountOne') : t('stlExport.bodyCountMany', { count: stlTargets.length })}
            {hiddenCount > 0 ? t('stlExport.hiddenSuffix', { count: hiddenCount }) : ''}
            {hasOpen ? t('stlExport.openSurfaceSuffix') : ''}
            {stlFormat === 'ascii-named-faces' ? t('stlExport.namedPatchesSuffix') : ''}
            {stlOrientToBed ? t('stlExport.bedOrientedSuffix') : ''}
            {stlApproximation ? ` · ${stlApproximation.compactSummary}` : ''}
          </div>
          <AuditDisclosure
            auditId="stl-export-targets"
            kind="scope"
            summary={t('stlExport.includedNotes', { count: stlTargets.length })}
            count={hasOpen ? 1 : undefined}
            compatIds={compatIds}
          >
            {stlLossHint && <div className="cad-audit-item">{stlLossHint}</div>}
            {stlApproximation && <div className="cad-audit-item" aria-label="STL approximation report">
              {stlApproximation.approximationLines.map((line, i) => <div key={i}>{line}</div>)}
            </div>}
            <div className="cad-audit-item" aria-label="STL target boundaries">Selected target bodies: {stlTargets.length}, including {hiddenCount} hidden:
              <ul className="max-h-32 overflow-y-auto">{stlTargets.map(body => <li key={body.key}>{body.name} ({body.key}){body.hidden ? ' [hidden]' : ''}: {body.type} · {body.boundaries}</li>)}</ul>
              Native boundary counts are not STL mesh edge counts.{hasOpen && ' Open surfaces may produce open STL mesh boundaries. Check the downloaded mesh before use.'}
            </div>
          </AuditDisclosure>
          <div className="row-actions"><Button variant="default" size="sm" className="primary" disabled={stlBusy || stlTargets.length === 0} onClick={() => void exportStl()}>{stlBusy ? t('stlExport.preparing') : t('stlExport.exportBtn')}</Button><Button ref={stlCancelButton} variant="outline" size="sm" onClick={cancelStlExport}>{t('stlExport.cancelBtn')}</Button></div>
        </div>
      </div>}
  </>;
}
