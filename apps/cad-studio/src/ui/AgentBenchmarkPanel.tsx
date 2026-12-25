import { useEffect, useState } from 'react';
import {
  buildGearboxEndPlateFixtureDoc,
  buildParallelGripperFixtureDoc,
  buildRoverChassisFixtureDoc,
} from '@barocss/cad-model/app';
import {
  inspectAgentBenchmarkDoc,
  runAgentBenchmarkQualificationSuite,
  type AgentBenchmarkSuiteReport,
} from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface AgentBenchmarkPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

export function AgentBenchmarkPanel({ doc, onCommit }: AgentBenchmarkPanelProps) {
  const t = useStudioT();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{
    scene: string;
    revision: string;
    parts: number;
    interference: string;
    keyMetric: string;
  } | null>(null);
  const [report, setReport] = useState<AgentBenchmarkSuiteReport | null>(null);

  useEffect(() => {
    let alive = true;
    void inspectAgentBenchmarkDoc(doc).then(res => {
      if (alive) setInfo(res);
    });
    return () => { alive = false; };
  }, [doc]);

  const loadScene = (next: StudioDoc) => {
    onCommit(next, true);
  };

  const runSuite = async () => {
    setBusy(true);
    try {
      const res = await runAgentBenchmarkQualificationSuite();
      setReport(res);
    } finally {
      setBusy(false);
    }
  };

  // Reconcile metadata when a non-benchmark multi-part sandbox doc is loaded (#1905):
  // never display "Single Part" alongside `parts > 1`, nor "Volume 0.0 mm³" for unmeasured multi-part docs.
  const effectiveClearance = !info
    ? '—'
    : info.parts > 1 && /^single part$/i.test(info.interference.trim())
      ? t('labs.agentBenchmark.multiPartNotEvaluated', { count: info.parts })
      : info.interference;
  const effectiveTelemetry = !info
    ? '—'
    : info.parts > 1 && /^volume\s+0(?:\.0+)?\s*mm³$/i.test(info.keyMetric.trim())
      ? t('labs.agentBenchmark.telemetryUnavailable')
      : info.keyMetric;

  return (
    <div className="block" data-agent-benchmark-panel="true">
      <div className="block-title">{t('labs.agentBenchmark.title')}</div>
      <div className="kv"><span>{t('labs.agentBenchmark.scenario')}</span><span className="mono">{info?.scene ?? t('labs.agentBenchmark.evaluating')}</span></div>
      <div className="kv"><span>{t('labs.agentBenchmark.modelRev')}</span><span className="mono">{info ? t('labs.agentBenchmark.modelRevValue', { rev: info.revision, count: info.parts }) : '—'}</span></div>
      <div className="kv"><span>{t('labs.agentBenchmark.clearance')}</span><span className="mono">{effectiveClearance}</span></div>
      <div className="kv"><span>{t('labs.agentBenchmark.telemetry')}</span><span className="mono">{effectiveTelemetry}</span></div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <Button type="button" size="xs" variant="default" disabled={busy} onClick={() => loadScene(buildRoverChassisFixtureDoc(180))}>
          {t('labs.agentBenchmark.btnRover180')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadScene(buildRoverChassisFixtureDoc(165))}>
          {t('labs.agentBenchmark.btnRover165')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadScene(buildParallelGripperFixtureDoc(50, 50))}>
          {t('labs.agentBenchmark.btnGripper')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => loadScene(buildGearboxEndPlateFixtureDoc(45))}>
          {t('labs.agentBenchmark.btnEndPlate')}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => void runSuite()}>
          {t('labs.agentBenchmark.btnRunSuite')}
        </Button>
      </div>

      {report && (
        <div className="kv" style={{ marginTop: 6 }} data-agent-benchmark-report="true">
          <span>{t('labs.agentBenchmark.scorecard')}</span>
          <span className="mono">
            {report.qualified ? t('labs.agentBenchmark.qualified') : t('labs.agentBenchmark.failed')} · {report.summary}
          </span>
        </div>
      )}
    </div>
  );
}
