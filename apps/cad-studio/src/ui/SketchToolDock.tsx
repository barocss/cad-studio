import { useEffect, useRef, useState } from 'react';
import type { SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import type { CanvasVectorTool, SymmetryAxis } from '../sketch/canvasVectorNetwork';
import type { Project3DMode } from '../sketch/project3dToSketch';
import {
  MODIFY_FLYOUT_SECTIONS,
  MODIFY_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveModifyDockLabelKey,
  SHAPE_FLYOUT_TOOLS,
  type FloatingConstraintAction,
  type ModifyInlinePillKind,
} from '../sketch/sketchToolDockModel';
import {
  ADAPTIVE_CONSTRAINT_CATALOG,
  evaluateAdaptiveConstraintsForSelection,
  type AdaptiveConstraintId,
  type ConstraintConflictAlternative,
} from '../sketch/constraintContextBar';
import { resolveSketchContextHintKey } from '../sketch/sketchUxV2';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatConstraintFailedHint } from '../i18n/sketchFeatureUxI18n';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { SketchFlyoutIcon, type SketchShapeFlyoutIconId } from './sketchFlyoutIcons';

export interface OutlineStrokePillConfig {
  readonly thicknessMm: number;
  readonly cap: 'round' | 'flat';
  readonly join: 'round' | 'miter';
}

export interface Pattern2DPillConfig {
  readonly mode: 'linear' | 'circular';
  readonly count: number;
  readonly countY: number;
  readonly dxMm: number;
  readonly dyMm: number;
  readonly totalAngleDeg: number;
}

export interface SketchToolDockProps {
  readonly sketch: SketchState;
  readonly activeCanvasMode: CanvasVectorTool | null;
  readonly snapStep: number;
  readonly symmetryAxis: SymmetryAxis;
  readonly canFlatten: boolean;
  readonly selectedCount?: number;
  readonly selectedShapeIndices?: readonly number[];
  readonly isPathEditing?: boolean;
  readonly pathEditShapeIndex?: number | null;
  readonly pathEditVertexCount?: number;
  readonly pathEditSegmentCount?: number;
  readonly toolLocked?: boolean;
  readonly onToggleToolLocked?: () => void;
  readonly regionShadeEnabled?: boolean;
  readonly onToggleRegionShade?: () => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly onChangeCanvasMode: (mode: CanvasVectorTool | null) => void;
  readonly onChangeSymmetryAxis: (next: SymmetryAxis) => void;
  readonly onTriggerTraceImage: () => void;
  readonly onToggleConstruction: () => void;
  readonly onClearProfile: () => void;
  readonly onCycleSnapStep: () => void;
  readonly onFlatten: () => void;
  readonly onJoinSelection?: (smooth?: boolean) => void;
  readonly onOutlineStroke?: (config?: OutlineStrokePillConfig) => void;
  readonly onSliceSelection?: () => void;
  readonly onExportCleanDxf?: () => void;
  readonly onRequestFilletPathEdit?: () => void;
  readonly filletRadiusMm?: number;
  readonly onChangeFilletRadiusMm?: (radiusMm: number) => void;
  readonly requestedModifyPill?: ModifyInlinePillKind;
  readonly onClearRequestedModifyPill?: () => void;
  readonly activeModifyPill?: ModifyInlinePillKind;
  readonly onChangeActiveModifyPill?: (pill: ModifyInlinePillKind) => void;
  readonly modifyStepHintKey?: StudioMessageKey | null;
  readonly offsetDistInput?: string;
  readonly onChangeOffsetDistInput?: (value: string) => void;
  readonly offsetDir?: 'outward' | 'inward';
  readonly onChangeOffsetDir?: (dir: 'outward' | 'inward') => void;
  readonly onApplyModifyOffset?: (signedDistanceMm: number) => void;
  readonly onApplyModifyMirror?: (action: 'mirror-h' | 'mirror-v' | 'flip-h' | 'flip-v') => void;
  readonly mirrorAssociative?: boolean;
  readonly onToggleMirrorAssociative?: () => void;
  readonly inkBeautifyEnabled?: boolean;
  readonly onToggleInkBeautify?: () => void;
  readonly patternDraft?: Pattern2DPillConfig;
  readonly onChangePatternDraft?: (next: Pattern2DPillConfig) => void;
  readonly onApplyPattern2D?: (config: Pattern2DPillConfig) => void;
  readonly project3DMode?: Project3DMode;
  readonly onChangeProject3DMode?: (mode: Project3DMode) => void;
  readonly project3DConstruction?: boolean;
  readonly onToggleProject3DConstruction?: () => void;
  readonly onApplyProject3D?: () => void;
  readonly onApplyFloatingConstraint?: (action: FloatingConstraintAction) => void;
  readonly onApplyAdaptiveConstraint?: (constraintId: AdaptiveConstraintId) => void;
  readonly pendingConstraintId?: AdaptiveConstraintId | null;
  readonly onArmConstraintTool?: (constraintId: AdaptiveConstraintId) => void;
  readonly onCancelPendingConstraint?: () => void;
  readonly constraintConflict?: {
    readonly reason: string;
    readonly conflictIds: readonly string[];
    readonly conflictLabels: readonly string[];
    readonly alternative: ConstraintConflictAlternative;
  } | null;
  readonly onApplyConstraintAlternative?: (alternative: ConstraintConflictAlternative) => void;
  readonly onDismissConstraintConflict?: () => void;
}

const SHAPE_SHORT_KEYS: Partial<Record<SketchTool, StudioMessageKey>> = Object.freeze({
  rectangle: 'sketch.shape.rectShort',
  circle: 'sketch.shape.circle',
  ellipse: 'sketch.shape.ellipse',
  arc: 'sketch.shape.arcShort',
  carc: 'sketch.shape.carcShort',
  slot: 'sketch.shape.slot',
  polygon: 'sketch.shape.polygonShort',
  spline: 'sketch.shape.spline',
  'equation-curve': 'sketch.shape.equationCurveShort',
  band: 'sketch.shape.band',
  text: 'sketch.shape.text',
});

const SHAPE_MENU_KEYS: Partial<Record<SketchTool, StudioMessageKey>> = Object.freeze({
  rectangle: 'sketch.shape.rectangle',
  circle: 'sketch.shape.circle',
  ellipse: 'sketch.shape.ellipse',
  arc: 'sketch.shape.arc',
  carc: 'sketch.shape.carc',
  slot: 'sketch.shape.slot',
  polygon: 'sketch.shape.polygon',
  spline: 'sketch.shape.spline',
  'equation-curve': 'sketch.shape.equationCurve',
  band: 'sketch.shape.band',
  text: 'sketch.shape.text',
});

const MODIFY_MENU_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  trim: 'sketch.modify.trim',
  extend: 'sketch.modify.extend',
  split: 'sketch.modify.split',
  fillet: 'sketch.modify.fillet',
  offset: 'sketch.modify.offset',
  mirror: 'sketch.modify.mirror',
  pattern: 'sketch.modify.pattern',
  'project-3d': 'sketch.modify.project3d',
  join: 'sketch.modify.join',
  'outline-stroke': 'sketch.modify.outlineStroke',
  slice: 'sketch.modify.slice',
  scale: 'sketch.modify.scale',
  construction: 'sketch.modify.construction',
  'export-clean-dxf': 'sketch.modify.exportCleanDxf',
  clear: 'sketch.modify.clear',
});

export const MIN_SKETCH_FILLET_RADIUS_MM = 0.25;

export function isValidSketchFilletRadiusInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= MIN_SKETCH_FILLET_RADIUS_MM;
}

export function commitOrRestoreSketchFilletRadius(
  raw: string,
  fallbackMm: number,
): { readonly valid: boolean; readonly valueMm: number; readonly display: string } {
  const safeFallback = Number.isFinite(fallbackMm) && fallbackMm >= MIN_SKETCH_FILLET_RADIUS_MM
    ? fallbackMm
    : MIN_SKETCH_FILLET_RADIUS_MM;
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, valueMm: safeFallback, display: String(safeFallback) };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < MIN_SKETCH_FILLET_RADIUS_MM) {
    return { valid: false, valueMm: safeFallback, display: String(safeFallback) };
  }
  return { valid: true, valueMm: parsed, display: String(parsed) };
}

export interface FilletRadiusKeyEventLike {
  readonly key: string;
  readonly currentTarget: { readonly value: string; blur(): void };
  stopPropagation(): void;
  preventDefault(): void;
}

export interface FilletRadiusBlurEventLike {
  readonly currentTarget: { readonly value: string };
}

/**
 * Synchronizes `data-sketch-fillet-radius-input` on `Enter`, `Escape`, and `onBlur`
 * using `skipNextBlurRef` so invalid drafts (`< 0.25`, empty, `NaN`) always restore to
 * the active `filletRadiusMm` without duplicate commits (#328).
 */
export function createFilletRadiusKeyBlurHandlers({
  skipNextBlurRef,
  fallbackMm,
  setInput,
  onChangeRadius,
}: {
  readonly skipNextBlurRef: { current: boolean };
  readonly fallbackMm: number;
  readonly setInput: (next: string) => void;
  readonly onChangeRadius?: (radiusMm: number) => void;
}) {
  const finalize = (raw: string) => {
    const res = commitOrRestoreSketchFilletRadius(raw, fallbackMm);
    setInput(res.display);
    if (res.valid) onChangeRadius?.(res.valueMm);
  };
  return {
    resetSkip() {
      skipNextBlurRef.current = false;
    },
    onKeyDown(e: FilletRadiusKeyEventLike) {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        skipNextBlurRef.current = true;
        finalize(e.currentTarget.value);
        e.currentTarget.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        skipNextBlurRef.current = true;
        const safeFallback = Number.isFinite(fallbackMm) && fallbackMm >= MIN_SKETCH_FILLET_RADIUS_MM
          ? fallbackMm
          : MIN_SKETCH_FILLET_RADIUS_MM;
        setInput(String(safeFallback));
        e.currentTarget.blur();
      }
    },
    onBlur(e: FilletRadiusBlurEventLike) {
      if (skipNextBlurRef.current) {
        skipNextBlurRef.current = false;
        return;
      }
      finalize(e.currentTarget.value);
    },
  };
}

const GEOMETRIC_CONSTRAINT_IDS: readonly AdaptiveConstraintId[] = Object.freeze([
  'horizontal',
  'vertical',
  'parallel',
  'perpendicular',
  'tangent',
  'symmetric',
  'equal',
  'coincident',
  'fix',
]);

const DEFAULT_CONSTRAINT_REASON_KEYS: Readonly<Record<AdaptiveConstraintId, StudioMessageKey>> = Object.freeze({
  horizontal: 'sketch.constraint.reason.needSingleLineOrTwoPoints',
  vertical: 'sketch.constraint.reason.needSingleLineOrTwoPoints',
  dimension: 'sketch.constraint.reason.needDimensionable',
  coincident: 'sketch.constraint.reason.needTwoPointsOrCurve',
  parallel: 'sketch.constraint.reason.needTwoStraightLines',
  perpendicular: 'sketch.constraint.reason.needTwoStraightLines',
  tangent: 'sketch.constraint.reason.needArcOrCircle',
  equal: 'sketch.constraint.reason.needMatchingPair',
  symmetric: 'sketch.constraint.reason.needTwoItemsAndAxis',
  fix: 'sketch.constraint.reason.needSingleEntity',
  distance: 'sketch.constraint.reason.needTwoEntities',
});

const GEOMETRIC_CONSTRAINT_SPECS = Object.freeze(
  GEOMETRIC_CONSTRAINT_IDS.flatMap(id => {
    const spec = ADAPTIVE_CONSTRAINT_CATALOG.find(item => item.id === id);
    return spec ? [spec] : [];
  }),
);

function nextSymmetryAxis(cur: SymmetryAxis): SymmetryAxis {
  if (cur === 'off') return 'y';
  if (cur === 'y') return 'x';
  return 'off';
}

const ACTIVE_SEG_CLS =
  'border border-primary bg-primary/18 font-semibold text-[var(--studio-accent-text)]';
const IDLE_SEG_CLS = 'border border-transparent text-muted-foreground hover:text-foreground';

/** Whether pressing a key should cancel an armed sketch constraint mode (#682). */
export function shouldCancelPendingConstraintOnKeyDown(
  key: string,
  pendingConstraintId: string | null | undefined,
): boolean {
  return key === 'Escape' && Boolean(pendingConstraintId);
}

/** Clicking an already-armed constraint item toggles it off instead of staying locked (#682). */
export function resolveConstraintItemClickAction(
  specId: string,
  pendingConstraintId: string | null | undefined,
  canApply: boolean,
): 'apply' | 'cancel' | 'arm' {
  if (canApply) return 'apply';
  if (pendingConstraintId && pendingConstraintId === specId) return 'cancel';
  return 'arm';
}

const DEFAULT_PATTERN_DRAFT: Pattern2DPillConfig = Object.freeze({
  mode: 'linear',
  count: 4,
  countY: 1,
  dxMm: 25,
  dyMm: 25,
  totalAngleDeg: 360,
});

export function SketchToolDock({
  sketch,
  activeCanvasMode,
  snapStep,
  symmetryAxis,
  canFlatten,
  selectedCount = 0,
  selectedShapeIndices,
  isPathEditing = false,
  pathEditShapeIndex = null,
  pathEditVertexCount = 0,
  pathEditSegmentCount = 0,
  toolLocked = false,
  onToggleToolLocked,
  regionShadeEnabled = true,
  onToggleRegionShade,
  onSelectSketchTool,
  onChangeCanvasMode,
  onChangeSymmetryAxis,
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
  onApplyModifyMirror,
  mirrorAssociative = true,
  onToggleMirrorAssociative,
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
  onApplyFloatingConstraint,
  onApplyAdaptiveConstraint,
  pendingConstraintId = null,
  onArmConstraintTool,
  onCancelPendingConstraint,
  constraintConflict = null,
  onApplyConstraintAlternative,
  onDismissConstraintConflict,
}: SketchToolDockProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [openFlyout, setOpenFlyout] = useState<'shapes' | 'modify' | 'constraints' | null>(null);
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

  const [filletRadiusInput, setFilletRadiusInput] = useState(String(filletRadiusMm));
  const filletSkipNextBlurRef = useRef(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFilletRadiusInput(String(filletRadiusMm));
  }, [filletRadiusMm]);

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
  const modifyDockLabel = t(resolveModifyDockLabelKey(sketch.tool, activeCanvasMode, activeModifyPill) as StudioMessageKey);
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
        needed: pendingConstraintId === 'horizontal' || pendingConstraintId === 'vertical' || pendingConstraintId === 'fix' ? 1 : 2,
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
        setOpenFlyout(null);
        setActiveModifyPill(null);
        if (shouldCancelPendingConstraintOnKeyDown(event.key, pendingConstraintId)) {
          setConstraintHintText(null);
          onCancelPendingConstraint?.();
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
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
    if (!Number.isFinite(raw) || raw <= 0) return;
    const signed = offsetDir === 'inward' ? -Math.abs(raw) : Math.abs(raw);
    onApplyModifyOffset?.(signed);
  };

  const handleApplyOutlineStrokeSubmit = () => {
    const parsed = Number.parseFloat(outlineThicknessInput);
    const thicknessMm = Number.isFinite(parsed) && parsed >= 0.2 ? parsed : 2;
    onOutlineStroke?.({ thicknessMm, cap: outlineCap, join: outlineJoin });
  };

  const shapeShortKey = activeSlot === 'shapes' ? SHAPE_SHORT_KEYS[sketch.tool] : undefined;
  const activeShapeLabel = shapeShortKey ? t(shapeShortKey) : t('sketch.dock.shapes');

  return (
    <div
      ref={dockRef}
      className="sketch-tool-dock-wrap pointer-events-none absolute inset-x-3 bottom-3 z-[8] flex flex-col items-center gap-1"
      data-sketch-tool-dock-wrap="true"
    >
      {/* Stacked Adaptive Constraint Context Bar + Conflict Refusal Banner (#202, #534, #538) */}
      {(constraintConflict || (adaptiveConstraints.hasSelection && activeModifyPill === null && activeCanvasMode !== 'fillet' && openFlyout === null)) && (
        <div className="sketch-floating-constraint-pill pointer-events-none flex flex-col items-center gap-1.5">
          {constraintConflict && (
            <div
              role="alert"
              data-constraint-conflict-banner="true"
              data-conflict-count={String(constraintConflict.conflictIds.length)}
              className="pointer-events-auto flex max-w-[min(92vw,780px)] flex-wrap items-center gap-2 rounded-lg border border-red-500/60 bg-popover/98 px-3 py-2 text-[12px] shadow-xl backdrop-blur-md"
            >
              <span className="font-semibold text-red-600 dark:text-red-400" aria-hidden="true">⚠</span>
              <span className="font-semibold text-red-800 dark:text-red-300">{t('sketch.constraint.conflictTitle')}</span>
              <span className="text-muted-foreground">{constraintConflict.reason}</span>
              {constraintConflict.conflictLabels.length > 0 && (
                <span
                  data-constraint-conflict-set="true"
                  className="rounded border border-red-500/40 bg-red-500/10 dark:bg-red-500/15 px-1.5 py-0.5 font-mono text-[11px] text-red-700 dark:text-red-200"
                >
                  {t('sketch.constraint.conflictSetLabel')} {constraintConflict.conflictLabels.join(', ')}
                </span>
              )}
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-constraint-conflict-alternative="true"
                className="h-7 border border-primary/60 px-2.5 text-[12px] font-medium text-[var(--studio-accent-text)]"
                onClick={() => onApplyConstraintAlternative?.(constraintConflict.alternative)}
              >
                {t(constraintConflict.alternative.labelKey)}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-constraint-conflict-dismiss="true"
                className="h-7 px-2 text-[12px] text-muted-foreground"
                onClick={() => onDismissConstraintConflict?.()}
              >
                {t('sketch.constraint.dismissConflict')}
              </Button>
            </div>
          )}

          {adaptiveConstraints.hasSelection && activeModifyPill === null && activeCanvasMode !== 'fillet' && openFlyout === null && (
            <div
              className="pointer-events-auto flex max-w-[min(94vw,860px)] flex-wrap items-center gap-1 rounded-xl border border-border/90 bg-popover/95 px-2.5 py-1.5 shadow-lg backdrop-blur-md"
              role="toolbar"
              aria-label={t('sketch.constraint.barAria')}
              data-floating-constraint-pill="true"
              data-adaptive-constraint-bar="true"
              data-enabled-constraint-count={String(adaptiveConstraints.enabledItems.length)}
            >
              <span className="px-1.5 text-[12px] font-medium text-muted-foreground">
                {t('sketch.dock.selectedCount', { count: adaptiveConstraints.pickedCount })}
              </span>
              {adaptiveConstraints.enabledItems.map(item => (
                <Button
                  key={item.id}
                  type="button"
                  size="xs"
                  variant={item.alreadyApplied ? 'secondary' : 'ghost'}
                  className={
                    'h-7 gap-1 rounded-full px-2.5 text-[12px] font-medium ' +
                    (item.alreadyApplied
                      ? 'border border-primary bg-primary/15 text-[var(--studio-accent-text)]'
                      : 'text-foreground hover:border-primary/50 hover:bg-primary/10')
                  }
                  title={t(item.labelKey)}
                  data-floating-constraint={item.id}
                  data-constraint-item={item.id}
                  data-constraint-enabled="true"
                  aria-pressed={Boolean(item.alreadyApplied)}
                  onClick={() => {
                    if (onApplyAdaptiveConstraint) {
                      onApplyAdaptiveConstraint(item.id);
                    } else {
                      onApplyFloatingConstraint?.({
                        id: item.id as FloatingConstraintAction['id'],
                        label: t(item.labelKey),
                        shortLabel: t(item.shortLabelKey),
                        glyph: item.glyph,
                        hint: t(item.labelKey),
                      });
                    }
                  }}
                >
                  <span aria-hidden="true">{item.glyph}</span>
                  <span>{t(item.shortLabelKey)}</span>
                </Button>
              ))}
              {adaptiveConstraints.disabledItems.length > 0 && (
                <span className="mx-0.5 h-4 w-px bg-border/70" aria-hidden="true" />
              )}
              {adaptiveConstraints.disabledItems.map(item => {
                const reasonText = item.disabledReasonKey ? t(item.disabledReasonKey) : '';
                return (
                  <span
                    key={item.id}
                    title={reasonText}
                    data-constraint-item={item.id}
                    data-constraint-enabled="false"
                    data-constraint-reason={reasonText}
                    className="inline-flex"
                  >
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled
                      className="h-7 gap-1 rounded-full px-2 text-[12px] text-muted-foreground/55 opacity-60"
                      aria-label={`${t(item.labelKey)} — ${reasonText}`}
                    >
                      <span aria-hidden="true">{item.glyph}</span>
                      <span>{t(item.shortLabelKey)}</span>
                    </Button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Stage 3.2: Freehand Pencil Ink Beautifier Pill (`⇧P` — auto-recognizes Line, Circle, Arc, Rectangle) */}
      {activeCanvasMode === 'pencil' && (
        <div
          className="pointer-events-auto mb-12 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.inkBeautify.label')}
          data-sketch-ink-beautify-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-medium text-muted-foreground">{t('sketch.inkBeautify.label')}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={inkBeautifyEnabled}
            data-sketch-ink-beautify-toggle="true"
            className={`h-[27px] rounded-full px-2.5 text-[12px] ${inkBeautifyEnabled ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            onClick={() => onToggleInkBeautify?.()}
          >
            {inkBeautifyEnabled ? t('sketch.inkBeautify.on') : t('sketch.inkBeautify.off')}
          </Button>
          <span className="hidden text-[11.5px] text-muted-foreground sm:inline">
            {inkBeautifyEnabled ? t('sketch.inkBeautify.hintOn') : t('sketch.inkBeautify.hintOff')}
          </span>
        </div>
      )}

      {/* Interactive 2D Corner Fillet Radius Pill (`F` shortcut — UX Overhaul #3) */}
      {activeCanvasMode === 'fillet' && (
        <div
          className="pointer-events-auto mb-12 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.fillet')}
          data-sketch-fillet-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="text-[12px] font-medium text-muted-foreground">{t('sketch.constraints.radius')}</span>
          {(() => {
            const filletRadiusInvalid = !isValidSketchFilletRadiusInput(filletRadiusInput);
            const filletHandlers = createFilletRadiusKeyBlurHandlers({
              skipNextBlurRef: filletSkipNextBlurRef,
              fallbackMm: filletRadiusMm,
              setInput: setFilletRadiusInput,
              onChangeRadius: onChangeFilletRadiusMm,
            });
            return (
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
                aria-label={t('sketch.constraints.radius')}
                data-sketch-fillet-radius-input="true"
              />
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
                R{preset}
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
              onChangeCanvasMode('select');
            }}
          >
            ×
          </Button>
        </div>
      )}

      {/* Inline Modify Action Pill: Offset */}
      {activeModifyPill === 'offset' && (
        <div
          className="pointer-events-auto mb-12 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.modify.offset')}
          data-sketch-modify-pill="offset"
        >
          <span className="text-[12px] font-medium text-muted-foreground">{t('sketch.modify.pill.distance')}</span>
          <Input
            type="number"
            min="0.1"
            step="0.5"
            value={offsetDistInput}
            onChange={e => setOffsetDistInput(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                handleApplyOffsetSubmit();
              }
            }}
            className="h-[28px] w-16 px-2 text-center font-mono text-[13px]"
            aria-label={t('sketch.modify.pill.distance')}
            data-sketch-offset-distance-input="true"
          />
          <span className="font-mono text-[12px] text-muted-foreground">mm</span>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className={`h-[28px] rounded-full px-2.5 text-[12.5px] ${offsetDir === 'outward' ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            aria-pressed={offsetDir === 'outward'}
            data-sketch-offset-dir="outward"
            onClick={() => setOffsetDir('outward')}
          >
            {t('sketch.modify.pill.outward')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className={`h-[28px] rounded-full px-2.5 text-[12.5px] ${offsetDir === 'inward' ? ACTIVE_SEG_CLS : IDLE_SEG_CLS}`}
            aria-pressed={offsetDir === 'inward'}
            data-sketch-offset-dir="inward"
            onClick={() => setOffsetDir('inward')}
          >
            {t('sketch.modify.pill.inward')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="default"
            className="h-[28px] rounded-full px-3 text-[12.5px] font-medium"
            data-sketch-offset-apply="true"
            onClick={handleApplyOffsetSubmit}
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

      {/* Inline Modify Action Pill: Mirror + Associative Link Toggle (Stage 2.1) */}
      {activeModifyPill === 'mirror' && (
        <div
          className="pointer-events-auto mb-12 flex flex-wrap items-center gap-1 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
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
          className="pointer-events-auto mb-12 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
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
                handleApplyOutlineStrokeSubmit();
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
            onClick={handleApplyOutlineStrokeSubmit}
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

      {/* Stage 2.1: Interactive 2D Linear & Circular Sketch Pattern Pill (`⇧G`) */}
      {activeModifyPill === 'pattern' && (
        <div
          className="pointer-events-auto mb-12 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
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
              max="120"
              step="1"
              value={String(patternDraft.count)}
              onChange={e => {
                const v = Math.max(2, Math.min(120, Math.round(Number(e.target.value) || 2)));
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
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">×Y</span>
                <Input
                  type="number"
                  min="1"
                  max="40"
                  step="1"
                  value={String(patternDraft.countY)}
                  onChange={e => updatePatternDraft({ countY: Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1))) })}
                  onKeyDown={e => e.stopPropagation()}
                  className="h-[27px] w-11 px-1 text-center font-mono text-[12.5px]"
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
          className="pointer-events-auto mb-12 flex flex-wrap items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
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

      {/* Whisper-Quiet 1-Line Live Contextual Action-Hint Strip (#117, #375, #419, #537) */}
      <div
        className={`pointer-events-none max-w-full truncate rounded-full border px-3.5 py-1 text-[12px] tracking-tight shadow-sm backdrop-blur-md ${
          constraintConflict !== null
            ? 'border-red-500/60 bg-red-500/12 font-medium text-red-700 dark:text-red-300'
            : activeModifyPill !== null || constraintHintText !== null || pendingConstraintId !== null
              ? 'border-primary/65 bg-primary/15 font-medium text-[var(--studio-accent-text)]'
              : 'border-border/55 bg-popover/82 font-normal text-muted-foreground'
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

      {/* 7-Slot 2D Sketch Tool Dock */}
      <div
        className="sketch-tool-dock pointer-events-auto relative flex flex-nowrap items-center gap-0.5 rounded-2xl border border-border/90 bg-popover/95 px-1.5 py-1 shadow-2xl backdrop-blur-md"
        role="toolbar"
        aria-label="2D Sketch Tools"
        data-sketch-tool-dock="true"
        data-active-slot={activeSlot}
      >
        {/* Slot 1: Select / Scale (V / K) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'select' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="select"
          data-canvas-vn-tool={activeCanvasMode === 'scale' ? 'scale' : 'select'}
          aria-pressed={activeSlot === 'select'}
          title={t('sketch.dock.selectTip')}
          onClick={() => {
            setOpenFlyout(null);
            setConstraintHintText(null);
            onCancelPendingConstraint?.();
            onSelectSketchTool('select');
            onChangeCanvasMode(activeCanvasMode === 'select' ? null : 'select');
          }}
        >
          {activeCanvasMode === 'scale' ? (
            <>
              {t('sketch.dock.scale')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">K</span>
            </>
          ) : (
            <>
              {t('sketch.dock.select')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">V</span>
            </>
          )}
        </Button>

        {/* Slot 2: Pen (P) / Freehand Pencil (⇧P) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'pen' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="pen"
          data-canvas-vn-tool={activeCanvasMode === 'pencil' ? 'pencil' : 'pen'}
          aria-pressed={activeSlot === 'pen'}
          title={t('sketch.dock.penTip')}
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'pen' ? null : 'pen');
          }}
        >
          {activeCanvasMode === 'pencil' ? (
            <>
              {t('sketch.dock.pencil')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">⇧P</span>
            </>
          ) : (
            <>
              {t('sketch.dock.pen')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">P</span>
            </>
          )}
        </Button>

        {/* Slot 3: Shapes Flyout */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'shapes' ? 'default' : 'ghost'}
            className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
            data-sketch-dock-tool="shapes"
            aria-pressed={activeSlot === 'shapes'}
            aria-expanded={openFlyout === 'shapes'}
            title={t('sketch.dock.shapesTip')}
            onClick={() => setOpenFlyout(cur => (cur === 'shapes' ? null : 'shapes'))}
          >
            {activeShapeLabel} <span className="ml-0.5 text-[10px] opacity-75">▾</span>
          </Button>
          {openFlyout === 'shapes' && (
            <div
              className="absolute bottom-11 left-0 z-50 max-h-[min(74vh,520px)] w-60 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-2xl space-y-0.5"
              role="menu"
              aria-label="Sketch shapes"
              data-sketch-dock-flyout="shapes"
            >
              {SHAPE_FLYOUT_TOOLS.map(item => (
                <Button
                  key={item.tool}
                  type="button"
                  size="xs"
                  variant={activeSlot === 'shapes' && sketch.tool === item.tool ? 'secondary' : 'ghost'}
                  className="h-[32px] w-full justify-between gap-2 px-2.5 py-1.5 text-[13px]"
                  data-sketch-shape-item={item.tool}
                  onClick={() => {
                    setOpenFlyout(null);
                    onChangeCanvasMode(null);
                    onSelectSketchTool(item.tool);
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <SketchFlyoutIcon id={item.tool as SketchShapeFlyoutIconId} />
                    <span className="truncate">{SHAPE_MENU_KEYS[item.tool] ? t(SHAPE_MENU_KEYS[item.tool]!) : item.label}</span>
                  </span>
                  {item.shortcut && <ShortcutKeys keys={item.shortcut} />}
                </Button>
              ))}
              <div className="my-1 border-t border-border/60" />
              <Button
                type="button"
                size="xs"
                variant={activeCanvasMode === 'pencil' ? 'secondary' : 'ghost'}
                className="h-[32px] w-full justify-between gap-2 px-2.5 py-1.5 text-[13px]"
                data-sketch-shape-item="pencil"
                data-canvas-vn-tool="pencil"
                onClick={() => {
                  setOpenFlyout(null);
                  onChangeCanvasMode(activeCanvasMode === 'pencil' ? null : 'pencil');
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <SketchFlyoutIcon id="pencil" />
                  <span className="truncate">{t('sketch.dock.pencil')}</span>
                </span>
                <ShortcutKeys keys="⇧P" />
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-[32px] w-full justify-between gap-2 px-2.5 py-1.5 text-[13px] text-[var(--studio-accent-text)]"
                data-sketch-trace-image-menu="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onTriggerTraceImage();
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <SketchFlyoutIcon id="trace-image" />
                  <span className="truncate">{t('sketch.shape.traceImage')}</span>
                </span>
                <ShortcutKeys keys="⌘V" />
              </Button>
            </div>
          )}
        </div>

        {/* Slot 4: Bend (⌘+Drag) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'bend' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="bend"
          data-canvas-vn-tool="bend"
          aria-pressed={activeSlot === 'bend'}
          title={t('sketch.dock.bendTip')}
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'bend' ? null : 'bend');
          }}
        >
          {t('sketch.dock.bend')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">⌘</span>
        </Button>

        {/* Slot 5: Paint Bucket (B) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'paint-bucket' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="paint-bucket"
          data-canvas-vn-tool="paint-bucket"
          aria-pressed={activeSlot === 'paint-bucket'}
          title={t('sketch.dock.bucketTip')}
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(activeCanvasMode === 'paint-bucket' ? null : 'paint-bucket');
          }}
        >
          {t('sketch.dock.bucket')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">B</span>
        </Button>

        {/* Slot 6: Dimension (D) */}
        <Button
          type="button"
          size="xs"
          variant={activeSlot === 'dimension' ? 'default' : 'ghost'}
          className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
          data-sketch-dock-tool="dimension"
          aria-pressed={activeSlot === 'dimension'}
          title={t('sketch.dock.dimTip')}
          onClick={() => {
            setOpenFlyout(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('dimension');
          }}
        >
          {t('sketch.dock.dim')} <span className="ml-0.5 hidden text-[12px] opacity-70 min-[1380px]:inline">D</span>
        </Button>

        {/* Geometric Constraints Flyout */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={openFlyout === 'constraints' || pendingConstraintId !== null ? 'secondary' : 'ghost'}
            className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
            data-sketch-dock-tool="constraints"
            aria-expanded={openFlyout === 'constraints'}
            title={t('sketch.dock.constraintsTip')}
            onClick={() => setOpenFlyout(cur => (cur === 'constraints' ? null : 'constraints'))}
          >
            {t('sketch.dock.constraints')} <span className="ml-0.5 text-[10px] opacity-75">▾</span>
          </Button>
          {openFlyout === 'constraints' && (
            <div
              className="absolute bottom-11 right-0 z-50 w-[308px] rounded-xl border border-border bg-popover p-1.5 shadow-2xl"
              role="menu"
              aria-label={t('sketch.constraints.menuTitle')}
              data-sketch-dock-flyout="constraints"
            >
              <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/85">
                {t('sketch.constraints.menuTitle')}
              </div>
              <div className="space-y-0.5">
                {GEOMETRIC_CONSTRAINT_SPECS.map(spec => {
                  const evaluatedItem = adaptiveById.get(spec.id);
                  const canApply = Boolean(evaluatedItem?.enabled);
                  const reasonKey = evaluatedItem?.disabledReasonKey ?? DEFAULT_CONSTRAINT_REASON_KEYS[spec.id];
                  const reasonText = t(reasonKey);
                  return (
                    <Button
                      key={spec.id}
                      type="button"
                      size="xs"
                      variant={evaluatedItem?.alreadyApplied ? 'secondary' : 'ghost'}
                      className={`h-auto w-full justify-between gap-2 whitespace-normal rounded-lg px-2.5 py-1.5 text-left ${
                        canApply ? 'text-foreground hover:bg-primary/10' : 'text-muted-foreground'
                      }`}
                      data-sketch-constraint-menu-item={spec.id}
                      data-constraint-ready={canApply ? 'true' : 'false'}
                      onClick={() => {
                        setOpenFlyout(null);
                        const clickAction = resolveConstraintItemClickAction(spec.id, pendingConstraintId, canApply);
                        if (clickAction === 'apply') {
                          setConstraintHintText(null);
                          if (onApplyAdaptiveConstraint) {
                            onApplyAdaptiveConstraint(spec.id);
                          } else {
                            onApplyFloatingConstraint?.({
                              id: spec.id as FloatingConstraintAction['id'],
                              label: t(spec.labelKey),
                              shortLabel: t(spec.shortLabelKey),
                              glyph: spec.glyph,
                              hint: t(spec.labelKey),
                            });
                          }
                          return;
                        }
                        if (clickAction === 'cancel') {
                          setConstraintHintText(null);
                          onCancelPendingConstraint?.();
                          return;
                        }
                        if (onArmConstraintTool) {
                          setConstraintHintText(null);
                          onArmConstraintTool(spec.id);
                          return;
                        }
                        onCancelPendingConstraint?.();
                        onChangeCanvasMode(null);
                        onSelectSketchTool('select');
                        setConstraintHintText(
                          t('sketch.constraints.selectPrompt', {
                            label: `${spec.glyph} ${t(spec.labelKey)}`,
                            reason: reasonText,
                          }),
                        );
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex w-4 justify-center font-mono text-[13px] text-[var(--studio-accent-text)]" aria-hidden="true">
                          {spec.glyph}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="text-[13px] font-medium leading-tight">{t(spec.labelKey)}</span>
                          {!canApply && (
                            <span className="text-[11.5px] font-normal leading-snug text-muted-foreground">
                              {reasonText}
                            </span>
                          )}
                        </span>
                      </span>
                      {evaluatedItem?.alreadyApplied && (
                        <span className="font-sans text-[12px] font-semibold text-[var(--studio-accent-text)]" aria-hidden="true">✓</span>
                      )}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Slot 7: Modify Flyout */}
        <div className="relative">
          <Button
            type="button"
            size="xs"
            variant={activeSlot === 'modify' ? 'default' : 'ghost'}
            className="h-[32px] rounded-xl px-1.5 text-[13px] font-medium"
            data-sketch-dock-tool="modify"
            aria-pressed={activeSlot === 'modify'}
            aria-expanded={openFlyout === 'modify'}
            title={t('sketch.dock.modifyTip')}
            onClick={() => setOpenFlyout(cur => (cur === 'modify' ? null : 'modify'))}
          >
            {modifyDockLabel} <span className="ml-0.5 text-[10px] opacity-75">▾</span>
          </Button>
          {openFlyout === 'modify' && (
            <div
              className="absolute bottom-11 right-0 z-50 max-h-[min(76vh,580px)] w-[340px] overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-2xl"
              role="menu"
              aria-label="Sketch modify tools"
              data-sketch-dock-flyout="modify"
            >
              <div data-sketch-modify-section="constraints">
                <div className="px-2.5 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/85">
                  {t('sketch.constraints.menuTitle')}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-left"
                  data-sketch-modify-item="constraints"
                  onClick={() => setOpenFlyout('constraints')}
                >
                  <div className="flex w-full items-start gap-2.5">
                    <span className="mt-0.5 inline-flex w-4 justify-center font-mono text-[13px] text-[var(--studio-accent-text)]" aria-hidden="true">∥</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-[13px] font-medium leading-tight">{t('sketch.constraints.menuTitle')}</span>
                        <span className="text-[11px] text-muted-foreground" aria-hidden="true">▸</span>
                      </div>
                      <span className="text-[12px] font-normal leading-snug text-muted-foreground">
                        {t('sketch.modify.constraintsDesc')}
                      </span>
                    </div>
                  </div>
                </Button>
                <div className="my-1 border-t border-border/60" />
              </div>
              {MODIFY_FLYOUT_SECTIONS.map((section, sectionIdx) => {
                const sectionItems = MODIFY_FLYOUT_TOOLS.filter(it => it.section === section.id);
                return (
                  <div key={section.id} data-sketch-modify-section={section.id}>
                    {sectionIdx > 0 && <div className="my-1 border-t border-border/60" />}
                    <div className="px-2.5 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/85">
                      {t(section.titleKey as StudioMessageKey)}
                    </div>
                    <div className="space-y-0.5">
                      {sectionItems.map(item => {
                        const isActiveItem =
                          (item.id === 'construction' && Boolean(sketch.construct))
                          || (item.id === 'fillet' && activeCanvasMode === 'fillet')
                          || (item.id === 'scale' && activeCanvasMode === 'scale')
                          || (item.id === 'offset' && activeModifyPill === 'offset')
                          || (item.id === 'mirror' && activeModifyPill === 'mirror')
                          || (item.id === 'pattern' && activeModifyPill === 'pattern')
                          || (item.id === 'project-3d' && activeModifyPill === 'project-3d')
                          || (item.id === 'outline-stroke' && activeModifyPill === 'outline-stroke')
                          || ((item.id === 'trim' || item.id === 'extend' || item.id === 'split') && sketch.tool === item.id);
                        return (
                          <div key={item.id}>
                            {item.destructive && <div className="my-1 border-t border-border/60" />}
                            <Button
                              type="button"
                              size="xs"
                              variant={isActiveItem ? 'secondary' : 'ghost'}
                              className={`h-auto w-full flex-col items-stretch gap-0.5 whitespace-normal rounded-lg px-2.5 py-1.5 text-left ${
                                item.destructive ? 'text-destructive hover:bg-destructive/10 hover:text-destructive' : ''
                              }`}
                              data-sketch-modify-item={item.id}
                              onClick={() => {
                                setOpenFlyout(null);
                                if (item.id === 'construction') {
                                  setActiveModifyPill(null);
                                  onToggleConstruction();
                                  return;
                                }
                                if (item.id === 'export-clean-dxf') {
                                  setActiveModifyPill(null);
                                  onExportCleanDxf?.();
                                  return;
                                }
                                if (item.id === 'join') {
                                  setActiveModifyPill(null);
                                  onJoinSelection?.(false);
                                  return;
                                }
                                if (item.id === 'outline-stroke') {
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode('select');
                                  setActiveModifyPill(cur => (cur === 'outline-stroke' ? null : 'outline-stroke'));
                                  return;
                                }
                                if (item.id === 'pattern') {
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode('select');
                                  setActiveModifyPill(cur => (cur === 'pattern' ? null : 'pattern'));
                                  return;
                                }
                                if (item.id === 'project-3d') {
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode('select');
                                  setActiveModifyPill(cur => (cur === 'project-3d' ? null : 'project-3d'));
                                  return;
                                }
                                if (item.id === 'slice') {
                                  setActiveModifyPill(null);
                                  onSliceSelection?.();
                                  return;
                                }
                                if (item.id === 'scale') {
                                  setActiveModifyPill(null);
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode(activeCanvasMode === 'scale' ? 'select' : 'scale');
                                  return;
                                }
                                if (item.id === 'clear') {
                                  setActiveModifyPill(null);
                                  onChangeCanvasMode(null);
                                  onClearProfile();
                                  return;
                                }
                                if (item.id === 'fillet') {
                                  setActiveModifyPill(null);
                                  if (onRequestFilletPathEdit) {
                                    onRequestFilletPathEdit();
                                  } else {
                                    onSelectSketchTool('select');
                                    onChangeCanvasMode('select');
                                  }
                                  return;
                                }
                                if (item.id === 'offset') {
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode('select');
                                  setActiveModifyPill(cur => (cur === 'offset' ? null : 'offset'));
                                  return;
                                }
                                if (item.id === 'mirror') {
                                  onSelectSketchTool('select');
                                  onChangeCanvasMode('select');
                                  setActiveModifyPill(cur => (cur === 'mirror' ? null : 'mirror'));
                                  return;
                                }
                                setActiveModifyPill(null);
                                onChangeCanvasMode(null);
                                onSelectSketchTool(item.id);
                              }}
                            >
                              <div className="flex w-full items-start gap-2.5">
                                <SketchFlyoutIcon
                                  id={item.id}
                                  className={`mt-0.5 ${item.destructive ? 'text-destructive' : 'text-foreground/85'}`}
                                />
                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                  <div className="flex w-full items-center justify-between gap-2">
                                    <span className="text-[13px] font-medium leading-tight">
                                      {MODIFY_MENU_KEYS[item.id] ? t(MODIFY_MENU_KEYS[item.id]) : item.label}
                                    </span>
                                    <span className="flex shrink-0 items-center gap-1.5">
                                      {isActiveItem && <span className="font-sans font-semibold text-[var(--studio-accent-text)]" aria-hidden="true">✓</span>}
                                      {item.shortcut && <ShortcutKeys keys={item.shortcut} />}
                                    </span>
                                  </div>
                                  <span className={`text-[12px] font-normal leading-snug ${item.destructive ? 'text-destructive/80' : 'text-muted-foreground'}`}>
                                    {t(item.descKey as StudioMessageKey)}
                                  </span>
                                </div>
                              </div>
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden="true" />

        {/* 1-Click Trace Image Underlay (#101) */}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
          data-sketch-trace-image-btn="true"
          title={t('sketch.dock.traceTip')}
          onClick={onTriggerTraceImage}
        >
          {t('sketch.dock.trace')}
        </Button>

        {/* Live Symmetry Mirror Axis Toggle (Off | Y | X — #101) */}
        <Button
          type="button"
          size="xs"
          variant={symmetryAxis !== 'off' ? 'secondary' : 'ghost'}
          className="h-[32px] rounded-lg px-1.5 font-mono text-[12.5px]"
          data-sketch-symmetry-toggle="true"
          data-symmetry-axis={symmetryAxis}
          aria-pressed={symmetryAxis !== 'off'}
          title={t('sketch.dock.symTip')}
          onClick={() => onChangeSymmetryAxis(nextSymmetryAxis(symmetryAxis))}
        >
          {t('sketch.dock.sym')} {symmetryAxis === 'off' ? t('sketch.dock.off') : symmetryAxis.toUpperCase()}
        </Button>

        {/* Compact Always-On Region Shade Toggle (#98) */}
        {onToggleRegionShade && (
          <Button
            type="button"
            size="xs"
            variant={regionShadeEnabled ? 'secondary' : 'ghost'}
            className={
              'h-[32px] rounded-lg px-2 text-[12.5px] font-medium ' +
              (regionShadeEnabled
                ? 'border border-primary/60 bg-primary/15 text-[var(--studio-accent-text)]'
                : 'text-muted-foreground')
            }
            data-sketch-region-shade-toggle="true"
            data-region-shade-enabled={regionShadeEnabled ? 'true' : 'false'}
            aria-pressed={regionShadeEnabled}
            title={t('sketch.regionShade.toggleTip')}
            onClick={onToggleRegionShade}
          >
            <span aria-hidden="true">◩</span> {t('sketch.regionShade.toggleLabel')}
          </Button>
        )}

        {/* Compact Lock-Tool Toggle for Continuous Primitive Drawing (#117) */}
        {onToggleToolLocked && (
          <Button
            type="button"
            size="xs"
            variant={toolLocked ? 'secondary' : 'ghost'}
            className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
            data-sketch-tool-lock="true"
            aria-pressed={toolLocked}
            title={t('sketch.dock.lockToolTip')}
            onClick={onToggleToolLocked}
          >
            {toolLocked ? '🔒' : '🔓'} {t('sketch.dock.lockTool')}
          </Button>
        )}

        {/* Compact Snap Step Toggle */}
        <Button
          type="button"
          size="xs"
          variant={snapStep > 0 ? 'secondary' : 'ghost'}
          className="h-[32px] rounded-lg px-1.5 font-mono text-[12.5px]"
          data-sketch-dock-snap="true"
          title={t('sketch.dock.snapTip')}
          onClick={onCycleSnapStep}
        >
          {t('sketch.dock.snap')} {snapStep > 0 ? `${snapStep}mm` : t('sketch.dock.off')}
        </Button>

        {/* Conditional 1-click Flatten when 2+ closed regions exist */}
        {canFlatten && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="h-[32px] rounded-lg px-1.5 text-[12.5px] font-medium"
            data-canvas-vn-flatten="true"
            title={t('sketch.dock.flattenTip')}
            onClick={onFlatten}
          >
            {t('sketch.dock.flatten')}
          </Button>
        )}
      </div>
    </div>
  );
}
