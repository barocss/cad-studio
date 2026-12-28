import { useMemo, useState } from 'react';
import {
  COLLAB_REVISION_VIEWS,
  buildCollabStudioDoc,
  getCollabRevisionSummary,
  runMultiplayerCollabStressSuite,
  type CollabRevisionViewId,
  type MultiplayerCollabStressReport,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface MultiplayerCollabLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

export function MultiplayerCollabLabPanel({ onCommit }: MultiplayerCollabLabPanelProps) {
  const t = useStudioT();
  const [viewId, setViewId] = useState<CollabRevisionViewId>('rev-c-merged-3peer');
  const [report, setReport] = useState<MultiplayerCollabStressReport | null>(null);

  const live = useMemo(() => getCollabRevisionSummary(viewId), [viewId]);
  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.diffSvg)}`,
    [live.diffSvg],
  );

  const loadView = (nextId: CollabRevisionViewId) => {
    setViewId(nextId);
    onCommit(buildCollabStudioDoc(nextId), true);
  };

  const runSuite = () => {
    onCommit(buildCollabStudioDoc(viewId), true);
    setReport(runMultiplayerCollabStressSuite());
  };

  return (
    <div className="block" data-collab-diff-lab-panel="true">
      <div className="block-title">{t('labPanel.collab.title')}</div>
      <div className="kv">
        <span>{t('labPanel.collab.sync')}</span>
        <span className="mono">
          {t('labPanel.collab.peers', { count: live.peerCount })} · {live.peerHashesMatch ? t('labPanel.collab.converged') : t('labPanel.collab.diverged')} · {live.brepHash.slice(0, 8)}
        </span>
      </div>
      <div className="kv">
        <span>{t('labPanel.collab.faceDiff')}</span>
        <span className="mono">
          {t('labPanel.collab.faceDiffValue', {
            added: live.diffFromBase.addedFaceIds.length,
            modified: live.diffFromBase.modifiedFaceIds.length,
            removed: live.diffFromBase.removedFaceIds.length,
          })}
        </span>
      </div>
      <div className="kv">
        <span>{t('labPanel.collab.volumeDelta')}</span>
        <span className="mono">
          Δ{live.diffFromBase.volumeDeltaMM3 >= 0 ? '+' : ''}{live.diffFromBase.volumeDeltaMM3} mm³ (+{live.diffFromBase.addedVolumeMM3} / -{live.diffFromBase.removedVolumeMM3})
        </span>
      </div>
      <div className="kv">
        <span>{t('labPanel.collab.tnpPins')}</span>
        <span className="mono">
          {t('labPanel.collab.pinsAttached', {
            attached: live.reboundPins.filter(p => p.attached).length,
            total: live.reboundPins.length,
            pct: live.pinRetentionPct,
          })}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        {COLLAB_REVISION_VIEWS.map(v => (
          <Button
            key={v.id}
            type="button"
            size="xs"
            variant={viewId === v.id ? 'secondary' : 'outline'}
            onClick={() => loadView(v.id)}
          >
            {v.label}
          </Button>
        ))}
        <Button type="button" size="xs" variant="default" onClick={runSuite}>
          {t('labPanel.collab.runSuite')}
        </Button>
      </div>

      <div
        style={{
          marginTop: 8,
          background: '#0f172a',
          borderRadius: 4,
          padding: 4,
          border: '1px solid rgba(255,255,255,0.16)',
        }}
      >
        <img
          src={svgDataUri}
          alt={t('labPanel.collab.svgAlt', { label: live.view.label })}
          style={{ width: '100%', height: 'auto', display: 'block' }}
        />
      </div>

      {report && (
        <div className="kv" style={{ marginTop: 8 }} data-collab-diff-lab-report="true">
          <span>{t('labPanel.collab.audit')}</span>
          <span className="mono">
            {report.qualified ? t('labPanel.common.qualified') : t('labPanel.common.failed')} · {report.summary}
          </span>
        </div>
      )}
    </div>
  );
}
