import { useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  OPEN_CAD_SCRIPTING_PRESETS,
  runOpenCadScriptingSuite,
  type OpenCadScriptingPreset,
  type OpenCadScriptingSuiteResult,
} from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';

export interface OpenCadScriptingLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

const PRESET_LIST: readonly OpenCadScriptingPreset[] = ['qrd-skyline', 'radial-wave', 'high-relief'];

export function OpenCadScriptingLabPanel({ onCommit }: OpenCadScriptingLabPanelProps) {
  const t = useStudioT();
  const [preset, setPreset] = useState<OpenCadScriptingPreset>('qrd-skyline');
  const [result, setResult] = useState<OpenCadScriptingSuiteResult | null>(null);

  const runSuite = (nextPreset: OpenCadScriptingPreset) => {
    const out = runOpenCadScriptingSuite(nextPreset);
    setPreset(nextPreset);
    setResult(out);
    onCommit(out.doc, true);
  };

  const svgDataUri = result
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.graphSvg)}`
    : null;

  return (
    <div className="flex flex-col gap-2.5" data-cad-panel="node-graph-scripting">
      <div className="flex flex-col gap-2">
        <InspectorSection title={t('labPanel.scripting.title')}>
          <div className="flex flex-wrap gap-1">
            {PRESET_LIST.map((id) => (
              <Button
                key={id}
                type="button"
                size="xs"
                variant={preset === id ? 'secondary' : 'outline'}
                onClick={() => runSuite(id)}
              >
                {OPEN_CAD_SCRIPTING_PRESETS[id].label}
              </Button>
            ))}
            <Button type="button" size="xs" variant="default" onClick={() => runSuite(preset)}>
              {t('labPanel.scripting.runSuite')}
            </Button>
          </div>

          {result && (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('labPanel.scripting.visualGraph')}
                  value={t('labPanel.scripting.visualGraphValue', { nodes: result.totalNodes, solids: result.solidCount })}
                />
                <MetricCard label={t('labPanel.scripting.dirtyCache')} value={`${result.frameDragMs.toFixed(2)} ms`} />
                <MetricCard
                  label={t('labPanel.scripting.tsSync')}
                  value={result.tsRoundTripMatch ? t('labPanel.scripting.tsSyncOk', { lines: result.tsLineCount }) : t('labPanel.scripting.tsSyncMismatch')}
                />
                <MetricCard
                  label={t('labPanel.scripting.sandboxGuard')}
                  value={t('labPanel.scripting.sandboxBlocked', { count: result.sandboxBlockedCount })}
                />
              </MetricGrid>

              {svgDataUri && (
                <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)]">
                  <img
                    src={svgDataUri}
                    alt={t('labPanel.scripting.svgAlt')}
                    className="block w-full h-auto"
                  />
                </div>
              )}
            </>
          )}
        </InspectorSection>
      </div>
    </div>
  );
}
