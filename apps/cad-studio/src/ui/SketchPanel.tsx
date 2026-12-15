import { canRecordOpenSplineFitPointDraft, isOpenSplineFitPointChange } from '../sketch/openSplineFitPointHistory';
import { canRecordOpenArcRadiusDraft, isOpenArcRadiusChange } from '../sketch/openArcRadiusHistory';
import { slotEndpoint } from '../sketch/slotEndpoint';
import { canEditOpenPolylineTerminalDraft, openPolylineTerminalLength } from '../sketch/openPolylineTerminalLength';
import { canEditOpenLineLength, openLineLength } from '../sketch/openLineLength';
import { slotWidth } from '../sketch/slotWidth';
import { slotCentre } from '../sketch/slotCentre';
import { countPickedSketchEdges, type SketchEdgeExtrudeKind } from '../sketch/sketchEdgeExtrude';
import { VertexPlaneSummary } from './VertexPlaneSummary';
import { Icon } from './atoms';
import type { CoordinateIntent } from '../sketch/coordinateFeedback';
import { formatSketchRefusalMessage, SKETCH_MODIFY_TOOL_HINTS, SketchRefusalDiagnostic, SketchSolverDiagnostics } from './sketchPresentation';
import { sketchProfileSummary, sketchStatus, type SketchBadgeTone } from './sketchSettledStatus';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import { featureLabel } from '@barocss/cad-model/doc';
import { constructionPlaneIndices, isReservedParameterIdentifier, PARAMETER_NAME } from '@barocss/cad-model/engine';
import { bezierError, wellFormedBezier } from '@barocss/cad-model/sketch/bezier';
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
import { arcOf, arcPairs, canBeTangent, inferredHV, radiusToBulge, samePair, type ArcPair, type P2 } from '@barocss/cad-model/sketch/profile';
import { isSettled, solveShape, type EditRefusalClassification } from '@barocss/cad-model/sketch/rules';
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
import { liveBand } from '@barocss/cad-model/sketch/band';
import { SketchOutlineTranslation } from './SketchOutlineTranslation';
import { SketchOutlineMirror } from './SketchOutlineMirror';
import { SketchOutlineRotation } from './SketchOutlineRotation';
import { SketchTextSection } from './SketchTextSection';
import { computeSketchMobility, SketchMobility } from './SketchMobility';
import { computeSketchDofReport, sketchEntityZoomBounds, type SketchDofItem } from '../sketch/sketchDofReport';
import { classifySketchInspectorContext, resolveValidConstraintsForSelection } from '../sketch/sketchToolDockModel';
import { applyVertexCornerRadius } from '../sketch/vectorNetworkSketch';
import type { ConstraintInspectionStore } from '../sketch/constraintInspection';
import { canActivateDraftOutline, sketchCutInputs } from '../app/sketchControls';
import { CONTROL, FIELD, NUM } from './panelStyles';
import { InfoTip } from './InfoTip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { VectorNetworkSketchBar } from './VectorNetworkSketchBar';
import type { CanvasVectorTool } from '../sketch/canvasVectorNetwork';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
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
});

const SKETCH_TOOL_LABEL_KEYS: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  Select: 'sketch.tool.select',
  Rectangle: 'sketch.tool.rectangle',
  Circle: 'sketch.tool.circle',
  Arc: 'sketch.tool.arc',
  'Center arc': 'sketch.tool.carc',
  Slot: 'sketch.tool.slot',
  Polygon: 'sketch.tool.polygon',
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
export const SketchPanel = memo(function SketchPanel({ sketch, canvasVectorMode, onChangeCanvasVectorMode, hasTransformPanel = false, autoLookAt, constraintInspection, constraintDocument, toolLabel, error, errorClassification, coordinateFeedback, finishError, onEditEllipseAxes, onFinishOpenPath, onExtrudeEdges, conflictIds, onActivateOutline, referencePicker, toolControls, onShape, onReplaceSketch, onDirectRegionExtrude, onDrivingDimension, onPlace, onUi, onFocusEntity, outlineTools, onBand, onTransformOutline, textTools }: { sketch: SketchState; canvasVectorMode?: CanvasVectorTool | null; onChangeCanvasVectorMode?: (mode: CanvasVectorTool | null) => void; hasTransformPanel?: boolean; autoLookAt?: { readonly enabled: boolean; readonly onChange: (next: boolean) => void }; constraintInspection: ConstraintInspectionStore; constraintDocument: StudioDoc; toolLabel: string; error: string | null; errorClassification?: EditRefusalClassification; coordinateFeedback?: string | null; finishError?: string | null; conflictIds?: readonly string[]; onActivateOutline?(index: number): void; referencePicker?: ReactNode; toolControls?: ReactNode; onShape(shape: SketchShape | null, coordinate?: CoordinateIntent, origin?: { kind: 'open-line-length' | 'open-arc-radius' | 'open-spline-fit-point'; source: SketchShape; doc: StudioDoc }): void; onReplaceSketch?(next: SketchState): void; onDirectRegionExtrude?(regionIds: readonly string[]): void; onPlace?(kind: SketchAnchor['kind'], offset: number, angle?: number, planeRef?: number): void;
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

  const evalExprText = useCallback((rawText: string, boundParam: string | null) => evaluateInlineFieldInput({
    raw: rawText,
    doc: constraintDocument,
    unitKind: 'linear',
    targetParameterName: boundParam,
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
      targetParameterName: exprField.boundParam,
      targetUnitKind: 'linear',
      getInput: () => exprInputRef.current,
      isCycleDependency: (candidateSymbol, sourceDeps) =>
        wouldReferenceCreateCycle(constraintDocument, exprField.boundParam, candidateSymbol, sourceDeps, extraExpressions),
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
                title={exprSpec ? 'Enter number, or press = to create parameter / formula' : undefined}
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
          ? profileSummary.profileLabel.replace(/^Draw a profile/, t('sketch.profile.drawPrompt'))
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
  const isDuplicateDofStatus = /^(?:Under-defined|Fully (?:defined|constrained)|Over-constrained)/i.test(status.text);

  return (
    <aside className="card props sk-panel" aria-label="Sketch" data-sketch-inspector-context={inspectorContext.kind}>
      <div className="card-title">
        {t('sketch.panel.title')} · {inspectorContext.kind === 'vertex' ? `${t('sketch.panel.vertex')} P${(inspectorContext.vertexIndex ?? 0) + 1}` : inspectorContext.kind === 'edge' ? `${t('sketch.panel.edge')} ${(inspectorContext.edgeIndex ?? 0) + 1}` : inspectorContext.kind === 'multi' ? t('sketch.dock.selectedCount', { count: inspectorContext.picked.length }) : localizedToolLabel}
        {sketch.base ? ` · ${t('sketch.panel.onFace')}` : ''}
      </div>
      <div
        className="sk-status-badges"
        data-sketch-status-badges
        aria-label="Sketch profile status"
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
      {(() => {
        const edgeCount = countPickedSketchEdges(sketch);
        if (!edgeCount || !onExtrudeEdges) return null;
        return (
          <div
            className="mb-2 flex flex-col gap-1.5 rounded-md border border-primary/35 bg-primary/10 px-2.5 py-2"
            data-sketch-edge-extrude-bar
            data-selected-edge-count={String(edgeCount)}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-foreground">
                Extrude Edge{edgeCount > 1 ? 's' : ''} ({edgeCount})
              </span>
              <span className="text-[10px] text-muted-foreground">Open path</span>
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
                Surface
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
                Thin Wall
              </Button>
            </div>
          </div>
        );
      })()}
      {/* DOF is displayed ONLY ONCE in the top Focus Bar clickable pill (#117 — zero duplicate DOF banners here) */}
      {sketch.associationDetached && <p role="status">Link detached by a geometry or plane edit. This profile is now a snapshot.</p>}

      {/* Progressive Disclosure Context 1: Single Vertex Selected (#94) */}
      {inspectorContext.kind === 'vertex' && s?.kind === 'polygon' && inspectorContext.vertexIndex !== null && s.points[inspectorContext.vertexIndex] && (() => {
        const vi = inspectorContext.vertexIndex;
        const pt = s.points[vi];
        return (
          <div className="mb-2 space-y-2 rounded-md border border-border/70 bg-muted/20 p-2" data-sketch-vertex-inspector="true">
            <div className="text-[11px] font-semibold text-foreground">Vertex P{vi + 1}</div>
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
                aria-label="Vertex corner radius"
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
                Round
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
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-foreground">Edge {ei + 1}</span>
              <span className="font-mono text-[10.5px] text-muted-foreground">{isArc ? `Arc · R ${round(metric)} mm` : `Line · ${round(metric)} mm`}</span>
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
        canvasVectorMode={canvasVectorMode}
        onChangeCanvasVectorMode={onChangeCanvasVectorMode}
        onUi={onUi}
        onShape={onShape}
        onReplaceSketch={onReplaceSketch}
        onDirectRegionExtrude={onDirectRegionExtrude}
      />

      {/* Collapsed Sketch Settings Drawer (Plane, Offset, Angle, Auto 2D Look-At, Snaps, Alignment, Open Ends, Curves — #94, #117) */}
      <Collapsible open={settingsOpen} onOpenChange={setSettingsOpen} className="mb-2 rounded-md border border-border/60 bg-muted/15 px-2 py-1" data-sketch-settings-drawer="true">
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
          {autoLookAt && (
            <label className="flex cursor-pointer items-center gap-2 rounded border border-border/50 bg-background/40 px-2 py-1.5 text-[11px] text-foreground">
              <Checkbox
                checked={autoLookAt.enabled}
                data-sketch-auto-look-at="true"
                onCheckedChange={checked => autoLookAt.onChange(checked === true)}
              />
              <span>{t('sketch.panel.autoLookAt')}</span>
            </label>
          )}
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
                <NativeSelect className={CONTROL} aria-label="Sketch plane" value={selectValue} onChange={e => handleSelect(e.target.value)}>
                  {anchor.face && <option value="face">Selected face</option>}
                  {anchor.vertexPlane && <option value="vertices">Selected vertices</option>}
                  {anchor.midpointPlane && <option value="midpoint">Face midpoint</option>}
                  {planes.map(idx => (
                    <option key={`plane:${idx}`} value={`plane:${idx}`}>
                      {featureLabel(constraintDocument.nodes[idx], idx, constraintDocument.nodes)}
                    </option>
                  ))}
                  <option value="xy">XY (top)</option><option value="xz">XZ (front)</option><option value="yz">YZ (right)</option>
                </NativeSelect></label>
              <label className={FIELD}><span>{t('sketch.panel.offset')}</span>
                <span className={NUM}><Input aria-label="Plane offset" type="number" step="any"
                  {...liveNumber('plane-offset', anchor.offset, value => {
                    if (Math.abs(value) <= 10000) onPlace(anchor.kind, value, anchor.angle, anchor.planeRef);
                  }, sketch)} /><em>mm</em></span></label>
              <label className={FIELD}><span>{t('sketch.panel.angle')}</span>
                <span className={NUM}><Input aria-label="Plane angle" type="number" step={5} min={-89} max={89}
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
          {outlineTools}
        </CollapsibleContent>
      </Collapsible>

      {outlines.length > 1 &&
        <label className={FIELD}><span>{t('sketch.activeOutline')}</span>
          <NativeSelect className={CONTROL} aria-label={t('sketch.activeOutline')} value={activeOutline}
            onChange={event => onActivateOutline?.(Number(event.target.value))}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
            {activeOutline === '' && <option disabled value="">{t('sketch.chooseOutline')}</option>}
            {outlines.map(({ index }) => <option key={index} value={index}>{t('sketch.outlineIndex', { index: index + 1 })}</option>)}
          </NativeSelect>
        </label>}
      {s && !finishError && !isDuplicateDofStatus && (
        <div className={'sk-status' + (status.warn ? ' open' : '')} role="status"><i />{status.text}</div>
      )}
      {!finishError && !error && !splineError && SKETCH_MODIFY_TOOL_HINTS[sketch.tool] && (
        <div className="sk-status" role="status" data-sketch-tool-hint={sketch.tool}><i />{SKETCH_MODIFY_TOOL_HINTS[sketch.tool]}</div>
      )}
      {!finishError && !error && !splineError && coordinateFeedback && <div className="sk-status open" role="status" aria-label="Coordinate input result">{coordinateFeedback}</div>}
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
                <summary>Technical detail</summary>
                <div className="mono">{formatted.detail}</div>
              </details>
            )}
            {!finishError && error && ell && onEditEllipseAxes && <Button type="button" variant="outline" size="sm" data-sketch-action
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
              onClick={event => {
                if (!onEditEllipseAxes()) return;
                const input = event.currentTarget.closest('aside')?.querySelector<HTMLInputElement>('[aria-label="Ellipse"] input[aria-label="Rx"]');
                input?.focus(); input?.select();
              }}>Edit ellipse axes</Button>}
          </div>
        );
      })()}
      {!sketch.band && onFinishOpenPath && s && ((s.kind === 'polygon' && !s.closed && !s.pending && s.points.length >= 2) || (s.kind === 'bezier' && wellFormedBezier(s))) && (
        <div className="cad-scope-row">
          <Button type="button" variant="outline" size="sm" data-sketch-action data-finish-open-path="true"
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            onClick={onFinishOpenPath}>{t('sketch.finishOpenPathBtn')}</Button>
        </div>
      )}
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
          {num('width', t('sketch.field.width'), w, v => put(x0, y0, Math.max(0.5, v), h), 0.5, {
            exprKey: 'width',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.5)) return 'Width must be at least 0.5 mm.';
              const next = applyPanelExprMeta({ ...s, a: [x0, y0], b: [x0 + v, y0 + h] }, 'width', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}
          {num('height', t('sketch.field.height'), h, v => put(x0, y0, w, Math.max(0.5, v)), 0.5, {
            exprKey: 'height',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.5)) return 'Height must be at least 0.5 mm.';
              const next = applyPanelExprMeta({ ...s, a: [x0, y0], b: [x0 + w, y0 + v] }, 'height', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}</>;
      })()}
      {!hasTransformPanel && s?.kind === 'circle' && <>
        {num('cx', t('sketch.field.centreX'), s.c[0], v => onShape({ ...s, c: [v, s.c[1]] }))}{num('cy', t('sketch.field.centreY'), s.c[1], v => onShape({ ...s, c: [s.c[0], v] }))}
        {num('diameter', t('sketch.field.diameter'), s.r * 2, v => onShape({ ...s, r: Math.max(0.25, v / 2) }), 0.5, {
          exprKey: 'diameter',
          commit: (v, expr, assign, promos) => {
            if (!(v >= 0.5)) return 'Diameter must be at least 0.5 mm.';
            const next = applyPanelExprMeta({ ...s, r: v / 2 }, 'diameter', expr, assign, promos);
            onShape(next);
            return null;
          },
        })}</>}
      {!hasTransformPanel && s?.kind === 'slot' && (() => {
        const l = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), angle = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180 / Math.PI;
        const put = (len: number, deg: number) => onShape(slotEndpoint(s, len, deg));
        return <>{num('slot-x', t('sketch.field.centreX'), s.a[0], v => onShape(slotCentre(s, 0, v)))}{num('slot-y', t('sketch.field.centreY'), s.a[1], v => onShape(slotCentre(s, 1, v)))}
          {num('slot-length', t('sketch.field.length'), l, v => put(Math.max(0.5, v), angle), 0.5, {
            exprKey: 'length',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.5)) return 'Slot length must be at least 0.5 mm.';
              const next = applyPanelExprMeta(slotEndpoint(s, v, angle), 'length', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}
          <label className={FIELD}><span>{t('sketch.field.angle')}</span><span className={NUM}><Input id="sk-slot-angle" type="number" step="any"
            {...liveNumber('slot-angle', angle, deg => put(l, deg))} /><em>°</em></span></label>
          {num('slot-width', t('sketch.field.width'), s.r * 2, v => onShape(slotWidth(s, v)), 0.5, {
            exprKey: 'width',
            commit: (v, expr, assign, promos) => {
              if (!(v >= 0.5)) return 'Slot width must be at least 0.5 mm.';
              const next = applyPanelExprMeta(slotWidth(s, v), 'width', expr, assign, promos);
              onShape(next);
              return null;
            },
          })}</>;
      })()}
      {s?.kind === 'polygon' && !ell && (() => {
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
            <div className="pts pts-4" role="group" aria-label="Outline points" style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr) minmax(112px, 1.1fr)' }}>
              <span /><span>X</span><span>Y</span><span>Edge</span>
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
                          if (raw === '') { lock(s, b ? 'radii' : 'lengths', i, null); return; }
                          const nVal = Number(raw);
                          if (Number.isFinite(nVal) && nVal > 0) lock(s, b ? 'radii' : 'lengths', i, nVal);
                        }}
                        onBlur={() => {
                          if (edgeDraft?.owner === s && edgeDraft.index === i) {
                            const empty = edgeDraft.text.trim() === '';
                            setEdgeDraft(null);
                            if (empty && s.closed) lock(s, b ? 'radii' : 'lengths', i, null);
                          }
                        }}
                        onChange={e => {
                          const text = e.target.value;
                          setEdgeDraft({ owner: s, index: i, text });
                          if (text === '') return;
                          const v = Number(text); if (!Number.isFinite(v) || v <= 0) return;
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
                  <div className="card-title mt-2.5">TANGENCY</div>
                  <div className="tangents" role="group" aria-label="Tangent joints">
                    {s.points.map((_, j) => canBeTangent(s.points as P2[], s.bulges, j) && (
                      <button key={j} type="button" className={'chip' + (s.tangents?.includes(j) ? ' on' : '')} aria-pressed={!!s.tangents?.includes(j)}
                        aria-label={`Tangent at point ${j + 1}`} onClick={() => toggleTangent(s, j)}>T · {j + 1}</button>))}
                  </div>
                </>
              )}
              {pairs.length > 0 && (
                <>
                  <div className="card-title mt-2.5">ARC PAIRS</div>
                  <div className="arc-pairs" role="group" aria-label="Arc pairs">
                    {pairs.map(pair => {
                      const on = (key: 'equalRadii' | 'concentric') => !!s[key]?.some(p => samePair(p, pair));
                      const name = `arcs ${pair[0] + 1} and ${pair[1] + 1}`;
                      return <div className="arc-pair" key={pair.join('_')}><span>Arc {pair[0] + 1} · Arc {pair[1] + 1}</span>
                        <button type="button" className={'chip' + (on('equalRadii') ? ' on' : '')} aria-pressed={on('equalRadii')} aria-label={`Equal radius for ${name}`}
                          title="Same radius" onClick={() => togglePair(s, 'equalRadii', pair)}>= R</button>
                        <button type="button" className={'chip' + (on('concentric') ? ' on' : '')} aria-pressed={on('concentric')} aria-label={`Concentric ${name}`}
                          title="Same centre" onClick={() => togglePair(s, 'concentric', pair)}>◎</button></div>;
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
                <span className="font-mono text-[10px] opacity-75">X · Y · Edge</span>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1.5">
              {pointsOpen && renderPointsBody()}
            </CollapsibleContent>
          </Collapsible>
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
      {s?.kind === 'polygon' && !s.closed && !openLineEditable && s.points.some((_, i) => i < s.points.length - 1 && !(s.bulges?.[i] ?? 0)) && (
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
      {constraints.length > 0 && <>
        <div className="card-title mt-2.5">{t('sketch.constraints.title')} · {constraints.length}</div>
        {constraints.map((c, i) => {
          const key = SKETCH_CONSTRAINT_LABEL_KEYS[c.label];
          return <div className="kv" key={i}>{key ? t(key) : c.label}<b>{c.detail}</b></div>;
        })}
      </>}
      {textTools && (sketch.tool === 'text' || s?.kind === 'text') && (
        <SketchTextSection
          sketch={sketch}
          doc={constraintDocument}
          anchorHint={textTools.anchorHint}
          hasText={s?.kind === 'text' || (sketch.done ?? []).some(item => item.kind === 'text')}
          onShape={onShape}
          onAddAnother={textTools.onAddAnother}
          onExplodeText={textTools.onExplodeText}
        />
      )}
      {onBand && (sketch.tool === 'band' || sketch.band) && <BandSection sketch={sketch} {...onBand} />}
    </aside>
  );
});


const EMPTY_INFERRED: readonly { label: string; detail: string }[] = [];
const RECTANGLE_INFERRED: readonly { label: string; detail: string }[] = [
  { label: 'Horizontal', detail: '2 edges' },
  { label: 'Vertical', detail: '2 edges' },
  { label: 'Perpendicular', detail: '4 corners' },
];
const SLOT_INFERRED: readonly { label: string; detail: string }[] = [
  { label: 'Tangent', detail: '4 joints' },
  { label: 'Equal radius', detail: 'both ends' },
];

function inferred(s: SketchShape) {
  if (s.kind === 'bezier' || s.kind === 'text') return EMPTY_INFERRED;
  if (s.kind === 'equation-curve') {
    const domain = s.mode === 'parametric'
      ? `t in [${round(s.tMin ?? 0)}, ${round(s.tMax ?? 0)}] ${s.rangeUnit ?? 'rad'}`
      : `x in [${round(s.xMin ?? 0)}, ${round(s.xMax ?? 0)}] ${s.rangeUnit ?? 'mm'}`;
    return [
      { label: 'Equation', detail: s.mode === 'parametric' ? 'Parametric (x(t), y(t))' : 'Explicit y = f(x)' },
      { label: 'Domain', detail: domain },
      { label: 'Closure', detail: s.close ?? 'none' },
    ];
  }
  if (s.kind === 'rectangle') return RECTANGLE_INFERRED;
  if (s.kind === 'circle') return [{ label: 'Diameter', detail: 'Ø' + round(s.r * 2) }];
  if (s.kind === 'slot') return SLOT_INFERRED;
  const out: { label: string; detail: string }[] = [];
  const straightEdges = s.points.map((_, i) => !(s.bulges?.[i] ?? 0));
  if (s.closed) out.push({ label: 'Anchor', detail: 'point 1' });
  const n = s.points.length, { h, v } = inferredHV(s.points as P2[], s.bulges);
  for (const i of h) if ((s.closed || i < n - 1) && straightEdges[i]) out.push({ label: 'Horizontal', detail: `edge ${i + 1}` });
  for (const i of v) if ((s.closed || i < n - 1) && straightEdges[i]) out.push({ label: 'Vertical', detail: `edge ${i + 1}` });
  for (const [i, l] of Object.entries(s.lengths ?? {})) out.push({ label: 'Length', detail: `edge ${Number(i) + 1} = ${round(l)}` });
  for (const [i, r] of Object.entries(s.radii ?? {})) out.push({ label: 'Radius', detail: `arc ${Number(i) + 1} = R${round(r)}` });
  for (const j of s.tangents ?? []) out.push({ label: 'Tangent', detail: `point ${j + 1}` });
  for (const [a, b] of s.equalRadii ?? []) out.push({ label: 'Equal radius', detail: `arc ${a + 1} = arc ${b + 1}` });
  for (const [a, b] of s.concentric ?? []) out.push({ label: 'Concentric', detail: `arc ${a + 1} · arc ${b + 1}` });
  s.bulges?.forEach((b, i) => { if (b) out.push({ label: 'Arc', detail: `edge ${i + 1} ${b > 0 ? 'ccw' : 'cw'}` }); });
  return out;
}

/** Moving a point drags the neighbours of its horizontal/vertical edges so they stay aligned. */
function movePoint(points: [number, number][], i: number, k: number, v: number, closed: boolean) {
  const n = points.length; const next = points.map(p => [...p] as [number, number]); const old = points[i][k];
  next[i][k] = v;
  for (const j of [i - 1, i + 1]) {
    if (!closed && (j < 0 || j >= n)) continue;
    const jj = (j + n) % n; const other = 1 - k;
    // Edge i–jj is aligned along `other` axis when they share coordinate k.
    if (points[jj][k] === old && points[jj][other] !== points[i][other]) next[jj][k] = v;
  }
  return next;
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** A new definition for the spline outline: refused with its reason (the shape stays), else the regenerated outline. */
function applySpline(s: Polygon, def: SplineDef, onShape: (shape: SketchShape | null) => void, onError: (e: string | null) => void) {
  const why = splineEditError(def);
  onError(why);
  if (!why) onShape(respline(s, def));
}
/** A number box that keeps its own draft and applies it on Enter or blur (a refused value returns to the current one). */
function DraftInput({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder?: string; onCommit(text: string): void }) {
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  const shown = draft && draft.base === value ? draft.text : value;
  const commit = () => { if (draft && draft.base === value && draft.text !== value) onCommit(draft.text); setDraft(null); };
  return <Input type="number" step="any" aria-label={label} placeholder={placeholder} value={shown} onChange={e => setDraft({ base: value, text: e.target.value })}
    onBlur={commit} onKeyDown={e => {
      // Enter applies the value instead of finishing the sketch (as the edge length fields do).
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit(); }
    }} />;
}

type EquationCurveShape = Extract<SketchShape, { kind: 'equation-curve' }>;
type EquationPreset = { id: string; label: string; shape: Omit<EquationCurveShape, 'kind'> };

const EQUATION_PRESETS: readonly EquationPreset[] = [
  {
    id: 'cam',
    label: 'Harmonic cam',
    shape: {
      mode: 'parametric',
      xExpr: '20 * cos(t) + 4 * cos(3 * t)',
      yExpr: '20 * sin(t) + 4 * sin(3 * t)',
      tMin: 0,
      tMax: 6.283185307,
      rangeUnit: 'rad',
      samples: 64,
      close: 'none',
    },
  },
  {
    id: 'sine',
    label: 'Sine plate',
    shape: {
      mode: 'explicit',
      yExpr: '10 * sin(x / 10) + 16',
      xMin: 0,
      xMax: 62.83185307,
      rangeUnit: 'mm',
      samples: 64,
      close: 'x-axis',
    },
  },
  {
    id: 'foil',
    label: 'Teardrop foil',
    shape: {
      mode: 'parametric',
      xExpr: '28 * (1 - cos(t))',
      yExpr: '14 * sin(t) * (0.75 + 0.25 * cos(t))',
      tMin: 0,
      tMax: 6.283185307,
      rangeUnit: 'rad',
      samples: 64,
      close: 'none',
    },
  },
  {
    id: 'cosh',
    label: 'Hyperbolic arch',
    shape: {
      mode: 'explicit',
      yExpr: '22 - 4 * cosh(x / 18)',
      xMin: -25,
      xMax: 25,
      rangeUnit: 'mm',
      samples: 48,
      close: 'x-axis',
    },
  },
];

/** Parametric (x(t), y(t)) / explicit (y = f(x)) Equation Curve editor (#1325). */
function EquationCurveSection({
  s,
  parameters,
  onShape,
  onError,
}: {
  s: EquationCurveShape | null;
  parameters: Readonly<Record<string, number>>;
  onShape(shape: SketchShape | null): void;
  onError(e: string | null): void;
}) {
  const initial = s ?? ({ kind: 'equation-curve', ...EQUATION_PRESETS[0].shape } as EquationCurveShape);
  const [mode, setMode] = useState<'parametric' | 'explicit'>(initial.mode);
  const [xExpr, setXExpr] = useState(initial.xExpr ?? '20 * cos(t)');
  const [yExpr, setYExpr] = useState(initial.yExpr);
  const [minText, setMinText] = useState(String(initial.mode === 'parametric' ? (initial.tMin ?? 0) : (initial.xMin ?? 0)));
  const [maxText, setMaxText] = useState(String(initial.mode === 'parametric' ? (initial.tMax ?? 6.283185307) : (initial.xMax ?? 60)));
  const [rangeUnit, setRangeUnit] = useState<NonNullable<EquationCurveShape['rangeUnit']>>(
    initial.rangeUnit ?? (initial.mode === 'parametric' ? 'rad' : 'mm'),
  );
  const [close, setClose] = useState<NonNullable<EquationCurveShape['close']>>(initial.close ?? 'none');
  const [samplesText, setSamplesText] = useState(String(initial.samples ?? 64));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!s) return;
    setMode(s.mode);
    if (s.mode === 'parametric' && s.xExpr !== undefined) setXExpr(s.xExpr);
    setYExpr(s.yExpr);
    setMinText(String(s.mode === 'parametric' ? (s.tMin ?? 0) : (s.xMin ?? 0)));
    setMaxText(String(s.mode === 'parametric' ? (s.tMax ?? 6.283185307) : (s.xMax ?? 60)));
    setRangeUnit(s.rangeUnit ?? (s.mode === 'parametric' ? 'rad' : 'mm'));
    setClose(s.close ?? 'none');
    setSamplesText(String(s.samples ?? 64));
    setLocalError(null);
  }, [s]);

  useEffect(() => () => onError(null), [onError]);

  const applyCandidate = (override?: Partial<{
    mode: 'parametric' | 'explicit';
    xExpr: string;
    yExpr: string;
    minText: string;
    maxText: string;
    rangeUnit: NonNullable<EquationCurveShape['rangeUnit']>;
    close: NonNullable<EquationCurveShape['close']>;
    samplesText: string;
  }>) => {
    const nextMode = override?.mode ?? mode;
    const nextX = override?.xExpr ?? xExpr;
    const nextY = override?.yExpr ?? yExpr;
    const nextMinText = override?.minText ?? minText;
    const nextMaxText = override?.maxText ?? maxText;
    const nextUnit = override?.rangeUnit ?? rangeUnit;
    const nextClose = override?.close ?? close;
    const nextSamplesText = override?.samplesText ?? samplesText;

    const minEval = evaluateNumericExpressionDetailed(nextMinText, parameters);
    if (!minEval.ok) {
      const msg = `${nextMode === 'parametric' ? 't min' : 'x min'}: ${minEval.error}`;
      setLocalError(msg);
      onError(msg);
      return;
    }
    const maxEval = evaluateNumericExpressionDetailed(nextMaxText, parameters);
    if (!maxEval.ok) {
      const msg = `${nextMode === 'parametric' ? 't max' : 'x max'}: ${maxEval.error}`;
      setLocalError(msg);
      onError(msg);
      return;
    }
    const parsedSamples = nextSamplesText.trim() === '' ? undefined : Number(nextSamplesText);
    if (parsedSamples !== undefined && (!Number.isInteger(parsedSamples) || parsedSamples < 8 || parsedSamples > 512)) {
      const msg = 'Samples must be an integer between 8 and 512.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    const candidate: EquationCurveShape = nextMode === 'parametric'
      ? {
          kind: 'equation-curve',
          mode: 'parametric',
          xExpr: nextX,
          yExpr: nextY,
          tMin: minEval.value,
          tMax: maxEval.value,
          rangeUnit: nextUnit,
          ...(parsedSamples !== undefined ? { samples: parsedSamples } : {}),
          close: nextClose,
        }
      : {
          kind: 'equation-curve',
          mode: 'explicit',
          yExpr: nextY,
          xMin: minEval.value,
          xMax: maxEval.value,
          rangeUnit: (nextUnit === 'deg' || nextUnit === 'rad' ? 'mm' : nextUnit),
          ...(parsedSamples !== undefined ? { samples: parsedSamples } : {}),
          close: nextClose,
        };

    if (!wellFormedEquationCurve(candidate)) {
      const msg = 'Enter finite domain bounds and non-empty formulas.';
      setLocalError(msg);
      onError(msg);
      return;
    }
    const ev = evaluateEquationCurveShape(candidate, parameters);
    if (!ev.ok) {
      setLocalError(ev.error);
      onError(ev.error);
      return;
    }
    setLocalError(null);
    onError(null);
    onShape(candidate);
  };

  const applyPreset = (preset: EquationPreset) => {
    const p = preset.shape;
    setMode(p.mode);
    if (p.xExpr !== undefined) setXExpr(p.xExpr);
    setYExpr(p.yExpr);
    setMinText(String(p.mode === 'parametric' ? (p.tMin ?? 0) : (p.xMin ?? 0)));
    setMaxText(String(p.mode === 'parametric' ? (p.tMax ?? 6.283185307) : (p.xMax ?? 60)));
    const nextUnit = p.rangeUnit ?? (p.mode === 'parametric' ? 'rad' : 'mm');
    setRangeUnit(nextUnit);
    const nextClose = p.close ?? 'none';
    setClose(nextClose);
    const nextSamples = String(p.samples ?? 64);
    setSamplesText(nextSamples);
    applyCandidate({
      mode: p.mode,
      xExpr: p.xExpr,
      yExpr: p.yExpr,
      minText: String(p.mode === 'parametric' ? (p.tMin ?? 0) : (p.xMin ?? 0)),
      maxText: String(p.mode === 'parametric' ? (p.tMax ?? 6.283185307) : (p.xMax ?? 60)),
      rangeUnit: nextUnit,
      close: nextClose,
      samplesText: nextSamples,
    });
  };

  const onEnterApply = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      applyCandidate();
    }
  };

  const t = useStudioT();
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>
      {t('sketch.equation.title')} <InfoTip title={t('sketch.equation.infoTitle')} desc={t('sketch.equation.infoDesc')} auditId="sketch-equation-help" />
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label="Equation curve mode" style={{ marginBottom: 6 }}>
      <button type="button" className={'chip' + (mode === 'parametric' ? ' on' : '')} aria-pressed={mode === 'parametric'}
        onClick={() => {
          const nextUnit = rangeUnit === 'mm' || rangeUnit === 'cm' || rangeUnit === 'm' || rangeUnit === 'in' || rangeUnit === 'ft' ? rangeUnit : 'rad';
          setMode('parametric');
          setRangeUnit(nextUnit);
          if (s) applyCandidate({ mode: 'parametric', rangeUnit: nextUnit });
        }}>{t('sketch.equation.parametric')}</button>
      <button type="button" className={'chip' + (mode === 'explicit' ? ' on' : '')} aria-pressed={mode === 'explicit'}
        onClick={() => {
          const nextUnit = rangeUnit === 'deg' || rangeUnit === 'rad' ? 'mm' : rangeUnit;
          const nextY = yExpr === EQUATION_PRESETS[0].shape.yExpr ? EQUATION_PRESETS[1].shape.yExpr : yExpr;
          const nextMax = mode === 'parametric' && maxText === String(EQUATION_PRESETS[0].shape.tMax) ? '60' : maxText;
          const nextClose = close === 'none' ? 'x-axis' : close;
          setMode('explicit');
          setRangeUnit(nextUnit);
          setYExpr(nextY);
          setMaxText(nextMax);
          setClose(nextClose);
          if (s) applyCandidate({ mode: 'explicit', yExpr: nextY, maxText: nextMax, rangeUnit: nextUnit, close: nextClose });
        }}>{t('sketch.equation.explicit')}</button>
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label="Equation curve presets" style={{ marginBottom: 6 }}>
      {EQUATION_PRESETS.map(p => (
        <button key={p.id} type="button" className="chip" onClick={() => applyPreset(p)}>{p.label}</button>
      ))}
    </div>
    {mode === 'parametric' ? <>
      <label className={FIELD}><span>x(t)</span>
        <Input aria-label="x(t) formula" value={xExpr} onChange={e => setXExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
      <label className={FIELD}><span>y(t)</span>
        <Input aria-label="y(t) formula" value={yExpr} onChange={e => setYExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    </> : (
      <label className={FIELD}><span>f(x)</span>
        <Input aria-label="f(x) formula" value={yExpr} onChange={e => setYExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    )}
    <div className="pts" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 4 }}>
      <label className={FIELD}><span>{mode === 'parametric' ? 't min' : 'x min'}</span>
        <Input aria-label={mode === 'parametric' ? 't min' : 'x min'} value={minText} onChange={e => setMinText(e.target.value)} onKeyDown={onEnterApply} />
      </label>
      <label className={FIELD}><span>{mode === 'parametric' ? 't max' : 'x max'}</span>
        <Input aria-label={mode === 'parametric' ? 't max' : 'x max'} value={maxText} onChange={e => setMaxText(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    </div>
    <label className={FIELD}><span>{t('sketch.equation.unit')}</span>
      <NativeSelect className={CONTROL} aria-label="Domain unit" value={rangeUnit}
        onChange={e => {
          const u = e.target.value as NonNullable<EquationCurveShape['rangeUnit']>;
          setRangeUnit(u);
          if (s) applyCandidate({ rangeUnit: u });
        }}>
        {mode === 'parametric' && <><option value="rad">rad</option><option value="deg">deg</option></>}
        <option value="mm">mm</option><option value="cm">cm</option><option value="m">m</option><option value="in">in</option><option value="ft">ft</option>
      </NativeSelect>
    </label>
    <label className={FIELD}><span>{t('sketch.equation.close')}</span>
      <NativeSelect className={CONTROL} aria-label="Closure mode" value={close}
        onChange={e => {
          const c = e.target.value as NonNullable<EquationCurveShape['close']>;
          setClose(c);
          if (s) applyCandidate({ close: c });
        }}>
        <option value="none">{t('sketch.equation.closeNone')}</option>
        <option value="chord">{t('sketch.equation.closeChord')}</option>
        <option value="x-axis">{t('sketch.equation.closeX')}</option>
        <option value="y-axis">{t('sketch.equation.closeY')}</option>
      </NativeSelect>
    </label>
    <label className={FIELD}><span>{t('sketch.equation.samples')}</span>
      <Input aria-label="Curve samples" type="number" min={8} max={512} step={1} value={samplesText}
        onChange={e => setSamplesText(e.target.value)} onKeyDown={onEnterApply} />
    </label>
    <Button type="button" variant="ghost" aria-label="Apply equation curve" onClick={() => applyCandidate()}>
      {s ? t('sketch.equation.update') : t('sketch.equation.apply')}
    </Button>
    {localError && <p className="sk-band-err" role="alert">{localError}</p>}
  </>;
}
/** A Bézier curve's control points (X, Y), applied on Enter or blur (D354). */
function BezierSection({ s, onShape, onError }: { s: Extract<SketchShape, { kind: 'bezier' }>; onShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const set = (i: number, k: number, text: string) => {
    const v = Number(text); if (text === '' || !Number.isFinite(v)) return;
    const poles = s.poles.map((p, j) => j === i ? (k === 0 ? [v, p[1]] : [p[0], v]) as [number, number] : p);
    // (An edit that leaves no curve is refused with the reason and the shape stays.)
    const why = bezierError(poles); onError(why); if (!why) onShape({ ...s, poles });
  };
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>BÉZIER <InfoTip title="Bézier curve" desc="Not part of profile; use Make curves for lofts/sweeps." auditId="sketch-bezier-help" /></div>
    <div className="pts" role="group" aria-label="Bézier control points" style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr)' }}>
      <span /><span>X</span><span>Y</span>
      {s.poles.map((p, i) => [
        <span key={'n' + i}>{i + 1}</span>,
        ...[0, 1].map(k => <DraftInput key={i + '_' + k} label={`Control point ${i + 1} ${'XY'[k]}`} value={String(round(p[k]))} onCommit={t => set(i, k, t)} />),
      ])}
    </div>
  </>;
}
/** A spline outline's fit points (X, Y) and handle directions (degrees; empty is automatic), applied on Enter or blur. */
function SplineSection({ s, def, onShape, onFitShape, onError }: { s: Polygon; def: SplineDef; onShape(shape: SketchShape | null): void; onFitShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const auto = splineAutoHandles(def.fit, def.closed);
  useEffect(() => () => onError(null), [onError]);
  const setFit = (i: number, k: number, text: string) => { const v = Number(text); if (text === '' || !Number.isFinite(v)) return; applySpline(s, { ...def, fit: def.fit.map((p, j) => j === i ? (k === 0 ? [v, p[1]] : [p[0], v]) as [number, number] : p) }, onFitShape, onError); };
  const setHandle = (i: number, text: string) => {
    const v = text === '' ? null : Number(text); if (v !== null && !Number.isFinite(v)) return;
    const handles = def.fit.map((_, j) => j === i ? v : def.handles?.[j] ?? null);
    applySpline(s, { ...def, handles: handles.some(h => h !== null) ? handles : undefined }, onShape, onError);
  };
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>SPLINE <InfoTip title="Spline editing" desc="Enter applies; empty handle uses automatic tangent." auditId="sketch-spline-help" /></div>
    <div className="pts pts-4" role="group" aria-label="Spline fit points" style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)' }}>
      <span /><span>X</span><span>Y</span><span>Handle °</span>
      {def.fit.map((p, i) => [
        <span key={'n' + i}>{i + 1}</span>,
        ...[0, 1].map(k => <DraftInput key={i + '_' + k} label={`Fit point ${i + 1} ${'XY'[k]}`} value={String(round(p[k]))} onCommit={t => setFit(i, k, t)} />),
        <DraftInput key={'h' + i} label={`Fit point ${i + 1} handle`} placeholder={String(Math.round(auto[i] * 10) / 10)} value={def.handles?.[i] == null ? '' : String(def.handles[i])} onCommit={t => setHandle(i, t)} />,
      ])}
    </div>
  </>;
}
/** An ellipse outline's centre, semi-axes (mm) and the first axis's angle (degrees), applied on Enter or blur. */
function EllipseSection({ s, def, onShape, onError }: { s: Polygon; def: EllipseDef; onShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const t = useStudioT();
  useEffect(() => () => onError(null), [onError]);
  const set = (key: 'cx' | 'cy' | 'rx' | 'ry' | 'angle', text: string) => {
    const v = Number(text); if (text === '' || !Number.isFinite(v)) return;
    applyEllipse(s, { center: [key === 'cx' ? v : def.center[0], key === 'cy' ? v : def.center[1]], rx: key === 'rx' ? v : def.rx, ry: key === 'ry' ? v : def.ry, angle: key === 'angle' ? v : def.angle }, onShape, onError);
  };
  const fields: [Parameters<typeof set>[0], string, string, number][] = [
    ['cx', 'Centre X', t('sketch.field.centreX'), def.center[0]],
    ['cy', 'Centre Y', t('sketch.field.centreY'), def.center[1]],
    ['rx', 'Rx', t('sketch.ellipse.rx'), def.rx],
    ['ry', 'Ry', t('sketch.ellipse.ry'), def.ry],
    ['angle', 'Angle', t('hud.field.angle'), def.angle],
  ];
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.ellipse.title')} <InfoTip title={t('sketch.shape.ellipse')} desc={t('sketch.ellipse.infoDesc')} auditId="sketch-ellipse-help" /></div>
    <div className="pts" role="group" aria-label="Ellipse" style={{ gridTemplateColumns: '64px minmax(0, 1fr)' }}>
      {fields.map(([key, ariaLabel, displayLabel, value]) => [
        <span key={'l' + key}>{displayLabel}{key === 'angle' ? ' °' : ''}</span>,
        <DraftInput key={key} label={ariaLabel} value={String(round(value))} onCommit={val => set(key, val)} />,
      ])}
    </div>
  </>;
}
/** B1: the Band tool's picks and Make band (offset and width as typed), or the made band's Offset / Width (Enter or blur) with Remove band; a refusal in red. */
function BandSection({ sketch, make, edit, remove }: { sketch: SketchState } & NonNullable<Parameters<typeof SketchPanel>[0]['onBand']>) {
  const t = useStudioT();
  const [offset, setOffset] = useState('0'), [width, setWidth] = useState('');
  const band = sketch.band, picks = sketch.bandPicks?.length ?? 0;
  const live = useMemo(() => band ? liveBand(sketch) : null, [sketch.done, sketch.shape, band]);
  const why = live && 'error' in live ? live.error : null;
  const num = (text: string) => { const v = Number(text); return Number.isFinite(v) ? v : null; };
  if (!band) return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>BAND <InfoTip title="Band" desc="Pick 2+ separate convex closed shapes; empty width fills." auditId="sketch-band-help" /></div>
    <div className="kv">{picks} shape{picks === 1 ? '' : 's'} picked<b>{picks < 2 ? 'pick at least 2' : 'ready'}</b></div>
    <label className={FIELD}><span>Offset</span><span className={NUM}><Input aria-label="Band offset" type="number" step="any" min={0} value={offset}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } }} onChange={e => setOffset(e.target.value)} /><em>mm</em></span></label>
    <label className={FIELD}><span>Width</span><span className={NUM}><Input aria-label="Band width" type="number" step="any" min={0} placeholder="filled" value={width}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } }} onChange={e => setWidth(e.target.value)} /><em>mm</em></span></label>
    <Button type="button" variant="ghost" aria-label="Make band" disabled={picks < 2} data-tip={t('sketch.band.makeTip')} data-tip-desc={t('sketch.band.makeDesc')} onClick={() => make(num(offset) ?? 0, width.trim() === '' ? undefined : num(width) ?? undefined)}>{t('sketch.band.makeTip')}</Button>
  </>;
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>BAND · {band.sources.length} sources <InfoTip title="Band" desc="Enter applies; empty width fills; bound values edit in History." auditId="sketch-band-edit-help" /></div>
    <div className="pts" role="group" aria-label="Band" style={{ gridTemplateColumns: '64px minmax(0, 1fr)' }}>
      <span>Offset mm</span><DraftInput label="Band offset" value={String(typeof band.offset === 'number' ? round(band.offset) : band.offset === undefined ? 0 : '')} onCommit={t => { const v = num(t); if (v !== null && t.trim() !== '') edit({ offset: v }); }} />
      <span>Width mm</span><DraftInput label="Band width" placeholder="filled" value={typeof band.width === 'number' ? String(round(band.width)) : ''} onCommit={t => edit({ width: t.trim() === '' ? null : num(t) })} />
    </div>
    {why && <p className="sk-band-err" role="alert">{why}</p>}
    <Button type="button" variant="ghost" aria-label="Remove band" data-tip={t('sketch.band.removeTip')} data-tip-desc={t('sketch.band.removeDesc')} onClick={remove}>{t('sketch.band.removeTip')}</Button>
  </>;
}
