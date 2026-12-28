import { useEffect, useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { FieldRow } from '@/components/ui/fields';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PanelCard, PanelHeader, StatusBanner } from '@/components/ui/panel';
import {
  computeVCarveCutWidthMm,
  formatVCarvePlanJson,
  listVCarveTextSources,
  planVCarveFromText,
  type VCarveToolpathPlan,
  type VCarveValidationError,
} from '../cam/vcarveFlow';
import { validateVCarveInlineInputs } from '../cam/camCutParamValidation';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface VCarvePlannerCardProps {
  readonly doc: StudioDoc;
}

function downloadJson(filename: string, jsonText: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * V-Carve planner card in the Manufacture CAM tab:
 * pre-selects document text sources, validates exploded contours & V-bit geometry,
 * computes analytic surface cut width, invalidates stale plans on edit, and exports plan JSON.
 */
export function VCarvePlannerCard({ doc }: VCarvePlannerCardProps) {
  const t = useStudioT();
  const sources = useMemo(() => listVCarveTextSources(doc), [doc]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>(sources[0]?.id ?? '');
  const [contourCountText, setContourCountText] = useState<string>(
    String(Math.max(0, sources[0]?.contourCount ?? 0)),
  );
  const [bitAngleText, setBitAngleText] = useState<string>('90');
  const [maxDepthText, setMaxDepthText] = useState<string>('2');
  const [feedRateText, setFeedRateText] = useState<string>('600');
  const [plan, setPlan] = useState<VCarveToolpathPlan | null>(null);
  const [errors, setErrors] = useState<readonly VCarveValidationError[]>([]);

  useEffect(() => {
    if (sources.length === 0) {
      setSelectedSourceId('');
      setPlan(null);
      return;
    }
    if (!sources.some(source => source.id === selectedSourceId)) {
      const first = sources[0]!;
      setSelectedSourceId(first.id);
      setContourCountText(String(first.contourCount));
      setPlan(null);
      setErrors([]);
    }
  }, [sources, selectedSourceId]);

  const invalidate = () => {
    setPlan(null);
    setErrors([]);
  };

  const inlineValidation = useMemo(
    () => validateVCarveInlineInputs({ bitAngleText, maxDepthText, feedRateText }),
    [bitAngleText, maxDepthText, feedRateText],
  );
  const inlineErrors = useMemo(
    () => [
      inlineValidation.bitAngleError,
      inlineValidation.maxDepthError,
      inlineValidation.feedRateError,
    ].filter((e): e is NonNullable<typeof e> => e !== null),
    [inlineValidation],
  );
  const previewDepth = Number(maxDepthText);
  const previewAngle = Number(bitAngleText);
  const liveCutWidthMm = inlineValidation.valid
    && Number.isFinite(previewDepth)
    && previewDepth > 0
    && Number.isFinite(previewAngle)
    && previewAngle > 5
    && previewAngle < 170
    ? computeVCarveCutWidthMm(previewDepth, previewAngle)
    : null;

  const handlePlan = () => {
    const result = planVCarveFromText({
      sourceTextNodeId: selectedSourceId,
      explodedContourCount: Number(contourCountText),
      bitAngleDeg: Number(bitAngleText),
      maxDepthMm: Number(maxDepthText),
      feedRateMmMin: feedRateText.trim() === '' ? undefined : Number(feedRateText),
    });
    if (!result.ok) {
      setPlan(null);
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setPlan(result.plan);
  };

  const handleReset = () => {
    const first = sources[0];
    setSelectedSourceId(first?.id ?? '');
    setContourCountText(String(Math.max(0, first?.contourCount ?? 0)));
    setBitAngleText('90');
    setMaxDepthText('2');
    setFeedRateText('600');
    invalidate();
  };

  const handleExport = () => {
    if (!plan) return;
    downloadJson(`vcarve-plan-${plan.sourceTextNodeId}.json`, formatVCarvePlanJson(plan));
  };

  return (
    <PanelCard className="flex flex-col gap-2" data-vcarve-planner="true" aria-label={t('cam.vcarve.title')}>
      <PanelHeader title={t('cam.vcarve.title')} />
      <p className="text-[12px] leading-snug text-muted-foreground">{t('cam.vcarve.hint')}</p>

      {sources.length === 0 ? (
        <StatusBanner tone="warn" data-vcarve-disabled-reason="true">
          {t('cam.vcarve.noTextNode')}
        </StatusBanner>
      ) : (
        <FieldRow label={t('cam.vcarve.textNode')}>
          <Select
            value={selectedSourceId}
            onValueChange={nextId => {
              setSelectedSourceId(nextId);
              const matched = sources.find(source => source.id === nextId);
              if (matched) setContourCountText(String(matched.contourCount));
              invalidate();
            }}
          >
            <SelectTrigger aria-label={t('cam.vcarve.textNode')} className="h-7 w-full max-w-[180px] text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sources.map(source => (
                <SelectItem key={source.id} value={source.id}>
                  {source.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldRow>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('cam.vcarve.contours')}</span>
          <Input
            type="number"
            min={0}
            step={1}
            aria-label={t('cam.vcarve.contours')}
            value={contourCountText}
            onChange={e => {
              setContourCountText(e.target.value);
              invalidate();
            }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('cam.vcarve.bitAngle')}</span>
          <Input
            type="number"
            min={6}
            max={169}
            step={1}
            aria-label={t('cam.vcarve.bitAngle')}
            aria-invalid={inlineValidation.bitAngleError ? true : undefined}
            value={bitAngleText}
            onChange={e => {
              setBitAngleText(e.target.value);
              invalidate();
            }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('cam.vcarve.maxDepth')}</span>
          <Input
            type="number"
            min={0.1}
            step={0.1}
            aria-label={t('cam.vcarve.maxDepth')}
            aria-invalid={inlineValidation.maxDepthError ? true : undefined}
            value={maxDepthText}
            onChange={e => {
              setMaxDepthText(e.target.value);
              invalidate();
            }}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[12px] text-muted-foreground">
          <span>{t('cam.vcarve.feedRate')}</span>
          <Input
            type="number"
            min={1}
            step={50}
            aria-label={t('cam.vcarve.feedRate')}
            aria-invalid={inlineValidation.feedRateError ? true : undefined}
            value={feedRateText}
            onChange={e => {
              setFeedRateText(e.target.value);
              invalidate();
            }}
          />
        </label>
      </div>

      {liveCutWidthMm !== null && (
        <div className="font-mono text-[12px] text-muted-foreground">
          {t('cam.vcarve.cutWidthPreview', { width: liveCutWidthMm })}
        </div>
      )}

      {inlineErrors.length > 0 && (
        <ul className="flex flex-col gap-1 text-[12px] text-destructive" role="alert" data-vcarve-inline-error="true">
          {inlineErrors.map(err => (
            <li key={err.key}>{t(err.key, err.params ? { ...err.params } : undefined)}</li>
          ))}
        </ul>
      )}

      {errors.length > 0 && (
        <ul className="flex flex-col gap-1 text-[12px] text-destructive" role="alert">
          {errors
            .filter(err => !inlineErrors.some(ie => ie.key === err.key))
            .map(err => (
              <li key={err.key}>{t(err.key, err.params ? { ...err.params } : undefined)}</li>
            ))}
        </ul>
      )}

      {plan && (
        <StatusBanner tone="ok" data-vcarve-plan-ready="true">
          {t('cam.vcarve.readySummary', {
            contours: plan.contourCount,
            angle: plan.bitAngleDeg,
            depth: plan.maxDepthMm,
            width: plan.maxCutWidthMm,
            feed: plan.feedRateMmMin,
          })}
        </StatusBanner>
      )}

      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={sources.length === 0 || !inlineValidation.valid}
          onClick={handlePlan}
        >
          {t('cam.vcarve.planButton')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleReset}
        >
          {t('cam.vcarve.resetButton')}
        </Button>
        {plan && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={handleExport}
          >
            {t('cam.vcarve.exportJson')}
          </Button>
        )}
      </div>
    </PanelCard>
  );
}
