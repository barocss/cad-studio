import { useMemo, useState } from 'react';
import {
  buildVisualReviewFixtureDoc,
  inspectNativeVisualReviewOracle,
  type VisualReviewCorpusCaseId,
} from '@barocss/cad-model/app';
import {
  MLX_VLM_PINNED_PROFILE,
  runLocalVlmVisualReviewSuite,
  type LocalVlmBackendReport,
} from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface LocalVisualReviewPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

const CORPUS_BUTTONS: readonly { id: VisualReviewCorpusCaseId; labelKey: StudioI18nKey }[] = [
  { id: 'nominal-bracket', labelKey: 'labPanel.visualReview.corpus.nominal-bracket' },
  { id: 'missing-hole-defect', labelKey: 'labPanel.visualReview.corpus.missing-hole-defect' },
  { id: 'shifted-placement-defect', labelKey: 'labPanel.visualReview.corpus.shifted-placement-defect' },
  { id: 'occluded-blind-depth', labelKey: 'labPanel.visualReview.corpus.occluded-blind-depth' },
];

export function LocalVisualReviewPanel({ doc, onCommit }: LocalVisualReviewPanelProps) {
  const t = useStudioT();
  const [activeCase, setActiveCase] = useState<VisualReviewCorpusCaseId>('nominal-bracket');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<LocalVlmBackendReport | null>(null);

  const liveOracle = useMemo(() => inspectNativeVisualReviewOracle(doc, activeCase), [doc, activeCase]);

  const loadCase = (caseId: VisualReviewCorpusCaseId) => {
    setActiveCase(caseId);
    onCommit(buildVisualReviewFixtureDoc(caseId), true);
  };

  const runSuite = async () => {
    setBusy(true);
    try {
      const res = await runLocalVlmVisualReviewSuite();
      setReport(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="block flex flex-col gap-1.5" data-local-vlm-panel="true">
      <div className="block-title">{t('labPanel.visualReview.title')}</div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px]">
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('labPanel.visualReview.backendPolicy')}</span>
        <span className="mono min-w-0 text-right">
          <span className="whitespace-nowrap">Qwen2.5-VL-7B-4bit</span>
          {' · '}
          <span className="whitespace-nowrap">127.0.0.1</span>
          {' · '}
          <span className="whitespace-nowrap">read-only</span>
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px]">
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('labPanel.visualReview.isolation')}</span>
        <span className="mono min-w-0 text-right">
          <span className="whitespace-nowrap">trust_remote_code={String(MLX_VLM_PINNED_PROFILE.trustRemoteCode)}</span>
          {' · '}
          <span className="whitespace-nowrap">fallback=off</span>
          {' · '}
          <span className="whitespace-nowrap">0 tools</span>
        </span>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px]">
        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('labPanel.visualReview.nativeOracle')}</span>
        <span className="mono min-w-0 text-right">
          <span className="whitespace-nowrap">{liveOracle.nativeStatus.toUpperCase()}</span>
          {' · '}
          <span className="whitespace-nowrap">{liveOracle.cylindricalHoleCount} bores</span>
          {' · '}
          <span className="whitespace-nowrap">{liveOracle.volumeMM3.toFixed(0)} mm³</span>
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {CORPUS_BUTTONS.map(btn => (
          <Button
            key={btn.id}
            type="button"
            size="xs"
            variant={activeCase === btn.id ? 'secondary' : 'outline'}
            className={activeCase === btn.id ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : undefined}
            disabled={busy}
            onClick={() => loadCase(btn.id)}
          >
            {t(btn.labelKey)}
          </Button>
        ))}
        <Button type="button" size="xs" variant="default" disabled={busy} onClick={() => void runSuite()}>
          {t('labPanel.visualReview.runSuite')}
        </Button>
      </div>

      {report && (
        <div className="mt-1.5 flex flex-col gap-1" data-local-vlm-report="true">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px]">
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('labPanel.visualReview.evaluation')}</span>
            <span className="mono min-w-0 text-right">
              {report.qualified ? t('labPanel.common.qualified') : t('labPanel.common.failed')} · {report.summary}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px]">
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{t('labPanel.visualReview.decision')}</span>
            <span className="mono min-w-0 text-right">
              {report.decision} ({t('labPanel.visualReview.mlxRuntime')}: {report.runtimeProbeStatus})
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
