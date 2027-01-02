import type { ParametricSketchProfileKind, SketchState, SketchTool } from '@barocss/cad-model/sketch';
import type { CanvasVectorTool, SymmetryAxis } from '../../sketch/canvasVectorNetwork';
import type { Project3DMode } from '../../sketch/project3dToSketch';
import type { Sketch2DBlendConfig } from '../../sketch/sketch2dBlend';
import type {
  FloatingConstraintAction,
  ModifyInlinePillKind,
} from '../../sketch/sketchToolDockModel';
import {
  ADAPTIVE_CONSTRAINT_CATALOG,
  type AdaptiveConstraintId,
  type ConstraintConflictAlternative,
} from '../../sketch/constraintContextBar';
import type { StudioMessageKey } from '../../i18n/studioI18n';

export type SketchDockFlyoutId =
  | 'select'
  | 'line'
  | 'rect'
  | 'circle'
  | 'arc'
  | 'modify'
  | 'constraints'
  | null;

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
  readonly onRequestFilletPathEdit?: (kind?: 'fillet' | 'chamfer') => void;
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
  readonly onInvalidOffsetSubmit?: () => void;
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

export const MODIFY_MENU_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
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

export const GEOMETRIC_CONSTRAINT_IDS: readonly AdaptiveConstraintId[] = Object.freeze([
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

export const DEFAULT_CONSTRAINT_REASON_KEYS: Readonly<Record<AdaptiveConstraintId, StudioMessageKey>> = Object.freeze({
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

export const GEOMETRIC_CONSTRAINT_SPECS = Object.freeze(
  GEOMETRIC_CONSTRAINT_IDS.flatMap(id => {
    const spec = ADAPTIVE_CONSTRAINT_CATALOG.find(item => item.id === id);
    return spec ? [spec] : [];
  }),
);

export const ACTIVE_SEG_CLS =
  'border border-primary bg-primary/18 font-semibold text-[var(--studio-accent-text)]';
export const IDLE_SEG_CLS = 'border border-transparent text-muted-foreground hover:text-foreground';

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

export const DEFAULT_PATTERN_DRAFT: Pattern2DPillConfig = Object.freeze({
  mode: 'linear',
  count: 4,
  countY: 1,
  dxMm: 25,
  dyMm: 25,
  totalAngleDeg: 360,
  centerX: 0,
  centerY: 0,
});

export const DEFAULT_BLEND_DRAFT: Sketch2DBlendConfig = Object.freeze({
  mode: 'closed-loft',
  capStyle: 'tangent',
  tension: 0.4,
});
