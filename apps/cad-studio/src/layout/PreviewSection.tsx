import { Suspense, lazy, type ComponentProps } from 'react';
import { annotationCounts, printPreviewSummary } from '../app/previewStatus';
import type { AnalysisPanel as AnalysisPanelType } from '../viewport/AnalysisPanel';
import type { CamPanel as CamPanelType } from '../viewport/CamPanel';
import type { ClearancePanel as ClearancePanelType } from '../viewport/ClearancePanel';
import type { PrintPanel as PrintPanelType } from '../viewport/PrintPanel';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { DockSection } from './DockSection';

const AnalysisPanel = lazy(() => import('../viewport/AnalysisPanel').then(m => ({ default: m.AnalysisPanel })));
const CamPanel = lazy(() => import('../viewport/CamPanel').then(m => ({ default: m.CamPanel })));
const ClearancePanel = lazy(() => import('../viewport/ClearancePanel').then(m => ({ default: m.ClearancePanel })));
const PrintPanel = lazy(() => import('../viewport/PrintPanel').then(m => ({ default: m.PrintPanel })));

/** The viewport's previews: one at a time (G12c). */
export type PreviewMode = 'none' | 'cnc' | 'print' | 'clearance' | 'analysis';
export const PREVIEW_MODES: { id: PreviewMode; label: string; labelKey: StudioI18nKey }[] = [
  { id: 'none', label: 'None', labelKey: 'display.mode.none' },
  { id: 'cnc', label: 'CNC', labelKey: 'display.mode.cnc' },
  { id: 'print', label: 'Print', labelKey: 'display.mode.print' },
  { id: 'clearance', label: 'Clearance', labelKey: 'display.mode.clearance' },
  { id: 'analysis', label: 'Analysis', labelKey: 'display.mode.analysis' },
];

interface AnnotationPreview {
  enabled: boolean;
  onEnabledChange(enabled: boolean): void;
  reason?: string;
  error: string | null;
  busy: boolean;
  items: readonly { id: string; text: readonly string[] }[] | null;
  sheetOnly?: number;
  selected: string | null;
}

interface PreviewSectionProps {
  mode: PreviewMode;
  onMode(mode: PreviewMode): void;
  print: ComponentProps<typeof PrintPanelType>;
  cam: ComponentProps<typeof CamPanelType>;
  clearance: ComponentProps<typeof ClearancePanelType>;
  analysis: ComponentProps<typeof AnalysisPanelType>;
  annotations: AnnotationPreview;
}

/** The selected preview owns the contents. Suspended annotations remain visible when collapsed. */
export function PreviewSection({ mode, onMode, print, cam, clearance, analysis, annotations }: PreviewSectionProps) {
  const t = useStudioT();
  const modeSpec = PREVIEW_MODES.find(m => m.id === mode);
  const label = modeSpec ? t(modeSpec.labelKey) : t('display.mode.none');
  const summary = mode === 'print' ? printPreviewSummary(print.reason, print.state.stage, print.state.error) : label;
  const panel = mode === 'print' ? <PrintPanel {...print} />
    : mode === 'cnc' ? <CamPanel {...cam} />
    : mode === 'clearance' ? <ClearancePanel {...clearance} />
    : mode === 'analysis' ? <AnalysisPanel {...analysis} />
    : null;
  const overlayStatus = annotations.enabled && <div role="status" className="overlay-status">
    {annotations.reason ?? annotations.error ?? (annotations.busy || annotations.sheetOnly === undefined
      ? t('display.annotationsPending')
      : `${annotationCounts(annotations.items?.length ?? 0, annotations.sheetOnly)}${annotations.selected ? ` · ${annotations.items?.find(item => item.id === annotations.selected)?.text.join(' ') ?? ''}` : ''}`)}
  </div>;
  return (
    <DockSection
      id="preview"
      title={t('display.previewTitle')}
      summary={summary}
      summaryCollapsedOnly
      status={annotations.reason ? overlayStatus : undefined}
    >
      <ToggleGroup
        type="single"
        value={mode}
        onValueChange={v => onMode((v || 'none') as PreviewMode)}
        aria-label={t('display.previewModeAria')}
        className="preview-modes w-full flex-nowrap"
      >
        {PREVIEW_MODES.map(m => {
          const itemLabel = t(m.labelKey);
          return (
            <ToggleGroupItem
              key={m.id}
              value={m.id}
              aria-label={`${t('display.previewModeAria')}: ${itemLabel}`}
              className="flex-1 px-1.5 text-[12px]"
            >
              {itemLabel}
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {mode !== 'none' && (
        <div data-preview-active-panel={mode}>
          <Suspense fallback={null}>{panel}</Suspense>
        </div>
      )}
      <label className="insp-annotation-row text-[12.5px]" data-preview-pmi-row="true" title={t('display.annotationsTip')}>
        <span>{t('display.annotations3d')}</span>
        <input
          type="checkbox"
          checked={annotations.enabled}
          aria-label={t('display.annotations3d')}
          onChange={event => annotations.onEnabledChange(event.target.checked)}
        />
      </label>
      {!annotations.reason && overlayStatus}
    </DockSection>
  );
}
