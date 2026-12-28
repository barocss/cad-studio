import { canRecordOpenSplineFitPointDraft, isOpenSplineFitPointChange } from '../sketch/openSplineFitPointHistory';
import { canRecordOpenArcRadiusDraft, isOpenArcRadiusChange } from '../sketch/openArcRadiusHistory';
import { slotEndpoint } from '../sketch/slotEndpoint';
import { canEditOpenPolylineTerminalDraft, openPolylineTerminalLength } from '../sketch/openPolylineTerminalLength';
import { canEditOpenLineLength, openLineLength } from '../sketch/openLineLength';
import { slotWidth } from '../sketch/slotWidth';
import { isShapeFixed, setShapeFixed } from '../sketch/sketch2dTransform';
import { slotCentre } from '../sketch/slotCentre';
import { countPickedSketchEdges, type SketchEdgeExtrudeKind } from '../sketch/sketchEdgeExtrude';
import {
  findSelectedParametricProfileGroup,
  type ParametricProfileDraftState,
  type SketchParametricProfileMeta,
} from '../sketch/sketchParametricProfiles';
import {
  SketchParametricProfileEditCard,
  SketchParametricProfilePanel,
} from './SketchParametricProfilePanel';
import { VertexPlaneSummary } from './VertexPlaneSummary';
import { Icon } from './atoms';
import type { CoordinateIntent } from '../sketch/coordinateFeedback';
import { formatSketchRefusalMessage, SKETCH_MODIFY_TOOL_HINTS, SketchRefusalDiagnostic, SketchSolverDiagnostics } from './sketchPresentation';
import { sketchProfileSummary, sketchStatus, type SketchBadgeTone } from './sketchSettledStatus';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { featureLabel } from '@barocss/cad-model/doc';
import { constructionPlaneIndices, isReservedParameterIdentifier, PARAMETER_NAME } from '@barocss/cad-model/engine';
import { bezierError, wellFormedBezier } from '@barocss/cad-model/sketch';
import {
  commitDimension,
  diagnoseSketchWithGcs,
  evaluateEquationCurveShape,
  wellFormedEquationCurve,
  type SketchPendingParam,
} from '@barocss/cad-model/sketch';
import { evaluateNumericExpressionDetailed, initialExpressionPrefix, isDuplicatePromotedInput, isFeatureExpressionTriggerKey, type PromotedExpressionGuard } from '../app/mathExpression';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type ReactNode } from 'react';
import type { SketchAnchor, SketchShape, SketchState } from '../viewport/Viewport';
import { arcOf, arcPairs, canBeTangent, inferredHV, radiusToBulge, samePair, type ArcPair, type P2 } from '@barocss/cad-model/sketch';
import { isSettled, solveShape, type EditRefusalClassification } from '@barocss/cad-model/sketch';
import {
  registerActiveExpressionEditor,
  restoreInputCaret,
  spliceTokenAtSelection,
  type StagedDimensionPromotion,
} from '../app/expressionReferenceBridge';
import {
  allocateNextDimensionSymbol,
  evaluateInlineFieldInput,
  wouldReferenceCreateCycle,
} from '../app/inlineDimensionHelper';
import { respline, splineAutoHandles, splineEditError, splineMatches, type SplineDef } from '@barocss/cad-model/sketch/spline';
import { ellipseMatches, type EllipseDef } from '@barocss/cad-model/sketch/ellipse';
import { applyEllipse, ellipseConstraintRows } from './ellipsePanel';
import { liveBand } from '@barocss/cad-model/sketch';
import { SketchOutlineTranslation } from './SketchOutlineTranslation';
import { getSketchGeometricConstraints, withSketchGeometricConstraints } from '../sketch/sketch2dTransformCore';
import { SketchOutlineMirror } from './SketchOutlineMirror';
import { SketchOutlineRotation } from './SketchOutlineRotation';
import { SketchAssociativePatternsSection } from './SketchAssociativePatternsSection';
import { SketchTextSection } from './SketchTextSection';
import { computeSketchMobility, SketchMobility } from './SketchMobility';
import { computeSketchDofReport, sketchEntityZoomBounds, type SketchDofItem } from '../sketch/sketchDofReport';
import { classifySketchInspectorContext, resolveValidConstraintsForSelection } from '../sketch/sketchToolDockModel';
import { applyVertexCornerRadius } from '../sketch/vectorNetworkSketch';
import {
  breakActiveSketchProjectionLink,
  getSketchProjectedRefs,
  inspectActiveSketchProjections,
} from '../sketch/associativeProjection';
import type { ConstraintInspectionStore } from '../sketch/constraintInspection';
import { canActivateDraftOutline, sketchCutInputs } from '../app/sketchControls';
import { CONTROL, FIELD, NUM } from './panelStyles';
import { InfoTip } from './InfoTip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { InspectorSection, InspectorToggleRow, InspectorCallout } from '@/components/ui/inspector';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { VectorNetworkSketchBar } from './VectorNetworkSketchBar';
import type { CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import type { StudioMessageKey } from '../i18n/studioI18n';

const SKETCH_CONSTRAINT_LABEL_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  Horizontal: 'sketch.constraints.horizontal',
  Vertical: 'sketch.constraints.vertical',
  Perpendicular: 'sketch.constraints.perpendicular',
  Tangent: 'sketch.constraints.tangent',
  'Equal radius': 'sketch.constraints.equalRadius',
  Concentric: 'sketch.constraints.concentric',
  Diameter: 'sketch.constraints.diameter',
  Radius: 'sketch.constraints.radius',
  Length: 'sketch.constraints.length',
  Anchor: 'sketch.constraints.anchor',
  Arc: 'sketch.constraints.arc',
  Equation: 'sketch.constraints.equation',
  Domain: 'sketch.constraints.domain',
  Closure: 'sketch.constraints.closure',
});

export const SKETCH_TOOL_LABEL_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  Select: 'sketch.tool.select',
  Rectangle: 'sketch.tool.rectangle',
  Circle: 'sketch.tool.circle',
  Arc: 'sketch.tool.arc',
  'Center arc': 'sketch.tool.carc',
  'Centre arc': 'sketch.tool.carc',
  Ellipse: 'ribbon.sketchToolLabel.ellipse',
  Slot: 'sketch.tool.slot',
  Spline: 'ribbon.sketchToolLabel.spline',
  Bézier: 'ribbon.sketchToolLabel.bezier',
  'Equation curve': 'ribbon.sketchToolLabel.equationCurve',
  Band: 'ribbon.sketchToolLabel.band',
  Polygon: 'sketch.tool.polygon',
  Outline: 'sketch.shape.outline',
  Line: 'sketch.tool.line',
  Text: 'sketch.tool.text',
  Dimension: 'sketch.tool.dimension',
  Trim: 'sketch.tool.trim',
  Extend: 'sketch.tool.extend',
  Split: 'sketch.tool.split',
});

type Polygon = Extract<SketchShape, { kind: 'polygon' }>;

/**
 * Numbers drive the profile. Closed outlines are solved by the kernel's numerical sketch solver:
 * point 1 is anchored, drawn H/V edges stay H/V, typed lengths and radii become locked dimensions and
 * tangent joints stay tangent. The app settles every edit (see sketch/settle.ts) and reports `error`. O16: the contents
 * on shadcn (Input, NativeSelect, Button, FIELD); the shell (its title) and the chip toggles are the studio's.
 */
export const SketchPanel = memo(function SketchPanel({ sketch, drawPromptOverride, canvasVectorMode, onChangeCanvasVectorMode, hasTransformPanel = false, selectedShapeIndices = [], autoLookAt, constraintInspection, constraintDocument, toolLabel, error, errorClassification, coordinateFeedback, finishError, onEditEllipseAxes, onFinishOpenPath, onExtrudeEdges, conflictIds, onActivateOutline, referencePicker, toolControls, onShape, onReplaceSketch, onDirectRegionExtrude, onDrivingDimension, onPlace, onUi, onFocusEntity, outlineTools, onBand, onTransformOutline, textTools, parametricProfile }: { sketch: SketchState; drawPromptOverride?: string; canvasVectorMode?: CanvasVectorTool | null; onChangeCanvasVectorMode?: (mode: CanvasVectorTool | null) => void; hasTransformPanel?: boolean; selectedShapeIndices?: readonly number[]; autoLookAt?: { readonly enabled: boolean; readonly onChange: (next: boolean) => void }; constraintInspection: ConstraintInspectionStore; constraintDocument: StudioDoc; toolLabel: string; error: string | null; errorClassification?: EditRefusalClassification; coordinateFeedback?: string | null; finishError?: string | null; conflictIds?: readonly string[]; onActivateOutline?(index: number): void; referencePicker?: ReactNode; toolControls?: ReactNode; onShape(shape: SketchShape | null, coordinate?: CoordinateIntent, origin?: { kind: 'open-line-length' | 'open-arc-radius' | 'open-spline-fit-point'; source: SketchShape; doc: StudioDoc }): void; onReplaceSketch?(next: SketchState): void; onDirectRegionExtrude?(regionIds: readonly string[]): void; onPlace?(kind: SketchAnchor['kind'], offset: number, angle?: number, planeRef?: number): void;
  parametricProfile?: {
    readonly draft: ParametricProfileDraftState | null;
    readonly onChangeDraft: (next: ParametricProfileDraftState) => void;
    readonly onOpenEdit: (meta: SketchParametricProfileMeta) => void;
    readonly onApply: (draft: ParametricProfileDraftState) => void;
    readonly onCancel: () => void;
  };
  onTransformOutline?(owner: SketchState, doc: StudioDoc, candidate: SketchShape): boolean;
  onEditEllipseAxes?(): boolean;
  onFinishOpenPath?(): void;
  onExtrudeEdges?(kind: SketchEdgeExtrudeKind): void;
  onDrivingDimension?(source: Polygon, field: 'lengths' | 'radii', edge: number, value: number): boolean;
  /** Sets the picked outline entities, active region selection, or the dimension being edited in the viewport. */
  onUi?(patch: Pick<SketchState, 'picked' | 'editDim' | 'selectedRegionIds'>): void;
  /** Selects a diagnostic sketch entity and smoothly zooms/frames it in the sketch viewport. */
  onFocusEntity?(item: SketchDofItem): void;
  /** Independently owned outline/offset tools, composed without forwarding their actions. */
  outlineTools?: ReactNode;
  /** B1: Make band from the picked shapes (offset, width mm; no width: filled), edit the band's offset / width (`width: null`: filled), remove it (the sources stay construction). */
  onBand?: { make(offset: number, width?: number): void; edit(patch: { offset?: number; width?: number | null }): void; remove(): void };
  textTools?: { anchorHint: readonly [number, number]; onAddAnother(current: Extract<SketchShape, { kind: 'text' }>): void; onExplodeText(): void } }) {
  const [splineError, setSplineError] = useState<string | null>(null);
  const [slotInputError, setSlotInputError] = useState<{ owner: SketchShape; message: string } | null>(null);
  const [edgeDimError, setEdgeDimError] = useState<{ owner: SketchShape; message: string } | null>(null);
  const s = sketch.shape;
  const [blankField, setBlankField] = useState<{ id: string; owner: SketchShape | SketchState } | null>(null);
  const [edgeDraft, setEdgeDraft] = useState<{ owner: SketchShape; index: number; text: string } | null>(null);
  const [exprField, setExprField] = useState<{
    id: string;
    exprKey: string;
    owner: SketchShape;
    text: string;
    boundParam: string | null;
    error: string | null;
  } | null>(null);
  const exprInputRef = useRef<HTMLInputElement>(null);
  const stagedPromotionsRef = useRef<Map<string, StagedDimensionPromotion>>(new Map());
  const promotedGuardRef = useRef<PromotedExpressionGuard | null>(null);
  const exprTextRef = useRef('');
  exprTextRef.current = exprField?.text ?? '';

  // Undo can restore a previously rendered outline or placement draft.
  if (blankField && blankField.owner !== s && blankField.owner !== sketch) setBlankField(null);
  if (edgeDraft && edgeDraft.owner !== s) setEdgeDraft(null);
  if (exprField && exprField.owner !== s) setExprField(null);
  if (slotInputError && slotInputError.owner !== s) setSlotInputError(null);

  const { extraParameters, extraExpressions } = useMemo(() => {
    const p: Record<string, number> = {};
    const e: Record<string, string> = {};
    for (const item of [...(sketch.done ?? []), ...(s ? [s] : [])]) {
      for (const [k, v] of Object.entries(item.pendingParams ?? {})) {
        p[k] = v.value;
        if (v.expr) e[k] = v.expr;
      }
    }
    return { extraParameters: p, extraExpressions: e };
  }, [sketch.done, s]);

  const projectedRefs = useMemo(() => getSketchProjectedRefs(sketch), [sketch]);
  const selectedParametricGroup = useMemo(
    () => findSelectedParametricProfileGroup(sketch, selectedShapeIndices),
    [sketch, selectedShapeIndices],
  );
  const projectedStatuses = useMemo(
    () => inspectActiveSketchProjections(constraintDocument, sketch),
    [constraintDocument, sketch],
  );
  const projectedLinkRows = useMemo(() => {
    if (projectedStatuses.length > 0) return projectedStatuses;
    return projectedRefs.map(ref => ({
      refId: ref.id,
      entityName: ref.entityName,
      entityKind: ref.entityKind,
      mode: ref.mode,
      sourceBody: ref.sourceBody,
      status: ref.broken ? ('broken' as const) : ('resolved' as const),
      reason: undefined,
    }));
  }, [projectedRefs, projectedStatuses]);
  const brokenProjectionCount = useMemo(
    () => projectedLinkRows.filter(row => row.status === 'broken').length,
    [projectedLinkRows],
  );
  const handleBreakProjectedLink = useCallback(
    (refId?: string) => {
      const { nextSketch } = breakActiveSketchProjectionLink(constraintDocument, sketch, refId);
      onReplaceSketch?.(nextSketch);
    },
    [constraintDocument, onReplaceSketch, sketch],
  );

  const shapeExprOf = (shape: SketchShape | null | undefined, exprKey: string): string | null => {
    if (!shape) return null;
    const bag = shape as { expressions?: Record<string, string>; dimHints?: Record<string, string> };
    return bag.expressions?.[exprKey] ?? bag.dimHints?.[exprKey] ?? null;
  };

  const singleParamSymbol = (raw: string | null): string | null => {
    if (!raw) return null;
    const t = raw.trim();
    return PARAMETER_NAME.test(t) && !isReservedParameterIdentifier(t) ? t : null;
  };

  const evalExprText = useCallback((rawText: string, _boundParam: string | null) => evaluateInlineFieldInput({
    raw: rawText,
    doc: constraintDocument,
    unitKind: 'linear',
    targetParameterName: null,
    extraParameters,
    extraExpressions,
    stagedPromotions: stagedPromotionsRef.current,
    allowZero: false,
    allowNegative: false,
  }), [constraintDocument, extraParameters, extraExpressions]);

  useEffect(() => {
    if (!exprField) return;
    return registerActiveExpressionEditor({
      editorId: 'sk-panel:' + exprField.id,
      editingSourceId: 'sk-dim:' + exprField.exprKey,
      targetParameterName: null,
      targetUnitKind: 'linear',
      getInput: () => exprInputRef.current,
      isCycleDependency: (candidateSymbol, sourceDeps) =>
        wouldReferenceCreateCycle(constraintDocument, null, candidateSymbol, sourceDeps, extraExpressions),
      resolveOrAllocateSymbol: source => {
        const existing = stagedPromotionsRef.current.get(source.sourceId);
        if (existing) return existing.symbol;
        const taken = new Set<string>(Object.keys(extraParameters));
        for (const promo of stagedPromotionsRef.current.values()) taken.add(promo.symbol);
        return allocateNextDimensionSymbol(constraintDocument, taken);
      },
      insertReference: (token, promotion) => {
        if (promotion) stagedPromotionsRef.current.set(promotion.sourceId, promotion);
        const input = exprInputRef.current;
        const { nextText, nextCaret } = spliceTokenAtSelection(
          exprTextRef.current,
          input?.selectionStart ?? null,
          input?.selectionEnd ?? null,
          token,
        );
        setExprField(curr => curr ? { ...curr, text: nextText, error: null } : curr);
        restoreInputCaret(input, nextCaret);
      },
      reportError: msg => setExprField(curr => curr ? { ...curr, error: msg } : curr),
    });
  }, [exprField?.id, exprField?.exprKey, exprField?.boundParam, constraintDocument, extraParameters, extraExpressions]);

  const openPanelExpr = (id: string, exprKey: string, initialText: string, triggerKey?: string) => {
    if (!s) return;
    stagedPromotionsRef.current.clear();
    const existingExpr = shapeExprOf(s, exprKey);
    const resolved = initialText || existingExpr || '';
    promotedGuardRef.current = triggerKey
      ? { key: triggerKey, initial: resolved, at: Date.now() }
      : null;
    setExprField({
      id,
      exprKey,
      owner: s,
      text: resolved,
      boundParam: singleParamSymbol(existingExpr),
      error: null,
    });
    setBlankField(null);
    setEdgeDraft(null);
  };

  const handleExprChange = (nextValue: string) => {
    if (isDuplicatePromotedInput(promotedGuardRef.current, nextValue, Date.now())) {
      promotedGuardRef.current = null;
      return;
    }
    promotedGuardRef.current = null;
    setExprField(curr => curr ? { ...curr, text: nextValue, error: null } : curr);
  };

  const applyPanelExprMeta = <T extends SketchShape>(
    target: T,
    exprKey: string,
    expr: string | null,
    assignment?: { name: string; value: number; expr: string | null },
    usedPromotions?: readonly StagedDimensionPromotion[],
  ): T => {
    const nextExprs = { ...((target as { expressions?: Record<string, string> }).expressions ?? {}) };
    if (expr === null) delete nextExprs[exprKey];
    else nextExprs[exprKey] = expr;
    const nextHints = target.dimHints ? { ...target.dimHints } : undefined;
    if (nextHints) delete nextHints[exprKey];
    const nextPending: Record<string, SketchPendingParam> = { ...(target.pendingParams ?? {}) };
    if (assignment) nextPending[assignment.name] = { value: assignment.value, expr: assignment.expr };
    for (const promo of usedPromotions ?? []) {
      nextPending[promo.symbol] = { value: promo.value, expr: null };
      const payload = promo.payload as { surface?: string; shape?: SketchShape; key?: string } | undefined;
      if (payload?.surface === 'sketch' && payload.key && (!payload.shape || payload.shape === s || payload.shape === target)) {
        nextExprs[payload.key] = promo.symbol;
        if (nextHints) delete nextHints[payload.key];
      }
    }
    return {
      ...target,
      expressions: Object.keys(nextExprs).length ? nextExprs : undefined,
      ...(nextHints !== undefined ? { dimHints: Object.keys(nextHints).length ? nextHints : undefined } : {}),
      pendingParams: Object.keys(nextPending).length ? nextPending : undefined,
    } as T;
  };
  const openLineEditable = canEditOpenLineLength(s) && !sketch.association && !sketch.band && !sketch.anchor?.face?.linkSource;
  const terminalLineEditable = canEditOpenPolylineTerminalDraft(sketch);
  const outlines = onActivateOutline ? sketchCutInputs(sketch).shapes.flatMap((shape, index) =>
    canActivateDraftOutline(shape) ? [{ shape, index }] : []) : [];
  const activeOutline = outlines.find(outline => outline.shape === s)?.index ?? '';
  // A refusal belongs to the shape it was made on.
  useEffect(() => setSplineError(null), [s]);
  const liveNumber = (id: string, value: number, set: (v: number) => void, owner: SketchShape | SketchState | null = s) => ({
    value: blankField?.owner === owner && blankField?.id === id ? '' : round(value),
    onFocus(event: FocusEvent<HTMLInputElement>) {
      event.currentTarget.select();
    },
    onChange(event: ChangeEvent<HTMLInputElement>) {
      const value = event.currentTarget.value;
      if (value === '') {
        if (owner) setBlankField({ id, owner });
        return;
      }
      const next = Number(value);
      if (!Number.isFinite(next)) return;
      setBlankField(null);
      set(next);
    },
    onBlur() {
      setBlankField(current => current?.id === id && current.owner === owner ? null : current);
    },
  });
  const commitPanelExpr = (
    commitFn: (
      value: number,
      expr: string | null,
      assignment?: { name: string; value: number; expr: string | null },
      usedPromotions?: readonly StagedDimensionPromotion[],
    ) => string | null,
    onUnlock?: () => void,
  ) => {
    if (!exprField) return;
    const raw = exprField.text.trim();
    if (raw === '' && onUnlock) {
      setExprField(null);
      onUnlock();
      return;
    }
    const ev = evalExprText(exprField.text, exprField.boundParam);
    if (ev.error || ev.parsed.kind === 'empty' || ev.parsed.kind === 'error') {
      setExprField(curr => curr ? { ...curr, error: ev.error ?? 'Enter a valid number or expression.' } : curr);
      return;
    }
    let err: string | null = null;
    if (ev.parsed.kind === 'assign') {
      err = commitFn(
        ev.parsed.value,
        ev.parsed.name,
        { name: ev.parsed.name, value: ev.parsed.value, expr: ev.parsed.expr },
        ev.usedPromotions,
      );
    } else if (ev.parsed.kind === 'expr') {
      err = commitFn(ev.parsed.value, ev.parsed.expr, undefined, ev.usedPromotions);
    } else {
      err = commitFn(ev.parsed.value, null, undefined, []);
    }
    if (err) {
      setExprField(curr => curr ? { ...curr, error: err } : curr);
      return;
    }
    setExprField(null);
  };

  const num = (
    id: string,
    label: string,
    value: number,
    set: (v: number) => void,
    min?: number,
    exprSpec?: {
      exprKey: string;
      commit: (
        value: number,
        expr: string | null,
        assignment?: { name: string; value: number; expr: string | null },
        usedPromotions?: readonly StagedDimensionPromotion[],
      ) => string | null;
    },
  ) => {
    const editingExpr = !!exprSpec && exprField?.id === id;
    const boundExpr = exprSpec ? shapeExprOf(s, exprSpec.exprKey) : null;
    const liveEval = editingExpr && exprField ? evalExprText(exprField.text, exprField.boundParam) : null;
    return (
      <label className={FIELD} key={id}><span>{label}</span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className={NUM}>
            {editingExpr && exprSpec ? (
              <Input
                key="expr"
                ref={exprInputRef}
                id={'sk-' + id}
                data-expression-input="true"
                type="text"
                autoFocus
                aria-label={label}
                value={exprField.text}
                onFocus={e => {
                  const len = e.currentTarget.value.length;
                  e.currentTarget.setSelectionRange(len, len);
                }}
                onChange={e => handleExprChange(e.target.value)}
                onKeyDown={e => {
                  promotedGuardRef.current = null;
                  e.stopPropagation();
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setExprField(null);
                    return;
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitPanelExpr(exprSpec.commit);
                  }
                }}
              />
            ) : (
              <Input
                key="num"
                id={'sk-' + id}
                type="number"
                step="any"
                min={min}
                title={exprSpec ? t('sketch.input.numberOrFormulaTip') : undefined}
                {...liveNumber(id, value, set)}
                onKeyDown={exprSpec ? e => {
                  if (e.metaKey || e.ctrlKey || e.altKey) return;
                  const curVal = e.currentTarget.value || String(round(value));
                  if (isFeatureExpressionTriggerKey(e.key, curVal, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) {
                    e.preventDefault();
                    e.stopPropagation();
                    openPanelExpr(id, exprSpec.exprKey, initialExpressionPrefix(e.key, curVal), e.key);
                  }
                } : undefined}
              />
            )}
            <em>mm</em>
          </span>
          {editingExpr && (exprField.error || liveEval?.previewText) && (
            <span className={exprField.error ? 'warn small' : 'muted small'} role={exprField.error ? 'alert' : 'status'}>
              {exprField.error ?? liveEval?.previewText}
            </span>
          )}
          {!editingExpr && boundExpr && exprSpec && (
            <button
              type="button"
              className="param-expr-pill mono"
              title="Click to edit expression or assign name = expr"
              onClick={e => {
                e.preventDefault();
                openPanelExpr(id, exprSpec.exprKey, boundExpr);
              }}
            >
              = {boundExpr}
            </button>
          )}
        </span>
      </label>
    );
  };
  const isMatchedEllipse = s?.kind === 'polygon' && Boolean(s.ellipse) && !s.pending && ellipseMatches(s);
  const solved = useMemo(() => (isSettled(s) && !isMatchedEllipse ? solveShape(s) : null), [s, isMatchedEllipse]);
  const gcsDiagnostics = useMemo(() => {
    if (isMatchedEllipse) return null;
    try {
      return isSettled(s) ? diagnoseSketchWithGcs(s) : null;
    } catch {
      return null;
    }
  }, [s, isMatchedEllipse]);
  const mobilitySnapshot = useMemo(
    () => computeSketchMobility(s, Boolean(sketch.association)),
    [s, sketch.association],
  );
  const dofReport = useMemo(
    () => computeSketchDofReport(sketch, conflictIds, mobilitySnapshot),
    [sketch, conflictIds, mobilitySnapshot],
  );
  const studioLocale = useStudioLocale();
  const status = sketchStatus(s, solved, sketch.tool, constraintDocument.parameters);
  const profileSummary = useMemo(
    () => sketchProfileSummary(sketch, solved, constraintDocument.parameters, studioLocale),
    [sketch, solved, constraintDocument.parameters, studioLocale],
  );
  const badgeStyle = (tone: SketchBadgeTone) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: '16px',
    border: tone === 'ok'
      ? '1px solid rgba(52, 211, 153, 0.35)'
      : tone === 'warn'
        ? '1px solid rgba(251, 191, 36, 0.38)'
        : tone === 'error'
          ? '1px solid rgba(248, 113, 113, 0.45)'
          : '1px solid var(--line-soft, rgba(255,255,255,0.12))',
    background: tone === 'ok'
      ? 'rgba(16, 185, 129, 0.14)'
      : tone === 'warn'
        ? 'rgba(245, 158, 11, 0.14)'
        : tone === 'error'
          ? 'rgba(239, 68, 68, 0.15)'
          : 'rgba(255, 255, 255, 0.04)',
    color: tone === 'ok'
      ? '#6ee7b7'
      : tone === 'warn'
        ? '#fcd34d'
        : tone === 'error'
          ? '#fca5a5'
          : 'var(--muted, #9aa0aa)',
  });
  // A matching ellipse is edited by its definition: its 192 outline points, joints and arc pairs are not listed, and its constraint list is one summary row (plus any non-arc constraint).
  const ell = s?.kind === 'polygon' && !!s.ellipse && !s.pending && ellipseMatches(s);
  const constraints = s && !isSettled(s) ? (ell ? ellipseConstraintRows(inferred(s)) : inferred(s)) : [];

  const lock = (poly: Polygon, key: 'lengths' | 'radii', i: number, value: number | null) => {
    if (value !== null && poly[key]?.[i] === value) return;
    if (value !== null && onDrivingDimension?.(poly, key, i, value)) return;
    const next = { ...(poly[key] ?? {}) };
    if (value === null) delete next[i]; else next[i] = value;
    onShape({ ...poly, [key]: next });
  };
  /** An open chain has no solve yet: its arc radius reshapes the bulge directly. */
  const bendOpenArc = (poly: Polygon, i: number, r: number) => {
    const n = poly.points.length, bulges = [...(poly.bulges ?? poly.points.map(() => 0))];
    const b = radiusToBulge(poly.points[i] as P2, poly.points[(i + 1) % n] as P2, r, Math.sign(bulges[i]));
    if (b === null) return;
    const nextBulge = Math.abs(bulges[i]) > 1 ? 1 / b : b; // keep a major arc major
    if (!Number.isFinite(nextBulge)) return;
    bulges[i] = nextBulge;
    const next = { ...poly, bulges };
    if (sketch.shape === poly && canRecordOpenArcRadiusDraft(sketch)) {
      if (poly.bulges?.[i] === bulges[i]) return;
      if (isOpenArcRadiusChange(poly, next)) {
        onShape(next, undefined, { kind: 'open-arc-radius', source: poly, doc: constraintDocument });
        return;
      }
    }
    onShape(next);
  };
  const togglePair = (poly: Polygon, key: 'equalRadii' | 'concentric', pair: ArcPair) => {
    const list = poly[key] ?? [];
    onShape({ ...poly, [key]: list.some(p => samePair(p, pair)) ? list.filter(p => !samePair(p, pair)) : [...list, pair] });
  };
  const toggleTangent = (poly: Polygon, j: number) => {
    const t = poly.tangents ?? [];
    onShape({ ...poly, tangents: t.includes(j) ? t.filter(x => x !== j) : [...t, j].sort((a, b) => a - b) });
  };

  const t = useStudioT();
  const toolLabelKey = SKETCH_TOOL_LABEL_KEYS[toolLabel];
  const localizedToolLabel = toolLabelKey ? t(toolLabelKey) : toolLabel;
  const localizedProfileLabel = profileSummary.profileLabel.startsWith('Closed profile ready')
    ? profileSummary.profileLabel.replace(/^Closed profile ready/, t('sketch.profile.closedReady'))
    : profileSummary.profileLabel.startsWith('Open path')
      ? profileSummary.profileLabel.replace(/^Open path/, t('sketch.profile.openPath'))
      : profileSummary.profileLabel.startsWith('Empty sketch')
        ? profileSummary.profileLabel.replace(/^Empty sketch/, t('sketch.profile.empty'))
        : profileSummary.profileLabel.startsWith('Draw a profile')
          ? profileSummary.profileLabel.replace(/^Draw a profile/, drawPromptOverride ?? t('sketch.profile.drawPrompt'))
          : profileSummary.profileLabel;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [showAllPoints, setShowAllPoints] = useState(false);
  const [vertexCornerRadiusText, setVertexCornerRadiusText] = useState('4');
  const [vertexTangentMode, setVertexTangentMode] = useState<'independent' | 'angle' | 'mirror'>('mirror');
  const inspectorContext = useMemo(() => classifySketchInspectorContext(sketch), [sketch]);
  const validEdgeConstraints = useMemo(
    () => (inspectorContext.kind === 'edge' ? resolveValidConstraintsForSelection(sketch) : []),
    [inspectorContext.kind, sketch],
  );
  const isDuplicateDofStatus = /^(?:Under-(?:defined|constrained)|Fully (?:defined|constrained)|Over-(?:defined|constrained)|미구속|완전 구속|과구속)/i.test(status.text);

  const dofCount = dofReport?.dof ?? 0;
  const nonConstOutlineCount = (sketch.shape && !sketch.shape.construction && sketch.shape.kind !== 'text' ? 1 : 0)
    + (sketch.done ?? []).filter(sh => !sh.construction && sh.kind !== 'text').length;
  const hasSketchEntities = Boolean(sketch.shape || (sketch.done?.length ?? 0) > 0);
  const dofToneColor = dofReport?.status === 'over-constrained'
    ? '#EF4444'
    : dofCount === 0 && hasSketchEntities
      ? '#10B981'
      : '#3B82F6';
  const dofHeadline = dofReport?.status === 'over-constrained'
    ? t('sketch.dof.overConstrained')
    : dofCount === 0 && hasSketchEntities
      ? t('sketch.dof.fullyDefined')
      : !hasSketchEntities
        ? (drawPromptOverride ?? t('sketch.profile.drawPrompt'))
        : t('sketch.dof.underDefined', { count: dofCount });

  return (
    <aside className="card props sk-panel" aria-label={t('skp.aside')} data-sketch-inspector-context={inspectorContext.kind}>
      {/* Mockup #05 Top Solver Status + Quick Sketch Toggles (@barocss/studio-ui) */}
      <InspectorSection className="mb-2.5 pb-2.5 border-b border-border/70">
        <div className="flex flex-wrap items-center justify-between gap-1.5" data-sketch-inspector-dof-summary="true">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block size-2 shrink-0 rounded-full"
              style={{ backgroundColor: dofToneColor }}
            />
            <span className="truncate text-[12.5px] font-semibold text-foreground">{dofHeadline}</span>
          </div>
          {hasSketchEntities && nonConstOutlineCount > 1 && (
            <span className="shrink-0 rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground" data-sketch-dof-scope="total">
              {t('sketch.dof.scopeTotal')}
              {selectedShapeIndices.length > 0 && selectedShapeIndices.length < nonConstOutlineCount
                ? ` · ${t('sketch.dof.selectedNote', { count: selectedShapeIndices.length })}`
                : ''}
            </span>
          )}
        </div>
        <div className="mt-1.5 flex flex-col gap-1.5 border-t border-border/60 pt-2">
          <InspectorToggleRow
            label={t('sketch.panel.constructionMode')}
            control={
              <Switch
                aria-label={t('sketch.panel.constructionMode')}
                data-sketch-inspector-construction="true"
                checked={Boolean(sketch.construct)}
                onCheckedChange={next => {
                  onReplaceSketch?.({ ...sketch, construct: Boolean(next) });
                }}
              />
            }
          />
          {autoLookAt && (
            <InspectorToggleRow
              label={t('sketch.panel.autoLookAt')}
              control={
                <Switch
                  aria-label={t('sketch.panel.autoLookAt')}
                  data-sketch-inspector-lookat="true"
                  data-sketch-auto-look-at="true"
                  checked={autoLookAt.enabled}
                  onCheckedChange={next => autoLookAt.onChange(Boolean(next))}
                />
              }
            />
          )}
          <InspectorToggleRow
            label={t('ribbon.showConstruction')}
            control={
              <Switch
                aria-label={t('ribbon.showConstruction')}
                data-sketch-inspector-show-construction="true"
                checked={!sketch.hideConstruction}
                onCheckedChange={next => onReplaceSketch?.({ ...sketch, hideConstruction: !Boolean(next) })}
              />
            }
          />
        </div>
      </InspectorSection>
      <div className="card-title">
        {t('sketch.panel.title')} · {inspectorContext.kind === 'vertex' ? `${t('sketch.panel.vertex')} P${(inspectorContext.vertexIndex ?? 0) + 1}` : inspectorContext.kind === 'edge' ? `${t('sketch.panel.edge')} ${(inspectorContext.edgeIndex ?? 0) + 1}` : inspectorContext.kind === 'multi' ? t('sketch.dock.selectedCount', { count: inspectorContext.picked.length }) : localizedToolLabel}
        {sketch.base ? ` · ${t('sketch.panel.onFace')}` : ''}
      </div>
      {localizedProfileLabel && localizedProfileLabel !== dofHeadline && (
        <div
          className="sk-status-badges"
          data-sketch-status-badges
          aria-label={t('skp.profileStatus')}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}
        >
          <span
            data-sketch-profile-badge
            data-sketch-profile-ready={profileSummary.readyToExtrude ? 'true' : 'false'}
            style={badgeStyle(profileSummary.profileTone)}
          >
            {localizedProfileLabel}
          </span>
        </div>
      )}
      {(() => {
        const edgeCount = countPickedSketchEdges(sketch);
        if (!edgeCount || !onExtrudeEdges) return null;
        return (
          <div
            className="mb-2 flex flex-col gap-1.5 rounded-md border border-primary/35 bg-primary/10 px-2.5 py-2"
            data-sketch-edge-extrude-bar
            data-selected-edge-count={String(edgeCount)}
          >
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-foreground">
                {t('sketch.panel.extrudeEdgesCount', { count: edgeCount })}
              </span>
              <span className="text-[11px] text-muted-foreground">{t('sketch.panel.openPathBadge')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="default"
                className="flex-1"
                data-sketch-panel-extrude-edge="surface"
                onClick={() => onExtrudeEdges('surface-extrude')}
              >
                <Icon name="cad-surface-extrude" small />
                {t('sketch.panel.extrudeSurfaceBtn')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="flex-1"
                data-sketch-panel-extrude-edge="thin"
                onClick={() => onExtrudeEdges('thin-extrude')}
              >
                <Icon name="cad-thin-extrude" small />
                {t('sketch.panel.extrudeThinBtn')}
              </Button>
            </div>
          </div>
        );
      })()}
      {/* DOF is displayed ONLY ONCE in the top Focus Bar clickable pill (#117 — zero duplicate DOF banners here) */}
      {sketch.associationDetached && <p role="status">{t('sketch.panel.linkDetachedNotice')}</p>}

      {parametricProfile?.draft && (
        <SketchParametricProfilePanel
          draft={parametricProfile.draft}
          onChangeDraft={parametricProfile.onChangeDraft}
          onApply={parametricProfile.onApply}
          onCancel={parametricProfile.onCancel}
        />
      )}
      {parametricProfile && !parametricProfile.draft && selectedParametricGroup && (
        <SketchParametricProfileEditCard
          group={selectedParametricGroup}
          onEdit={() => parametricProfile.onOpenEdit(selectedParametricGroup.meta)}
        />
      )}

      {/* Progressive Disclosure Context 1: Single Vertex Selected (#94) */}
      {inspectorContext.kind === 'vertex' && s?.kind === 'polygon' && inspectorContext.vertexIndex !== null && s.points[inspectorContext.vertexIndex] && (() => {
        const vi = inspectorContext.vertexIndex;
        const pt = s.points[vi];
        return (
          <div className="mb-2 space-y-2 rounded-md border border-border/70 bg-muted/20 p-2" data-sketch-vertex-inspector="true">
            <div className="text-[12px] font-semibold text-foreground">{t('sketch.panel.vertexIndexed', { index: vi + 1 })}</div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className={FIELD}><span>X</span><span className={NUM}>
                <Input
                  type="number"
                  step="any"
                  aria-label={`Selected vertex ${vi + 1} X`}
                  {...liveNumber(`sel-v-${vi}-x`, pt[0], v => onShape({ ...s, points: movePoint(s.points, vi, 0, v, s.closed) }))}
                /><em>mm</em>
              </span></label>
              <label className={FIELD}><span>Y</span><span className={NUM}>
                <Input
                  type="number"
                  step="any"
                  aria-label={`Selected vertex ${vi + 1} Y`}
                  {...liveNumber(`sel-v-${vi}-y`, pt[1], v => onShape({ ...s, points: movePoint(s.points, vi, 1, v, s.closed) }))}
                /><em>mm</em>
              </span></label>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="flex-1 text-[11px] text-muted-foreground">{t('sketch.transform.cornerR')} (mm)</label>
              <Input
                type="number"
                step="0.5"
                min="0.5"
                value={vertexCornerRadiusText}
                aria-label={t('skp.vertexRadius')}
                className="h-6 w-16 px-1.5 text-xs"
                onChange={e => setVertexCornerRadiusText(e.target.value)}
              />
              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-apply-vertex-corner-radius="true"
                onClick={() => {
                  const r = Number(vertexCornerRadiusText);
                  const res = applyVertexCornerRadius(s, [vi], r);
                  if (res.ok) onShape(res.shape);
                }}
              >
                {t('sketch.panel.roundBtn')}
              </Button>
            </div>
            <div className="flex flex-col gap-1" data-vertex-tangent-controls="true">
              <span className="text-[10.5px] text-muted-foreground">{t('sketch.tangent.label')}</span>
              <div className="grid grid-cols-3 gap-1">
                {(['independent', 'angle', 'mirror'] as const).map(mode => (
                  <Button
                    key={mode}
                    type="button"
                    size="xs"
                    variant={vertexTangentMode === mode ? 'secondary' : 'outline'}
                    className="h-6 px-1 text-[10px]"
                    aria-pressed={vertexTangentMode === mode}
                    data-vertex-tangent-mode={mode}
                    onClick={() => {
                      setVertexTangentMode(mode);
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('barocss:sketch-set-tangent-symmetry', { detail: { mode } }));
                      }
                    }}
                  >
                    {t(mode === 'independent' ? 'sketch.tangent.independent' : mode === 'angle' ? 'sketch.tangent.angle' : 'sketch.tangent.mirror')}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Progressive Disclosure Context 2: Single Edge Selected (#94) */}
      {inspectorContext.kind === 'edge' && s?.kind === 'polygon' && inspectorContext.edgeIndex !== null && (() => {
        const ei = inspectorContext.edgeIndex;
        const n = s.points.length;
        const a = s.points[ei];
        const b = s.points[(ei + 1) % n];
        if (!a || !b) return null;
        const bulge = s.bulges?.[ei] ?? 0;
        const isArc = Math.abs(bulge) > 1e-5;
        const metric = isArc ? arcOf(a as P2, b as P2, bulge).radius : Math.hypot(b[0] - a[0], b[1] - a[1]);
        return (
          <div className="mb-2 space-y-2 rounded-md border border-border/70 bg-muted/20 p-2" data-sketch-edge-inspector="true">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-foreground">{t('sketch.panel.edgeIndexed', { index: ei + 1 })}</span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {isArc ? t('sketch.panel.arcMetric', { value: round(metric) }) : t('sketch.panel.lineMetric', { value: round(metric) })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {validEdgeConstraints.map(c => (
                <Button
                  key={c.id}
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 gap-1 px-2 text-[10.5px]"
                  title={c.hint}
                  data-edge-constraint={c.id}
                  onClick={() => {
                    if (c.id === 'horizontal' || c.id === 'vertical') {
                      const prevH = (s.hv?.h ?? []).filter(idx => idx !== ei);
                      const prevV = (s.hv?.v ?? []).filter(idx => idx !== ei);
                      const nextHv = c.id === 'horizontal'
                        ? { h: [...prevH, ei], v: prevV }
                        : { h: prevH, v: [...prevV, ei] };
                      onShape({ ...s, hv: nextHv });
                    }
                  }}
                >
                  <span>{c.glyph}</span>
                  <span>{c.shortLabel}</span>
                </Button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Progressive Disclosure Context 3: Multi-Selection (#94 — constraints moved to cursor-adjacent Floating Pill) */}
      {inspectorContext.kind === 'multi' && (
        <div className="mb-2 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground" data-sketch-multi-inspector="true">
          <strong className="text-foreground">{t('sketch.panel.multiSelected', { count: inspectorContext.picked.length })}</strong> — {t('sketch.panel.multiHint')}
        </div>
      )}

      {/* Progressive Disclosure Context 0 (Idle) + Vector Network Regions & Conditional 2D Booleans */}
      <VectorNetworkSketchBar
        sketch={sketch}
        selectedShapeIndices={selectedShapeIndices}
        hideBooleans={hasTransformPanel && selectedShapeIndices.length >= 2}
        canvasVectorMode={canvasVectorMode}
        onChangeCanvasVectorMode={onChangeCanvasVectorMode}
        onUi={onUi}
        onShape={onShape}
        onReplaceSketch={onReplaceSketch}
        onDirectRegionExtrude={onDirectRegionExtrude}
      />

      {Boolean(sketch.base || sketch.anchor?.kind === 'face' || sketch.anchor?.face) && outlineTools && (
        <div className="mb-2 border-t border-border/70 pt-2.5" data-face-sketch-outline-tools="true">
          {outlineTools}
        </div>
      )}

      {/* Collapsed Sketch Settings Drawer (Plane, Offset, Angle, Auto 2D Look-At, Snaps, Alignment, Open Ends, Curves — #94, #117) */}
      {s?.kind === 'polygon' && s.pending && (
        <div
          className="mb-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-[11.5px] leading-snug text-muted-foreground"
          role="status"
          data-sketch-line-drawing-hint="true"
        >
          {t('sketch.line.drawingHint')}
        </div>
      )}
      <Collapsible open={settingsOpen} onOpenChange={setSettingsOpen} className="mb-2 border-t border-border/70 pt-1.5" data-sketch-settings-drawer="true">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="w-full justify-between px-1 text-[11px] font-medium text-muted-foreground"
            data-sketch-settings-toggle="true"
            aria-expanded={settingsOpen}
          >
            <span>{settingsOpen ? '▾' : '▸'} {t('sketch.panel.settings')}</span>
            <span className="font-mono text-[10px] opacity-75">{t('sketch.panel.settingsSub')}</span>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-2 space-y-2">
          {onPlace && (() => {
            const anchor = sketch.anchor ?? { kind: 'xy' as const, offset: 0 };
            const planes = constructionPlaneIndices(constraintDocument.nodes);
            const selectValue = anchor.kind === 'construction' && anchor.planeRef !== undefined ? `plane:${anchor.planeRef}` : anchor.kind;
            const handleSelect = (raw: string) => {
              if (raw.startsWith('plane:')) {
                onPlace('construction', anchor.offset, anchor.angle, Number(raw.slice(6)));
              } else {
                onPlace(raw as SketchAnchor['kind'], anchor.offset, anchor.angle);
              }
            };
            return <div className="sk-plane">
              <label className={FIELD}><span>{t('sketch.panel.plane')}</span>
                <Select value={selectValue} onValueChange={v => handleSelect(v)}>
                  <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('skp.plane')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {anchor.face && <SelectItem value="face">{t('sketch.panel.planeFace')}</SelectItem>}
                    {anchor.vertexPlane && <SelectItem value="vertices">{t('sketch.panel.planeVertices')}</SelectItem>}
                    {anchor.midpointPlane && <SelectItem value="midpoint">{t('sketch.panel.planeMidpoint')}</SelectItem>}
                    {planes.map(idx => (
                      <SelectItem key={`plane:${idx}`} value={`plane:${idx}`}>
                        {formatTreeFeatureLabel(featureLabel(constraintDocument.nodes[idx], idx, constraintDocument.nodes), studioLocale)}
                      </SelectItem>
                    ))}
                    <SelectItem value="xy">{t('sketch.panel.planeXy')}</SelectItem>
                    <SelectItem value="xz">{t('sketch.panel.planeXz')}</SelectItem>
                    <SelectItem value="yz">{t('sketch.panel.planeYz')}</SelectItem>
                  </SelectContent>
                </Select></label>
              <label className={FIELD}><span>{t('sketch.panel.offset')}</span>
                <span className={NUM}><Input aria-label={t('skp.planeOffset')} type="number" step="any"
                  {...liveNumber('plane-offset', anchor.offset, value => {
                    if (Math.abs(value) <= 10000) onPlace(anchor.kind, value, anchor.angle, anchor.planeRef);
                  }, sketch)} /><em>mm</em></span></label>
              <label className={FIELD}><span>{t('sketch.panel.angle')}</span>
                <span className={NUM}><Input aria-label={t('skp.planeAngle')} type="number" step={5} min={-89} max={89}
                  {...liveNumber('plane-angle', anchor.angle ?? 0, value => {
                    if (Math.abs(value) < 90) onPlace(anchor.kind, anchor.offset, value, anchor.planeRef);
                  }, sketch)} /><em>°</em></span></label>
            </div>;
          })()}
          <VertexPlaneSummary anchor={sketch.anchor} plane={sketch.plane} />
          {referencePicker}
          {toolControls}
          {onTransformOutline && <SketchOutlineTranslation sketch={sketch} doc={constraintDocument} onApply={onTransformOutline} />}
          {onTransformOutline && <SketchOutlineRotation sketch={sketch} doc={constraintDocument} onApply={onTransformOutline} />}
          {onTransformOutline && <SketchOutlineMirror sketch={sketch} doc={constraintDocument} onApply={onTransformOutline} />}
          {!Boolean(sketch.base || sketch.anchor?.kind === 'face' || sketch.anchor?.face) && outlineTools}
        </CollapsibleContent>
      </Collapsible>

      {outlines.length > 1 &&
        <label className={FIELD}><span>{t('sketch.activeOutline')}</span>
          <Select
            value={activeOutline === '' ? '__choose__' : String(activeOutline)}
            onValueChange={v => {
              if (v !== '__choose__') onActivateOutline?.(Number(v));
            }}
          >
            <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('sketch.activeOutline')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {activeOutline === '' && <SelectItem disabled value="__choose__">{t('sketch.chooseOutline')}</SelectItem>}
              {outlines.map(({ index }) => <SelectItem key={index} value={String(index)}>{t('sketch.outlineIndex', { index: index + 1 })}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>}
      {s && !finishError && !isDuplicateDofStatus && (
        <div className={'sk-status' + (status.warn ? ' open' : '')} role="status"><i />{status.text}</div>
      )}
      {!finishError && !error && !splineError && SKETCH_MODIFY_TOOL_HINTS[sketch.tool] && (
        <div className="sk-status" role="status" data-sketch-tool-hint={sketch.tool}>
          <i />
          {sketch.tool === 'trim'
            ? t('sketch.modify.hint.trim')
            : sketch.tool === 'extend'
              ? t('sketch.modify.hint.extend')
              : sketch.tool === 'split'
                ? t('sketch.modify.hint.split')
                : SKETCH_MODIFY_TOOL_HINTS[sketch.tool]}
        </div>
      )}
      {!finishError && !error && !splineError && coordinateFeedback && <div className="sk-status open" role="status" aria-label={t('skp.coordResult')}>{coordinateFeedback}</div>}
      {(finishError ?? error ?? splineError) && (() => {
        const rawAlert = (finishError ?? error ?? splineError)!;
        const formatted = formatSketchRefusalMessage(rawAlert);
        return (
          <div className="sk-status open" role="alert" data-refusal-kind={!finishError && !splineError ? errorClassification : undefined}>
            <i />{formatted.summary}
            {formatted.detail && (
              <details className="sk-solver-diagnostics" style={{ marginTop: 4 }} onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
              }}>
                <summary>{t('sketch.panel.technicalDetail')}</summary>
                <div className="mono">{formatted.detail}</div>
              </details>
            )}
            {!finishError && error && ell && onEditEllipseAxes && <Button type="button" variant="outline" size="sm" data-sketch-action
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={event => {
                if (!onEditEllipseAxes()) return;
                const input = event.currentTarget.closest('aside')?.querySelector<HTMLInputElement>('[data-sketch-ellipse-group="true"] input[aria-label="Rx"]');
                input?.focus(); input?.select();
              }}>{t('sketch.panel.editEllipseAxes')}</Button>}
          </div>
        );
      })()}
      {void onFinishOpenPath}
      {!finishError && !splineError && error && errorClassification && <SketchRefusalDiagnostic refusal={{
        classification: errorClassification,
        reason: error,
        ...(conflictIds?.length ? { conflictIds } : {}),
      }} />}
      {s && !dofReport && <SketchMobility owner={sketch} inspection={constraintInspection}
        onDimEdit={editDim => onUi?.({ editDim })}
        onFocusEntity={entity => {
          const itemKind: SketchDofItem['kind'] = entity.kind === 'point' || entity.kind === 'edge' || entity.kind === 'circle'
            ? entity.kind
            : 'circle';
          const item: SketchDofItem = {
            id: `${itemKind}:${entity.i}`,
            kind: itemKind,
            label: `${itemKind === 'point' ? 'Point P' : itemKind === 'circle' ? 'Circle ' : 'Edge '}${entity.i + 1}`,
            detail: 'movable',
            pick: entity,
            bounds: sketchEntityZoomBounds(s, entity) ?? undefined,
          };
          if (onFocusEntity) onFocusEntity(item);
          else onUi?.({ picked: [entity] });
        }} />}
      {!hasTransformPanel && s?.kind === 'rectangle' && (() => {
        const x0 = Math.min(s.a[0], s.b[0]), y0 = Math.min(s.a[1], s.b[1]), w = Math.abs(s.b[0] - s.a[0]), h = Math.abs(s.b[1] - s.a[1]);
        const put = (nx: number, ny: number, nw: number, nh: number) => onShape({ ...s, a: [nx, ny], b: [nx + nw, ny + nh] });
        return <>{num('x', t('sketch.field.cornerX'), x0, v => put(v, y0, w, h))}{num('y', t('sketch.field.cornerY'), y0, v => put(x0, v, w, h))}
          {num('width', t('sketch.field.width'), w, v => put(x0, y0, Math.max(0.01, v), h), 0.01, {
            exprKey: 'width',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.01)) return 'Width must be at least 0.5 mm.';
              const next = applyPanelExprMeta({ ...s, a: [x0, y0], b: [x0 + v, y0 + h] }, 'width', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}
          {num('height', t('sketch.field.height'), h, v => put(x0, y0, w, Math.max(0.01, v)), 0.01, {
            exprKey: 'height',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.01)) return 'Height must be at least 0.5 mm.';
              const next = applyPanelExprMeta({ ...s, a: [x0, y0], b: [x0 + w, y0 + v] }, 'height', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}</>;
      })()}
      {!hasTransformPanel && s?.kind === 'circle' && <>
        {num('cx', t('sketch.field.centreX'), s.c[0], v => onShape({ ...s, c: [v, s.c[1]] }))}{num('cy', t('sketch.field.centreY'), s.c[1], v => onShape({ ...s, c: [s.c[0], v] }))}
        {num('diameter', t('sketch.field.diameter'), s.r * 2, v => onShape({ ...s, r: Math.max(0.01, v / 2) }), 0.02, {
          exprKey: 'diameter',
          commit: (v, expr, assign, promos) => {
            if (!(v >= 0.02)) return 'Diameter must be at least 0.5 mm.';
            const next = applyPanelExprMeta({ ...s, r: v / 2 }, 'diameter', expr, assign, promos);
            onShape(next);
            return null;
          },
        })}</>}
      {!hasTransformPanel && s?.kind === 'slot' && (() => {
        const l = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), angle = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180 / Math.PI;
        const put = (len: number, deg: number) => onShape(slotEndpoint(s, len, deg));
        return <>{num('slot-x', t('sketch.field.centreX'), s.a[0], v => onShape(slotCentre(s, 0, v)))}{num('slot-y', t('sketch.field.centreY'), s.a[1], v => onShape(slotCentre(s, 1, v)))}
          {num('slot-length', t('sketch.field.length'), l, v => {
            if (!Number.isFinite(v) || v <= 0) {
              setSlotInputError({ owner: s, message: t('sketch.validation.slotLengthPositive') });
              return;
            }
            setSlotInputError(null);
            put(Math.max(0.01, v), angle);
          }, 0.01, {
            exprKey: 'length',
            commit: (v, expr, assign, promos) => {
              if (!Number.isFinite(v) || v <= 0) return t('sketch.validation.slotLengthPositive');
              setSlotInputError(null);
              const next = applyPanelExprMeta(slotEndpoint(s, Math.max(0.01, v), angle), 'length', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}
          <label className={FIELD}><span>{t('sketch.field.angle')}</span><span className={NUM}><Input id="sk-slot-angle" type="number" step="any"
            {...liveNumber('slot-angle', angle, deg => put(l, deg))} /><em>°</em></span></label>
          {num('slot-width', t('sketch.field.width'), s.r * 2, v => {
            if (!Number.isFinite(v) || v <= 0) {
              setSlotInputError({ owner: s, message: t('sketch.validation.slotWidthPositive') });
              return;
            }
            setSlotInputError(null);
            onShape(slotWidth(s, v));
          }, 0.02, {
            exprKey: 'width',
            commit: (v, expr, assign, promos) => {
              if (!Number.isFinite(v) || v <= 0) return t('sketch.validation.slotWidthPositive');
              setSlotInputError(null);
              const next = applyPanelExprMeta(slotWidth(s, Math.max(0.02, v)), 'width', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}
          {slotInputError?.owner === s && (
            <div
              role="alert"
              data-sketch-slot-validation-error="true"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11.5px] text-destructive"
            >
              {slotInputError.message}
            </div>
          )}</>;
      })()}
      {selectedShapeIndices.length <= 1 && s?.kind === 'polygon' && !ell && (() => {
        const POINT_PAGE_LIMIT = 24;
        const renderPointsBody = () => {
          const total = s.points.length;
          const pickedSet = new Set(
            (sketch.picked ?? []).filter(p => p.kind === 'point').map(p => p.i),
          );
          const visibleIndices =
            showAllPoints || total <= POINT_PAGE_LIMIT
              ? Array.from({ length: total }, (_, idx) => idx)
              : Array.from(
                  new Set([
                    ...Array.from({ length: POINT_PAGE_LIMIT }, (_, idx) => idx),
                    ...[...pickedSet].filter(idx => idx >= 0 && idx < total),
                  ]),
                ).sort((a, b) => a - b);
          const hiddenCount = total - visibleIndices.length;
          const pointsTable = (
            <div className="pts pts-4" role="group" aria-label={t('skp.outlinePoints')} style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr) minmax(112px, 1.1fr)' }}>
              <span /><span>X</span><span>Y</span><span>{t('sketch.panel.edge')}</span>
              {visibleIndices.flatMap(i => {
                const p = s.points[i];
                const n = s.points.length, b = s.bulges?.[i] ?? 0, hasEdge = s.closed || i < n - 1;
                const q = s.points[(i + 1) % n], edge = b ? arcOf(p as P2, q as P2, b).radius : Math.hypot(q[0] - p[0], q[1] - p[1]);
                const driving = b ? s.radii?.[i] : s.lengths?.[i];
                const locked = driving !== undefined;
                const dimKey = (b ? 'rad' : 'len') + i;
                const editingEdgeExpr = exprField?.id === dimKey;
                return [
                  <span key={'n' + i}>{i + 1}</span>,
                  ...([0, 1] as const).map(k => {
                    const id = `point-${i}-${k}`;
                    return <Input key={id} type="number" step="any" aria-label={`Point ${i + 1} ${'XY'[k]}`}
                      {...liveNumber(id, p[k], v => {
                        const lengths = { ...(s.lengths ?? {}) };
                        delete lengths[i];
                        delete lengths[(i - 1 + n) % n];
                        onShape({ ...s, points: movePoint(s.points, i, k, v, s.closed), lengths }, { source: s, point: i, axis: k, requested: v });
                      })} />;
                  }),
                  hasEdge ? <span key={'e' + i} className="edge-cell">{b ? <em>R</em> : null}
                    {editingEdgeExpr ? (
                      <Input
                        key="expr"
                        ref={exprInputRef}
                        id={'sk-' + dimKey}
                        data-expression-input="true"
                        type="text"
                        autoFocus
                        className={locked ? 'locked' : ''}
                        aria-label={b ? `Arc ${i + 1} radius` : `Edge ${i + 1} length`}
                        value={exprField.text}
                        onFocus={e => {
                          const len = e.currentTarget.value.length;
                          e.currentTarget.setSelectionRange(len, len);
                        }}
                        onChange={e => handleExprChange(e.target.value)}
                        onKeyDown={e => {
                          promotedGuardRef.current = null;
                          e.stopPropagation();
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setExprField(null);
                            return;
                          }
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          commitPanelExpr((val, expr, assign, promos) => {
                            const res = commitDimension(s, dimKey, val, { autoScale: false });
                            if (!res.ok) return res.reason;
                            const next = applyPanelExprMeta(res.shape, dimKey, expr, assign, promos);
                            onShape(next);
                            return null;
                          }, () => lock(s, b ? 'radii' : 'lengths', i, null));
                        }}
                      />
                    ) : (
                      <Input key="num" id={'sk-' + dimKey} type="number" step="any" min={0.5} className={locked ? 'locked' : ''} value={edgeDraft?.owner === s && edgeDraft.index === i ? edgeDraft.text : (driving ?? round(edge))}
                        aria-label={b ? `Arc ${i + 1} radius` : `Edge ${i + 1} length`}
                        readOnly={!s.closed && !b && !openLineEditable && !(terminalLineEditable && i === s.points.length - 2)}
                        title={!s.closed && !b ? openLineEditable ? 'Moves second point along line (unlocked)' : terminalLineEditable && i === s.points.length - 2 ? 'Moves last point along segment (unlocked)' : 'Read-only segment on open polyline' : locked ? `Locked ${b ? 'radius' : 'length'} · clear to unlock · press = for formula` : `Type ${b ? 'radius' : 'length'} + Enter to lock · press = for name = value`}
                        onKeyDown={e => {
                          if (s.closed && !e.metaKey && !e.ctrlKey && !e.altKey) {
                            const curVal = edgeDraft?.owner === s && edgeDraft.index === i ? edgeDraft.text : String(driving ?? round(edge));
                            if (isFeatureExpressionTriggerKey(e.key, curVal, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) {
                              e.preventDefault();
                              e.stopPropagation();
                              openPanelExpr(dimKey, dimKey, initialExpressionPrefix(e.key, curVal), e.key);
                              return;
                            }
                          }
                          // Enter locks the value as shown instead of finishing the sketch.
                          if (e.key !== 'Enter' || !s.closed) return;
                          e.preventDefault(); e.stopPropagation();
                          const raw = e.currentTarget.value.trim();
                          setEdgeDraft(null);
                          if (raw === '') { setEdgeDimError(null); lock(s, b ? 'radii' : 'lengths', i, null); return; }
                          const nVal = Number(raw);
                          if (!Number.isFinite(nVal) || nVal <= 0) {
                            setEdgeDimError({ owner: s, message: t('sketch.validation.dimensionPositive') });
                            return;
                          }
                          setEdgeDimError(null);
                          lock(s, b ? 'radii' : 'lengths', i, nVal);
                        }}
                        onBlur={() => {
                          if (edgeDraft?.owner === s && edgeDraft.index === i) {
                            const empty = edgeDraft.text.trim() === '';
                            const parsedBlur = Number(edgeDraft.text.trim());
                            setEdgeDraft(null);
                            if (empty && s.closed) {
                              setEdgeDimError(null);
                              lock(s, b ? 'radii' : 'lengths', i, null);
                            } else if (!empty && (!Number.isFinite(parsedBlur) || parsedBlur <= 0)) {
                              setEdgeDimError({ owner: s, message: t('sketch.validation.dimensionPositive') });
                            }
                          }
                        }}
                        onChange={e => {
                          const text = e.target.value;
                          setEdgeDraft({ owner: s, index: i, text });
                          if (text === '') { setEdgeDimError(null); return; }
                          const v = Number(text);
                          if (!Number.isFinite(v) || v <= 0) {
                            setEdgeDimError({ owner: s, message: t('sketch.validation.dimensionPositive') });
                            return;
                          }
                          setEdgeDimError(null);
                          if (s.closed) lock(s, b ? 'radii' : 'lengths', i, v); else if (b) bendOpenArc(s, i, v); else if (openLineEditable) { const next = openLineLength(s, v); if (next && next !== s) onShape(next, undefined, { kind: 'open-line-length', source: s, doc: constraintDocument }); } else if (terminalLineEditable && i === s.points.length - 2) { const next = openPolylineTerminalLength(s, v); if (next && next !== s) onShape(next, undefined, { kind: 'open-line-length', source: s, doc: constraintDocument }); }
                        }} />
                    )}</span> : <span key={'e' + i} />,
                ];
              })}
            </div>
          );
          const hasTangency = !ell && s.closed && !s.pending && s.points.some((_, j) => canBeTangent(s.points as P2[], s.bulges, j));
          const pairs = !ell && s.closed && !s.pending ? arcPairs(s.bulges) : [];
          return (
            <>
              {pointsTable}
              {edgeDimError?.owner === s && (
                <div role="alert" data-sketch-edge-dim-error="true" className="mt-1 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[12px] text-destructive">
                  {edgeDimError.message}
                </div>
              )}
              {hiddenCount > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="mt-1.5 h-7 w-full rounded-md text-[11px]"
                  data-sketch-points-show-all="true"
                  onClick={() => setShowAllPoints(true)}
                >
                  {t('sketch.panel.showAllPoints', { count: total })}
                </Button>
              )}
              {hasTangency && (
                <>
                  <div className="card-title mt-2.5">{t('sketch.panel.tangencyTitle')}</div>
                  <div className="tangents" role="group" aria-label={t('skp.tangentJoints')}>
                    {s.points.map((_, j) => canBeTangent(s.points as P2[], s.bulges, j) && (
                      <button key={j} type="button" className={'chip' + (s.tangents?.includes(j) ? ' on' : '')} aria-pressed={!!s.tangents?.includes(j)}
                        aria-label={`Tangent at point ${j + 1}`} onClick={() => toggleTangent(s, j)}>T · {j + 1}</button>))}
                  </div>
                </>
              )}
              {pairs.length > 0 && (
                <>
                  <div className="card-title mt-2.5">{t('sketch.panel.arcPairsTitle')}</div>
                  <div className="arc-pairs" role="group" aria-label={t('skp.arcPairs')}>
                    {pairs.map(pair => {
                      const on = (key: 'equalRadii' | 'concentric') => !!s[key]?.some(p => samePair(p, pair));
                      const name = `arcs ${pair[0] + 1} and ${pair[1] + 1}`;
                      return <div className="arc-pair" key={pair.join('_')}><span>{t('sketch.panel.arcPairItem', { a: pair[0] + 1, b: pair[1] + 1 })}</span>
                        <button type="button" className={'chip' + (on('equalRadii') ? ' on' : '')} aria-pressed={on('equalRadii')} aria-label={`Equal radius for ${name}`}
                          title={t('sketch.panel.sameRadiusTip')} onClick={() => togglePair(s, 'equalRadii', pair)}>= R</button>
                        <button type="button" className={'chip' + (on('concentric') ? ' on' : '')} aria-pressed={on('concentric')} aria-label={`Concentric ${name}`}
                          title={t('sketch.panel.sameCentreTip')} onClick={() => togglePair(s, 'concentric', pair)}>◎</button></div>;
                    })}
                  </div>
                </>
              )}
              {solved?.ok && (
                <SketchSolverDiagnostics
                  rank={solved.rank}
                  dof={solved.dof}
                  rows={solved.rows}
                  diagnostics={solved.diagnostics}
                  gcsDiagnostics={gcsDiagnostics}
                />
              )}
            </>
          );
        };
        return <>
      {!ell && !(s.spline && splineMatches(s)) && (
          <Collapsible
            open={pointsOpen}
            onOpenChange={nextOpen => {
              setPointsOpen(nextOpen);
              if (!nextOpen) setShowAllPoints(false);
            }}
            className="mb-2 rounded-md border border-border/60 bg-muted/15 px-2 py-1"
            data-sketch-points-accordion="true"
            data-dense-outline-points
          >
            <CollapsibleTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="w-full justify-between px-1 text-[11px] font-medium text-muted-foreground"
                data-sketch-points-toggle="true"
                aria-expanded={pointsOpen}
              >
                <span>{pointsOpen ? '▾' : '▸'} {t('sketch.panel.pointsCoords')} ({s.points.length})</span>
                <span className="font-mono text-[10px] opacity-75">{t('sketch.panel.xyEdge')}</span>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1.5">
              {pointsOpen && renderPointsBody()}
            </CollapsibleContent>
          </Collapsible>
      )}
      {exprField && exprField.owner === s && (exprField.id.startsWith('len') || exprField.id.startsWith('rad')) && (() => {
        const liveEval = evalExprText(exprField.text, exprField.boundParam);
        const msg = exprField.error ?? liveEval.previewText;
        return msg ? (
          <div className={exprField.error ? 'warn small' : 'muted small'} role={exprField.error ? 'alert' : 'status'}>
            {exprField.id}: {msg}
          </div>
        ) : null;
      })()}
      {(() => {
        const boundRows = Object.entries({ ...(s.dimHints ?? {}), ...(s.expressions ?? {}) }).filter(([k]) => k.startsWith('len') || k.startsWith('rad'));
        return boundRows.length > 0 ? (
          <div className="param-badges-row">
            {boundRows.map(([k, ex]) => (
              <button key={k} type="button" className="param-expr-pill mono" title={`Edit ${k} expression`} onClick={() => openPanelExpr(k, k, ex)}>
                {k} = {ex}
              </button>
            ))}
          </div>
        ) : null;
      })()}</>;
      })()}
      {s?.kind === 'polygon' && !s.closed && !s.spline && !s.fromSpline && !openLineEditable && s.points.some((_, i) => i < s.points.length - 1 && !(s.bulges?.[i] ?? 0)) && (
        <div className="cad-scope-row muted small">
          <span>{t('sketch.openPolyline')}</span>
          <InfoTip title="Open polyline length" desc="Only the last segment of an unconstrained straight polyline is editable." auditId="sketch-open-polyline-help" />
        </div>
      )}
      {s?.kind === 'bezier' && wellFormedBezier(s) && <BezierSection key={`${sketch.editNode ?? 'new'}:${sketch.activeOutlineIndex ?? 'active'}`} s={s} onShape={onShape} onError={setSplineError} />}
      {(s?.kind === 'equation-curve' || sketch.tool === 'equation-curve') && (
        <EquationCurveSection
          key={`${sketch.editNode ?? 'new'}:${sketch.activeOutlineIndex ?? 'active'}`}
          s={s?.kind === 'equation-curve' ? s : null}
          parameters={constraintDocument.parameters}
          onShape={onShape}
          onError={setSplineError}
        />
      )}
      {s?.kind === 'polygon' && s.ellipse && ell && <EllipseSection s={s} def={s.ellipse} onShape={onShape} onError={setSplineError} />}
      {s?.kind === 'polygon' && s.spline && sketch.tool !== 'spline' && !s.pending && splineMatches(s) && <SplineSection s={s} def={s.spline} onShape={onShape} onFitShape={next => { if (canRecordOpenSplineFitPointDraft(sketch) && isOpenSplineFitPointChange(s, next)) onShape(next, undefined, { kind: 'open-spline-fit-point', source: s, doc: constraintDocument }); else onShape(next); }} onError={setSplineError} />}
      {(() => {
        const persistedSymConstraints = getSketchGeometricConstraints(sketch).filter(c => c.kind === 'symmetric');
        const totalConstraintCount = constraints.length + (s && isShapeFixed(s) ? 1 : 0) + persistedSymConstraints.length;
        if (totalConstraintCount === 0) return null;
        return <>
        <div className="card-title mt-2.5">{t('sketch.constraints.title')} · {totalConstraintCount}</div>
        {persistedSymConstraints.map(sym => (
          <div className="kv items-center" key={sym.id} data-sketch-symmetric-constraint-row={sym.id}>
            <span>⫰ {t('sketch.modify.pill.associative')}</span>
            <span className="inline-flex items-center gap-1.5">
              <b>#{sym.shapeIndices[0]! + 1} ↔ #{sym.shapeIndices[1]! + 1}</b>
              {onReplaceSketch && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-5 w-5 p-0 text-muted-foreground hover:text-destructive"
                  aria-label={t('sketch.constraint.removeFixed')}
                  onClick={() => {
                    const remaining = getSketchGeometricConstraints(sketch).filter(c => c.id !== sym.id);
                    onReplaceSketch(withSketchGeometricConstraints(sketch, remaining));
                  }}
                >
                  ×
                </Button>
              )}
            </span>
          </div>
        ))}
        {s && isShapeFixed(s) && (
          <div className="kv items-center" data-sketch-fixed-constraint-row="true">
            <span>{t('sketch.constraint.fix')}</span>
            <span className="inline-flex items-center gap-1.5">
              <b>{t('sketch.constraint.fixedPosition')}</b>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-5 w-5 p-0 text-muted-foreground hover:text-destructive"
                aria-label={t('sketch.constraint.removeFixed')}
                title={t('sketch.constraint.removeFixed')}
                data-sketch-remove-fixed="true"
                onClick={() => onShape(setShapeFixed(s, false))}
              >
                ×
              </Button>
            </span>
          </div>
        )}
        {constraints.map((c, i) => {
          const key = SKETCH_CONSTRAINT_LABEL_KEYS[c.label];
          const detailKey: StudioMessageKey | null = c.detail === '2 edges'
            ? 'sketch.inferred.twoEdges'
            : c.detail === '4 corners'
              ? 'sketch.inferred.fourCorners'
              : c.detail === '4 joints'
                ? 'sketch.inferred.fourJoints'
                : c.detail === 'both ends'
                  ? 'sketch.inferred.bothEnds'
                  : c.detail === 'Parametric (x(t), y(t))'
                    ? 'sketch.equation.parametric'
                    : c.detail === 'Explicit y = f(x)'
                      ? 'sketch.equation.explicit'
                      : c.label === 'Closure' && c.detail === 'none'
                        ? 'sketch.equation.closeNone'
                        : c.label === 'Closure' && c.detail === 'chord'
                          ? 'sketch.equation.closeChord'
                          : c.label === 'Closure' && c.detail === 'x-axis'
                            ? 'sketch.equation.closeX'
                            : c.label === 'Closure' && c.detail === 'y-axis'
                              ? 'sketch.equation.closeY'
                              : null;
          let localizedDetail = detailKey ? t(detailKey) : c.detail;
          if (!detailKey) {
            const edgeDir = /^edge (\d+) (ccw|cw)$/i.exec(c.detail);
            const edgeLen = /^edge (\d+) = (.+)$/i.exec(c.detail);
            const edgeOnly = /^edge (\d+)$/i.exec(c.detail);
            const pointOnly = /^point (\d+)$/i.exec(c.detail);
            const arcRad = /^arc (\d+) = R(.+)$/i.exec(c.detail);
            const equalArcs = /^arc (\d+) = arc (\d+)$/i.exec(c.detail);
            const concentricArcs = /^arc (\d+) · arc (\d+)$/i.exec(c.detail);
            if (edgeDir) {
              localizedDetail = t(edgeDir[2].toLowerCase() === 'ccw' ? 'sketch.inferred.edgeCcw' : 'sketch.inferred.edgeCw', { index: edgeDir[1] });
            } else if (edgeLen) {
              localizedDetail = t('sketch.inferred.edgeLen', { index: edgeLen[1], value: edgeLen[2] });
            } else if (edgeOnly) {
              localizedDetail = t('sketch.inferred.edgeNum', { index: edgeOnly[1] });
            } else if (pointOnly) {
              localizedDetail = t('sketch.inferred.pointNum', { index: pointOnly[1] });
            } else if (arcRad) {
              localizedDetail = t('sketch.inferred.arcRad', { index: arcRad[1], value: arcRad[2] });
            } else if (equalArcs) {
              localizedDetail = t('sketch.inferred.equalArcs', { a: equalArcs[1], b: equalArcs[2] });
            } else if (concentricArcs) {
              localizedDetail = t('sketch.inferred.concentricArcs', { a: concentricArcs[1], b: concentricArcs[2] });
            }
          }
          const edgeIdxMatch = /^(?:edge|arc)\s+(\d+)/i.exec(c.detail);
          const removableKind =
            s?.kind === 'polygon' && edgeIdxMatch && (c.label === 'Horizontal' || c.label === 'Vertical' || c.label === 'Length' || c.label === 'Radius')
              ? { label: c.label, index: Number(edgeIdxMatch[1]) - 1 }
              : null;
          const handleRemovePolyConstraint = () => {
            if (!removableKind || !s || s.kind !== 'polygon') return;
            if (removableKind.label === 'Length') {
              const nextLengths = { ...(s.lengths ?? {}) };
              delete nextLengths[removableKind.index];
              onShape({ ...s, lengths: Object.keys(nextLengths).length > 0 ? nextLengths : undefined });
            } else if (removableKind.label === 'Radius') {
              const nextRadii = { ...(s.radii ?? {}) };
              delete nextRadii[removableKind.index];
              onShape({ ...s, radii: Object.keys(nextRadii).length > 0 ? nextRadii : undefined });
            } else if (removableKind.label === 'Horizontal' || removableKind.label === 'Vertical') {
              const curHv = s.hv ?? { h: [], v: [] };
              const nextH = removableKind.label === 'Horizontal'
                ? curHv.h.filter(idx => idx !== removableKind.index)
                : [...curHv.h];
              const nextV = removableKind.label === 'Vertical'
                ? curHv.v.filter(idx => idx !== removableKind.index)
                : [...curHv.v];
              onShape({ ...s, hv: { h: nextH, v: nextV } });
            }
          };
          return (
            <div className="kv items-center" key={i} data-sketch-constraint-row={c.label}>
              <span>{key ? t(key) : c.label}</span>
              <span className="inline-flex items-center gap-1.5">
                <b>{localizedDetail}</b>
                {removableKind && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-5 w-5 p-0 text-muted-foreground hover:text-destructive"
                    aria-label={t('sketch.constraint.removeFixed')}
                    title={t('sketch.constraint.removeFixed')}
                    data-sketch-remove-constraint={`${c.label}-${removableKind.index}`}
                    onClick={handleRemovePolyConstraint}
                  >
                    ×
                  </Button>
                )}
              </span>
            </div>
          );
        })}
      </>;
      })()}
      {textTools && (sketch.tool === 'text' || s?.kind === 'text') && (
        <SketchTextSection
          sketch={sketch}
          doc={constraintDocument}
          anchorHint={textTools.anchorHint}
          hasText={s?.kind === 'text' || (sketch.done ?? []).some(item => item.kind === 'text')}
          onShape={onShape}
          onAddAnother={textTools.onAddAnother}
          onExplodeText={textTools.onExplodeText}
          onExitTextTool={() => onReplaceSketch?.({ ...sketch, tool: 'select' })}
        />
      )}
      {(sketch.patterns?.length ?? 0) > 0 && (
        <SketchAssociativePatternsSection sketch={sketch} onReplaceSketch={onReplaceSketch} />
      )}
      {projectedLinkRows.length > 0 && (
        <div
          className="mt-2.5 border-t border-border/50 pt-2.5"
          data-sketch-projected-links="true"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-[12px] font-medium text-foreground">
                {t('sketch.projectedLinks.title', { count: projectedLinkRows.length })}
              </span>
              <Badge
                variant={brokenProjectionCount > 0 ? 'destructive' : 'secondary'}
                className="h-4 px-1.5 text-[10px]"
              >
                {projectedLinkRows.length}
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
              data-sketch-break-all-links="true"
              onClick={() => handleBreakProjectedLink()}
            >
              {t('sketch.projectedLinks.breakAll')}
            </Button>
          </div>
          <div className="space-y-1.5">
            {projectedLinkRows.map(row => {
              const isBroken = row.status === 'broken';
              const modeLabel = row.mode === 'intersect'
                ? t('sketch.projectedLinks.modeIntersect')
                : t('sketch.projectedLinks.modeProject');
              return (
                <div
                  key={row.refId}
                  data-sketch-projected-ref={row.refId}
                  className="space-y-1 py-1"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="inline-block size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: isBroken ? '#f59e0b' : '#a855f7' }}
                        aria-hidden="true"
                      />
                      <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                        {modeLabel}
                      </span>
                      <span
                        className="truncate font-mono text-[11px] text-foreground"
                        title={row.entityName}
                      >
                        {row.entityName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge
                        variant={isBroken ? 'destructive' : 'secondary'}
                        className={
                          isBroken
                            ? 'h-5 border-amber-500/40 bg-amber-500/15 px-1.5 text-[10px] text-amber-300'
                            : 'h-5 border-purple-500/40 bg-purple-500/15 px-1.5 text-[10px] text-purple-300'
                        }
                        data-sketch-projected-status={row.status}
                        title={row.reason}
                      >
                        {isBroken
                          ? t('sketch.projectedLinks.statusBroken')
                          : t('sketch.projectedLinks.statusResolved')}
                      </Badge>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-6 px-2 text-[11px]"
                        data-sketch-break-link={row.refId}
                        onClick={() => handleBreakProjectedLink(row.refId)}
                      >
                        {t('sketch.projectedLinks.breakLink')}
                      </Button>
                    </div>
                  </div>
                  {isBroken && row.reason && (
                    <div className="pl-3.5 text-[11px] leading-snug text-amber-300/90">
                      {row.reason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {onBand && (sketch.tool === 'band' || sketch.band) && <BandSection sketch={sketch} {...onBand} />}
    </aside>
  );
});



import {
  BandSection,
  BezierSection,
  DraftInput,
  EllipseSection,
  EquationCurveSection,
  inferred,
  movePoint,
  round,
  SplineSection,
} from './sketchPanelSections';
