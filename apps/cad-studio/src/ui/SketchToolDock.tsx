import { useEffect, useRef, useState } from 'react';
import type { ParametricSketchProfileKind, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShortcutKeys } from '@/components/ui/kbd';
import {
  FloatingPillToolbar,
  PillToolButton,
  PillDivider,
  PillPrimaryCta,
  ToolbarPopoverMenu,
  ToolbarPopoverSection,
  ToolbarPopoverDivider,
  ToolbarPopoverItem,
} from '@/components/ui/toolbar-pill';
import { Icon } from './atoms';
import type { CanvasVectorTool, SymmetryAxis } from '../sketch/canvasVectorNetwork';
import type { Project3DMode } from '../sketch/project3dToSketch';
import type { Sketch2DBlendConfig } from '../sketch/sketch2dBlend';
import {
  MODIFY_FLYOUT_SECTIONS,
  MODIFY_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveModifyDockIconId,
  resolveModifyDockLabelKey,
  type FloatingConstraintAction,
  type ModifyInlinePillKind,
} from '../sketch/sketchToolDockModel';
import {
  ADAPTIVE_CONSTRAINT_CATALOG,
  evaluateAdaptiveConstraintsForSelection,
  type AdaptiveConstraintId,
  type ConstraintConflictAlternative,
} from '../sketch/constraintContextBar';
import { isConstructionActiveForSelection } from '../sketch/sketch2dTransform';
import {
  canCloseActiveOpenSketchChain,
  hasActiveOpenSketchChain,
  resolveSketchContextHintKey,
} from '../sketch/sketchUxV2';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatConstraintFailedHint } from '../i18n/sketchFeatureUxI18n';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { formatOsShortcut } from '../state/studioHistoryControls';
import { SketchFlyoutIcon } from './sketchFlyoutIcons';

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
  readonly centerX?: number;
  readonly centerY?: number;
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
  readonly centerRectangleMode?: boolean;
  readonly onChangeCenterRectangleMode?: (next: boolean) => void;
  readonly regionShadeEnabled?: boolean;
  readonly onToggleRegionShade?: () => void;
  readonly onSelectSketchTool: (tool: SketchTool) => void;
  readonly regularPolygonSides?: number;
  readonly onChangeRegularPolygonSides?: (sides: number) => void;
  readonly onInsertRegularPolygon?: (sides?: number) => void;
  readonly onOpenParametricProfile?: (kind: ParametricSketchProfileKind) => void;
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
  readonly cornerBlendKind?: 'fillet' | 'chamfer';
  readonly onChangeCornerBlendKind?: (kind: 'fillet' | 'chamfer') => void;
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
  readonly mirrorAxisMode?: 'bounds' | 'origin-y' | 'origin-x' | 'pick-line';
  readonly onChangeMirrorAxisMode?: (mode: 'bounds' | 'origin-y' | 'origin-x' | 'pick-line') => void;
  readonly hasPickedMirrorAxisLine?: boolean;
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
  readonly blendDraft?: Sketch2DBlendConfig;
  readonly onChangeBlendDraft?: (next: Sketch2DBlendConfig) => void;
  readonly onApplyBlend2D?: (config: Sketch2DBlendConfig) => void;
  readonly onFinishOpenChain?: () => void;
  readonly onCloseOpenChain?: () => void;
  readonly readyToExtrude?: boolean;
  readonly onFinishAndExtrude?: () => void;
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
  readonly onFinishSketch?: () => void;
}

const MODIFY_MENU_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  trim: 'sketch.modify.trim',
  extend: 'sketch.modify.extend',
  split: 'sketch.modify.split',
  fillet: 'sketch.modify.fillet',
  chamfer: 'sketch.modify.chamfer',
  offset: 'sketch.modify.offset',
  mirror: 'sketch.modify.mirror',
  pattern: 'sketch.modify.pattern',
  'project-3d': 'sketch.modify.project3d',
  blend: 'sketch.modify.blend',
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
  'midpoint',
  'fix',
]);

const DEFAULT_CONSTRAINT_REASON_KEYS: Readonly<Record<AdaptiveConstraintId, StudioMessageKey>> = Object.freeze({
  horizontal: 'sketch.constraint.reason.needSingleLineOrTwoPoints',
  vertical: 'sketch.constraint.reason.needSingleLineOrTwoPoints',
  dimension: 'sketch.constraint.reason.needDimensionable',
  coincident: 'sketch.constraint.reason.needTwoPointsOrCurve',
  midpoint: 'sketch.constraint.reason.needPointAndLine',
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
  centerX: 0,
  centerY: 0,
});

const DEFAULT_BLEND_DRAFT: Sketch2DBlendConfig = Object.freeze({
  mode: 'closed-loft',
  capStyle: 'tangent',
  tension: 0.4,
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
  const [openFlyout, setOpenFlyout] = useState<'select' | 'line' | 'rect' | 'circle' | 'arc' | 'modify' | 'constraints' | null>(null);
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
  const modifyDockLabel = t(resolveModifyDockLabelKey(sketch.tool, activeCanvasMode, activeModifyPill) as StudioMessageKey);
  const modifyDockIconId = resolveModifyDockIconId(sketch.tool, activeCanvasMode, activeModifyPill);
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
    if (!Number.isFinite(raw) || Math.abs(raw) < 1e-6) return;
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

  const isLineCurveGroupActive =
    activeModifyPill === null
    && (activeCanvasMode === 'pen'
      || activeCanvasMode === 'pencil'
      || activeCanvasMode === 'bend'
      || (!activeCanvasMode
        && (sketch.tool === 'polygon'
          || sketch.tool === 'spline'
          || sketch.tool === 'equation-curve'
          || sketch.tool === 'band')));

  const lineCurveGroupLabel =
    activeCanvasMode === 'pen'
      ? t('sketch.dock.pen')
      : activeCanvasMode === 'pencil'
        ? t('sketch.dock.pencil')
        : activeCanvasMode === 'bend'
          ? t('sketch.dock.bend')
          : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'
            ? t('sketch.tool.splineShort')
            : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'
              ? t('sketch.shape.equationCurveShort')
              : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'
                ? t('sketch.shape.bandShort')
                : t('sketch.tool.line');

  const lineCurveGroupIcon =
    activeCanvasMode === 'pen'
      ? <Icon name="cad-sk-pen" />
      : activeCanvasMode === 'pencil'
        ? <SketchFlyoutIcon id="pencil" />
        : activeCanvasMode === 'bend'
          ? <Icon name="cad-sk-bezier" />
          : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'
            ? <Icon name="cad-sk-spline" />
            : <Icon name="cad-sk-line" />;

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
        aria-label="2D Sketch Tools"
        data-sketch-tool-dock="true"
        data-active-slot={activeSlot}
        onPointerDown={e => e.stopPropagation()}
      >
        {/* 1. Select / Transform / Scale Split Tool (V / K / B) — Default main click enters clean CAD Entity & Constraint Select */}
        <div className="relative">
          <PillToolButton
            icon={<Icon name="cad-sk-select" />}
            label={
              activeCanvasMode === 'scale'
                ? t('sketch.dock.scale')
                : activeCanvasMode === 'select'
                  ? t('sketch.dock.transformBoxShort')
                  : t('sketch.dock.select')
            }
            active={activeSlot === 'select'}
            hasMenu
            menuOpen={openFlyout === 'select'}
            menuAriaLabel={t('sketch.dock.select')}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'select' ? null : 'select'))}
            data-sketch-dock-tool="select"
            data-canvas-vn-tool={
              activeCanvasMode === 'scale'
                ? 'scale'
                : activeCanvasMode === 'select'
                  ? 'transform'
                  : 'select'
            }
            title={t('sketch.dock.selectTip')}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              setConstraintHintText(null);
              onCancelPendingConstraint?.();
              onSelectSketchTool('select');
              onChangeCanvasMode(null);
            }}
          />
          {openFlyout === 'select' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] left-0 z-50 w-[312px]"
              aria-label={t('sketch.dock.select')}
              data-sketch-dock-flyout="select"
            >
              <ToolbarPopoverSection>{t('sketch.dock.select')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<Icon name="cad-sk-select" small />}
                shortcut="V"
                description={t('sketch.dock.selectEntitiesDesc')}
                active={activeCanvasMode === null && activeModifyPill === null && sketch.tool === 'select'}
                checked={activeCanvasMode === null && activeModifyPill === null && sketch.tool === 'select'}
                data-sketch-select-mode="entities"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  setConstraintHintText(null);
                  onCancelPendingConstraint?.();
                  onSelectSketchTool('select');
                  onChangeCanvasMode(null);
                }}
              >
                {t('sketch.dock.selectEntities')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="scale" />}
                description={t('sketch.dock.transformBoxDesc')}
                active={activeCanvasMode === 'select' && activeModifyPill === null}
                checked={activeCanvasMode === 'select' && activeModifyPill === null}
                data-sketch-select-mode="transform"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode('select');
                }}
              >
                {t('sketch.dock.transformBox')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="scale" />}
                shortcut="K"
                description={t('sketch.dock.scaleDesc')}
                active={activeCanvasMode === 'scale'}
                checked={activeCanvasMode === 'scale'}
                data-sketch-select-mode="scale"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode('scale');
                }}
              >
                {t('sketch.modify.scale')}
              </ToolbarPopoverItem>
              <ToolbarPopoverDivider />
              <ToolbarPopoverItem
                icon={<Icon name="cad-sk-band" small />}
                shortcut="B"
                description={t('sketch.dock.bucketDesc')}
                active={activeCanvasMode === 'paint-bucket'}
                checked={activeCanvasMode === 'paint-bucket'}
                data-sketch-select-mode="paint-bucket"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode(activeCanvasMode === 'paint-bucket' ? null : 'paint-bucket');
                }}
              >
                {t('sketch.dock.bucket')}
              </ToolbarPopoverItem>
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 2. Line & Curves Split Tool (L / ⇧S / P / ⇧P / ⌘ / U / ⇧M) — 1D open/closed paths & curves */}
        <div className="relative">
          <PillToolButton
            icon={lineCurveGroupIcon}
            label={lineCurveGroupLabel}
            active={isLineCurveGroupActive}
            hasMenu
            menuOpen={openFlyout === 'line'}
            menuAriaLabel={t('sketch.flyout.linesCurves')}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'line' ? null : 'line'))}
            data-sketch-quick-tool="polygon"
            title={`${t('sketch.flyout.linesCurves')} (L)`}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              if (activeCanvasMode === 'pen' || activeCanvasMode === 'pencil' || activeCanvasMode === 'bend') {
                return;
              }
              onChangeCanvasMode(null);
              const keepCurveTool =
                sketch.tool === 'spline' || sketch.tool === 'equation-curve' || sketch.tool === 'band'
                  ? sketch.tool
                  : 'polygon';
              onSelectSketchTool(keepCurveTool);
            }}
          />
          {openFlyout === 'line' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] left-0 z-50 w-[256px]"
              aria-label={t('sketch.flyout.linesCurves')}
              data-sketch-dock-flyout="line"
            >
              <ToolbarPopoverSection>{t('sketch.flyout.linesCurves')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="polygon" />}
                shortcut="L"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'polygon'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'polygon'}
                data-sketch-line-mode="polygon"
                data-sketch-shape-item="polygon"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('polygon');
                }}
              >
                {t('sketch.shape.polygon')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="spline" />}
                shortcut="⇧S"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'spline'}
                data-sketch-line-mode="spline"
                data-sketch-shape-item="spline"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('spline');
                }}
              >
                {t('sketch.shape.spline')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<Icon name="cad-sk-pen" small />}
                shortcut="P"
                active={activeCanvasMode === 'pen'}
                checked={activeCanvasMode === 'pen'}
                data-sketch-dock-tool="pen"
                data-canvas-vn-tool="pen"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode(activeCanvasMode === 'pen' ? null : 'pen');
                }}
              >
                {t('sketch.dock.pen')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="pencil" />}
                shortcut="⇧P"
                active={activeCanvasMode === 'pencil'}
                checked={activeCanvasMode === 'pencil'}
                data-sketch-shape-item="pencil"
                data-canvas-vn-tool="pencil"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode(activeCanvasMode === 'pencil' ? null : 'pencil');
                }}
              >
                {t('sketch.dock.pencil')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<Icon name="cad-sk-bezier" small />}
                shortcut="⌘"
                active={activeCanvasMode === 'bend'}
                checked={activeCanvasMode === 'bend'}
                data-sketch-dock-tool="bend"
                data-canvas-vn-tool="bend"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onSelectSketchTool('select');
                  onChangeCanvasMode(activeCanvasMode === 'bend' ? null : 'bend');
                }}
              >
                {t('sketch.dock.bend')}
              </ToolbarPopoverItem>
              <ToolbarPopoverDivider />
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="equation-curve" />}
                shortcut="U"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'equation-curve'}
                data-sketch-line-mode="equation-curve"
                data-sketch-shape-item="equation-curve"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('equation-curve');
                }}
              >
                {t('sketch.shape.equationCurve')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="band" />}
                shortcut="⇧M"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'band'}
                data-sketch-line-mode="band"
                data-sketch-shape-item="band"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('band');
                }}
              >
                {t('sketch.shape.band')}
              </ToolbarPopoverItem>
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 3. Rectangle, Slot & Regular Polygon Split Tool (R / ⇧O) */}
        <div className="relative">
          <PillToolButton
            icon={
              activeCanvasMode === 'regular-polygon'
                ? <SketchFlyoutIcon id="polygon" />
                : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'slot'
                  ? <SketchFlyoutIcon id="slot" />
                  : <Icon name="cad-sk-rect" />
            }
            label={
              activeCanvasMode === 'regular-polygon'
                ? t('sketch.shape.regularPolygonShort')
                : !activeCanvasMode && activeModifyPill === null && sketch.tool === 'slot'
                  ? t('sketch.shape.slot')
                  : centerRectangleMode
                    ? t('sketch.tool.rectCenterShort')
                    : t('sketch.tool.rectShort')
            }
            active={
              activeModifyPill === null
              && (activeCanvasMode === 'regular-polygon'
                || (!activeCanvasMode && (sketch.tool === 'rectangle' || sketch.tool === 'slot')))
            }
            hasMenu
            menuOpen={openFlyout === 'rect'}
            menuAriaLabel={t('sketch.flyout.rectSlots')}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'rect' ? null : 'rect'))}
            data-sketch-quick-tool="rectangle"
            data-sketch-rect-center={centerRectangleMode ? 'true' : 'false'}
            title={`${centerRectangleMode ? t('sketch.tool.rectCenter') : t('sketch.tool.rectCorner')} (R)`}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              if (activeCanvasMode === 'regular-polygon') {
                return;
              }
              onChangeCanvasMode(null);
              onSelectSketchTool(sketch.tool === 'slot' ? 'slot' : 'rectangle');
            }}
          />
          {openFlyout === 'rect' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] left-0 z-50 w-[248px]"
              aria-label={t('sketch.flyout.rectSlots')}
              data-sketch-dock-flyout="rect"
            >
              <ToolbarPopoverSection>{t('sketch.flyout.rectSlots')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="rectangle" />}
                shortcut="R"
                active={!activeCanvasMode && sketch.tool === 'rectangle' && !centerRectangleMode}
                checked={!activeCanvasMode && sketch.tool === 'rectangle' && !centerRectangleMode}
                data-sketch-rect-mode="corner"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCenterRectangleMode?.(false);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('rectangle');
                }}
              >
                {t('sketch.tool.rectCorner')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="rectangle" />}
                active={!activeCanvasMode && sketch.tool === 'rectangle' && centerRectangleMode}
                checked={!activeCanvasMode && sketch.tool === 'rectangle' && centerRectangleMode}
                data-sketch-rect-mode="center"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCenterRectangleMode?.(true);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('rectangle');
                }}
              >
                {t('sketch.tool.rectCenter')}
              </ToolbarPopoverItem>
              <ToolbarPopoverDivider />
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="slot" />}
                shortcut="⇧O"
                active={!activeCanvasMode && sketch.tool === 'slot'}
                checked={!activeCanvasMode && sketch.tool === 'slot'}
                data-sketch-rect-mode="slot"
                data-sketch-shape-item="slot"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('slot');
                }}
              >
                {t('sketch.shape.slot')}
              </ToolbarPopoverItem>
              {onInsertRegularPolygon && (
                <>
                  <ToolbarPopoverDivider />
                  <ToolbarPopoverItem
                    icon={<SketchFlyoutIcon id="polygon" />}
                    active={activeCanvasMode === 'regular-polygon'}
                    checked={activeCanvasMode === 'regular-polygon'}
                    data-sketch-rect-mode="regular-polygon"
                    data-sketch-shape-item="regular-polygon"
                    onClick={() => {
                      setOpenFlyout(null);
                      setActiveModifyPill(null);
                      onSelectSketchTool('select');
                      onChangeCanvasMode('regular-polygon');
                    }}
                  >
                    {t('sketch.shape.regularPolygon')}
                  </ToolbarPopoverItem>
                </>
              )}
              {onOpenParametricProfile && (
                <>
                  <ToolbarPopoverDivider />
                  <ToolbarPopoverSection>{t('sketch.parametricProfile.sectionTitle')}</ToolbarPopoverSection>
                  {([
                    { kind: 'involute-gear', icon: 'parametric-involute-gear', labelKey: 'sketch.parametricProfile.kind.involute-gear' },
                    { kind: 'bolt-circle', icon: 'parametric-bolt-circle', labelKey: 'sketch.parametricProfile.kind.bolt-circle' },
                    { kind: 'keyway-shaft', icon: 'parametric-keyway-shaft', labelKey: 'sketch.parametricProfile.kind.keyway-shaft' },
                    { kind: 'hex-nut', icon: 'parametric-hex-nut', labelKey: 'sketch.parametricProfile.kind.hex-nut' },
                  ] as const).map(item => (
                    <ToolbarPopoverItem
                      key={item.kind}
                      icon={<SketchFlyoutIcon id={item.icon} />}
                      data-sketch-shape-item={`parametric-${item.kind}`}
                      data-sketch-parametric-item={item.kind}
                      onClick={() => {
                        setOpenFlyout(null);
                        setActiveModifyPill(null);
                        onChangeCanvasMode(null);
                        onSelectSketchTool('select');
                        onOpenParametricProfile(item.kind);
                      }}
                    >
                      {t(item.labelKey)}
                    </ToolbarPopoverItem>
                  ))}
                </>
              )}
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 4. Circle & Ellipse Split Tool (C / I) — Closed Conics */}
        <div className="relative">
          <PillToolButton
            icon={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse' ? <SketchFlyoutIcon id="ellipse" /> : <Icon name="cad-sk-circle" />}
            label={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse' ? t('sketch.shape.ellipse') : t('sketch.tool.circle')}
            active={!activeCanvasMode && activeModifyPill === null && (sketch.tool === 'circle' || sketch.tool === 'ellipse')}
            hasMenu
            menuOpen={openFlyout === 'circle'}
            menuAriaLabel={t('sketch.flyout.circlesEllipses')}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'circle' ? null : 'circle'))}
            data-sketch-quick-tool="circle"
            title={`${t('sketch.flyout.circlesEllipses')} (C)`}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              onChangeCanvasMode(null);
              onSelectSketchTool(sketch.tool === 'ellipse' ? 'ellipse' : 'circle');
            }}
          />
          {openFlyout === 'circle' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] left-0 z-50 w-[248px]"
              aria-label={t('sketch.flyout.circlesEllipses')}
              data-sketch-dock-flyout="circle"
            >
              <ToolbarPopoverSection>{t('sketch.flyout.circlesEllipses')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="circle" />}
                shortcut="C"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'circle'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'circle'}
                data-sketch-circle-mode="circle"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('circle');
                }}
              >
                {t('sketch.shape.circle')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="ellipse" />}
                shortcut="I"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'ellipse'}
                data-sketch-circle-mode="ellipse"
                data-sketch-shape-item="ellipse"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('ellipse');
                }}
              >
                {t('sketch.shape.ellipse')}
              </ToolbarPopoverItem>
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 5. Circular Arc Split Tool (A / Q) — 3-Point Arc & Center Arc */}
        <div className="relative">
          <PillToolButton
            icon={<Icon name="cad-sk-arc" />}
            label={!activeCanvasMode && sketch.tool === 'carc' ? t('sketch.shape.carcShort') : t('sketch.tool.arc')}
            active={!activeCanvasMode && activeModifyPill === null && (sketch.tool === 'arc' || sketch.tool === 'carc')}
            hasMenu
            menuOpen={openFlyout === 'arc'}
            menuAriaLabel={t('sketch.flyout.arcs')}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'arc' ? null : 'arc'))}
            data-sketch-quick-tool="arc"
            title={`${t('sketch.flyout.arcs')} (A)`}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              onChangeCanvasMode(null);
              onSelectSketchTool(sketch.tool === 'carc' ? 'carc' : 'arc');
            }}
          />
          {openFlyout === 'arc' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] right-0 z-50 w-[248px]"
              aria-label={t('sketch.flyout.arcs')}
              data-sketch-dock-flyout="arc"
            >
              <ToolbarPopoverSection>{t('sketch.flyout.arcs')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="arc" />}
                shortcut="A"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'arc'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'arc'}
                data-sketch-arc-mode="arc"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('arc');
                }}
              >
                {t('sketch.shape.arc')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="carc" />}
                shortcut="Q"
                active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'carc'}
                checked={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'carc'}
                data-sketch-arc-mode="carc"
                onClick={() => {
                  setOpenFlyout(null);
                  setActiveModifyPill(null);
                  onChangeCanvasMode(null);
                  onSelectSketchTool('carc');
                }}
              >
                {t('sketch.shape.carc')}
              </ToolbarPopoverItem>
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 6. Text Tool (G) — Direct Annotation / Engraved Text (zero catch-all "Shapes" menu) */}
        <PillToolButton
          icon={<SketchFlyoutIcon id="text" />}
          label={t('sketch.shape.text')}
          active={!activeCanvasMode && activeModifyPill === null && sketch.tool === 'text'}
          data-sketch-quick-tool="text"
          data-sketch-shape-item="text"
          title={`${t('sketch.shape.text')} (G)`}
          onClick={() => {
            setOpenFlyout(null);
            setActiveModifyPill(null);
            onChangeCanvasMode(null);
            onSelectSketchTool('text');
          }}
        />

        <PillDivider />

        {/* 7. Modify Flyout (Trim, Extend, Split, 2D Fillet, Offset, Mirror, 2D Pattern, Project 3D, 2D Loft, Outline, Trace Image, Snap, Lock) */}
        <div className="relative">
          <PillToolButton
            icon={modifyDockIconId === 'trim' ? <Icon name="cad-sk-trim" /> : <SketchFlyoutIcon id={modifyDockIconId} />}
            label={modifyDockLabel}
            active={activeSlot === 'modify'}
            hasMenu
            menuOpen={openFlyout === 'modify'}
            menuAriaLabel={t('sketch.modify.toolsAria')}
            onMenuToggle={e => {
              e.stopPropagation();
              setOpenFlyout(cur => (cur === 'modify' ? null : 'modify'));
            }}
            data-sketch-dock-tool="modify"
            title={t('sketch.dock.modifyTip').replace('⌘J', formatOsShortcut('⌘J'))}
            onClick={() => {
              setOpenFlyout(null);
              setActiveModifyPill(null);
              onChangeCanvasMode(null);
              onSelectSketchTool('trim');
            }}
          />
          {openFlyout === 'modify' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[min(76vh,560px)] w-[300px] overflow-y-auto"
              aria-label={t('sketch.modify.toolsAria')}
              data-sketch-dock-flyout="modify"
            >
              <div data-sketch-modify-section="constraints">
                <ToolbarPopoverItem
                  icon={<Icon name="cad-sk-constraint" small />}
                  shortcut="▸"
                  description={t('sketch.modify.constraintsDesc')}
                  data-sketch-modify-item="constraints"
                  onClick={() => setOpenFlyout('constraints')}
                >
                  {t('sketch.constraints.menuTitle')}
                </ToolbarPopoverItem>
                <ToolbarPopoverDivider />
              </div>
              {MODIFY_FLYOUT_SECTIONS.map((section, sectionIdx) => {
                const sectionItems = MODIFY_FLYOUT_TOOLS.filter(it => it.section === section.id);
                return (
                  <div key={section.id} data-sketch-modify-section={section.id}>
                    {sectionIdx > 0 && <ToolbarPopoverDivider />}
                    <ToolbarPopoverSection>{t(section.titleKey as StudioMessageKey)}</ToolbarPopoverSection>
                    {sectionItems.map(item => {
                      const isActiveItem =
                        (item.id === 'construction' && Boolean(sketch.construct))
                        || (item.id === 'fillet' && activeCanvasMode === 'fillet' && cornerBlendKind === 'fillet')
                        || (item.id === 'chamfer' && activeCanvasMode === 'fillet' && cornerBlendKind === 'chamfer')
                        || (item.id === 'scale' && activeCanvasMode === 'scale')
                        || (item.id === 'offset' && activeModifyPill === 'offset')
                        || (item.id === 'mirror' && activeModifyPill === 'mirror')
                        || (item.id === 'pattern' && activeModifyPill === 'pattern')
                        || (item.id === 'project-3d' && activeModifyPill === 'project-3d')
                        || (item.id === 'blend' && activeModifyPill === 'blend')
                        || (item.id === 'outline-stroke' && activeModifyPill === 'outline-stroke')
                        || ((item.id === 'trim' || item.id === 'extend' || item.id === 'split') && !activeCanvasMode && activeModifyPill === null && sketch.tool === item.id);
                      return (
                        <div key={item.id}>
                          {item.destructive && <ToolbarPopoverDivider />}
                          <ToolbarPopoverItem
                            icon={
                              <SketchFlyoutIcon
                                id={item.id}
                                className={item.destructive ? 'text-destructive' : ''}
                              />
                            }
                            shortcut={item.shortcut ? <ShortcutKeys keys={item.shortcut} /> : undefined}
                            active={isActiveItem}
                            checked={isActiveItem}
                            className={item.destructive ? 'text-destructive hover:bg-destructive/10' : ''}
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
                              if (item.id === 'blend') {
                                onSelectSketchTool('select');
                                onChangeCanvasMode('select');
                                setActiveModifyPill(cur => (cur === 'blend' ? null : 'blend'));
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
                              if (item.id === 'fillet' || item.id === 'chamfer') {
                                setActiveModifyPill(null);
                                onChangeCornerBlendKind?.(item.id === 'chamfer' ? 'chamfer' : 'fillet');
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
                            {MODIFY_MENU_KEYS[item.id] ? t(MODIFY_MENU_KEYS[item.id]!) : item.label}
                          </ToolbarPopoverItem>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              <ToolbarPopoverDivider />
              <ToolbarPopoverSection>{t('sketch.flyout.sketchOptions')}</ToolbarPopoverSection>
              <ToolbarPopoverItem
                icon={<SketchFlyoutIcon id="trace-image" />}
                shortcut={<ShortcutKeys keys="⌘V" />}
                data-sketch-trace-image-menu="true"
                onClick={() => {
                  setOpenFlyout(null);
                  onTriggerTraceImage();
                }}
              >
                {t('sketch.shape.traceImage')}
              </ToolbarPopoverItem>
              <ToolbarPopoverItem
                shortcut={snapStep > 0 ? `${snapStep} mm` : t('sketch.dock.off')}
                active={snapStep > 0}
                data-sketch-dock-snap="true"
                onClick={() => onCycleSnapStep()}
              >
                {t('sketch.dock.snap')}
              </ToolbarPopoverItem>
              {onToggleRegionShade && (
                <ToolbarPopoverItem
                  active={Boolean(regionShadeEnabled)}
                  checked={Boolean(regionShadeEnabled)}
                  className={
                    regionShadeEnabled
                      ? 'border border-primary/70 bg-primary/15 font-medium text-[var(--studio-accent-text)]'
                      : ''
                  }
                  data-sketch-region-shade-toggle="true"
                  data-region-shade-enabled={regionShadeEnabled ? 'true' : 'false'}
                  onClick={() => onToggleRegionShade()}
                >
                  {t('sketch.regionShade.toggleLabel')}
                </ToolbarPopoverItem>
              )}
              {onToggleToolLocked && (
                <ToolbarPopoverItem
                  active={Boolean(toolLocked)}
                  checked={Boolean(toolLocked)}
                  data-sketch-tool-lock="true"
                  onClick={() => onToggleToolLocked()}
                >
                  {t('sketch.dock.lockTool')}
                </ToolbarPopoverItem>
              )}
              {canFlatten && (
                <ToolbarPopoverItem
                  data-canvas-vn-flatten="true"
                  onClick={() => {
                    setOpenFlyout(null);
                    onFlatten();
                  }}
                >
                  {t('sketch.dock.flatten')}
                </ToolbarPopoverItem>
              )}
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 8. Geometric Constraints Flyout (All 11 constraints — Mockups #05 & #12) */}
        <div className="relative">
          <PillToolButton
            icon={<Icon name="cad-sk-constraint" />}
            label={t('sketch.dock.constShort')}
            active={openFlyout === 'constraints' || pendingConstraintId !== null}
            hasMenu
            menuOnly
            menuOpen={openFlyout === 'constraints'}
            onMenuToggle={() => setOpenFlyout(cur => (cur === 'constraints' ? null : 'constraints'))}
            data-sketch-dock-tool="constraints"
            title={t('sketch.dock.constraintsTip')}
          />
          {openFlyout === 'constraints' && (
            <ToolbarPopoverMenu
              className="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[min(74vh,520px)] w-[296px] overflow-y-auto"
              aria-label={t('sketch.constraints.menuTitle')}
              data-sketch-dock-flyout="constraints"
            >
              <ToolbarPopoverSection>{t('sketch.constraints.menuTitle')}</ToolbarPopoverSection>
              {GEOMETRIC_CONSTRAINT_SPECS.map(spec => {
                const evaluatedItem = adaptiveById.get(spec.id);
                const canApply = Boolean(evaluatedItem?.enabled);
                const reasonKey = evaluatedItem?.disabledReasonKey ?? DEFAULT_CONSTRAINT_REASON_KEYS[spec.id];
                const reasonText = t(reasonKey);
                return (
                  <ToolbarPopoverItem
                    key={spec.id}
                    icon={
                      <span className="inline-flex w-4 justify-center font-mono text-[12.5px] text-[var(--studio-accent-text,#2563EB)]" aria-hidden="true">
                        {spec.glyph}
                      </span>
                    }
                    description={!canApply ? reasonText : undefined}
                    active={Boolean(evaluatedItem?.alreadyApplied) || pendingConstraintId === spec.id}
                    checked={Boolean(evaluatedItem?.alreadyApplied)}
                    data-sketch-constraint-menu-item={spec.id}
                    data-constraint-ready={canApply ? 'true' : 'false'}
                    onClick={() => {
                      setOpenFlyout(null);
                      const clickAction = resolveConstraintItemClickAction(spec.id, pendingConstraintId, canApply);
                      if (clickAction === 'apply') {
                        setConstraintHintText(
                          t('sketch.constraint.appliedTitle', { name: `${spec.glyph} ${t(spec.labelKey)}` }),
                        );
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
                    {t(spec.labelKey)}
                  </ToolbarPopoverItem>
                );
              })}
            </ToolbarPopoverMenu>
          )}
        </div>

        {/* 9. Dimension (D) — Mockup #05 primary tool */}
        <PillToolButton
          icon={<Icon name="cad-sk-dim" />}
          label={t('sketch.dock.dim')}
          active={activeSlot === 'dimension'}
          data-sketch-dock-tool="dimension"
          title={t('sketch.dock.dimTip')}
          onClick={() => {
            setOpenFlyout(null);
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

      {/* Regular Polygon Inline Option Pill (Sides 3–64 + Click-Drag / Origin Insert — #639) */}
      {activeCanvasMode === 'regular-polygon' && activeModifyPill === null && openFlyout === null && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-2 rounded-full border border-primary/50 bg-popover/96 px-3 py-1 text-[12px] shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.shape.regularPolygon')}
          data-sketch-regular-polygon-bar="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <label className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
            <span>{t('sketch.regularPolygon.sides')}</span>
            <Input
              type="number"
              min={3}
              max={64}
              step={1}
              aria-label={t('sketch.regularPolygon.sidesAria')}
              data-regular-polygon-sides-input="true"
              value={regularPolygonSides}
              className="h-6 w-14 px-1.5 font-mono text-[12px]"
              onChange={e => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  onChangeRegularPolygonSides?.(Math.max(3, Math.min(64, Math.round(n))));
                }
              }}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onInsertRegularPolygon?.(regularPolygonSides);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onChangeCanvasMode(null);
                }
              }}
            />
          </label>
          <span className="hidden text-[12px] text-muted-foreground sm:inline">
            · {t('sketch.regularPolygon.hint', { sides: regularPolygonSides })}
          </span>
          {onInsertRegularPolygon && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="h-[26px] rounded-full border border-primary/55 px-2.5 text-[12px] font-medium text-foreground"
              data-regular-polygon-insert="true"
              onClick={() => onInsertRegularPolygon(regularPolygonSides)}
            >
              {t('sketch.regularPolygon.insertBtn')}
            </Button>
          )}
        </div>
      )}

      {/* Active Open-Chain Helper Pill (Line / Arc mid-draw: 1-click End Line / Close Loop + precision Tab hint) */}
      {!activeCanvasMode && activeModifyPill === null && openFlyout === null && hasActiveOpenSketchChain(sketch) && sketch.shape?.kind === 'polygon' && (
        <div
          className="pointer-events-auto mt-1 flex flex-wrap items-center gap-1.5 rounded-full border border-primary/50 bg-popover/96 px-3 py-1 text-[12px] shadow-lg backdrop-blur-md"
          role="toolbar"
          aria-label={t('sketch.openPolyline')}
          data-sketch-open-chain-pill="true"
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="font-mono text-[11.5px] font-medium text-[var(--studio-accent-text)]">
            {t('sketch.openChain.pointsBadge', { count: sketch.shape.points.length })}
          </span>
          <span className="hidden text-[11.5px] text-muted-foreground sm:inline">
            · {t('sketch.openChain.precisionHint')}
          </span>
          {onFinishOpenChain && sketch.shape.points.length >= 2 && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-border/80" aria-hidden="true" />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                className="h-[26px] gap-1 rounded-full border border-primary/55 px-2.5 text-[12px] font-medium text-foreground"
                data-sketch-end-chain="true"
                onClick={() => onFinishOpenChain()}
              >
                <span>✓ {t('sketch.openChain.endBtn')}</span>
                <ShortcutKeys keys="Enter" />
              </Button>
            </>
          )}
          {onCloseOpenChain && canCloseActiveOpenSketchChain(sketch) && (
            <Button
              type="button"
              size="xs"
              variant="default"
              className="h-[26px] rounded-full px-2.5 text-[12px] font-medium"
              data-sketch-close-chain="true"
              onClick={() => onCloseOpenChain()}
            >
              ◎ {t('sketch.openChain.closeBtn')}
            </Button>
          )}
        </div>
      )}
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
          className="pointer-events-auto mt-1 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[12.5px] shadow-xl backdrop-blur-md"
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

      {/* Interactive 2D Corner Fillet / Chamfer Pill (`F` shortcut — UX Overhaul #3, #1590) */}
      {activeCanvasMode === 'fillet' && (
        <div
          className="pointer-events-auto mt-1 flex items-center gap-1.5 rounded-full border border-sky-500/45 bg-popover/96 px-3 py-1.5 text-[13px] shadow-xl backdrop-blur-md"
          role="toolbar"
          aria-label={t(cornerBlendKind === 'chamfer' ? 'sketch.modify.chamfer' : 'sketch.modify.fillet')}
          data-sketch-fillet-pill="true"
          data-sketch-corner-mode={cornerBlendKind}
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
              onChangeCanvasMode('select');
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
                handleApplyOffsetSubmit();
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
            disabled={offsetDistInvalid}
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


      {/* Whisper-Quiet 1-Line Live Contextual Action-Hint Strip stacked cleanly below the floating sketch ribbon & active modify pill (#1369) */}
      <div
        className={`sketch-bottom-hint-pill pointer-events-none relative z-20 mt-1 max-w-[min(88vw,560px)] truncate rounded-full border px-3.5 py-1 text-[11.5px] tracking-tight shadow-sm backdrop-blur-md ${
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
