import { useId, useState } from 'react';
import type { ClearancePair } from '@barocss/cad-model/team/clearanceMap';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { clearancePairState } from './clearanceAnalysis';
import type { ClearanceDisplay } from './clearanceDisplay';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { evaluateResultFreshnessUi, type FreshnessStampedResult } from '../app/resultFreshnessUi';

const numeric = (value: number) => Number.isFinite(value) ? value.toLocaleString(undefined, { maximumFractionDigits: 6 }) : '—';
const pairName = (key: string, labels: ReadonlyMap<string, string>) => {
  if (labels.has(key)) return labels.get(key);
  const owner = [...labels.keys()].filter(id => id.endsWith('/') && key.startsWith(id)).sort((a, b) => b.length - a.length)[0];
  return owner ? labels.get(owner) + ' · ' + key.slice(owner.length) : key;
};
export function clearancePairLabel(pair: ClearancePair): string {
  const state = clearancePairState(pair);
  if (state === 'pending') return `${pair.state === 'designed' ? 'Designed contact' : 'Contact'} · overlap unclassified`;
  if (state === 'refused') return 'Refused · overlap unclassified';
  return state[0].toUpperCase() + state.slice(1);
}
export function ClearancePanel({ near, onNear, display, reason, labels, resetKey, onPromoteClearance, doc, stampedResult, poseOverride }: {
  near: number; onNear(value: number): void;
  display: ClearanceDisplay | null; reason?: string; labels: ReadonlyMap<string, string>; resetKey?: unknown;
  onPromoteClearance?(pair: ClearancePair, name: string): { ok: true } | { error: string };
  doc?: StudioDoc;
  stampedResult?: FreshnessStampedResult | null;
  poseOverride?: unknown;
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
  const text = owned ? draft.text : String(near), number = Number(text);
  const invalid = !text.trim() || !Number.isFinite(number) || number <= 0;
  const message = invalid || number !== near ? `${invalid ? 'Enter a finite positive clearance.' : 'Not applied.'} Analysis uses ${near} mm.` : undefined;
  const cancel = () => setDraft({ owner: resetKey, near, text: String(near) });
  const apply = () => {
    if (invalid) return;
    if (number !== near) onNear(number);
    else cancel();
  };
  return <div className="card" style={{ padding: '6px 10px', maxWidth: 440 }} aria-label="Assembly clearance">
    <label>Near <input aria-label="Near clearance (mm)" type="number" min={Number.MIN_VALUE} step="any" value={text} style={{ width: 64 }}
      aria-invalid={invalid || undefined} aria-describedby={message ? statusId : undefined}
      onChange={event => setDraft({ owner: resetKey, near, text: event.target.value })} onBlur={apply} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); apply(); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
      }} /> mm</label>
    {message && <div id={statusId} role="status" className={invalid ? 'warn small' : 'muted small'}>{message}</div>}
    {freshness?.status === 'stale' && (
      <div role="status" className="warn small" data-clearance-freshness="stale" data-clearance-stale-inputs={freshness.staleInputs.join(',')}>
        <strong>{freshness.badgeText}</strong> — {freshness.bannerText}
      </div>
    )}
    <div role="status" aria-live="polite">{reason ?? display?.error ?? (!display || display.stage === 'evaluating' ? 'Pending · current pose not classified' : display.stage !== 'ready' ? 'Updating current pose…' : display.pairs.length ? `${display.pairs.length} candidate pair${display.pairs.length === 1 ? '' : 's'}` : 'No candidate pairs within the current Near band')}</div>
    {!!display?.pairs.length && <ul style={{ maxHeight: 190, overflowY: 'auto', paddingLeft: 16, margin: '4px 0' }}>{display.pairs.map(pair => <li key={pair.a + '|' + pair.b} data-clearance-state={clearancePairState(pair)} style={{ padding: '3px 0' }}>
      <span>{pairName(pair.a, labels)} / {pairName(pair.b, labels)}</span><br />
      <strong>{clearancePairLabel(pair)}</strong> · mesh gap {numeric(pair.minGap)} mm
      {pair.overlap && 'volume' in pair.overlap && <> · overlap {numeric(pair.overlap.volume)} mm³</>}
      {pair.designed && <div>Source: {pair.designed}</div>}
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
            setPromoteError(e => ({ ...e, [pairKey]: 'error' in res ? res.error : 'Invalid name' }));
          }
        };
        return (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginTop: 3 }} data-clearance-promote={pairKey}>
            <input
              type="text"
              className="mono"
              style={{ width: 96, fontSize: 11 }}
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
            <button type="button" className="ghost small" aria-label={t('clearance.promoteVariable')} onClick={submitPromote}>{t('clearance.promoteVariable')}</button>
            {promoteError[pairKey] && <span className="warn small" role="alert">{promoteError[pairKey]}</span>}
          </div>
        );
      })()}
    </li>)}</ul>}
    {/* (G12c: compact — the states' colours as chips; what the results are behind Details.) */}
    {!!display?.pairs.length && <div className="legend-chips"><span className="legend-chip"><i style={{ background: '#fa8a1f' }} />near or pending</span><span className="legend-chip"><i style={{ background: '#f02120' }} />overlap</span><span className="legend-chip"><i style={{ background: '#42a8f0' }} />touching</span><span className="legend-chip"><i style={{ background: '#21b88a' }} />designed</span><span className="legend-chip"><i style={{ background: 'repeating-linear-gradient(45deg, #ff2020 0 2px, transparent 2px 4px)' }} />refused</span></div>}
    <details className="panel-details"><summary>Details</summary>Model geometry results · display analysis. Gaps are measured from display meshes. Contact overlap is classified separately; pending or refused is not a confirmed clear result.</details>
  </div>;
}
