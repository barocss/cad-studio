import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Project3DMode } from '../../sketch/project3dToSketch';
import type { Sketch2DBlendConfig } from '../../sketch/sketch2dBlend';
import type { ModifyInlinePillKind } from '../../sketch/sketchToolDockModel';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import {
  ACTIVE_SEG_CLS,
  IDLE_SEG_CLS,
  type Pattern2DPillConfig,
} from './sketchDockHelpers';

export interface SketchDockPatternAndAdvancePillsProps {
  readonly activeModifyPill: ModifyInlinePillKind;
  readonly setActiveModifyPill: (next: ModifyInlinePillKind | ((cur: ModifyInlinePillKind) => ModifyInlinePillKind)) => void;
  readonly patternDraft: Pattern2DPillConfig;
  readonly updatePatternDraft: (patch: Partial<Pattern2DPillConfig>) => void;
  readonly onApplyPattern2D?: (config: Pattern2DPillConfig) => void;
  readonly project3DMode: Project3DMode;
  readonly onChangeProject3DMode?: (mode: Project3DMode) => void;
  readonly project3DConstruction: boolean;
  readonly onToggleProject3DConstruction?: () => void;
  readonly onApplyProject3D?: () => void;
  readonly blendDraft: Sketch2DBlendConfig;
  readonly updateBlendDraft: (patch: Partial<Sketch2DBlendConfig>) => void;
  readonly onApplyBlend2D?: (config: Sketch2DBlendConfig) => void;
}

export function SketchDockPatternAndAdvancePills({
  activeModifyPill,
  setActiveModifyPill,
  patternDraft,
  updatePatternDraft,
  onApplyPattern2D,
  project3DMode,
  onChangeProject3DMode,
  project3DConstruction,
  onToggleProject3DConstruction,
  onApplyProject3D,
  blendDraft,
  updateBlendDraft,
  onApplyBlend2D,
}: SketchDockPatternAndAdvancePillsProps) {
  const t = useStudioT();

  return (
    <>
      {/* Stage 2.1: Interactive 2D Linear & Circular Sketch Pattern Pill (`⇧G`) */}
      {activeModifyPill === 'pattern' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.pattern')}
          data-sketch-modify-pill="pattern"
          onPointerDown={e => e.stopPropagation()}
        >
          {(['linear', 'circular'] as const).map(m => (
            <Button
              key={m}
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={patternDraft.mode === m}
              data-sketch-pattern-mode={m}
              className={`h-[27px] rounded-full px-2.5 text-[12px] ${patternDraft.mode === m ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              onClick={() => updatePatternDraft({ mode: m })}
            >
              {t(m === 'linear' ? 'sketch.pattern.linear' : 'sketch.pattern.circular')}
            </Button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <label className="flex items-center gap-1">
            <span className="text-muted-foreground">×</span>
            <Input
              type="number"
              min="2"
              max="64"
              step="1"
              value={String(patternDraft.count)}
              onChange={e => {
                const v = Math.max(2, Math.min(64, Math.round(Number(e.target.value) || 2)));
                updatePatternDraft({ count: v });
              }}
              onKeyDown={e => e.stopPropagation()}
              className="h-[27px] w-12 px-1.5 text-center font-mono text-[12.5px]"
              aria-label={t('sketch.pattern.count')}
              data-sketch-pattern-count="true"
            />
          </label>
          {patternDraft.mode === 'linear' ? (
            <>
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">ΔX</span>
                <Input
                  type="number"
                  step="1"
                  value={String(patternDraft.dxMm)}
                  onChange={e => updatePatternDraft({ dxMm: Number(e.target.value) || 0 })}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-14 px-1.5 text-center font-mono text-[12.5px]"
                  aria-label={t('sketch.pattern.dx')}
                  data-sketch-pattern-dx="true"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="whitespace-nowrap text-muted-foreground">×Y</span>
                <Input
                  type="number"
                  min="1"
                  max="64"
                  step="1"
                  value={String(patternDraft.countY)}
                  onChange={e => updatePatternDraft({ countY: Math.max(1, Math.min(64, Math.round(Number(e.target.value) || 1))) })}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-12 px-1.5 text-center font-mono text-[12.5px]"
                  aria-label={t('sketch.pattern.countY')}
                  data-sketch-pattern-county="true"
                />
              </label>
              {patternDraft.countY > 1 && (
                <label className="flex items-center gap-1">
                  <span className="text-muted-foreground">ΔY</span>
                  <Input
                    type="number"
                    step="1"
                    value={String(patternDraft.dyMm)}
                    onChange={e => updatePatternDraft({ dyMm: Number(e.target.value) || 0 })}
                    onKeyDown={e => e.stopPropagation()}
                    className="h-[27px] w-14 px-1.5 text-center font-mono text-[12.5px]"
                    aria-label={t('sketch.pattern.dy')}
                    data-sketch-pattern-dy="true"
                  />
                </label>
              )}
            </>
          ) : (
            <>
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">∠</span>
                <Input
                  type="number"
                  step="15"
                  value={String(patternDraft.totalAngleDeg)}
                  onChange={e => updatePatternDraft({ totalAngleDeg: Number(e.target.value) || 360 })}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-16 px-1.5 text-center font-mono text-[12.5px]"
                  aria-label={t('sketch.pattern.angle')}
                  data-sketch-pattern-angle="true"
                />
                <span className="font-mono text-[12px] text-muted-foreground">°</span>
              </label>
              <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">X</span>
                <Input
                  type="number"
                  step="1"
                  value={String(patternDraft.centerX ?? 0)}
                  onChange={e => {
                    const parsed = Number(e.target.value);
                    updatePatternDraft({ centerX: Number.isFinite(parsed) ? parsed : 0 });
                  }}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-14 px-1.5 text-center font-mono text-[12.5px]"
                  aria-label={t('sketch.pattern.centerX')}
                  data-sketch-pattern-center-x="true"
                />
              </label>
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">Y</span>
                <Input
                  type="number"
                  step="1"
                  value={String(patternDraft.centerY ?? 0)}
                  onChange={e => {
                    const parsed = Number(e.target.value);
                    updatePatternDraft({ centerY: Number.isFinite(parsed) ? parsed : 0 });
                  }}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-14 px-1.5 text-center font-mono text-[12.5px]"
                  aria-label={t('sketch.pattern.centerY')}
                  data-sketch-pattern-center-y="true"
                />
              </label>
            </>
          )}
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[28px] rounded-full px-3 text-[12.5px] font-medium"
            data-sketch-pattern-apply="true"
            onClick={() => onApplyPattern2D?.(patternDraft)}
          >
            {t('sketch.modify.pill.apply')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] w-[28px] rounded-full px-0 text-[13px] text-muted-foreground"
            aria-label={t('sketch.modify.pill.close')}
            data-sketch-modify-pill-close="true"
            onClick={() => setActiveModifyPill(null)}
          >
            ×
          </Button>
        </div>
      )}

      {/* Stage 2.5: Selective 3D Project / Intersect Pill (`⇧U`) */}
      {activeModifyPill === 'project-3d' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.project3d')}
          data-sketch-modify-pill="project-3d"
          onPointerDown={e => e.stopPropagation()}
        >
          {(['edges', 'face-loop', 'intersect'] as const).map(mode => (
            <Button
              key={mode}
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={project3DMode === mode}
              data-sketch-project3d-mode={mode}
              className={`h-[27px] rounded-full px-2.5 text-[12px] ${project3DMode === mode ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              onClick={() => onChangeProject3DMode?.(mode)}
            >
              {t(
                mode === 'edges'
                  ? 'sketch.project3d.edges'
                  : mode === 'face-loop'
                    ? 'sketch.project3d.faceLoop'
                    : 'sketch.project3d.intersect',
              )}
            </Button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={project3DConstruction}
            data-sketch-project3d-construction="true"
            className={`h-[27px] rounded-full px-2.5 text-[12px] ${project3DConstruction ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            onClick={() => onToggleProject3DConstruction?.()}
          >
            {t('sketch.modify.construction')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[28px] rounded-full px-3 text-[12.5px] font-medium"
            data-sketch-project3d-apply="true"
            onClick={() => onApplyProject3D?.()}
          >
            {t('sketch.modify.pill.apply')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] w-[28px] rounded-full px-0 text-[13px] text-muted-foreground"
            aria-label={t('sketch.modify.pill.close')}
            data-sketch-modify-pill-close="true"
            onClick={() => setActiveModifyPill(null)}
          >
            ×
          </Button>
        </div>
      )}

      {/* Analytic 2D Loft / Blend Inline Pill (`⇧B`) */}
      {activeModifyPill === 'blend' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.blend')}
          data-sketch-modify-pill="blend"
          onPointerDown={e => e.stopPropagation()}
        >
          {(['closed-loft', 'bridge'] as const).map(mode => (
            <Button
              key={mode}
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={blendDraft.mode === mode}
              data-sketch-blend-mode={mode}
              className={`h-[27px] rounded-full px-2.5 text-[12px] ${blendDraft.mode === mode ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              onClick={() => updateBlendDraft({ mode })}
            >
              {t(mode === 'closed-loft' ? 'sketch.blend.modeLoft' : 'sketch.blend.modeBridge')}
            </Button>
          ))}
          {blendDraft.mode === 'closed-loft' && (
            <>
              <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
              {(['tangent', 'ruled'] as const).map(cap => {
                const activeCap = (blendDraft.capStyle ?? 'tangent') === cap;
                return (
                  <Button
                    key={cap}
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-pressed={activeCap}
                    data-sketch-blend-cap={cap}
                    className={`h-[27px] rounded-full px-2.5 text-[12px] ${activeCap ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
                    onClick={() => updateBlendDraft({ capStyle: cap })}
                  >
                    {t(cap === 'tangent' ? 'sketch.blend.capTangent' : 'sketch.blend.capRuled')}
                  </Button>
                );
              })}
            </>
          )}
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={Boolean(blendDraft.keepSourcesAsConstruction)}
            data-sketch-blend-keep-guides="true"
            className={`h-[27px] rounded-full px-2.5 text-[12px] ${blendDraft.keepSourcesAsConstruction ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            onClick={() => updateBlendDraft({ keepSourcesAsConstruction: !blendDraft.keepSourcesAsConstruction })}
          >
            {t('sketch.blend.keepGuides')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[28px] rounded-full px-3 text-[12.5px] font-medium"
            data-sketch-blend-apply="true"
            onClick={() => onApplyBlend2D?.(blendDraft)}
          >
            {t('sketch.modify.pill.apply')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] w-[28px] rounded-full px-0 text-[13px] text-muted-foreground"
            aria-label={t('sketch.modify.pill.close')}
            data-sketch-modify-pill-close="true"
            onClick={() => setActiveModifyPill(null)}
          >
            ×
          </Button>
        </div>
      )}
    </>
  );
}
