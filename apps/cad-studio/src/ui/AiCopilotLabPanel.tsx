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
import type { StudioI18nKey } from '../i18n/studioI18n';

export interface AiCopilotLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

const COPILOT_PRESET_LABEL_KEYS: Readonly<Record<string, StudioI18nKey>> = {
  'flange-608': 'labPanel.copilot.preset.flange-608',
  'dfm-enclosure': 'labPanel.copilot.preset.dfm-enclosure',
  'cnc-plate': 'labPanel.copilot.preset.cnc-plate',
  'oring-gland': 'labPanel.copilot.preset.oring-gland',
  'l-bracket-90': 'labPanel.copilot.preset.l-bracket-90',
  'finned-heatsink': 'labPanel.copilot.preset.finned-heatsink',
  'gear-blank': 'labPanel.copilot.preset.gear-blank',
};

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
    <div className="flex flex-col gap-1.5">
      <div className="block-title mb-0">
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

      <div className="flex flex-wrap gap-1">
        {COPILOT_PROMPT_PRESETS.map(p => {
          const active = prompt === p.prompt;
          const labelKey = COPILOT_PRESET_LABEL_KEYS[p.id];
          return (
            <Button
              key={p.id}
              type="button"
              size="xs"
              variant={active ? 'secondary' : 'outline'}
              className={active ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : undefined}
              onClick={() => applyPreset(p.prompt)}
            >
              {labelKey ? t(labelKey) : p.label}
            </Button>
          );
        })}
        <Button
          type="button"
          size="xs"
          variant={!autoFix ? 'secondary' : 'outline'}
          className={!autoFix ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : undefined}
          onClick={() => toggleDfmFix(false)}
        >
          {t('labPanel.copilot.rawPrompt')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={autoFix ? 'secondary' : 'outline'}
          className={autoFix ? 'border-primary bg-primary/15 font-semibold text-[var(--studio-accent-text)]' : undefined}
          onClick={() => toggleDfmFix(true)}
        >
          {t('labPanel.copilot.autoDfmFix')}
        </Button>
        <Button type="button" size="xs" variant="default" onClick={runBenchmark}>
          {t('labPanel.copilot.runSuite')}
        </Button>
      </div>

      <div className="overflow-hidden rounded-md border border-white/12 bg-[#0f172a]">
        <img
          src={dagUri}
          alt={t('labPanel.copilot.svgAlt', { family: live.graph.family })}
          className="block w-full"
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
