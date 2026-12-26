import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildMultiAgentAssemblyFixtureDoc,
  buildMultiAgentConflictFixtureDoc,
} from '@barocss/cad-model/app';
import {
  MULTI_AGENT_DELIVERY_PROFILES,
  applyPostOpenRiserEdit,
  exportAndVerifyAssemblyExchange,
  inspectMultiAgentDocState,
  inspectWebMcpDocState,
  runInteractivePairApproval,
  runMultiAgentDeliveryQualificationSuite,
  type AssemblyDrawingExchangeReceipt,
  type MultiAgentDeliveryQualificationReport,
} from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface MultiAgentDeliveryPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

export function MultiAgentDeliveryPanel({ doc, onCommit }: MultiAgentDeliveryPanelProps) {
  const t = useStudioT();
  const [busy, setBusy] = useState(false);
  const [statusLine, setStatusLine] = useState<string>('');
  const [exchange, setExchange] = useState<AssemblyDrawingExchangeReceipt | null>(null);
  const [suiteReport, setSuiteReport] = useState<MultiAgentDeliveryQualificationReport | null>(null);

  const info = useMemo(() => inspectMultiAgentDocState(doc), [doc]);
  const isFixtureAssembly = info.parts.some(p => p.id === 'p1') && info.parts.some(p => p.id === 'p2');
  const riserPart = info.parts.find(p => p.id === 'p1');
  const gaugePart = info.parts.find(p => p.id === 'p2');

  // Show live Part Studio solid body count & total volume via inspectWebMcpDocState when not viewing a 2-part fixture assembly (#1973).
  const partStudioSummary = useMemo(() => {
    if (isFixtureAssembly || !doc.nodes.length) return null;
    try {
      const inspected = inspectWebMcpDocState(doc);
      if (inspected.bodyCount <= 0) return null;
      return { partCount: inspected.bodyCount, totalVolumeMm3: inspected.volume };
    } catch {
      return null;
    }
  }, [doc, isFixtureAssembly]);

  const wasFixtureRef = useRef(isFixtureAssembly);
  useEffect(() => {
    // Clear stale fixture status ("Loaded PARTS_MEET conflict fixture...") immediately when returning to the user's part doc (#1973).
    if (wasFixtureRef.current && !isFixtureAssembly) {
      setStatusLine('');
      setExchange(null);
    }
    wasFixtureRef.current = isFixtureAssembly;
  }, [isFixtureAssembly]);

  const displayPartCount = isFixtureAssembly ? info.partCount : (partStudioSummary?.partCount ?? info.partCount);
  const displayVolumeMm3 = isFixtureAssembly ? info.totalVolumeMm3 : (partStudioSummary?.totalVolumeMm3 ?? info.totalVolumeMm3);

  const handleLoadFixture = () => {
    const next = buildMultiAgentAssemblyFixtureDoc(5, 3, 45);
    onCommit(next, true);
    setExchange(null);
    setStatusLine('Loaded baseline 2-part assembly: Riser 5 mm (1960 mm³) + Gauge 3 mm (288 mm³)');
  };

  const handleLoadConflict = () => {
    const next = buildMultiAgentConflictFixtureDoc();
    onCommit(next, true);
    setExchange(null);
    setStatusLine('Loaded PARTS_MEET conflict fixture (p1 + p2 non-interference control)');
  };

  const handleApproveBoth = async () => {
    setBusy(true);
    try {
      const res = await runInteractivePairApproval(doc);
      if (res.ok && res.doc) {
        onCommit(res.doc);
        if (res.exchange) setExchange(res.exchange);
      }
      setStatusLine(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePostOpenEdit = async () => {
    setBusy(true);
    try {
      const res = await applyPostOpenRiserEdit(doc, 8);
      onCommit(res.doc);
      const ex = exportAndVerifyAssemblyExchange(res.doc);
      setExchange(ex);
      setStatusLine(
        `Post-open edit Riser → 8 mm (${res.riserVolumeMm3.toFixed(0)} mm³) · Gauge ${res.gaugeVolumeMm3.toFixed(0)} mm³ · Original 6 mm req: ${res.riserReqStatus.toUpperCase()}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleExportExchange = () => {
    setBusy(true);
    try {
      const ex = exportAndVerifyAssemblyExchange(doc);
      setExchange(ex);
      setStatusLine(
        `Exchange verified: SVG ${ex.frontViewEdgeCount} front edges (${ex.svgLength} B) · STEP AP214 ${ex.stepOccurrenceCount} solids (${ex.stepTotalVolumeMm3.toFixed(1)} mm³)`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRunSuite = async () => {
    setBusy(true);
    try {
      const report = await runMultiAgentDeliveryQualificationSuite();
      setSuiteReport(report);
      setExchange(report.exchange);
      setStatusLine(`Suite ${report.qualified ? 'QUALIFIED' : 'FAILED'}: ${report.summary}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="block" data-multi-agent-delivery-panel="true">
      <div className="block-title">{t('labs.multiAgent.title')}</div>
      <div className="kv">
        <span>{isFixtureAssembly ? t('labs.multiAgent.assemblyRev') : t('labs.multiAgent.partStudioRev')}</span>
        <span className="mono">{info.revision} · {t('labs.multiAgent.partsCount', { count: displayPartCount })}</span>
      </div>
      <div className="kv">
        <span>{t('labs.multiAgent.occurrences')}</span>
        <span className="mono">
          {riserPart ? `p1 ${riserPart.heightMm}mm (${riserPart.volumeMm3.toFixed(0)} mm³)` : '—'}
          {gaugePart ? ` · p2 ${gaugePart.heightMm}mm (${gaugePart.volumeMm3.toFixed(0)} mm³)` : ''}
        </span>
      </div>
      <div className="kv">
        <span>{t('labs.multiAgent.totalVolume')}</span>
        <span className="mono">{displayVolumeMm3.toFixed(1)} mm³ · {t('labs.multiAgent.approvalsCount', { count: info.acceptCount })}</span>
      </div>
      <div className="kv">
        <span>{t('labs.multiAgent.profilesCost')}</span>
        <span className="mono">{MULTI_AGENT_DELIVERY_PROFILES.length} profiles · 2 local workers · $0</span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={handleLoadFixture}>
          {t('labs.multiAgent.baselineBtn')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={handleLoadConflict}>
          {t('labs.multiAgent.conflictBtn')}
        </Button>
        {isFixtureAssembly && (
          <>
            <Button type="button" size="xs" variant="default" disabled={busy} onClick={() => void handleApproveBoth()}>
              {t('labs.multiAgent.approveBothBtn')}
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => void handlePostOpenEdit()}>
              {t('labs.multiAgent.postOpenBtn')}
            </Button>
            <Button type="button" size="xs" variant="outline" disabled={busy} onClick={handleExportExchange}>
              {t('labs.multiAgent.verifyBtn')}
            </Button>
          </>
        )}
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => void handleRunSuite()}>
          {t('labs.multiAgent.runSuiteBtn')}
        </Button>
      </div>

      {exchange && (
        <div className="kv" style={{ marginTop: 6 }} data-multi-agent-exchange="true">
          <span>SVG / STEP</span>
          <span className="mono min-w-0 break-words whitespace-normal">
            SVG {exchange.frontViewEdgeCount} front edges · STEP AP214 {exchange.stepOccurrenceCount} occ · {exchange.stepTotalVolumeMm3.toFixed(0)} mm³
          </span>
        </div>
      )}

      {statusLine && (
        <div className="kv" style={{ marginTop: 4 }} data-multi-agent-status="true">
          <span>{t('labs.multiAgent.status')}</span>
          <span className="mono min-w-0 break-words whitespace-normal">{statusLine}</span>
        </div>
      )}

      {suiteReport && (
        <div className="kv" style={{ marginTop: 4 }} data-multi-agent-suite="true">
          <span>{t('labs.multiAgent.qualification')}</span>
          <span className="mono min-w-0 break-words whitespace-normal">
            {suiteReport.qualified ? 'QUALIFIED' : 'FAILED'} · {suiteReport.summary} · CAD={suiteReport.dependencies.cadFeatureDependencies.length} / Agent={suiteReport.dependencies.agentWorkDependencies.length}
          </span>
        </div>
      )}
    </div>
  );
}
