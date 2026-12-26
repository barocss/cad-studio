import { useId, useState } from 'react';
import type { ClearancePair } from '@barocss/cad-model/team/clearanceMap';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  humanizeRawAssemblyEntityId,
  isRawInternalBodyId,
  isRawInternalInstanceId,
} from '../assembly/instanceDisplayLabels';
import { clearancePairState } from './clearanceAnalysis';
import type { ClearanceDisplay } from './clearanceDisplay';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { t as translateStudioKey } from '../i18n/studioI18n';
import { evaluateResultFreshnessUi, type FreshnessStampedResult } from '../app/resultFreshnessUi';

export function formatClearanceGap(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function formatClearanceVolume(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const maxFractionDigits = Math.abs(value) >= 10 ? 1 : 2;
  return value.toLocaleString(undefined, { maximumFractionDigits: maxFractionDigits });
}

export function formatClearancePairPartName(
  key: string,
  labels: ReadonlyMap<string, string>,
  fallbackPartWord = 'Part',
): string {
  if (labels.has(key)) return labels.get(key)!;
  const owner = [...labels.keys()].filter(id => id.endsWith('/') && key.startsWith(id)).sort((a, b) => b.length - a.length)[0];
  if (!owner) {
    return isRawInternalInstanceId(key) || isRawInternalBodyId(key)
      ? humanizeRawAssemblyEntityId(key, fallbackPartWord)
      : key;
  }
  const ownerLabel = labels.get(owner) ?? humanizeRawAssemblyEntityId(owner.slice(0, -1), fallbackPartWord);
  const suffix = key.slice(owner.length);
  // Hide raw default internal body IDs (`b0`, `b1`, `n1`, `body_1`) for single-body parts (#1414, #2061).
  if (!suffix || isRawInternalBodyId(suffix)) return ownerLabel;
  return `${ownerLabel} · ${suffix}`;
}

const defaultTranslate: StudioTranslateFn = (key, vars) => translateStudioKey('en', key, vars);

export function clearancePairLabel(pair: ClearancePair, t: StudioTranslateFn = defaultTranslate): string {
  const state = clearancePairState(pair);
  if (state === 'pending') {
    return pair.state === 'designed' ? t('clearance.state.pendingDesigned') : t('clearance.state.pendingContact');
  }
  if (state === 'refused') return t('clearance.state.refused');
  if (state === 'overlap') return t('clearance.state.overlap');
  if (state === 'touching') return t('clearance.state.touching');
  if (state === 'designed') return t('clearance.state.designed');
  return t('clearance.state.near');
}

export function ClearancePanel({ near, onNear, display, reason, labels, resetKey, onPromoteClearance, doc, stampedResult, poseOverride, selectedPairKey, onSelectPair }: {
  near: number; onNear(value: number): void;
  display: ClearanceDisplay | null; reason?: string; labels: ReadonlyMap<string, string>; resetKey?: unknown;
  onPromoteClearance?(pair: ClearancePair, name: string): { ok: true } | { error: string };
  doc?: StudioDoc;
  stampedResult?: FreshnessStampedResult | null;
  poseOverride?: unknown;
  selectedPairKey?: string | null;
  onSelectPair?(pairKey: string | null): void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const freshness = evaluateResultFreshnessUi(stampedResult, doc, 'freshness.clearanceStaleBanner', locale, poseOverride);
  const [promoteDraft, setPromoteDraft] = useState<Record<string, string>>({});
  const [promoteError, setPromoteError] = useState<Record<string, string>>({});
  // This analysis-only draft never enters the model or history. A new document
  // cancels it; leaving Clearance unmounts it while App retains the committed band.
  const statusId = useId();
  const [draft, setDraft] = useState({ owner: resetKey, near, text: String(near) });
  const owned = draft.owner === resetKey && draft.near === near;
  if (!owned) setDraft({ owner: resetKey, near, text: String(near) });
  const maxNearMm = 10000;
  const text = owned ? draft.text : String(near), number = Number(text);
  const invalid = !text.trim() || !Number.isFinite(number) || number <= 0 || number > maxNearMm;
  const message = invalid
    ? t('clearance.invalidRange', { max: maxNearMm, near })
    : number !== near
      ? t('clearance.notApplied', { near })
      : undefined;
  const cancel = () => setDraft({ owner: resetKey, near, text: String(near) });
  const apply = () => {
    if (invalid) return;
    if (number !== near) onNear(number);
    else cancel();
  };
  const statusText = reason ?? display?.error ?? (
    !display || display.stage === 'evaluating'
      ? t('clearance.pendingPose')
      : display.stage !== 'ready'
        ? t('clearance.updatingPose')
        : display.pairs.length === 1
          ? t('clearance.pairCountOne')
          : display.pairs.length > 1
            ? t('clearance.pairCountMany', { count: display.pairs.length })
            : t('clearance.noPairs')
  );
  return <div className="card flex flex-col gap-1.5 px-2.5 py-2 max-w-[440px]" aria-label={t('clearance.panelAria')} data-clearance-panel="true">
    <p className="m-0 text-xs leading-snug text-muted-foreground" data-clearance-description="true">{t('clearance.description')}</p>
    <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
      <span>{t('clearance.nearLabel')}</span>
      <Input
        aria-label={t('clearance.nearAria')}
        type="number"
        min={Number.MIN_VALUE}
        max={maxNearMm}
        step="any"
        value={text}
        className="h-6! w-20 px-1.5! font-mono text-xs! tabular-nums"
        aria-invalid={invalid || undefined}
        aria-describedby={message ? statusId : undefined}
        onChange={event => setDraft({ owner: resetKey, near, text: event.target.value })}
        onBlur={apply}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); apply(); }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
        }}
      />
      <span className="text-muted-foreground">mm</span>
    </label>
    {message && (
      <div
        id={statusId}
        role={invalid ? 'alert' : 'status'}
        className={invalid ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'}
      >
        {message}
      </div>
    )}
    {freshness?.status === 'stale' && (
      <div role="status" className="warn small" data-clearance-freshness="stale" data-clearance-stale-inputs={freshness.staleInputs.join(',')}>
        <strong>{freshness.badgeText}</strong> — {freshness.bannerText}
      </div>
    )}
    <div role="status" aria-live="polite" className="text-xs font-medium">{statusText}</div>
    {!!display?.pairs.length && <ul className="my-1 max-h-[190px] overflow-y-auto pl-2 text-xs">{display.pairs.map((pair, idx) => {
      const pairKey = pair.a + '|' + pair.b;
      const activePair = selectedPairKey ? selectedPairKey === pairKey : idx === 0;
      return <li
        key={pairKey}
        data-clearance-state={clearancePairState(pair)}
        data-clearance-pair-selected={activePair ? 'true' : 'false'}
        className={`cursor-pointer rounded border px-1.5 py-1 transition-colors ${activePair ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:bg-muted/40'}`}
        onClick={() => onSelectPair?.(pairKey)}
      >
      <span>{formatClearancePairPartName(pair.a, labels, t('assemble.instance.unnamedPart'))} / {formatClearancePairPartName(pair.b, labels, t('assemble.instance.unnamedPart'))}</span><br />
      <strong>{clearancePairLabel(pair, t)}</strong> · {t('clearance.meshGap', { gap: formatClearanceGap(pair.minGap) })}
      {pair.overlap && 'volume' in pair.overlap && <> · {t('clearance.overlapVolume', { volume: formatClearanceVolume(pair.overlap.volume) })}</>}
      {pair.designed && <div>{t('clearance.source', { source: pair.designed })}</div>}
      {pair.overlap && 'refused' in pair.overlap && <div>{pair.overlap.refused}</div>}
      {onPromoteClearance && Number.isFinite(pair.minGap) && (() => {
        const pairKey = pair.a + '|' + pair.b;
        const draftName = promoteDraft[pairKey] ?? '';
        const submitPromote = () => {
          const res = onPromoteClearance(pair, draftName);
          if ('ok' in res && res.ok) {
            setPromoteDraft(d => ({ ...d, [pairKey]: '' }));
            setPromoteError(e => { const next = { ...e }; delete next[pairKey]; return next; });
          } else {
            setPromoteError(e => ({ ...e, [pairKey]: 'error' in res ? res.error : t('clearance.invalidName') }));
          }
        };
        return (
          <div className="mt-1 flex items-center gap-1" data-clearance-promote={pairKey}>
            <Input
              type="text"
              className="h-6! w-24 px-1.5! font-mono text-[11px]!"
              aria-label={t('clearance.promoteAria')}
              placeholder={t('clearance.promoteNamePlaceholder')}
              value={draftName}
              onChange={ev => {
                setPromoteDraft(d => ({ ...d, [pairKey]: ev.target.value }));
                setPromoteError(e => { const next = { ...e }; delete next[pairKey]; return next; });
              }}
              onKeyDown={ev => {
                if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); submitPromote(); }
                else ev.stopPropagation();
              }}
            />
            <Button type="button" size="xs" variant="ghost" aria-label={t('clearance.promoteVariable')} onClick={submitPromote}>{t('clearance.promoteVariable')}</Button>
            {promoteError[pairKey] && <span className="warn small" role="alert">{promoteError[pairKey]}</span>}
          </div>
        );
      })()}
    </li>; })}</ul>}
    {/* (G12c: compact — the states' colours as chips; what the results are behind Details.) */}
    {!!display?.pairs.length && <div className="legend-chips"><span className="legend-chip"><i style={{ background: '#fa8a1f' }} />{t('clearance.legend.nearPending')}</span><span className="legend-chip"><i style={{ background: '#f02120' }} />{t('clearance.legend.overlap')}</span><span className="legend-chip"><i style={{ background: '#42a8f0' }} />{t('clearance.legend.touching')}</span><span className="legend-chip"><i style={{ background: '#21b88a' }} />{t('clearance.legend.designed')}</span><span className="legend-chip"><i style={{ background: 'repeating-linear-gradient(45deg, #ff2020 0 2px, transparent 2px 4px)' }} />{t('clearance.legend.refused')}</span></div>}
    <details className="panel-details"><summary>{t('clearance.detailsSummary')}</summary>{t('clearance.detailsBody')}</details>
  </div>;
}
