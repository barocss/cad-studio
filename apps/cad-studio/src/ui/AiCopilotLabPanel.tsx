import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  COPILOT_PROMPT_PRESETS,
  buildCopilotStudioDoc,
  evaluateCopilotPromptLive,
  runAiCopilotStressSuite,
  type CopilotStressSuiteReport,
} from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface AiCopilotLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

export function AiCopilotLabPanel({ onCommit }: AiCopilotLabPanelProps) {
  const t = useStudioT();
  const [prompt, setPrompt] = useState<string>(COPILOT_PROMPT_PRESETS[0].prompt);
  const [autoFix, setAutoFix] = useState<boolean>(true);
  const [audit, setAudit] = useState<CopilotStressSuiteReport | null>(null);

  const live = useMemo(() => evaluateCopilotPromptLive(prompt, autoFix), [prompt, autoFix]);
  const dagUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.dagSvg)}`,
    [live.dagSvg],
  );

  const applyPreset = (nextPrompt: string, fix = autoFix) => {
    setPrompt(nextPrompt);
    setAutoFix(fix);
    onCommit(buildCopilotStudioDoc(nextPrompt, fix), true);
  };

  const toggleDfmFix = (fix: boolean) => {
    setAutoFix(fix);
    onCommit(buildCopilotStudioDoc(prompt, fix), true);
  };

  const runBenchmark = () => {
    const res = runAiCopilotStressSuite();
    setAudit(res);
    onCommit(buildCopilotStudioDoc(prompt, autoFix), true);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="block-title" style={{ marginBottom: 0 }}>
        {t('labPanel.copilot.title')}
      </div>

      <div className="kv">
        <span className="k">{t('labPanel.copilot.synthesized')}</span>
        <span className="v">
          {live.graph.family} · {live.graph.process.toUpperCase()} ({live.graph.material})
          {live.graph.standardLibraryRef ? ` · ${live.graph.standardLibraryRef}` : ''}
        </span>
      </div>
      <div className="kv">
        <span className="k">{t('labPanel.copilot.brepCheck')}</span>
        <span className="v">
          {t('labPanel.copilot.brepSummary', {
            status: Boolean((live.compilation.check as { readonly valid?: boolean } | null | undefined)?.valid)
              ? t('labPanel.common.valid')
              : t('labPanel.common.invalid'),
            faces: live.compilation.faceCount,
            holes: live.compilation.holeCountBuilt,
          })}
        </span>
      </div>
      <div className="kv">
        <span className="k">{t('labPanel.copilot.dfmStatus')}</span>
        <span className="v">
          {live.violations.length === 0
            ? t('labPanel.copilot.dfmPass', {
                fixed: live.repair.appliedFixes.length > 0
                  ? t('labPanel.copilot.dfmAutoFixed', { count: live.repair.appliedFixes.length })
                  : '',
              })
            : t('labPanel.copilot.dfmViolations', { count: live.violations.length })}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {COPILOT_PROMPT_PRESETS.map(p => (
          <Button
            key={p.id}
            type="button"
            size="xs"
            variant={prompt === p.prompt ? 'secondary' : 'outline'}
            onClick={() => applyPreset(p.prompt)}
          >
            {p.label}
          </Button>
        ))}
        <Button
          type="button"
          size="xs"
          variant={!autoFix ? 'secondary' : 'outline'}
          onClick={() => toggleDfmFix(false)}
        >
          {t('labPanel.copilot.rawPrompt')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={autoFix ? 'secondary' : 'outline'}
          onClick={() => toggleDfmFix(true)}
        >
          {t('labPanel.copilot.autoDfmFix')}
        </Button>
        <Button type="button" size="xs" variant="default" onClick={runBenchmark}>
          {t('labPanel.copilot.runSuite')}
        </Button>
      </div>

      <div
        style={{
          border: '1px solid var(--border-subtle, rgba(255,255,255,0.12))',
          borderRadius: 6,
          overflow: 'hidden',
          background: '#0f172a',
        }}
      >
        <img
          src={dagUri}
          alt={t('labPanel.copilot.svgAlt', { family: live.graph.family })}
          style={{ width: '100%', display: 'block' }}
        />
      </div>

      {audit && (
        <div className="kv">
          <span className="k">{t('labPanel.copilot.audit')}</span>
          <span className="v">
            {audit.qualified ? t('labPanel.common.qualified') : t('labPanel.common.failed')} · {audit.summary}
          </span>
        </div>
      )}
    </div>
  );
}
