import type { MutableRefObject } from 'react';
import type { SketchTool } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { CanvasVectorTool } from '../../sketch/canvasVectorNetwork';
import type { ModifyInlinePillKind } from '../../sketch/sketchToolDockModel';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import {
  ACTIVE_SEG_CLS,
  IDLE_SEG_CLS,
  MIN_SKETCH_FILLET_RADIUS_MM,
  createFilletRadiusKeyBlurHandlers,
  isValidSketchFilletRadiusInput,
} from './sketchDockHelpers';

export interface SketchDockCornerAndTransformPillsProps {
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly activeModifyPill: ModifyInlinePillKind;
  readonly setActiveModifyPill: (next: ModifyInlinePillKind | ((cur: ModifyInlinePillKind) => ModifyInlinePillKind)) => void;
  readonly cornerBlendKind: 'fillet' | 'chamfer';
  readonly onChangeCornerBlendKind?: (kind: 'fillet' | 'chamfer') => void;
  readonly filletRadiusMm: number;
  readonly filletRadiusInput: string;
  readonly setFilletRadiusInput: (next: string) => void;
  readonly filletSkipNextBlurRef: MutableRefObject<boolean>;
  readonly onChangeFilletRadiusMm?: (radiusMm: number) => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly offsetDistInput: string;
  readonly setOffsetDistInput: (next: string) => void;
  readonly offsetDir: 'outward' | 'inward';
  readonly setOffsetDir: (next: 'outward' | 'inward') => void;
  readonly onApplyOffsetSubmit: () => void;
  readonly mirrorAssociative: boolean;
  readonly onToggleMirrorAssociative?: () => void;
  readonly mirrorAxisMode: 'bounds' | 'origin-y' | 'origin-x' | 'pick-line';
  readonly onChangeMirrorAxisMode?: (mode: 'bounds' | 'origin-y' | 'origin-x' | 'pick-line') => void;
  readonly hasPickedMirrorAxisLine: boolean;
  readonly onApplyModifyMirror?: (action: 'mirror-h' | 'mirror-v' | 'flip-h' | 'flip-v') => void;
  readonly outlineThicknessInput: string;
  readonly setOutlineThicknessInput: (next: string) => void;
  readonly outlineCap: 'round' | 'flat';
  readonly setOutlineCap: (next: 'round' | 'flat') => void;
  readonly outlineJoin: 'round' | 'miter';
  readonly setOutlineJoin: (next: 'round' | 'miter') => void;
  readonly onApplyOutlineStrokeSubmit: () => void;
}

export function SketchDockCornerAndTransformPills({
  activeCanvasMode,
  activeModifyPill,
  setActiveModifyPill,
  cornerBlendKind,
  onChangeCornerBlendKind,
  filletRadiusMm,
  filletRadiusInput,
  setFilletRadiusInput,
  filletSkipNextBlurRef,
  onChangeFilletRadiusMm,
  onSelectSketchTool,
  onChangeCanvasMode,
  offsetDistInput,
  setOffsetDistInput,
  offsetDir,
  setOffsetDir,
  onApplyOffsetSubmit,
  mirrorAssociative,
  onToggleMirrorAssociative,
  mirrorAxisMode,
  onChangeMirrorAxisMode,
  hasPickedMirrorAxisLine,
  onApplyModifyMirror,
  outlineThicknessInput,
  setOutlineThicknessInput,
  outlineCap,
  setOutlineCap,
  outlineJoin,
  setOutlineJoin,
  onApplyOutlineStrokeSubmit,
}: SketchDockCornerAndTransformPillsProps) {
  const t = useStudioT();

  return (
    <>
      {/* Interactive 2D Corner Fillet / Chamfer Pill (`F` shortcut — UX Overhaul #3, #1590) */}
      {activeCanvasMode === 'fillet' && (
        <div
          className="pointer-events-auto mt-1 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t(cornerBlendKind === 'chamfer' ? 'sketch.modify.chamfer' : 'sketch.modify.fillet')}
          data-sketch-corner-mode={cornerBlendKind}
          data-sketch-fillet-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          {onChangeCornerBlendKind && (
            <div className="flex items-center gap-0.5 rounded-full border border-border/70 bg-background/80 p-0.5" role="radiogroup">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                role="radio"
                aria-checked={cornerBlendKind === 'fillet'}
                data-sketch-corner-mode-fillet="true"
                className={`h-[24px] rounded-full px-2 text-[12px] ${
                  cornerBlendKind === 'fillet'
                    ? 'border border-primary bg-primary/20 font-semibold text-[var(--studio-accent-text)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => onChangeCornerBlendKind('fillet')}
              >
                {t('sketch.modify.filletShort')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                role="radio"
                aria-checked={cornerBlendKind === 'chamfer'}
                data-sketch-corner-mode-chamfer="true"
                className={`h-[24px] rounded-full px-2 text-[12px] ${
                  cornerBlendKind === 'chamfer'
                    ? 'border border-primary bg-primary/20 font-semibold text-[var(--studio-accent-text)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => onChangeCornerBlendKind('chamfer')}
              >
                {t('sketch.modify.chamferShort')}
              </Button>
            </div>
          )}
          <span className="text-[12px] font-medium text-muted-foreground">
            {t(cornerBlendKind === 'chamfer' ? 'sketch.modify.chamferDistance' : 'sketch.constraints.radius')}
          </span>
          {(() => {
            const filletRadiusInvalid = !isValidSketchFilletRadiusInput(filletRadiusInput);
            const filletHandlers = createFilletRadiusKeyBlurHandlers({
              skipNextBlurRef: filletSkipNextBlurRef,
              fallbackMm: filletRadiusMm,
              setInput: setFilletRadiusInput,
              onChangeRadius: onChangeFilletRadiusMm,
            });
            return (
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min="0.25"
                  step="0.5"
                  value={filletRadiusInput}
                  aria-invalid={filletRadiusInvalid ? true : undefined}
                  onFocus={() => filletHandlers.resetSkip()}
                  onChange={e => {
                    filletHandlers.resetSkip();
                    const raw = e.target.value;
                    setFilletRadiusInput(raw);
                    const parsed = Number(raw.trim());
                    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= MIN_SKETCH_FILLET_RADIUS_MM) {
                      onChangeFilletRadiusMm?.(parsed);
                    }
                  }}
                  onKeyDown={e => filletHandlers.onKeyDown(e)}
                  onBlur={e => filletHandlers.onBlur(e)}
                  className={`h-[28px] w-16 px-2 text-center font-mono text-[13px] ${
                    filletRadiusInvalid ? 'border-destructive text-destructive focus-visible:ring-destructive/40' : ''
                  }`}
                  aria-label={t(cornerBlendKind === 'chamfer' ? 'sketch.modify.chamferDistance' : 'sketch.constraints.radius')}
                  data-sketch-fillet-radius-input="true"
                />
                {filletRadiusInvalid && (
                  <span role="alert" className="text-[11px] font-medium text-destructive whitespace-nowrap" data-sketch-fillet-error="true">
                    {t('sketch.modify.filletInvalidHint')}
                  </span>
                )}
              </div>
            );
          })()}
          <span className="font-mono text-[12px] text-muted-foreground">mm</span>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          {[2, 4, 6, 10].map(preset => {
            const activePreset = Math.abs(filletRadiusMm - preset) < 1e-4;
            return (
              <Button
                key={preset}
                type="button"
                size="xs"
                variant="outline"
                aria-pressed={activePreset}
                className={`h-[26px] rounded-full px-2 font-mono text-[12px] ${
                  activePreset
                    ? 'border-primary bg-primary/15 text-foreground'
                    : 'border-border/70 text-muted-foreground hover:text-foreground'
                }`}
                data-sketch-fillet-preset={String(preset)}
                onClick={() => {
                  setFilletRadiusInput(String(preset));
                  onChangeFilletRadiusMm?.(preset);
                }}
              >
                {cornerBlendKind === 'chamfer' ? 'C' : 'R'}{preset}
              </Button>
            );
          })}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] w-[28px] rounded-full px-0 text-[13px] text-muted-foreground"
            aria-label={t('sketch.modify.pill.close')}
            data-sketch-fillet-pill-close="true"
            onClick={() => {
              onSelectSketchTool('select');
              onChangeCanvasMode(null);
            }}
          >
            ×
          </Button>
        </div>
      )}

      {/* Inline Modify Action Pill: Offset */}
      {activeModifyPill === 'offset' && (() => {
        const rawOffsetVal = Number.parseFloat(offsetDistInput);
        const offsetDistInvalid = !Number.isFinite(rawOffsetVal) || Math.abs(rawOffsetVal) < 1e-6;
        const effectiveOffsetDir: 'outward' | 'inward' =
          Number.isFinite(rawOffsetVal) && rawOffsetVal < 0
            ? (offsetDir === 'inward' ? 'outward' : 'inward')
            : offsetDir;
        return (
          <div
            className="pointer-events-auto mt-1 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
            role="toolbar"
            aria-label={t('sketch.modify.offset')}
            data-sketch-modify-pill="offset"
            onPointerDown={e => e.stopPropagation()}
          >
            <span className="text-[12px] font-medium text-muted-foreground">{t('sketch.modify.pill.distance')}</span>
            <Input
              type="number"
              step="0.5"
              value={offsetDistInput}
              aria-invalid={offsetDistInvalid ? true : undefined}
              onChange={e => setOffsetDistInput(e.target.value)}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onApplyOffsetSubmit();
                }
              }}
              className={`h-[28px] w-16 px-2 text-center font-mono text-[13px] ${
                offsetDistInvalid ? 'border-destructive text-destructive focus-visible:ring-destructive/40' : ''
              }`}
              aria-label={t('sketch.modify.pill.distance')}
              data-sketch-offset-distance-input="true"
            />
            <span className="font-mono text-[12px] text-muted-foreground">mm</span>
            {offsetDistInvalid && (
              <span role="alert" className="text-[11px] font-medium text-destructive whitespace-nowrap" data-sketch-offset-error="true">
                {t('sketch.modify.offsetInvalidHint')}
              </span>
            )}
            <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className={`h-[28px] rounded-full px-2.5 text-[12.5px] ${effectiveOffsetDir === 'outward' ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              aria-pressed={effectiveOffsetDir === 'outward'}
              data-sketch-offset-dir="outward"
              onClick={() => {
                setOffsetDir('outward');
                if (Number.isFinite(rawOffsetVal) && rawOffsetVal < 0) setOffsetDistInput(String(Math.abs(rawOffsetVal)));
              }}
            >
              {t('sketch.modify.pill.outward')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className={`h-[28px] rounded-full px-2.5 text-[12.5px] ${effectiveOffsetDir === 'inward' ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              aria-pressed={effectiveOffsetDir === 'inward'}
              data-sketch-offset-dir="inward"
              onClick={() => {
                setOffsetDir('inward');
                if (Number.isFinite(rawOffsetVal) && rawOffsetVal < 0) setOffsetDistInput(String(Math.abs(rawOffsetVal)));
              }}
            >
              {t('sketch.modify.pill.inward')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="default"
              aria-disabled={offsetDistInvalid ? true : undefined}
              className={`h-[28px] rounded-full px-3 text-[12.5px] font-medium ${offsetDistInvalid ? 'opacity-70' : ''}`}
              data-sketch-offset-apply="true"
              onClick={onApplyOffsetSubmit}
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
        );
      })()}

      {/* Inline Modify Action Pill: Mirror + Associative Link Toggle (Stage 2.1) */}
      {activeModifyPill === 'mirror' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.mirror')}
          data-sketch-modify-pill="mirror"
        >
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={mirrorAssociative}
            data-sketch-mirror-associative="true"
            className={`h-[28px] rounded-full px-2.5 text-[12px] ${mirrorAssociative ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            onClick={() => onToggleMirrorAssociative?.()}
          >
            ⫰ {t('sketch.modify.pill.associative')}
          </Button>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <div className="flex items-center gap-0.5 rounded-full border border-border/70 bg-background/60 p-0.5" role="group" aria-label={t('sketch.modify.pill.mirrorAxisGroup')}>
            {([
              { id: 'bounds', labelKey: 'sketch.modify.pill.mirrorAxisBounds' },
              { id: 'origin-y', labelKey: 'sketch.modify.pill.mirrorAxisOriginY' },
              { id: 'origin-x', labelKey: 'sketch.modify.pill.mirrorAxisOriginX' },
              { id: 'pick-line', labelKey: 'sketch.modify.pill.mirrorAxisPickLine' },
            ] as const).map(opt => (
              <Button
                key={opt.id}
                type="button"
                size="xs"
                variant="ghost"
                aria-pressed={mirrorAxisMode === opt.id}
                data-sketch-mirror-axis={opt.id}
                className={`h-[24px] rounded-full px-2 text-[12px] ${mirrorAxisMode === opt.id ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
                onClick={() => onChangeMirrorAxisMode?.(opt.id)}
              >
                {t(opt.labelKey)}
                {opt.id === 'pick-line' && hasPickedMirrorAxisLine ? ' ✓' : ''}
              </Button>
            ))}
          </div>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[28px] rounded-full px-2.5 text-[12.5px]"
            data-sketch-mirror-action="mirror-h"
            onClick={() => onApplyModifyMirror?.('mirror-h')}
          >
            {t('sketch.modify.pill.mirrorH')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[28px] rounded-full px-2.5 text-[12.5px]"
            data-sketch-mirror-action="mirror-v"
            onClick={() => onApplyModifyMirror?.('mirror-v')}
          >
            {t('sketch.modify.pill.mirrorV')}
          </Button>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] rounded-full px-2.5 text-[12.5px]"
            data-sketch-mirror-action="flip-h"
            onClick={() => onApplyModifyMirror?.('flip-h')}
          >
            {t('sketch.modify.pill.flipH')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-[28px] rounded-full px-2.5 text-[12.5px]"
            data-sketch-mirror-action="flip-v"
            onClick={() => onApplyModifyMirror?.('flip-v')}
          >
            {t('sketch.modify.pill.flipV')}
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

      {/* Stage 1.5: Outline Stroke Inline Pill (Thickness mm + Round/Flat Cap + Round/Miter Join) */}
      {activeModifyPill === 'outline-stroke' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.outlineStroke')}
          data-sketch-modify-pill="outline-stroke"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-medium text-muted-foreground">{t('sketch.outline.width')}</span>
          <Input
            type="number"
            min="0.2"
            step="0.5"
            value={outlineThicknessInput}
            onChange={e => setOutlineThicknessInput(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                onApplyOutlineStrokeSubmit();
              }
            }}
            className="h-[28px] w-14 px-2 text-center font-mono text-[12.5px]"
            aria-label={t('sketch.outline.width')}
            data-sketch-outline-thickness-input="true"
          />
          <span className="font-mono text-[12px] text-muted-foreground">mm</span>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          {(['round', 'flat'] as const).map(cap => (
            <Button
              key={cap}
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={outlineCap === cap}
              data-sketch-outline-cap={cap}
              className={`h-[27px] rounded-full px-2.5 text-[12px] ${outlineCap === cap ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              onClick={() => setOutlineCap(cap)}
            >
              {t(cap === 'round' ? 'sketch.outline.capRound' : 'sketch.outline.capFlat')}
            </Button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          {(['round', 'miter'] as const).map(join => (
            <Button
              key={join}
              type="button"
              size="xs"
              variant="ghost"
              aria-pressed={outlineJoin === join}
              data-sketch-outline-join={join}
              className={`h-[27px] rounded-full px-2.5 text-[12px] ${outlineJoin === join ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
              onClick={() => setOutlineJoin(join)}
            >
              {t(join === 'round' ? 'sketch.outline.joinRound' : 'sketch.outline.joinMiter')}
            </Button>
          ))}
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[28px] rounded-full px-3 text-[12.5px] font-medium"
            data-sketch-outline-apply="true"
            onClick={onApplyOutlineStrokeSubmit}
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
