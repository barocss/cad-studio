import { useMemo, useState } from 'react';
import {
  buildWebMcpFixtureDoc,
  type WebMcpFixtureKind,
} from '@barocss/cad-model/app';
import {
  WEBMCP_QUALIFIED_PROFILES,
  checkDirectApplyProtection,
  inspectWebMcpDocState,
  runInteractiveDirectApply,
  runWebMcpPolicyParitySuite,
  type WebMcpPolicyParityReport,
} from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import {
  REMOTE_TOOL_POLICIES,
  listRemoteExposedTools,
} from '../features/mcp/remoteToolPolicyRegistry';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface WebMcpPolicyPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

export function WebMcpPolicyPanel({ doc, onCommit }: WebMcpPolicyPanelProps) {
  const t = useStudioT();
  const [autonomyLevel, setAutonomyLevel] = useState<1 | 2>(2);
  const [busy, setBusy] = useState(false);
  const [lastAction, setLastAction] = useState<string>('');
  const [matrixReport, setMatrixReport] = useState<WebMcpPolicyParityReport | null>(null);

  const remoteSummary = useMemo(() => {
    const scopes = autonomyLevel === 2
      ? new Set(['cad:model', 'cad:read', 'plm:read', 'plm:write'])
      : new Set(['cad:read', 'plm:read']);
    const allowed = listRemoteExposedTools(scopes).length;
    const localOnly = REMOTE_TOOL_POLICIES.filter(p => !p.remoteAllowed).length;
    return { allowed, total: REMOTE_TOOL_POLICIES.length, localOnly };
  }, [autonomyLevel]);

  const liveInfo = useMemo(() => {
    const inspected = inspectWebMcpDocState(doc);
    const protection = checkDirectApplyProtection(doc, autonomyLevel);
    const lastHistory = doc.history?.at(-1);
    const directEntries = (doc.history ?? []).filter(h => h.kind === 'direct_apply');
    const isEmpty = doc.nodes.length === 0 && inspected.bodyCount === 0;
    const hasPlateHeight = typeof doc.parameters?.plateHeight === 'number';
    const isStandaloneExtrude = doc.nodes.length === 2 && doc.nodes[1]?.kind === 'extrude' && inspected.bodyCount === 1;
    return {
      volume: inspected.volume,
      faces: inspected.faces,
      bodyCount: inspected.bodyCount,
      firstBodyKey: inspected.firstBodyKey,
      rev: inspected.revision,
      protection,
      lastHistory,
      directCount: directEntries.length,
      isEmpty,
      hasPlateHeight,
      isStandaloneExtrude,
      currentPlateHeight: hasPlateHeight ? Number(doc.parameters.plateHeight) : undefined,
      currentExtrudeHeight: isStandaloneExtrude && 'height' in doc.nodes[1] && typeof doc.nodes[1].height === 'number' ? doc.nodes[1].height : undefined,
    };
  }, [doc, autonomyLevel]);

  const loadFixture = (kind: WebMcpFixtureKind, label: string) => {
    const next = buildWebMcpFixtureDoc(kind);
    onCommit(next, true);
    setLastAction(t('labs.webmcp.loaded', { label }));
  };

  const triggerDirectApply = async (
    action: 'first-box' | 'first-cylinder' | 'edit-extrude' | 'edit-parameter',
    target: string,
    values: { width: number; depth: number; height: number } | { radius: number; height: number } | { height: number } | { value: number },
    label: string,
  ) => {
    setBusy(true);
    try {
      const outcome = await runInteractiveDirectApply(doc, autonomyLevel, action, target, values);
      if (outcome.ok) {
        onCommit(outcome.doc);
        const vol = outcome.bodies[0]?.volume ?? 0;
        setLastAction(t('labs.webmcp.applied', { id: outcome.historyId, label, vol: vol.toFixed(1) }));
      } else {
        setLastAction(t('labs.webmcp.refused', { code: outcome.code, message: outcome.message }));
      }
    } finally {
      setBusy(false);
    }
  };

  const runFullMatrix = async () => {
    setBusy(true);
    try {
      const report = await runWebMcpPolicyParitySuite();
      setMatrixReport(report);
      setLastAction(t('labs.webmcp.matrixStatus', {
        status: t(report.qualified ? 'labs.webmcp.qualified' : 'labs.webmcp.failed'),
        summary: report.summary,
      }));
    } finally {
      setBusy(false);
    }
  };

  const nextParamHeight = liveInfo.currentPlateHeight === 15 ? 10 : 15;
  const nextExtrudeHeight = liveInfo.currentExtrudeHeight === 15 ? 10 : 15;

  return (
    <div className="block" data-webmcp-policy-panel="true">
      <div className="block-title">{t('labs.webmcp.title')}</div>
      <div className="kv"><span>{t('labs.webmcp.policyGate')}</span><span className="mono min-w-0 break-words whitespace-normal">{liveInfo.protection.ok ? t('labs.webmcp.eligible', { level: autonomyLevel }) : t('labs.webmcp.refuse', { code: liveInfo.protection.code ?? '' })}</span></div>
      <div className="kv" data-webmcp-remote-policy="true">
        <span>{t('mcp.remote.title')}</span>
        <span className="mono min-w-0 break-words whitespace-normal">
          {t('mcp.remote.exposedCount', { allowed: remoteSummary.allowed, total: remoteSummary.total })} · {t('mcp.remote.localOnlyBlocked', { count: remoteSummary.localOnly })}
        </span>
      </div>
      <div className="kv"><span>{t('labs.webmcp.revision')}</span><span className="mono min-w-0 break-words whitespace-normal">{liveInfo.rev} · {t('labs.webmcp.facesCount', { count: liveInfo.faces })}</span></div>
      <div className="kv"><span>{t('labs.webmcp.solidVolume')}</span><span className="mono min-w-0 break-words whitespace-normal">{liveInfo.volume.toFixed(1)} mm³ · {t('labs.webmcp.bodyCount', { count: liveInfo.bodyCount })}</span></div>
      <div className="kv"><span>{t('labs.webmcp.directHistory')}</span><span className="mono min-w-0 break-words whitespace-normal">{t('labs.webmcp.directHistorySummary', { direct: liveInfo.directCount, proposals: doc.proposals?.length ?? 0 })}</span></div>
      <div className="kv"><span>{t('labs.webmcp.qualifiedProfiles')}</span><span className="mono min-w-0 break-words whitespace-normal">{WEBMCP_QUALIFIED_PROFILES.map(p => p.id.replace('browser-', '')).join(' · ')}</span></div>
      {liveInfo.lastHistory?.kind === 'direct_apply' && (
        <div className="kv" data-webmcp-last-history="true">
          <span>{t('labs.webmcp.auditRecord')}</span>
          <span className="mono min-w-0 break-words whitespace-normal">{liveInfo.lastHistory.id} · {liveInfo.lastHistory.by.agent} · {liveInfo.lastHistory.direct_apply?.grantId}</span>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <Button type="button" size="xs" variant={autonomyLevel === 2 ? 'secondary' : 'outline'} onClick={() => setAutonomyLevel(2)}>
          {t('labs.webmcp.l2Smart')}
        </Button>
        <Button type="button" size="xs" variant={autonomyLevel === 1 ? 'secondary' : 'outline'} onClick={() => setAutonomyLevel(1)}>
          {t('labs.webmcp.l1Review')}
        </Button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadFixture('parametric-bracket', t('labs.webmcp.paramBracket'))}>
          {t('labs.webmcp.paramBracket')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadFixture('standalone-extrude', t('labs.webmcp.extrude10'))}>
          {t('labs.webmcp.extrude10')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadFixture('empty-part', t('labs.webmcp.emptyPart'))}>
          {t('labs.webmcp.emptyPart')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadFixture('protected-assembly', t('labs.webmcp.protectedAsm'))}>
          {t('labs.webmcp.protectedAsm')}
        </Button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {liveInfo.hasPlateHeight && (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void triggerDirectApply('edit-parameter', 'plateHeight', { value: nextParamHeight }, `plateHeight → ${nextParamHeight} mm`)}
            >
              {t('labs.webmcp.directParam', { value: nextParamHeight })}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void triggerDirectApply('edit-parameter', 'plateHeight', { value: 4 }, 'plateHeight → 4 mm')}
            >
              {t('labs.webmcp.testHardRisk')}
            </Button>
          </>
        )}
        {liveInfo.isStandaloneExtrude && liveInfo.firstBodyKey && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void triggerDirectApply('edit-extrude', liveInfo.firstBodyKey!, { height: nextExtrudeHeight }, `Extrude → ${nextExtrudeHeight} mm`)}
          >
            {t('labs.webmcp.directExtrude', { value: nextExtrudeHeight })}
          </Button>
        )}
        {liveInfo.isEmpty && (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void triggerDirectApply('first-box', 'empty-part', { width: 80, depth: 50, height: 10 }, t('labs.webmcp.directFirstBox'))}
            >
              {t('labs.webmcp.directFirstBox')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void triggerDirectApply('first-cylinder', 'empty-part', { radius: 5, height: 12 }, t('labs.webmcp.directCylinder'))}
            >
              {t('labs.webmcp.directCylinder')}
            </Button>
          </>
        )}
        <Button type="button" size="xs" variant="default" disabled={busy} onClick={() => void runFullMatrix()}>
          {t('labs.webmcp.runMatrix')}
        </Button>
      </div>

      {lastAction && (
        <div className="kv" style={{ marginTop: 6 }} data-webmcp-last-action="true">
          <span>{t('labs.webmcp.result')}</span>
          <span className="mono min-w-0 break-words whitespace-normal">{lastAction}</span>
        </div>
      )}

      {matrixReport && (
        <div className="kv" style={{ marginTop: 4 }} data-webmcp-matrix-report="true">
          <span>{t('labs.webmcp.parityMatrix')}</span>
          <span className="mono min-w-0 break-words whitespace-normal">
            {t(matrixReport.qualified ? 'labs.webmcp.qualified' : 'labs.webmcp.failed')} · {matrixReport.summary}
          </span>
        </div>
      )}
    </div>
  );
}
