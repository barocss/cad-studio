import { useEffect, useRef, useState } from 'react';
import {
  FloatingPillToolbar,
  PillToolButton,
  PillDivider,
  PillPrimaryCta,
} from '@/components/ui/toolbar-pill';
import { Icon } from './atoms';
import type { Sketch2DBlendConfig } from '../sketch/sketch2dBlend';
import {
  resolveActiveSketchDockSlot,
  resolveModifyDockIconId,
  resolveModifyDockLabelKey,
  type ModifyInlinePillKind,
} from '../sketch/sketchToolDockModel';
import { evaluateAdaptiveConstraintsForSelection } from '../sketch/constraintContextBar';
import { isConstructionActiveForSelection } from '../sketch/sketch2dTransform';
import { resolveSketchContextHintKey } from '../sketch/sketchUxV2';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatConstraintFailedHint } from '../i18n/sketchFeatureUxI18n';
import type { StudioMessageKey } from '../i18n/studioI18n';
import {
  DEFAULT_BLEND_DRAFT,
  DEFAULT_PATTERN_DRAFT,
  GEOMETRIC_CONSTRAINT_SPECS,
  shouldCancelPendingConstraintOnKeyDown,
  type Pattern2DPillConfig,
  type SketchDockFlyoutId,
  type SketchToolDockProps,
} from './sketchDock/sketchDockHelpers';
import { SketchDockDrawTools } from './sketchDock/SketchDockDrawTools';
import { SketchDockModifyAndConstraintsMenu } from './sketchDock/SketchDockModifyAndConstraintsMenu';
import { SketchDockContextBars } from './sketchDock/SketchDockContextBars';
import { SketchDockCornerAndTransformPills } from './sketchDock/SketchDockCornerAndTransformPills';
import { SketchDockPatternAndAdvancePills } from './sketchDock/SketchDockPatternAndAdvancePills';

export {
  MIN_SKETCH_FILLET_RADIUS_MM,
  commitOrRestoreSketchFilletRadius,
  createFilletRadiusKeyBlurHandlers,
  isValidSketchFilletRadiusInput,
  resolveConstraintItemClickAction,
  shouldCancelPendingConstraintOnKeyDown,
  type FilletRadiusBlurEventLike,
  type FilletRadiusKeyEventLike,
  type OutlineStrokePillConfig,
  type Pattern2DPillConfig,
  type SketchToolDockProps,
} from './sketchDock/sketchDockHelpers';

export function SketchToolDock({
  sketch,
  activeCanvasMode,
  snapStep,
  canFlatten,
  selectedCount = 0,
  selectedShapeIndices,
  isPathEditing = false,
  pathEditShapeIndex = null,
  pathEditVertexCount = 0,
  pathEditSegmentCount = 0,
  toolLocked = false,
  onToggleToolLocked,
  centerRectangleMode = false,
  onChangeCenterRectangleMode,
  regionShadeEnabled = true,
  onToggleRegionShade,
  onSelectSketchTool,
  regularPolygonSides = 6,
  onChangeRegularPolygonSides,
  onInsertRegularPolygon,
  onOpenParametricProfile,
  onChangeCanvasMode,
  onTriggerTraceImage,
  onToggleConstruction,
  onClearProfile,
  onCycleSnapStep,
  onFlatten,
  onJoinSelection,
  onOutlineStroke,
  onSliceSelection,
  onExportCleanDxf,
  onRequestFilletPathEdit,
  filletRadiusMm = 4,
  cornerBlendKind = 'fillet',
  onChangeCornerBlendKind,
  onChangeFilletRadiusMm,
  requestedModifyPill = null,
  onClearRequestedModifyPill,
  activeModifyPill: controlledModifyPill,
  onChangeActiveModifyPill,
  modifyStepHintKey = null,
  offsetDistInput: controlledOffsetDistInput,
  onChangeOffsetDistInput,
  offsetDir: controlledOffsetDir,
  onChangeOffsetDir,
  onApplyModifyOffset,
  onInvalidOffsetSubmit,
  onApplyModifyMirror,
  mirrorAssociative = true,
  onToggleMirrorAssociative,
  mirrorAxisMode = 'bounds',
  onChangeMirrorAxisMode,
  hasPickedMirrorAxisLine = false,
  inkBeautifyEnabled = true,
  onToggleInkBeautify,
  patternDraft: controlledPatternDraft,
  onChangePatternDraft,
  onApplyPattern2D,
  project3DMode = 'edges',
  onChangeProject3DMode,
  project3DConstruction = false,
  onToggleProject3DConstruction,
  onApplyProject3D,
  blendDraft: controlledBlendDraft,
  onChangeBlendDraft,
  onApplyBlend2D,
  onFinishOpenChain,
  onCloseOpenChain,
  readyToExtrude = false,
  onFinishAndExtrude,
  onApplyFloatingConstraint,
  onApplyAdaptiveConstraint,
  pendingConstraintId = null,
  onArmConstraintTool,
  onCancelPendingConstraint,
  constraintConflict = null,
  onApplyConstraintAlternative,
  onDismissConstraintConflict,
  onFinishSketch,
}: SketchToolDockProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [openFlyout, setOpenFlyout] = useState<SketchDockFlyoutId>(null);
  const [constraintHintText, setConstraintHintText] = useState<string | null>(null);
  const [internalModifyPill, setInternalModifyPill] = useState<ModifyInlinePillKind>(null);
  const activeModifyPill = controlledModifyPill !== undefined ? controlledModifyPill : internalModifyPill;
  const setActiveModifyPill = (next: ModifyInlinePillKind | ((cur: ModifyInlinePillKind) => ModifyInlinePillKind)) => {
    const resolved = typeof next === 'function' ? next(activeModifyPill) : next;
    if (onChangeActiveModifyPill) onChangeActiveModifyPill(resolved);
    else setInternalModifyPill(resolved);
  };
  const [internalOffsetDistInput, setInternalOffsetDistInput] = useState('2');
  const offsetDistInput = controlledOffsetDistInput !== undefined ? controlledOffsetDistInput : internalOffsetDistInput;
  const setOffsetDistInput = (next: string) => {
    if (onChangeOffsetDistInput) onChangeOffsetDistInput(next);
    else setInternalOffsetDistInput(next);
  };
  const [internalOffsetDir, setInternalOffsetDir] = useState<'outward' | 'inward'>('outward');
  const offsetDir = controlledOffsetDir !== undefined ? controlledOffsetDir : internalOffsetDir;
  const setOffsetDir = (next: 'outward' | 'inward') => {
    if (onChangeOffsetDir) onChangeOffsetDir(next);
    else setInternalOffsetDir(next);
  };
  const [outlineThicknessInput, setOutlineThicknessInput] = useState('2');
  const [outlineCap, setOutlineCap] = useState<'round' | 'flat'>('round');
  const [outlineJoin, setOutlineJoin] = useState<'round' | 'miter'>('round');

  const [internalPatternDraft, setInternalPatternDraft] = useState<Pattern2DPillConfig>(DEFAULT_PATTERN_DRAFT);
  const patternDraft = controlledPatternDraft ?? internalPatternDraft;
  const updatePatternDraft = (patch: Partial<Pattern2DPillConfig>) => {
    const next: Pattern2DPillConfig = { ...patternDraft, ...patch };
    if (onChangePatternDraft) onChangePatternDraft(next);
    else setInternalPatternDraft(next);
  };

  const [internalBlendDraft, setInternalBlendDraft] = useState<Sketch2DBlendConfig>(DEFAULT_BLEND_DRAFT);
  const blendDraft = controlledBlendDraft ?? internalBlendDraft;
  const updateBlendDraft = (patch: Partial<Sketch2DBlendConfig>) => {
    const next: Sketch2DBlendConfig = { ...blendDraft, ...patch };
    if (onChangeBlendDraft) onChangeBlendDraft(next);
    else setInternalBlendDraft(next);
  };

  const [filletRadiusInput, setFilletRadiusInput] = useState(String(filletRadiusMm));
  const filletSkipNextBlurRef = useRef(false);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const prevSketchToolRef = useRef(sketch.tool);

  // Clear inline Modify pill if user switches sketch tool from the top ribbon (prevents dual active Offset + Dimension, #2059).
  useEffect(() => {
    const prevTool = prevSketchToolRef.current;
    prevSketchToolRef.current = sketch.tool;
    if (prevTool !== sketch.tool && sketch.tool !== 'select' && activeModifyPill !== null) {
      if (onChangeActiveModifyPill) onChangeActiveModifyPill(null);
      else setInternalModifyPill(null);
    }
  }, [activeModifyPill, onChangeActiveModifyPill, sketch.tool]);

  useEffect(() => {
    setFilletRadiusInput(String(filletRadiusMm));
  }, [filletRadiusMm, cornerBlendKind]);

  useEffect(() => {
    if (requestedModifyPill !== null) {
      setOpenFlyout(null);
      const nextPill = activeModifyPill === requestedModifyPill ? null : requestedModifyPill;
      if (onChangeActiveModifyPill) onChangeActiveModifyPill(nextPill);
      else setInternalModifyPill(nextPill);
      onClearRequestedModifyPill?.();
    }
  }, [activeModifyPill, onChangeActiveModifyPill, onClearRequestedModifyPill, requestedModifyPill]);

  useEffect(() => {
    if (activeCanvasMode === 'fillet' && activeModifyPill !== null) {
      if (onChangeActiveModifyPill) onChangeActiveModifyPill(null);
      else setInternalModifyPill(null);
    }
  }, [activeCanvasMode, activeModifyPill, onChangeActiveModifyPill]);

  useEffect(() => {
    setConstraintHintText(null);
  }, [selectedCount]);

  const activeSlot = resolveActiveSketchDockSlot(sketch.tool, activeCanvasMode, activeModifyPill);
  const modifyDockLabel = t(resolveModifyDockLabelKey(sketch.tool, activeCanvasMode, activeModifyPill, cornerBlendKind) as StudioMessageKey);
  const modifyDockIconId = resolveModifyDockIconId(sketch.tool, activeCanvasMode, activeModifyPill, cornerBlendKind);
  const adaptiveConstraints = evaluateAdaptiveConstraintsForSelection(sketch, {
    selectedShapeIndices,
    isPathEditing,
    pathEditShapeIndex,
    pathEditVertexCount,
    pathEditSegmentCount,
  });
  const adaptiveById = new Map(adaptiveConstraints.items.map(item => [item.id, item]));
  const pendingConstraintSpec = pendingConstraintId
    ? GEOMETRIC_CONSTRAINT_SPECS.find(spec => spec.id === pendingConstraintId) ?? null
    : null;
  const pendingConstraintHint = pendingConstraintSpec
    ? t('sketch.constraints.armedHint', {
        label: `${pendingConstraintSpec.glyph} ${t(pendingConstraintSpec.labelKey)}`,
        picked: selectedCount,
        needed: pendingConstraintId === 'horizontal' || pendingConstraintId === 'vertical' || pendingConstraintId === 'fix' ? 1 : pendingConstraintId === 'symmetric' ? 3 : 2,
      })
    : null;
  const constraintFailedHint = constraintConflict
    ? formatConstraintFailedHint(
        pendingConstraintSpec ? `${pendingConstraintSpec.glyph} ${t(pendingConstraintSpec.labelKey)}` : null,
        constraintConflict.reason,
        locale,
      )
    : null;
  const contextHint = constraintFailedHint
    ?? pendingConstraintHint
    ?? constraintHintText
    ?? (modifyStepHintKey
      ? t(modifyStepHintKey)
      : t(resolveSketchContextHintKey({
          tool: sketch.tool,
          canvasVectorMode: activeCanvasMode,
          selectedCount,
          isPathEditing,
        })));

  useEffect(() => {
    if (!openFlyout && !activeModifyPill && !pendingConstraintId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (dockRef.current && event.target instanceof Node && dockRef.current.contains(event.target)) {
        return;
      }
      setOpenFlyout(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Close open flyout/popover BEFORE global canvas Escape handler clears selection (#1785).
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpenFlyout(null);
        setActiveModifyPill(null);
        if (shouldCancelPendingConstraintOnKeyDown(event.key, pendingConstraintId)) {
          setConstraintHintText(null);
          onCancelPendingConstraint?.();
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [activeModifyPill, onCancelPendingConstraint, openFlyout, pendingConstraintId]);

  useEffect(() => {
    // Guard against residual container scroll offsets pushing the bottom dock below the viewport fold (#457).
    const dock = dockRef.current;
    if (!dock || typeof document === 'undefined') return;
    if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0;
    if (document.body.scrollTop) document.body.scrollTop = 0;
    let node: HTMLElement | null = dock.parentElement;
    while (node) {
      if (node.scrollTop) node.scrollTop = 0;
      if (node.classList.contains('studio')) break;
      node = node.parentElement;
    }
  }, []);

  const handleApplyOffsetSubmit = () => {
    const raw = Number.parseFloat(offsetDistInput);
    if (!Number.isFinite(raw) || Math.abs(raw) < 1e-6) {
      onInvalidOffsetSubmit?.();
      return;
    }
    // Normalize negative direct distance input (e.g. -25 mm) to the opposite offset direction
    // so inward collapse triggers the Safe Limit toast instead of silently ignoring the click (#1425).
    const effectiveDir = raw < 0 ? (offsetDir === 'inward' ? 'outward' : 'inward') : offsetDir;
    const absDist = Math.abs(raw);
    if (raw < 0) {
      setOffsetDir(effectiveDir);
      setOffsetDistInput(String(absDist));
    }
    const signed = effectiveDir === 'inward' ? -absDist : absDist;
    onApplyModifyOffset?.(signed);
  };

  const handleApplyOutlineStrokeSubmit = () => {
    const parsed = Number.parseFloat(outlineThicknessInput);
    const thicknessMm = Number.isFinite(parsed) && parsed >= 0.2 ? parsed : 2;
    onOutlineStroke?.({ thicknessMm, cap: outlineCap, join: outlineJoin });
  };

  return (
    <div
      ref={dockRef}
      className="sketch-tool-dock-wrap pointer-events-none absolute inset-x-3 bottom-3 z-[38] flex flex-col items-center gap-1"
      data-sketch-tool-dock-wrap="true"
    >
      {/* Mockups #05 & #12 Top-Center 2D Sketch Floating Pill Toolbar + 240px Category Popovers (Zero Hidden Tools) */}
      <FloatingPillToolbar
        className="sketch-tool-dock pointer-events-auto relative z-30 flex-nowrap"
        role="toolbar"
        aria-label={t('sketch.toolDock.ariaLabel')}
        data-sketch-tool-dock="true"
        data-active-slot={activeSlot}
        onPointerDown={e => e.stopPropagation()}
      >
        <SketchDockDrawTools
          sketch={sketch}
          activeCanvasMode={activeCanvasMode}
          activeModifyPill={activeModifyPill}
          activeSlot={activeSlot}
          openFlyout={openFlyout}
          setOpenFlyout={setOpenFlyout}
          setActiveModifyPill={setActiveModifyPill}
          setConstraintHintText={setConstraintHintText}
          centerRectangleMode={centerRectangleMode}
          onChangeCenterRectangleMode={onChangeCenterRectangleMode}
          onInsertRegularPolygon={onInsertRegularPolygon}
          onOpenParametricProfile={onOpenParametricProfile}
          onSelectSketchTool={onSelectSketchTool}
          onChangeCanvasMode={onChangeCanvasMode}
          onCancelPendingConstraint={onCancelPendingConstraint}
        />

        <PillDivider />

        <SketchDockModifyAndConstraintsMenu
          sketch={sketch}
          activeCanvasMode={activeCanvasMode}
          activeModifyPill={activeModifyPill}
          activeSlot={activeSlot}
          modifyDockLabel={modifyDockLabel}
          modifyDockIconId={modifyDockIconId}
          openFlyout={openFlyout}
          setOpenFlyout={setOpenFlyout}
          setActiveModifyPill={setActiveModifyPill}
          setConstraintHintText={setConstraintHintText}
          snapStep={snapStep}
          canFlatten={canFlatten}
          toolLocked={toolLocked}
          onToggleToolLocked={onToggleToolLocked}
          regionShadeEnabled={regionShadeEnabled}
          onToggleRegionShade={onToggleRegionShade}
          cornerBlendKind={cornerBlendKind}
          onChangeCornerBlendKind={onChangeCornerBlendKind}
          onRequestFilletPathEdit={onRequestFilletPathEdit}
          onSelectSketchTool={onSelectSketchTool}
          onChangeCanvasMode={onChangeCanvasMode}
          onTriggerTraceImage={onTriggerTraceImage}
          onToggleConstruction={onToggleConstruction}
          onClearProfile={onClearProfile}
          onCycleSnapStep={onCycleSnapStep}
          onFlatten={onFlatten}
          onJoinSelection={onJoinSelection}
          onSliceSelection={onSliceSelection}
          onExportCleanDxf={onExportCleanDxf}
          adaptiveById={adaptiveById}
          pendingConstraintId={pendingConstraintId}
          onApplyAdaptiveConstraint={onApplyAdaptiveConstraint}
          onApplyFloatingConstraint={onApplyFloatingConstraint}
          onArmConstraintTool={onArmConstraintTool}
          onCancelPendingConstraint={onCancelPendingConstraint}
        />

        {/* 9. Dimension (D) — Mockup #05 primary tool */}
        <PillToolButton
          icon={<Icon name="cad-sk-dim" />}
          label={t('sketch.dock.dim')}
          active={activeSlot === 'dimension'}
          data-sketch-dock-tool="dimension"
          title={t('sketch.dock.dimTip')}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('dimension');
          }}
        />

        {/* 10. Construction Toggle (X) */}
        <PillToolButton
          icon={<Icon name="cad-sk-construction" />}
          label={t('sketch.dock.guideShort')}
          active={isConstructionActiveForSelection(sketch, selectedShapeIndices ?? [])}
          data-sketch-construction-pill="true"
          title={t('ribbon.constructionTip')}
          onClick={() => {
            setOpenFlyout(null);
            onToggleConstruction();
          }}
        />

        {/* 11. 1-Click Extrude + Finish Sketch Primary CTAs (Mockups #05 & #12) */}
        {(onFinishSketch || (onFinishAndExtrude && readyToExtrude)) && (
          <>
            <PillDivider />
            {onFinishAndExtrude && readyToExtrude && (
              <PillToolButton
                icon={<Icon name="cad-extrude" />}
                label={t('sketch.dock.extrudeNow')}
                data-sketch-pill-extrude="true"
                title={t('sketch.dock.extrudeNowTip')}
                onClick={() => {
                  setOpenFlyout(null);
                  onFinishAndExtrude();
                }}
              />
            )}
            {onFinishSketch && (
              <PillPrimaryCta
                data-sketch-pill-finish="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onFinishSketch();
                }}
              >
                {t('topbar.finish')}
              </PillPrimaryCta>
            )}
          </>
        )}
      </FloatingPillToolbar>

      <SketchDockContextBars
        sketch={sketch}
        activeCanvasMode={activeCanvasMode}
        activeModifyPill={activeModifyPill}
        openFlyout={openFlyout}
        regularPolygonSides={regularPolygonSides}
        onChangeRegularPolygonSides={onChangeRegularPolygonSides}
        onInsertRegularPolygon={onInsertRegularPolygon}
        onChangeCanvasMode={onChangeCanvasMode}
        onFinishOpenChain={onFinishOpenChain}
        onCloseOpenChain={onCloseOpenChain}
        adaptiveConstraints={adaptiveConstraints}
        constraintConflict={constraintConflict}
        onApplyConstraintAlternative={onApplyConstraintAlternative}
        onDismissConstraintConflict={onDismissConstraintConflict}
        onApplyAdaptiveConstraint={onApplyAdaptiveConstraint}
        onApplyFloatingConstraint={onApplyFloatingConstraint}
        inkBeautifyEnabled={inkBeautifyEnabled}
        onToggleInkBeautify={onToggleInkBeautify}
      />

      <SketchDockCornerAndTransformPills
        activeCanvasMode={activeCanvasMode}
        activeModifyPill={activeModifyPill}
        setActiveModifyPill={setActiveModifyPill}
        cornerBlendKind={cornerBlendKind}
        onChangeCornerBlendKind={onChangeCornerBlendKind}
        filletRadiusMm={filletRadiusMm}
        filletRadiusInput={filletRadiusInput}
        setFilletRadiusInput={setFilletRadiusInput}
        filletSkipNextBlurRef={filletSkipNextBlurRef}
        onChangeFilletRadiusMm={onChangeFilletRadiusMm}
        onSelectSketchTool={onSelectSketchTool}
        onChangeCanvasMode={onChangeCanvasMode}
        offsetDistInput={offsetDistInput}
        setOffsetDistInput={setOffsetDistInput}
        offsetDir={offsetDir}
        setOffsetDir={setOffsetDir}
        onApplyOffsetSubmit={handleApplyOffsetSubmit}
        mirrorAssociative={mirrorAssociative}
        onToggleMirrorAssociative={onToggleMirrorAssociative}
        mirrorAxisMode={mirrorAxisMode}
        onChangeMirrorAxisMode={onChangeMirrorAxisMode}
        hasPickedMirrorAxisLine={hasPickedMirrorAxisLine}
        onApplyModifyMirror={onApplyModifyMirror}
        outlineThicknessInput={outlineThicknessInput}
        setOutlineThicknessInput={setOutlineThicknessInput}
        outlineCap={outlineCap}
        setOutlineCap={setOutlineCap}
        outlineJoin={outlineJoin}
        setOutlineJoin={setOutlineJoin}
        onApplyOutlineStrokeSubmit={handleApplyOutlineStrokeSubmit}
      />

      <SketchDockPatternAndAdvancePills
        activeModifyPill={activeModifyPill}
        setActiveModifyPill={setActiveModifyPill}
        patternDraft={patternDraft}
        updatePatternDraft={updatePatternDraft}
        onApplyPattern2D={onApplyPattern2D}
        project3DMode={project3DMode}
        onChangeProject3DMode={onChangeProject3DMode}
        project3DConstruction={project3DConstruction}
        onToggleProject3DConstruction={onToggleProject3DConstruction}
        onApplyProject3D={onApplyProject3D}
        blendDraft={blendDraft}
        updateBlendDraft={updateBlendDraft}
        onApplyBlend2D={onApplyBlend2D}
      />

      {/* Whisper-Quiet 1-Line Live Contextual Action-Hint Strip stacked cleanly below the floating sketch ribbon & active modify pill (#1369) */}
      <div
        className={`sketch-bottom-hint-pill pointer-events-none relative z-[var(--z-hud)] mt-1.5 max-w-[min(88vw,560px)] truncate rounded-full border px-3.5 py-1 text-[12px] tracking-tight shadow-sm backdrop-blur-md ${
          constraintConflict !== null
            ? 'border-red-500/60 bg-red-500/12 font-medium text-red-700 dark:text-red-300'
            : activeModifyPill !== null || constraintHintText !== null || pendingConstraintId !== null
              ? 'border-primary/65 bg-primary/15 font-medium text-[var(--studio-accent-text)]'
              : 'border-border/65 bg-[var(--studio-elevated)]/90 font-normal text-muted-foreground'
        }`}
        role="status"
        aria-live="polite"
        data-sketch-hint-bar="true"
        data-sketch-constraint-failed={constraintConflict ? 'true' : undefined}
        data-sketch-pending-constraint={pendingConstraintId ?? undefined}
        data-sketch-active-modify-tool={activeModifyPill ?? undefined}
      >
        {contextHint}
      </div>
    </div>
  );
}
