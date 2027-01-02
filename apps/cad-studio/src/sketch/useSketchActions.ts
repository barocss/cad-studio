import { clearProfileIdentity, prepareClearedProfile } from './clearedProfileIdentity';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { hasAutoExtrudableRegion, reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from './sketchUxV2';
import { getSketchShapes } from './sketch2dTransform';
import {
  isOpenPathSketchNode,
  isSweepPathSketch,
  preserveOpenPathSweepMade,
  syncDependentOpenPathSweeps,
} from './openPathSweepBridge';
import {
  extractSelectedSketchEdges,
  type SketchEdgeExtrudeKind,
} from './sketchEdgeExtrude';
import { deleteSketchSelection as applyDeleteSketchSelection } from './deleteSketchSelection';
import { manualSketchRegion } from './manualSketchRegion';
import { resolveReopenedFaceOutline } from './sketchLaunch';
import { readOwnedNativeEdges, ownsNativeEdgeCopy } from '../app/ownedNativeEdgeCopy';
import { nativeEdgeCurveSource } from '../app/nativeEdgeCurveSource';
import { directTrimRestriction } from './directTrimReadiness';
import { preserveConstraintsAfterTrim, remapGeometricConstraintsAfterTrim, trimClickFallback, weldAndJoinTrimmedShapes } from './sketchTrimFallback';
import { openChainFinishGuidance, unfinishedMaterialChains } from '../app/sketchOpenGuidance';
import {
  localizeSketchOffsetError,
  offsetRecoveryMessage,
  parseOffsetInstancesOrExpr,
  parseOffsetMagnitudeOrExpr,
} from '../app/sketchOffsetDistance';
import { sketchOffsetTarget, sketchOpenChainOffsetTarget } from '../app/sketchOffsetTarget';
import type { Dim, SketchOffsetCornerStyle, SketchOffsetSide } from '@barocss/cad-model/doc';
import { emptyDirect } from '../app/directGeometry';
import { draftShapeOrder, sketchRegion, detachSketchLink, sketchCutInputs, sketchFinishInputs, switchToPickingTool } from '../app/sketchControls';
import { restoreNativeSlotShape, restoreNativeSlotsOnReopen } from './restoreNativeSlots';
import { captureAuthoredSketchSource, restoreAuthoredSketchSource } from './authoredSketchSource';
import { emptySel } from '../app/studioConstants';
import { useCallback, useRef, useState } from 'react';
import { currentPocketSketch, resolveAssociativeSketch } from '@barocss/cad-model/engine';
import { applyInlineParameterBatch, evaluateConstructionPlaneNode } from '@barocss/cad-model/engine';
import { partBreps } from '@barocss/cad-model/engine';
import { dropStaleMade, parentsOf, prefixDoc, withNode, NODE_EXTRA_FIELDS, type ModelNode, type SketchNode } from '@barocss/cad-model/doc';
import { bodyNodeOf, featureId } from '@barocss/cad-model/doc';
import { isRefusal } from '@barocss/cad-model/engine';
import { type SketchAnchor } from '../viewport/Viewport';
import { planeOf } from '@barocss/cad-model/app/profiles';
import { extendAt, splitAt, trimAt } from '@barocss/cad-model/sketch';
import { rebindDims, sketchShapes } from '@barocss/cad-model/sketch';
import { bandEdit, bandMake, bandRemove } from '../app/bandControls';
import { preserveBoxMade } from '../state/historyFeatureApply';
import { bandSketchNode } from '@barocss/cad-model/sketch/band';
import { renameToTagged } from '@barocss/cad-model/sketch/entityIds';
import { withIds } from '@barocss/cad-model/sketch';
import { loadDirect } from '@barocss/cad-model/engine/directModule';
import { canonical } from '@barocss/cad-model/doc';
import type { SketchShape } from '@barocss/cad-model/sketch';
import type { Polygon } from '@barocss/cad-model/sketch';
import { bezierCurve, bezierError, wellFormedBezier } from '@barocss/cad-model/sketch';
import {
  addSketchOffset,
  equationCurveError,
  equationCurveTo3D,
  evaluateEquationCurveShape,
  explodeSketchDraftText,
  explodeSketchTextShape,
  hasMultiInstanceOffset,
  removeSketchOffset,
  sketchShapesToTexts,
  sketchTextShapeError,
  syncSketchOffsets,
  updateSketchOffset,
  wellFormedEquationCurve,
} from '@barocss/cad-model/sketch';
import { circleCurve, curvesSource, edgeCurve, ellipseCurve, outlineCurve, type NurbsCurve } from '@barocss/cad-model/engine/curveSource';
import { ellipseMatches } from '@barocss/cad-model/sketch/ellipse';
import { isDefaultPlane, offsetPlane, standardPlane, tiltPlane, xyPlane, type SketchPlane } from '@barocss/cad-model/sketch';
import { openProfileOf, profileOf, shapeNode } from '@barocss/cad-model/sketch';
import { startPicking } from '@barocss/cad-model/sketch';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { StudioNotice } from '../app/studioNotice';
import type { Selection } from '@barocss/cad-model/app';
import type { DirectGeometry } from '@barocss/cad-model/engine';
import type { ViewportHandle, SketchState } from '../viewport/Viewport';
import type { EngineClient } from '../engine/client';
import type { DragTrimOwner, DragTrimPlan } from '../viewport/dragTrimStroke';
import {
  getSketchProjectedRefs,
  pruneProjectedRefsForShapes,
  reconcileProjectedRefsForSketchNode,
  resolveSketchNodeWithProjectedRefs,
  withSketchProjectedRefs,
} from './associativeProjection';
import { preserveConstruction } from './preserveConstruction';
import { guardSketchOffsetCommit } from './sketchOffsetSafetyGuard';
import { normalizeArcsForPersistence, type PersistedArcPrimitive } from './arcPersistenceSanitizer';

function unfinishedChain(shapes: readonly SketchShape[], parameters: Readonly<Record<string, number>> = {}): Polygon | undefined {
  if (shapes.some(s => s.kind === 'equation-curve' && !s.construction) && !('error' in profileOf([...shapes], parameters, { allowNested: true }))) {
    return undefined;
  }
  return unfinishedMaterialChains(shapes)[0];
}

/**
 * Determines whether finishing/extruding a sketch should be blocked for an open chain (`Open A / Open B`).
 * Skips the open-chain refusal whenever explicit Paint Bucket `selectedRegionIds` exist OR
 * `detectSketchRegions` finds at least one valid enclosed region (e.g., closed pill crossed by an open cutting arc
 * with dangling spurs — #142, #392).
 */
export function shouldRefuseOpenChainOnFinish(
  joined: readonly SketchShape[],
  parameters: Readonly<Record<string, number>> = {},
  opts?: {
    readonly isBand?: boolean;
    readonly allowOpen?: boolean;
    readonly selectedRegionIds?: readonly string[];
  },
): Polygon | undefined {
  if (opts?.isBand || opts?.allowOpen !== false) return undefined;
  if (hasAutoExtrudableRegion(joined, opts?.selectedRegionIds)) return undefined;
  return unfinishedChain(joined, parameters);
}
import { computeFinishedSketchFitBox, shouldAutoAlignSketchPlane, shouldFitFinishedSketchOnExit } from './sketchCameraLifecycle';

interface SketchActionOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; fresh: boolean; busy: boolean; bodies: BodyResult[]; selection: Selection; marker: number | null };
  editor: { sketch: SketchState | null; setSketch: Dispatch<SetStateAction<SketchState | null>>; sketchGeneration: RefObject<number>;
    recordDraft?(before: SketchState, after: SketchState): void;
    onAutoEnterPathEdit?(shapeIndex: number): void;
    onFinishEmbeddedSweep?(sketch: SketchState): boolean };
  owner: { docNow: RefObject<StudioDoc>; acceptanceScope: object };
  worker: { engine: EngineClient; nextRevision(): number };
  viewport: RefObject<ViewportHandle | null>;
  autoLookAtSketch?: boolean;
  autoFrameReopened?: boolean;
  changes: { canChangeDocument(): boolean; commit(next: StudioDoc): boolean; commitDirect(next: DirectGeometry, select?: string[]): boolean; setSelection: Dispatch<SetStateAction<Selection>>; setEditNode(value: null): void; setActive(value: null): void; setPreviewBodies(value: null): void };
  onNotice(notice: StudioNotice | null): void;
}
/** Said after Finish when parameters' bindings did not survive: those values are plain numbers now. */
const droppedBindingsToast = (names: string[]) => ({ title: 'Bindings became numbers', hint: `${names.join(', ')}: ${names.length > 1 ? 'these values changed or their shape changed form, so they are now plain numbers' : 'this value changed or its shape changed form, so it is now a plain number'}. Bind them again in the feature editor.`, detail: '' });
/** What an in-place sketch edit keeps from the stored node: its node extras, and its body (`on`) unless the placed node names one. */
function keptFields(stored: ModelNode, placed: ModelNode): Partial<ModelNode> {
  const kept: Record<string, unknown> = {}, from = stored as unknown as Record<string, unknown>;
  for (const key of NODE_EXTRA_FIELDS) if (from[key] !== undefined) kept[key] = from[key];
  if (!('on' in placed) && from.on !== undefined) kept.on = from.on;
  return kept as Partial<ModelNode>;
}
/** Sketch placement, editing and Finish retain App's dispatch and sketch generation owner. */
export function useSketchActions({ model, editor, owner, worker, viewport, changes, onNotice: setToast, autoLookAtSketch = false, autoFrameReopened = true }: SketchActionOptions) {
  const { doc, evaluated, fresh, busy, bodies, selection, marker } = model;
  const { sketch, setSketch, sketchGeneration, recordDraft, onAutoEnterPathEdit, onFinishEmbeddedSweep } = editor;
  const sketchRenderGeneration = sketchGeneration.current;
  const [finishRefusal, setFinishRefusal] = useState<{ generation: number; message: string; openChainToken?: number } | null>(null);
  const openChainTokenRef = useRef(0);
  const reopenedDraft = useRef<{ doc: StudioDoc; source: SketchNode; draft: SketchState; recoveredLengths: WeakSet<Polygon> } | null>(null);
  const pendingFinish = useRef<{ doc: StudioDoc; generation: number } | null>(null);
  const { docNow, acceptanceScope } = owner;
  const { engine, nextRevision } = worker;
  const { canChangeDocument, commit, commitDirect, setSelection, setEditNode, setActive, setPreviewBodies } = changes;
  const edgeCopyOwner = useRef({ doc, evaluated, fresh, busy, bodies, selection, scope: acceptanceScope });
  edgeCopyOwner.current = { doc, evaluated, fresh, busy, bodies, selection, scope: acceptanceScope };
  const edgeCopyRequest = useRef(0);
  /** The sketch's shapes as curves of the direct geometry (one per shape, through the sketch plane); the sketch is left. */
  const sketchToCurves = async () => {
    if (!sketch) return;
    const shapes = [...(sketch.done ?? []), ...(sketch.shape ? [sketch.shape] : [])], P = sketch.plane;
    // (A Bézier, Equation Curve, or unexploded Text that makes no curve is refused here, not handed on to direct geometry.)
    const refused = shapes.map(s => {
      if (s.kind === 'bezier') return bezierError(s.poles);
      if (s.kind === 'equation-curve') {
        if (!wellFormedEquationCurve(s)) return 'Equation curve has incomplete formulas or bounds.';
        return equationCurveError(s, doc.parameters);
      }
      if (s.kind === 'text') return sketchTextShapeError(s);
      return null;
    }).find(Boolean);
    if (refused) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotMakeCurves'), hint: refused, detail: '' }); return; }
    const curves = shapes.flatMap((s, idx) => s.kind === 'circle' ? [circleCurve(P, s.c, s.r)]
      : s.kind === 'rectangle' ? [outlineCurve(P, [s.a, [s.b[0], s.a[1]], s.b, [s.a[0], s.b[1]]], undefined, true)]
        : s.kind === 'bezier' ? (wellFormedBezier(s) ? [bezierCurve(P, s.poles)] : [])
        : s.kind === 'equation-curve' ? (wellFormedEquationCurve(s) && evaluateEquationCurveShape(s, doc.parameters).ok
          ? (() => {
              const c = equationCurveTo3D(P, s, doc.parameters, `equation_curve_${idx}`);
              const nurbs: NurbsCurve = {
                degree: c.degree,
                knots: [...c.knots],
                points: c.controlPoints.map(p => [p[0], p[1], p[2]]),
                weights: [...c.weights],
              };
              return [nurbs];
            })()
          : [])
        : s.kind === 'text' ? explodeSketchTextShape(s).shapes.map(poly => outlineCurve(P, poly.points, poly.bulges, true))
        : s.kind === 'polygon' && s.ellipse && s.closed && ellipseMatches(s) ? [ellipseCurve(P, s.ellipse)]
        : s.kind === 'slot' ? (() => { const l = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1, n: [number, number] = [-(s.b[1] - s.a[1]) / l * s.r, (s.b[0] - s.a[0]) / l * s.r]; return [outlineCurve(P, [[s.a[0] - n[0], s.a[1] - n[1]], [s.b[0] - n[0], s.b[1] - n[1]], [s.b[0] + n[0], s.b[1] + n[1]], [s.a[0] + n[0], s.a[1] + n[1]]], [0, 1, 0, 1], true)]; })()
          : s.points.length >= 2 ? [outlineCurve(P, s.points, s.bulges, s.closed)] : []);
    if (!curves.length) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.nothingForCurvesTitle'), hint: studioT(locale, 'sketchToast.nothingForCurvesHint'), detail: '' });
      return;
    }
    if (curves.length > 64) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.tooManyShapesTitle'), hint: studioT(locale, 'sketchToast.tooManyShapesHint'), detail: '' });
      return;
    }
    const { importSource } = await loadDirect();
    const made = (doc.direct?.objects ?? []).filter(o => o.name.startsWith('Sketch curve')).length;
    // (The source refuses what it cannot hold, e.g. coordinates beyond 1e6 mm: a message, not an unhandled rejection.)
    let next: DirectGeometry;
    try { next = importSource(doc.direct ?? emptyDirect(), curvesSource('sketch', curves), `Sketch curve ${made + 1}`); }
    catch (error) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotMakeCurves'), hint: error instanceof Error ? error.message : String(error), detail: '' }); return; }
    if (!commitDirect(next, next.objects.slice(doc.direct?.objects.length ?? 0).map(o => o.id))) return;
    setSketch(null);
  };
  /** Convert active or all sketch text entities into ordinary editable closed contours (single draft undo step). */
  const explodeSketchText = (): boolean => {
    if (!sketch || !ownsSketch()) return false;
    const result = explodeSketchDraftText(sketch);
    if ('error' in result) {
      const locale = loadStudioLocale();
      const missingGlyphMatch = /^No glyph for Unicode scalar\s+(U\+[0-9A-Fa-f]+)\.?$/i.exec(result.error.trim());
      const localizedHint = missingGlyphMatch
        ? studioT(locale, 'sketch.text.err.missingGlyph', { scalar: missingGlyphMatch[1]! })
        : result.error;
      setToast({ title: studioT(locale, 'sketchToast.cannotExplodeText'), hint: localizedHint, detail: '' });
      return false;
    }
    commitDraft(sketch, { ...detachSketchLink(result.state), tool: 'select', picked: [], editDim: null });
    return true;
  };
  /** Native coefficients when owned; existing line/circle display fallback is explicitly disclosed. */
  const edgesToCurves = async () => {
    if (!fresh || busy || !canChangeDocument()) return;
    const captured = edgeCopyOwner.current, ticket = ++edgeCopyRequest.current;
    const owns = () => edgeCopyRequest.current === ticket && docNow.current === doc
      && ownsNativeEdgeCopy(captured, edgeCopyOwner.current);
    try {
      let approximate = false;
      const curves = await readOwnedNativeEdges(selection.edges, async pick => {
        const body = bodies[pick.body], edge = body?.mesh.edges[pick.edge], joint = edge?.nativeJoint;
        if (body && joint) return engine.nativeEdgeCurve(evaluated, body.key, joint);
        if (body && edge && (edge.straight || edge.nativeCircle)) {
          const curve = edgeCurve(body.mesh, pick.edge);
          if (curve) { approximate ||= !edge.straight; return { curve, edgeId: String(pick.edge), edgeName: edge.names.join(',') }; }
        }
        throw new Error('This displayed edge has no copyable native curve or supported line/circle display. No curve was added.');
      }, owns);
      if (!curves || !owns()) return;
      const { importSource } = await loadDirect();
      if (!owns() || !canChangeDocument()) return;
      const made = (doc.direct?.objects ?? []).filter(o => o.name.startsWith('Edge curve')).length;
      const next = importSource(doc.direct ?? emptyDirect(), nativeEdgeCurveSource(curves), `Edge curve ${made + 1}${approximate ? ' · Display approximation' : ''}`);
      if (!owns()) return;
      commitDirect(next, next.objects.slice(doc.direct?.objects.length ?? 0).map(o => o.id));
    } catch (error) {
      if (owns()) setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotCopyEdge'), hint: error instanceof Error ? error.message : String(error), detail: '' });
    }
  };
  const ownsSketch = () => docNow.current === doc && sketchGeneration.current === sketchRenderGeneration;
  const commitDraft = (before: SketchState, next: SketchState) => {
    let finalNext = next;
    if (next.offsets?.length && next.offsets === before.offsets && next !== before && !next.band) {
      const synced = syncSketchOffsets(draftShapeOrder(next), next.offsets, doc.parameters, { pruneMissingSources: true, skipProfileCheck: true });
      if (!synced.ok) {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'sketchToast.cannotUpdateOffset'),
          hint: localizeSketchOffsetError(offsetRecoveryMessage(synced.error), (k, p) => studioT(locale, k, p)),
          detail: '',
        });
        return;
      }
      if (!next.shape) {
        finalNext = { ...next, done: synced.shapes, offsets: synced.offsets };
      } else {
        const activeId0 = next.shape.ids?.[0];
        const idx = activeId0 ? synced.shapes.findIndex(x => x.ids?.[0] === activeId0) : -1;
        if (idx >= 0) {
          finalNext = { ...next, shape: synced.shapes[idx], done: synced.shapes.filter((_, k) => k !== idx), offsets: synced.offsets };
        } else {
          finalNext = { ...next, shape: null, done: synced.shapes, activeOutlineIndex: undefined, offsets: synced.offsets };
        }
      }
    }
    setSketch(finalNext);
    recordDraft?.(before, finalNext);
  };
  /** Moves the sketch to another plane (its shapes keep their plane coordinates) and faces it. */
  const placeSketch = (kind: SketchAnchor['kind'], offset: number, angle = 0, planeRef?: number) => {
    if (!sketch || !ownsSketch()) return;
    const anchor = sketch.anchor ?? { kind: 'xy', offset: 0 };
    if (anchor.kind === kind && anchor.offset === offset && (anchor.angle ?? 0) === angle && anchor.planeRef === planeRef) return;
    const face = sketch.anchor?.face, base = kind === 'face' ? face?.base ?? null : null;
    let constructionPlane = sketch.anchor?.constructionPlane;
    if (kind === 'construction' && planeRef !== undefined) {
      try {
        const brepMap = new Map<string, ReturnType<typeof partBreps>[number]['brep']>();
        for (const item of partBreps(doc)) {
          const ref = bodyNodeOf(doc.nodes, item.key);
          const feature = ref ? featureId(doc.nodes, ref.node) : item.key;
          const outId = ref?.side === 'negative' ? `${feature}/0`
            : ref?.side === 'positive' ? `${feature}/1`
              : ref?.side.startsWith('part') ? `${feature}/${ref.side.slice(4)}`
                : feature;
          brepMap.set(outId, item.brep);
          brepMap.set(feature, item.brep);
        }
        const planeNode = doc.nodes[planeRef];
        const missingDep = planeNode ? parentsOf(planeNode).some(dep => !brepMap.has(featureId(doc.nodes, dep))) : false;
        if (missingDep) {
          for (const item of partBreps(prefixDoc(doc, planeRef))) {
            const ref = bodyNodeOf(doc.nodes, item.key);
            const feature = ref ? featureId(doc.nodes, ref.node) : item.key;
            if (!brepMap.has(feature)) brepMap.set(feature, item.brep);
          }
        }
        constructionPlane = evaluateConstructionPlaneNode(doc, planeRef, undefined, brepMap).plane;
      } catch {
        return;
      }
    }
    const source = kind === 'construction' ? constructionPlane
      : kind === 'midpoint' ? sketch.anchor?.midpointPlane : kind === 'vertices' ? sketch.anchor?.vertexPlane
      : kind === 'face' ? face?.plane ?? standardPlane('xy') : standardPlane(kind);
    if (!source) return;
    const plane = offsetPlane(tiltPlane(source, angle), offset);
    const next = { ...(JSON.stringify(sketch.plane) === JSON.stringify(plane) ? sketch : detachSketchLink(sketch)),
      plane, base, anchor: { ...anchor, kind, offset, angle, ...(kind === 'construction' ? { planeRef, constructionPlane } : {}) } };
    commitDraft(sketch, next);
    if (shouldAutoAlignSketchPlane({ autoLookAtSketch, isReopen: false })) {
      const [min, max] = sketchRegion(bodies, plane);
      viewport.current?.frameSketch(min, max, plane);
    }
  };

  /** Offsets the active/latest shape (closed or open chain) parametrically, creating 1 or multiple associative copies in one undo step. */
  const offsetSketch = (input: number | {
    distance: string | number;
    instances?: string | number;
    side?: SketchOffsetSide;
    cornerStyle?: SketchOffsetCornerStyle;
    symmetric?: boolean;
  }): string | undefined => {
    if (!sketch || !ownsSketch()) return 'The sketch changed. Try again on the current outline.';
    const targetInfo = sketchOffsetTarget(sketch) ?? sketchOpenChainOffsetTarget(sketch);
    if (!targetInfo || targetInfo.index < 0) return 'Draw a closed shape or open chain first.';

    let distanceDim: Dim;
    let instancesDim: Dim | undefined;
    let side: SketchOffsetSide;
    let cornerStyle: SketchOffsetCornerStyle | undefined;
    let symmetric: boolean | undefined;

    if (typeof input === 'number') {
      if (!Number.isFinite(input) || input === 0) return 'Give the offset a nonzero distance.';
      distanceDim = Math.abs(input);
      side = input > 0 ? 'out' : 'in';
    } else {
      const distParsed = parseOffsetMagnitudeOrExpr(String(input.distance), doc.parameters);
      if ('error' in distParsed) return offsetRecoveryMessage(distParsed.error);
      const instParsed = parseOffsetInstancesOrExpr(input.instances === undefined ? '1' : String(input.instances), doc.parameters);
      if ('error' in instParsed) return instParsed.error;
      distanceDim = distParsed.dim;
      instancesDim = typeof instParsed.dim === 'number' && instParsed.dim === 1 ? undefined : instParsed.dim;
      side = input.side ?? 'out';
      cornerStyle = input.cornerStyle;
      symmetric = input.symmetric;
    }

    const ordered = draftShapeOrder(sketch);
    const isOpenTarget = targetInfo.shape.kind === 'polygon' && !targetInfo.shape.closed;
    const original = sketchFinishInputs(sketch).joined;
    const alreadyInvalidClosed = !isOpenTarget && (!!unfinishedChain(original, doc.parameters) || 'error' in profileOf(original, doc.parameters, { allowNested: true }));
    const added = addSketchOffset(
      ordered,
      sketch.offsets,
      sketch.offsetSeq,
      targetInfo.index,
      {
        distance: distanceDim,
        ...(instancesDim !== undefined ? { instances: instancesDim } : {}),
        side,
        ...(cornerStyle ? { cornerStyle } : {}),
        ...(symmetric ? { symmetric: true } : {}),
      },
      doc.parameters,
      { skipProfileCheck: Boolean(sketch.band) || isOpenTarget || alreadyInvalidClosed },
    );
    if (!added.ok) return offsetRecoveryMessage(added.error);

    let resultVertexCount = 0;
    let hasNonFiniteCoordinate = false;
    for (const s of added.shapes) {
      if (s.kind === 'polygon') {
        resultVertexCount += s.points.length;
        for (const pt of s.points) {
          if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) hasNonFiniteCoordinate = true;
        }
      } else if (s.kind === 'circle') {
        resultVertexCount += 4;
        if (!Number.isFinite(s.c[0]) || !Number.isFinite(s.c[1]) || !Number.isFinite(s.r)) hasNonFiniteCoordinate = true;
      } else if (s.kind === 'rectangle') {
        resultVertexCount += 4;
        if (!Number.isFinite(s.a[0]) || !Number.isFinite(s.a[1]) || !Number.isFinite(s.b[0]) || !Number.isFinite(s.b[1])) hasNonFiniteCoordinate = true;
      } else if (s.kind === 'slot') {
        resultVertexCount += 8;
        if (!Number.isFinite(s.a[0]) || !Number.isFinite(s.a[1]) || !Number.isFinite(s.b[0]) || !Number.isFinite(s.b[1]) || !Number.isFinite(s.r)) hasNonFiniteCoordinate = true;
      } else if (s.kind === 'bezier') {
        resultVertexCount += s.poles.length;
        for (const pt of s.poles) {
          if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) hasNonFiniteCoordinate = true;
        }
      } else {
        resultVertexCount += 1;
      }
    }
    const offsetGuard = guardSketchOffsetCommit({
      sourceLoopCount: ordered.length,
      offsetDistanceMm: typeof distanceDim === 'number' ? distanceDim : 1,
      resultVertexCount,
      hasNonFiniteCoordinate,
      snapshotId: sketch.editNode !== undefined ? `sketch-${sketch.editNode}` : 'sketch-draft',
    });
    if (!offsetGuard.ok) {
      return studioT(
        loadStudioLocale(),
        offsetGuard.code === 'OFFSET_COMPLEXITY_LIMIT'
          ? 'sketch.offset.complexityLimit'
          : 'sketch.offset.invalidGeometry',
      );
    }

    const activeIdx = Math.max(0, Math.min(added.shapes.length - 1, targetInfo.index));
    const next: SketchState = {
      ...detachSketchLink(sketch),
      shape: added.shapes[activeIdx] ?? null,
      done: added.shapes.filter((_, i) => i !== activeIdx),
      offsets: added.offsets,
      offsetSeq: added.offsetSeq,
      activeOutlineIndex: added.shapes.length > 0 ? activeIdx : undefined,
      picked: [],
      editDim: null,
    };
    commitDraft(sketch, next);
  };

  /** Edits an existing associative offset relation (`distance`, `instances`, `side`, `cornerStyle`, `symmetric`) in one undo step. */
  const editSketchOffset = (
    offsetId: string,
    patch: {
      distance?: string | number;
      instances?: string | number;
      side?: SketchOffsetSide;
      cornerStyle?: SketchOffsetCornerStyle;
      symmetric?: boolean;
    },
  ): string | undefined => {
    if (!sketch || !ownsSketch()) return 'The sketch changed. Try again on the current outline.';
    let distanceDim: Dim | undefined;
    let instancesDim: Dim | undefined;
    let hasInstancesPatch = false;
    if (patch.distance !== undefined) {
      const distParsed = parseOffsetMagnitudeOrExpr(String(patch.distance), doc.parameters);
      if ('error' in distParsed) return offsetRecoveryMessage(distParsed.error);
      distanceDim = distParsed.dim;
    }
    if (Object.hasOwn(patch, 'instances') && patch.instances !== undefined) {
      const instParsed = parseOffsetInstancesOrExpr(String(patch.instances), doc.parameters);
      if ('error' in instParsed) return instParsed.error;
      instancesDim = typeof instParsed.dim === 'number' && instParsed.dim === 1 ? undefined : instParsed.dim;
      hasInstancesPatch = true;
    }

    const ordered = draftShapeOrder(sketch);
    const hasOpen = ordered.some(s => !s.construction && s.kind === 'polygon' && !s.closed);
    const updated = updateSketchOffset(
      ordered,
      sketch.offsets,
      offsetId,
      {
        ...(distanceDim !== undefined ? { distance: distanceDim } : {}),
        ...(hasInstancesPatch ? { instances: instancesDim } : {}),
        ...(patch.side !== undefined ? { side: patch.side } : {}),
        ...(patch.cornerStyle !== undefined ? { cornerStyle: patch.cornerStyle } : {}),
        ...(patch.symmetric !== undefined ? { symmetric: patch.symmetric } : {}),
      },
      doc.parameters,
      { offsetSeq: sketch.offsetSeq, skipProfileCheck: Boolean(sketch.band) || hasOpen },
    );
    if (!updated.ok) return offsetRecoveryMessage(updated.error);

    commitDraft(sketch, {
      ...detachSketchLink(sketch),
      shape: null,
      done: updated.shapes,
      offsets: updated.offsets,
      offsetSeq: updated.offsetSeq,
      activeOutlineIndex: undefined,
      picked: [],
      editDim: null,
    });
  };

  /** Removes an associative offset relation (either deleting derived contours or keeping them as independent outlines) in one undo step. */
  const removeSketchOffsetRelation = (offsetId: string, keepGeometry = false) => {
    if (!sketch || !ownsSketch()) return;
    const removed = removeSketchOffset(draftShapeOrder(sketch), sketch.offsets, offsetId, { keepGeometry });
    commitDraft(sketch, {
      ...detachSketchLink(sketch),
      shape: null,
      done: removed.shapes,
      offsets: removed.offsets,
      activeOutlineIndex: undefined,
      picked: [],
      editDim: null,
    });
  };
  const replaceDraftShapes = (before: SketchState, shapes: SketchShape[], preserveTrimFrom?: readonly SketchShape[]) => {
    const finalShapes = preserveTrimFrom ? preserveConstraintsAfterTrim(preserveTrimFrom, shapes) : shapes;
    const prunedRefs = pruneProjectedRefsForShapes(getSketchProjectedRefs(before), finalShapes);
    const baseNext = withSketchProjectedRefs(
      { ...detachSketchLink(before), shape: null, done: finalShapes, activeOutlineIndex: undefined, picked: [], editDim: null },
      prunedRefs,
    );
    const finalNext = preserveTrimFrom
      ? remapGeometricConstraintsAfterTrim(before, baseNext, preserveTrimFrom, finalShapes)
      : baseNext;
    commitDraft(before, finalNext);
  };
  const useFaceOutline = (asReferences: boolean) => {
    if (!sketch || !ownsSketch()) return;
    const { anchor, done, shape } = sketch;
    const outline = anchor?.face?.outline;
    if (anchor?.kind !== 'face' || anchor.offset || anchor.angle || !outline?.length) return;
    const copied = asReferences ? outline.map(source => ({ ...source, construction: true as const })) : outline;
    replaceDraftShapes(sketch, [...(done ?? []), ...(shape ? [shape] : []), ...copied]);
  };
  const clearSketchProfile = () => {
    if (!sketch || !ownsSketch() || (!sketch.shape && !sketch.done?.length && !sketch.patterns?.length)) return;
    commitDraft(sketch, withSketchProjectedRefs(clearProfileIdentity(detachSketchLink(sketch)), undefined));
  };
  const deleteSketchSelection = (inspectedConstraintId?: string | null, selectedShapeIndices?: readonly number[]): boolean => {
    if (!sketch || !ownsSketch()) return false;
    const result = applyDeleteSketchSelection(sketch, { inspectedConstraintId, selectedShapeIndices });
    if (!result.changed) return false;
    commitDraft(sketch, result.next);
    return true;
  };
  const dragTrim = (source: DragTrimOwner, plan: DragTrimPlan) => {
    if (source.sketch !== sketch || source.doc !== doc || source.scope !== acceptanceScope || !ownsSketch()) return;
    if ('error' in plan) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotTrimStroke'), hint: plan.error, detail: '', autoDismissMs: 3600 }); return; }
    if (plan.intervals.length) {
      setToast(null);
      replaceDraftShapes(source.sketch, weldAndJoinTrimmedShapes(plan.shapes), sketchCutInputs(source.sketch).shapes);
    }
  };
  /** Trims, extends or splits the piece of the sketch at `at` (plane mm); open pieces meeting end to end join. */
  const trimSketch = (op: 'trim' | 'extend' | 'split', at: [number, number], tol: number) => {
    if (!sketch || !ownsSketch()) return;
    const { shapes, protectedShapes } = sketchCutInputs(sketch);
    const ready = shapes.map(x => x.kind === 'polygon' && !protectedShapes?.has(x) ? { ...x, pending: false } : x);
    // Protect all construction geometry from accidental deletion/trimming while still allowing
    // visible construction lines/circles to act as cutting boundaries (#2D-8).
    const constructionSet = ready.filter(x => x.construction);
    const trimProtected = constructionSet.length > 0
      ? new Set<SketchShape>([...(protectedShapes ?? []), ...constructionSet])
      : protectedShapes;
    let r = op === 'trim' ? trimAt(ready, at, tol, trimProtected, undefined, protectedShapes)
      : (op === 'extend' ? extendAt : splitAt)(ready, at, tol, trimProtected);
    if (op === 'trim' && 'error' in r) {
      const fallback = trimClickFallback(ready, at, tol, trimProtected, protectedShapes);
      if (fallback) r = fallback;
    }
    if ('error' in r) {
      const locale = loadStudioLocale();
      const rawErr = r.error;
      const localizedHint = /click on a line, arc or circle of the sketch to trim/i.test(rawErr)
        ? studioT(locale, 'sketch.trim.err.clickTarget')
        : /nothing lies ahead of that end to extend/i.test(rawErr)
          ? studioT(locale, 'sketch.extend.err.noCrossing')
          : /click near the open end of a line or arc to extend/i.test(rawErr)
            ? studioT(locale, 'sketch.extend.err.clickOpenEnd')
            : /cannot extend a cubic b[eé]zier segment/i.test(rawErr)
              ? studioT(locale, 'sketch.extend.err.cubicBezier')
              : /click on a line, arc or circle of the sketch to split/i.test(rawErr)
                ? studioT(locale, 'sketch.split.err.clickTarget')
                : rawErr;
      setToast({
        title: studioT(locale, op === 'trim' ? 'sketchToast.nothingToTrim' : op === 'extend' ? 'sketchToast.nothingToExtend' : 'sketchToast.nothingToSplit'),
        hint: localizedHint,
        detail: '',
        autoDismissMs: 3600,
      });
      return;
    }
    const countHvConstraints = (list: readonly SketchShape[]): number => {
      let count = 0;
      for (const sh of list) {
        if (sh.kind === 'polygon' && sh.hv) {
          count += (sh.hv.h?.length ?? 0) + (sh.hv.v?.length ?? 0);
        }
      }
      return count;
    };
    const beforeHvCount = (op === 'split' || op === 'extend') ? countHvConstraints(ready) : 0;
    const finalShapesForToast = (op === 'split' || op === 'extend') ? preserveConstraintsAfterTrim(shapes, r.shapes) : r.shapes;
    const afterHvCount = (op === 'split' || op === 'extend') ? countHvConstraints(finalShapesForToast) : 0;
    const droppedHv = Math.max(0, beforeHvCount - afterHvCount);
    const locale = loadStudioLocale();
    if (droppedHv > 0) {
      setToast({
        title: studioT(locale, 'sketch.reason.constraintsDroppedTitle'),
        hint: studioT(locale, 'sketch.reason.constraintsDroppedHint', { count: droppedHv }),
        detail: '',
        autoDismissMs: 3600,
      });
    } else if (op === 'split') {
      setToast({
        title: studioT(locale, 'sketchToast.splitApplied'),
        hint: studioT(locale, 'sketchToast.splitAppliedHint'),
        detail: '',
        autoDismissMs: 2600,
      });
    } else {
      setToast(null);
    }
    replaceDraftShapes(
      sketch,
      op === 'trim' ? weldAndJoinTrimmedShapes(r.shapes) : r.shapes,
      shapes,
    );
  };
  const trimSelectedEdge = (active: SketchState) => {
    if (!sketch || !ownsSketch() || active.tool !== 'select' || active.shape?.kind !== 'polygon') return false;
    const pick = active.picked?.[0];
    if (pick?.kind !== 'edge' || active.picked?.length !== 1) return false;
    const { shapes, protectedShapes } = sketchCutInputs(active);
    const restriction = directTrimRestriction(active);
    if (restriction) {
      setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotTrimLine'), hint: restriction, detail: '', autoDismissMs: 3600 });
      return false;
    }
    const shape = shapes.indexOf(active.shape), side = pick.i;
    const first = active.shape.points[side], last = active.shape.points[(side + 1) % active.shape.points.length];
    if (shape < 0 || !first || !last) return false;
    const at: [number, number] = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
    const result = trimAt(shapes, at, 1e-6, protectedShapes, { shape, side }, protectedShapes);
    if ('error' in result) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.cannotTrimLine'), hint: studioT(locale, 'sketchToast.trimMidpointHint'), detail: '', autoDismissMs: 3600 });
      return false;
    }
    setToast(null);
    replaceDraftShapes(sketch, weldAndJoinTrimmedShapes(result.shapes), shapes);
    return true;
  };
  /** B1: Make band from the Band tool's picks (they become construction); refused with the reason, the sketch left as it is. */
  const makeSketchBand = (offset: number, width?: number) => {
    if (!sketch || !ownsSketch()) return;
    const r = bandMake(sketch, offset, width);
    if ('error' in r) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotMakeBand'), hint: r.error, detail: '' }); return; }
    commitDraft(sketch, r.state);
  };
  const editSketchBand = (patch: Parameters<typeof bandEdit>[1]) => {
    if (!sketch?.band || !ownsSketch()) return;
    const next = bandEdit(sketch, patch);
    if (next.band?.offset === sketch.band.offset && next.band?.width === sketch.band.width) return;
    commitDraft(sketch, next);
  };
  const removeSketchBand = () => {
    if (!sketch?.band || !ownsSketch()) return;
    commitDraft(sketch, bandRemove(sketch));
  };
  /** Reopens the sketch node `index` in the sketcher (Select tool, its kept constraints back); Finish writes it back in place. */
  const editSketch = (index: number, docOverride?: StudioDoc, opts?: { readonly enterPathEdit?: boolean }) => {
    const sourceDoc = docOverride ?? doc;
    const stored = sourceDoc.nodes[index];
    if (stored?.kind === 'rounded-rectangle-inset'
      || (sourceDoc.nodes[1]?.kind === 'rounded-rectangle-inset' && index === sourceDoc.nodes[1].sourceSketch)) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.roundedInsetReadOnlyTitle'), hint: studioT(locale, 'sketchToast.roundedInsetReadOnlyHint'), detail: '' });
      return;
    }
    if (stored?.kind === 'driven-sketch') {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'toast.cannotEditSketch'), hint: studioT(locale, 'toast.unbindLineLengthHint'), detail: '' });
      return;
    }
    if (stored?.kind !== 'sketch') return;
    if (sourceDoc.nodes.some(node => node.kind === 'region-extrude' && node.sketch === index)) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.regionLockedTitle'), hint: studioT(locale, 'sketchToast.regionLockedHint'), detail: '' });
      return;
    }
    let node: SketchNode;
    try {
      const baseNode = stored.association !== undefined ? resolveAssociativeSketch(sourceDoc, index) : currentPocketSketch(sourceDoc, index);
      node = baseNode.projectedRefs?.length
        ? resolveSketchNodeWithProjectedRefs(sourceDoc, index, baseNode)
        : baseNode;
    }
    catch (error) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotOpenLinked'), hint: error instanceof Error ? error.message : String(error), detail: '' }); return; }
    // Bound dimensions open as the parameters' current values; a missing parameter refuses the reopen.
    let reopened: ReturnType<typeof sketchShapes>;
    try { reopened = sketchShapes(node, sourceDoc.parameters); }
    catch (error) { setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotOpen'), hint: error instanceof Error ? error.message.replace(/^\[[A-Z_]+\] /, '') : String(error), detail: '' }); return; }
    const { shape: rawShape, done: rawDone, positional } = reopened;
    const authoredRestored = restoreAuthoredSketchSource(node, { shape: rawShape, done: rawDone });
    const shape = restoreNativeSlotShape(authoredRestored.shape);
    const done = authoredRestored.done ? restoreNativeSlotsOnReopen(authoredRestored.done) : authoredRestored.done;
    let plane: SketchPlane = node.plane ? { origin: [...node.plane.origin], normal: [...node.plane.normal], xAxis: [...node.plane.xAxis] } : xyPlane();
    let constructionAnchor: SketchAnchor | undefined;
    if (node.planeRef !== undefined) {
      try {
        const brepMap = new Map<string, ReturnType<typeof partBreps>[number]['brep']>();
        for (const item of partBreps(sourceDoc)) {
          const ref = bodyNodeOf(sourceDoc.nodes, item.key);
          const feature = ref ? featureId(sourceDoc.nodes, ref.node) : item.key;
          const outId = ref?.side === 'negative' ? `${feature}/0`
            : ref?.side === 'positive' ? `${feature}/1`
              : ref?.side.startsWith('part') ? `${feature}/${ref.side.slice(4)}`
                : feature;
          brepMap.set(outId, item.brep);
          brepMap.set(feature, item.brep);
        }
        const planeNode = sourceDoc.nodes[node.planeRef];
        const missingDep = planeNode ? parentsOf(planeNode).some(dep => !brepMap.has(featureId(sourceDoc.nodes, dep))) : false;
        if (missingDep) {
          for (const item of partBreps(prefixDoc(sourceDoc, node.planeRef))) {
            const ref = bodyNodeOf(sourceDoc.nodes, item.key);
            const feature = ref ? featureId(sourceDoc.nodes, ref.node) : item.key;
            if (!brepMap.has(feature)) brepMap.set(feature, item.brep);
          }
        }
        plane = evaluateConstructionPlaneNode(sourceDoc, node.planeRef, undefined, brepMap).plane;
        constructionAnchor = { kind: 'construction', offset: 0, planeRef: node.planeRef, constructionPlane: plane };
      } catch (error) {
        setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotOpen'), hint: error instanceof Error ? error.message : String(error), detail: '' });
        return;
      }
    }
    setEditNode(null); setActive(null); setPreviewBodies(null); setSelection(emptySel);
    const reopenedOutline = !constructionAnchor && node.on
      ? resolveReopenedFaceOutline(sourceDoc, index, node.on, plane, bodies)
      : undefined;
    const floor = node.pocketFloor && node.on
      ? { kind: 'face' as const, offset: 0, face: { plane, base: node.on, pocketFloor: node.pocketFloor, ...(reopenedOutline ? { outline: reopenedOutline } : {}) } }
      : undefined;
    const faceAnchor = floor ?? (reopenedOutline && node.on
      ? { kind: 'face' as const, offset: 0, face: { plane, base: node.on, outline: reopenedOutline } }
      : undefined);
    const anchor = constructionAnchor ?? faceAnchor;
    const reopenedPatterns = node.patterns ?? stored.patterns;
    const baseDraft = switchToPickingTool({ plane, tool: 'select', shape, done, ...(authoredRestored.selectedRegionIds?.length ? { selectedRegionIds: authoredRestored.selectedRegionIds } : {}), base: floor?.face.base ?? (node.association ? node.on ?? node.association.source : null), ...(anchor ? { anchor } : {}), editNode: index, ...(reopened.band ? { band: reopened.band } : {}), ...(reopened.offsets ? { offsets: reopened.offsets } : {}), ...(reopened.offsetSeq !== undefined ? { offsetSeq: reopened.offsetSeq } : {}), ...(reopenedPatterns?.length ? { patterns: [...reopenedPatterns] } : {}), ...(shape?.ids?.length ? { mainIds: shape.ids } : {}), ...(node.association ? { association: node.association } : {}), ...(positional ? { positional } : {}) }, 'select');
    const reopenedRefs = node.projectedRefs ?? stored.projectedRefs;
    const draftWithRefs = reopenedRefs?.length ? withSketchProjectedRefs(baseDraft, [...reopenedRefs]) : baseDraft;
    // When upstream projected geometry resized (e.g. parent box 40 -> 50 mm), re-sync associative
    // offsets immediately on reopen so derived inner/filleted offset loops track the new outline (#1537).
    let draft = draftWithRefs;
    if (draftWithRefs.offsets?.length && reopenedRefs?.length && !draftWithRefs.band) {
      const synced = syncSketchOffsets(draftShapeOrder(draftWithRefs), draftWithRefs.offsets, sourceDoc.parameters, { pruneMissingSources: false, skipProfileCheck: true });
      if (synced.ok) {
        const activeIdx = draftWithRefs.shape !== null
          ? (draftWithRefs.activeOutlineIndex !== undefined ? draftWithRefs.activeOutlineIndex : (draftWithRefs.done?.length ?? 0))
          : -1;
        if (activeIdx >= 0 && activeIdx < synced.shapes.length) {
          draft = { ...draftWithRefs, shape: synced.shapes[activeIdx]!, done: synced.shapes.filter((_, k) => k !== activeIdx), offsets: synced.offsets };
        } else {
          draft = { ...draftWithRefs, shape: null, done: synced.shapes, activeOutlineIndex: undefined, offsets: synced.offsets };
        }
      }
    }
    reopenedDraft.current = { doc: sourceDoc, source: stored, draft, recoveredLengths: new WeakSet() };
    setSketch(draft);
    const shouldEnterPathEdit = opts?.enterPathEdit ?? isSweepPathSketch(sourceDoc, index);
    if (shouldEnterPathEdit) {
      onAutoEnterPathEdit?.(0);
    }
    if (shouldAutoAlignSketchPlane({ autoLookAtSketch, autoFrameReopened, isReopen: true })) {
      const [min, max] = sketchRegion(bodies, plane);
      viewport.current?.frameSketch(min, max, plane);
    }
  };
  const fitActiveSketch = () => {
    if (!sketch || !ownsSketch()) return;
    const [min, max] = manualSketchRegion(bodies, sketch, doc.parameters);
    if (!viewport.current?.frameActiveSketch(min, max, sketch.plane)) {
      viewport.current?.faceActiveSketch();
    }
  };
  const linkSketchInset = (insetMM: number): string | undefined => {
    const source = sketch?.anchor?.face?.linkSource;
    if (!sketch || !source || !ownsSketch()) return;
    if (!Number.isFinite(insetMM) || insetMM <= 0) return 'Enter an Offset distance greater than zero.';
    if (sketch.shape || sketch.done?.length) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'sketchToast.cannotLinkFaceTitle'), hint: studioT(locale, 'sketchToast.cannotLinkFaceHint'), detail: '' });
      return;
    }
    try {
      const association = { ...source, insetMM }, index = doc.nodes.length;
      const candidate = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [1, 1], association } as SketchNode);
      const node = resolveAssociativeSketch(candidate, index), { shape, done } = sketchShapes(node, candidate.parameters);
      const plane = planeOf(node);
      setSketch({ ...sketch, plane, shape, done, base: association.source, association, associationDetached: false });
    } catch (error) {
      if (isRefusal(error, 'BAD_REFERENCE') && error.details?.field === 'insetMM' && typeof error.details.reason === 'string')
        return `${error.details.reason.replace(/: use a smaller one\.$/, '.')} Enter a smaller Offset distance and try again.`;
      setToast({ title: studioT(loadStudioLocale(), 'sketchToast.cannotLinkFaceTitle'), hint: error instanceof Error ? error.message : String(error), detail: '' });
    }
  };
  function currentSketchSource() {
    const opened = reopenedDraft.current, index = sketch?.editNode;
    if (!opened || opened.doc !== doc || index === undefined || opened.draft.editNode !== index || docNow.current !== doc ||
      sketchGeneration.current !== sketchRenderGeneration || docNow.current.nodes[index] !== opened.source) return undefined;
    return opened;
  }

  const finishSketch = useCallback((options?: { allowOpen?: boolean; filterToSelectedRegions?: boolean; onFinished?: (outcome: { empty: boolean; nextDoc: StudioDoc; sketchIndex?: number; nextSelection: Selection; selectedRegionIds?: readonly string[] }) => void }) => {
    if (!canChangeDocument()) return;
    // Standalone embedded-path Sweep/Pipe session (#153 Scope 1): finish straight into sweep-curve (0 SKETCHES clutter!)
    if (sketch && !options?.onFinished && onFinishEmbeddedSweep?.(sketch)) {
      return;
    }
    if (sketch?.editNode !== undefined && (doc.nodes[sketch.editNode]?.kind === 'driven-sketch' || docNow.current.nodes[sketch.editNode]?.kind === 'driven-sketch')) {
      const locale = loadStudioLocale();
      setToast({ title: studioT(locale, 'toast.cannotEditSketch'), hint: studioT(locale, 'toast.unbindLineLengthHint'), detail: '' });
      return;
    }
    if (!sketch || (!sketch.shape && !sketch.done?.length)) {
      setSketch(null);
      if (sketch) options?.onFinished?.({ empty: true, nextDoc: doc, nextSelection: emptySel });
      return;
    }
    const opened = reopenedDraft.current;
    const stored = sketch.editNode === undefined ? undefined : doc.nodes[sketch.editNode];
    // Keep the source and history of an unchanged sketch. Legacy positional sides still need migration.
    if (opened && !sketch.positional && stored === opened.source && sketch.editNode === opened.draft.editNode
      && sketch.shape === opened.draft.shape && sketch.done === opened.draft.done
      && sketch.plane === opened.draft.plane && sketch.base === opened.draft.base
      && sketch.band === opened.draft.band && sketch.association === opened.draft.association
      && sketch.associationDetached === opened.draft.associationDetached
      && sketch.patterns === opened.draft.patterns
      && getSketchProjectedRefs(sketch) === getSketchProjectedRefs(opened.draft)) {
      setSketch(null);
      if (sketch.editNode !== undefined) {
        const sel: Selection = { ...emptySel, sketches: [sketch.editNode] };
        setSelection(sel);
        options?.onFinished?.({ empty: false, nextDoc: doc, sketchIndex: sketch.editNode, nextSelection: sel });
      }
      return;
    }
    const requestedGeneration = sketchGeneration.current;
    const publishRefusal = (notice: StudioNotice) => setToast({
      ...notice, documentSource: { doc }, sketchGeneration: requestedGeneration,
    });
    const pending = pendingFinish.current;
    if (pending?.doc === doc && pending.generation === requestedGeneration) return;
    const linked = !!(sketch.association || sketch.associationDetached);
    const requestCurrent = () => docNow.current === doc && sketchGeneration.current === requestedGeneration;
    const evaluateFinish = (candidate: StudioDoc, apply: () => void) => {
      const request = { doc, generation: requestedGeneration };
      const result = engine.evaluate(candidate, nextRevision());
      pendingFinish.current = request;
      result.then(reply => {
        if (pendingFinish.current === request) pendingFinish.current = null;
        if (!reply || !requestCurrent()) return;
        if (!reply.ok) { publishRefusal(reply.error); return; }
        apply();
      });
    };
    // A reopened sketch keeps its main profile first (the first outer shape is the main one).
    // (Open lines and arcs meeting end to end are one outline.)
    // Allocate current shape IDs here; unchanged legacy construction records are reconciled below.
    let finishing = sketch;
    if (sketch.clearedSideIds !== undefined) {
      if (sketch.band || stored?.kind === 'sketch' && stored.profile === 'band') {
        setFinishRefusal({ generation: requestedGeneration, message: 'A band cannot be replaced after Clear profile. Press Escape to cancel sketch editing, then reopen the original band; or create a separate sketch.' });
        return;
      }
      try { finishing = prepareClearedProfile(sketch); }
      catch (error) { setFinishRefusal({ generation: requestedGeneration, message: String(error instanceof Error ? error.message : error) }); return; }
    }
    const { authored, protectedShapes, joined } = sketchFinishInputs(finishing);
    const editingOpenPath = isOpenPathSketchNode(stored);
    const editingSweepPath = sketch.editNode !== undefined && isSweepPathSketch(doc, sketch.editNode);
    const allowOpenFinish = options?.allowOpen !== false || editingOpenPath || editingSweepPath;
    const openChain = shouldRefuseOpenChainOnFinish(joined, doc.parameters, {
      isBand: Boolean(sketch.band),
      allowOpen: allowOpenFinish,
      selectedRegionIds: sketch.selectedRegionIds,
    });
    if (openChain) {
      openChainTokenRef.current += 1;
      setFinishRefusal({ generation: requestedGeneration, message: openChainFinishGuidance(joined), openChainToken: openChainTokenRef.current });
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sketch.openContourToastTitle'),
        hint: studioT(locale, 'sketch.openContourToastHint'),
        detail: '',
        action: {
          label: studioT(locale, 'sketch.finishOpenPathBtn'),
          run: () => {
            setToast(null);
            finishSketch({ allowOpen: true });
          },
        },
      });
      return;
    }
    const shapes = withIds(joined, undefined, protectedShapes);
    const pendingAssignments: { name: string; value: number; expr: string | null }[] = [];
    const seenPending = new Set<string>();
    for (const s of shapes) {
      for (const [name, p] of Object.entries(s.pendingParams ?? {})) {
        if (seenPending.has(name)) continue;
        seenPending.add(name);
        pendingAssignments.push({ name, value: p.value, expr: p.expr });
      }
    }
    let docWithParams = doc;
    if (pendingAssignments.length > 0) {
      try {
        docWithParams = applyInlineParameterBatch(doc, pendingAssignments);
      } catch (error) {
        publishRefusal({
          title: 'Cannot finish sketch parameters',
          hint: error instanceof Error ? error.message : String(error),
          detail: '',
        });
        return;
      }
    }
    // A band sketch holds the band and its construction sources only (the model refuses anything else, and a band that cannot be made).
    const banded = sketch.band ? bandSketchNode(shapes, sketch.band) : null;
    if (banded && 'error' in banded) { publishRefusal({ title: 'Cannot finish the band', hint: banded.error, detail: '' }); return; }
    const textItems = banded ? [] : sketchShapesToTexts(shapes);
    for (const shapeItem of shapes) {
      if (shapeItem.kind === 'text') {
        const err = sketchTextShapeError(shapeItem);
        if (err) { publishRefusal({ title: 'Finish text first', hint: err, detail: '' }); return; }
      }
    }
    const hasGeometry = shapes.some(x => !x.construction && x.kind !== 'bezier' && x.kind !== 'text');
    let baseProfileNode: SketchNode;
    let joinedEquationCurveUsed = false;
    let usedOpenProfile = false;
    let autoResolvedOverlap = false;
    let resolvedSelectedRegionIds: readonly string[] | undefined;
    let profileKindForBezier: SketchNode['profile'] = 'text';
    if (!banded && !hasGeometry && textItems.length > 0) {
      baseProfileNode = { kind: 'sketch', profile: 'text', texts: textItems } as SketchNode;
    } else {
      const allowNested = true;
      const selectedRegionIds = sketch.selectedRegionIds?.length
        ? reconcileSelectedRegionIds(getSketchShapes(sketch), shapes, sketch.selectedRegionIds)
        : undefined;
      resolvedSelectedRegionIds = selectedRegionIds;
      // Honor explicit Paint Bucket region selection/exclusion on BOTH Finish (`완료`) and Extrude
      // so excluded holes/regions stay excluded after finishing the sketch (#1307), while sketches
      // without explicit `selectedRegionIds` continue preserving all closed shapes (#2D-3).
      // For pure open-path sketches (or explicit open-path finishes), fall back to `openProfileOf`
      // so users can finish open lines/arcs/beziers/splines in 1 click without losing closed-profile semantics.
      const profile = banded ?? (() => {
        const smart = resolveSmartAutoRegionProfile(shapes, docWithParams.parameters, {
          allowNested,
          ...(selectedRegionIds?.length ? { selectedRegionIds } : {}),
        });
        if (smart.ok) {
          autoResolvedOverlap = smart.autoResolvedOverlap;
          return { node: smart.node };
        }
        if (allowOpenFinish) {
          usedOpenProfile = true;
          return openProfileOf(shapes, sketch.plane, docWithParams.parameters, {
            allowNested,
            ...(selectedRegionIds?.length ? { selectedRegionIds } : {}),
          });
        }
        return { error: smart.error ?? studioT(loadStudioLocale(), 'sketch.finish.profileErrorFallback') };
      })();
      if ('error' in profile) {
        const locale = loadStudioLocale();
        const localizedHint = /None of the selected sketch regions exist/i.test(profile.error)
          ? studioT(locale, 'sketch.finish.selectedRegionsMissing')
          : profile.error;
        publishRefusal({ title: studioT(locale, 'sketch.finish.profileFirstTitle'), hint: localizedHint, detail: '' });
        return;
      }
      profileKindForBezier = profile.node.profile;
      joinedEquationCurveUsed = profile.node.profile === 'loop' && profile.node.closed !== false && shapes.some(s => s.kind === 'polygon' && !s.construction && !s.closed);
      baseProfileNode = textItems.length > 0 ? { ...profile.node, texts: textItems } as SketchNode : profile.node;
    }
    // Construction shapes, Béziers, standalone open Equation Curves, AND any unconsumed non-construction
    // open shapes (3-pt arcs, split/extended open lines/polylines alongside a closed profile, #476) are kept
    // with the sketch so Finish -> Edit Sketch re-entry never silently drops authored open geometry.
    let refs = banded ? [] : shapes
      .filter(x => (x.construction && x.kind !== 'text')
        || (x.kind === 'bezier' && profileKindForBezier !== 'curve')
        || (x.kind === 'equation-curve' && !shapeNode(x, docWithParams.parameters) && !joinedEquationCurveUsed)
        || (!usedOpenProfile && !x.construction && x.kind === 'polygon' && !x.closed && !joinedEquationCurveUsed && !shapeNode(x, docWithParams.parameters)))
      .map(x => {
        const clean = x.kind === 'bezier' && x.construction ? (({ construction: _c, ...rest }) => rest as SketchShape)(x) : x;
        if ('offsetOf' in clean) {
          const rest = { ...clean };
          delete (rest as { offsetOf?: unknown }).offsetOf;
          return rest as SketchShape;
        }
        return clean;
      });
    const storedSketch = sketch.editNode === undefined ? undefined : doc.nodes[sketch.editNode];
    if (!banded && storedSketch?.kind === 'sketch') refs = preserveConstruction((storedSketch.construction ?? []) as SketchShape[], authored, refs);
    if (!banded && !usedOpenProfile) {
      const openArcShapes = shapes.filter(
        (x): x is Extract<SketchShape, { kind: 'polygon' }> =>
          x.kind === 'polygon' && !x.closed && !x.construction && x.points.length >= 2 && (x.bulges?.some(b => Math.abs(b) > 1e-6) ?? false),
      );
      if (openArcShapes.length > 0) {
        const arcCandidates: PersistedArcPrimitive[] = openArcShapes.map((poly, idx) => {
          const p0 = poly.points[0];
          const pEnd = poly.points[poly.points.length - 1];
          const pMid = poly.points.length >= 3
            ? poly.points[Math.floor(poly.points.length / 2)]
            : [(p0[0] + pEnd[0]) / 2, (p0[1] + pEnd[1]) / 2] as [number, number];
          return {
            id: poly.ids?.[0] ?? `open-arc-${idx}`,
            kind: 'arc-3pt',
            start: { x: p0[0], y: p0[1] },
            mid: { x: pMid[0], y: pMid[1] },
            end: { x: pEnd[0], y: pEnd[1] },
          };
        });
        const validArcIds = new Set(normalizeArcsForPersistence(arcCandidates).map(a => a.id));
        const existingRefIds = new Set(refs.map(r => r.ids?.[0]).filter((id): id is string => Boolean(id)));
        for (let idx = 0; idx < openArcShapes.length; idx++) {
          const poly = openArcShapes[idx];
          const arcId = poly.ids?.[0] ?? `open-arc-${idx}`;
          if (validArcIds.has(arcId) && !existingRefIds.has(arcId) && !refs.includes(poly)) {
            refs = [...refs, poly];
          }
        }
      }
    }
    const reconciledProjectedRefs = reconcileProjectedRefsForSketchNode(getSketchProjectedRefs(sketch), baseProfileNode);
    const authoredSource = !banded
      ? captureAuthoredSketchSource(shapes, baseProfileNode, {
          autoResolvedOverlap,
          hasAssociativePatterns: Boolean(sketch.patterns?.length),
          ...(resolvedSelectedRegionIds?.length ? { selectedRegionIds: resolvedSelectedRegionIds } : {}),
        })
      : undefined;
    const node = {
      ...(refs.length ? { ...baseProfileNode, construction: refs } : baseProfileNode),
      ...(sketch.offsets?.length ? { offsets: sketch.offsets } : {}),
      ...(sketch.offsetSeq !== undefined ? { offsetSeq: sketch.offsetSeq } : {}),
      ...(sketch.patterns?.length ? { patterns: [...sketch.patterns] } : {}),
      ...(reconciledProjectedRefs?.length ? { projectedRefs: reconciledProjectedRefs } : {}),
      ...(authoredSource ? { authoredSource } : {}),
    } as SketchNode;
    const face = sketch.anchor;
    const pocketFloor = !sketch.association && node.profile === 'rectangle' && !node.regions?.length && !node.holes?.length
      && face?.kind === 'face' && !face.offset && !face.angle
      ? face.face?.pocketFloor : undefined;
    // A linked pocket sketch retains its authored frame. Evaluation supplies its current Z.
    const linkedPlaneRef = face?.kind === 'construction' && face.planeRef !== undefined && !face.offset && !face.angle ? face.planeRef : undefined;
    const plane = pocketFloor && storedSketch?.kind === 'sketch' && storedSketch.pocketFloor ? storedSketch.plane! : sketch.plane;
    const placedNode: ModelNode = { ...node, ...(linkedPlaneRef !== undefined ? { planeRef: linkedPlaneRef } : isDefaultPlane(plane) && !pocketFloor ? {} : { plane: { origin: [...plane.origin], normal: [...plane.normal], xAxis: [...plane.xAxis] } }), ...(pocketFloor ? { pocketFloor } : {}), ...(sketch.association ? { association: sketch.association } : {}), ...((sketch.association || sketch.associationDetached || pocketFloor) && sketch.base ? { on: sketch.base } : {}) } as SketchNode;
    if (sketch.editNode !== undefined) {
      const at = sketch.editNode;
      // Each bound value the person did not change keeps its parameter.
      const stored = doc.nodes[at], rebound = stored.kind === 'sketch' && placedNode.kind === 'sketch' ? rebindDims(stored, placedNode, docWithParams.parameters) : { node: placedNode, dropped: [] as string[] };
      const replacement = { ...rebound.node, ...keptFields(stored, placedNode) } as ModelNode;
      // A tool change or an undone draft edit can rebuild the same authored sketch.
      if (!sketch.positional && pendingAssignments.length === 0 && stored.kind === 'sketch' && canonical(replacement) === canonical(stored)) {
        setSketch(null);
        const sel: Selection = { ...emptySel, sketches: [at] };
        if (options?.onFinished) {
          setSelection(sel);
          options.onFinished({ empty: false, nextDoc: doc, sketchIndex: at, nextSelection: sel });
        }
        return;
      }
      const beforeNodes = docWithParams.nodes;
      const replacedNodes = beforeNodes.map((n, k) => k === at ? replacement : n);
      const editedNodes = preserveBoxMade(
        beforeNodes,
        preserveOpenPathSweepMade(beforeNodes, dropStaleMade(beforeNodes, replacedNodes)),
      );
      const editedBase = { ...docWithParams, nodes: editedNodes };
      const syncedSweeps = syncDependentOpenPathSweeps(editedBase, at, beforeNodes);
      const edited = syncedSweeps.doc;
      // (A sketch from before R10a getting its side ids: the features on it keep their references, by the new names.)
      const tags = (placedNode as SketchNode).sideTags;
      let next = sketch.positional && tags && !(doc.nodes[at] as SketchNode).sideTags ? renameToTagged(edited, at, sketch.positional, tags, featureId) : edited;
      // Scope 2 P0 (#153): Always keep doc.outputs synchronized when sweeps rebuild or solids exist
      // so commitStudioModel never calls retireBodies() and drops BODIES to 0!
      if (
        syncedSweeps.updatedCount > 0 ||
        (Object.keys(next.outputs ?? {}).length === 0 && next.nodes.some(n => n.kind !== 'sketch' && n.kind !== 'driven-sketch'))
      ) {
        next = prefixDoc(next, next.nodes.length);
      }
      const usesLinkedAxis = next.nodes.some(node => node.kind === 'revolve' && node.axisRef && !node.suppressed);
      const candidate = linked || usesLinkedAxis ? next : prefixDoc(next, marker ?? next.nodes.length);
      evaluateFinish(candidate, () => {
        if (!commit(next)) return;
        const committed = docNow.current;
        setSketch(null);
        const sel: Selection = { ...emptySel, sketches: [at] };
        if (options?.onFinished) {
          setSelection(sel);
          options.onFinished({ empty: false, nextDoc: committed, sketchIndex: at, nextSelection: sel });
        } else if (syncedSweeps.updatedCount > 0) {
          const locale = loadStudioLocale();
          setSelection(sel);
          setToast({
            title: studioT(locale, syncedSweeps.kind === 'section' ? 'sketchToast.sweepRebuiltSection' : 'sketchToast.sweepRebuiltPath'),
            hint: studioT(locale, 'sketchToast.sweepRefineHint'),
            detail: '',
            action: {
              label: syncedSweeps.kind === 'section' ? studioT(locale, 'sessionToast.editSketchAction') : studioT(locale, 'sessionToast.editPathAction'),
              run: () => {
                setToast(null);
                editSketch(at, docNow.current, { enterPathEdit: syncedSweeps.kind !== 'section' });
              },
            },
          });
        } else if (rebound.dropped.length) {
          setToast(droppedBindingsToast(rebound.dropped));
        }
      });
      return;
    }
    // A finished sketch is a feature of its own (it remembers the body it was drawn on): picked, ready
    // for Extrude, Revolve, Pipe or Loft.
    const base = sketch.base ?? null, next = withNode(docWithParams, { ...placedNode, ...(base ? { on: base } : {}) } as SketchNode);
    const sketchIndex = next.nodes.length - 1;
    const nextSelection: Selection = { ...emptySel, sketches: [sketchIndex] };
    const finishedFitBox = shouldFitFinishedSketchOnExit({
      bodyCount: bodies.length,
      isEmpty: false,
      autoLookAtSketch,
    })
      ? (() => {
          const [min2d, max2d] = manualSketchRegion(bodies, sketch, doc.parameters);
          return computeFinishedSketchFitBox(min2d, max2d, sketch.plane);
        })()
      : null;
    const scheduleFinishedSketchFit = () => {
      if (!finishedFitBox) return;
      // Run after setSketch(null)'s queueMicrotask pre-sketch camera restore so the new profile stays framed (#700).
      globalThis.setTimeout(() => {
        viewport.current?.fit(finishedFitBox);
      }, 0);
    };
    if (sketch.association || pocketFloor) {
      evaluateFinish(next, () => {
        if (!commit(next)) return;
        const committed = docNow.current;
        setSketch(null);
        scheduleFinishedSketchFit();
        setSelection(nextSelection);
        options?.onFinished?.({ empty: false, nextDoc: committed, sketchIndex, nextSelection });
      });
      return;
    }
    if (!commit(next)) return; const committed = docNow.current; setSketch(null);
    scheduleFinishedSketchFit();
    setSelection(nextSelection);
    options?.onFinished?.({ empty: false, nextDoc: committed, sketchIndex, nextSelection });
  }, [sketch, doc, bodies, viewport, marker, commit, engine, setSketch, acceptanceScope, onFinishEmbeddedSweep]);

  const extrudeSelectedEdges = useCallback((
    kind: SketchEdgeExtrudeKind,
    onExtracted?: (outcome: { nextDoc: StudioDoc; sketchIndex: number; nextSelection: Selection }) => void,
  ): boolean => {
    if (!sketch || !canChangeDocument()) return false;
    const extracted = extractSelectedSketchEdges(sketch.shape, sketch.picked);
    if (!extracted.ok) {
      setToast({ title: studioT(loadStudioLocale(), 'sketchToast.selectSketchEdges'), hint: extracted.reason, detail: '' });
      return false;
    }
    if (extracted.chains.length > 1) {
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sketchToast.disconnectedEdgesTitle'),
        hint: studioT(locale, 'sketchToast.disconnectedEdgesHint'),
        detail: '',
      });
      return false;
    }
    const isOpenShape = sketch.shape?.kind === 'polygon' && !sketch.shape.closed;
    finishSketch({
      allowOpen: isOpenShape,
      onFinished: outcome => {
        if (outcome.empty || outcome.sketchIndex === undefined) {
          const locale = loadStudioLocale();
          setToast({
            title: studioT(locale, kind === 'surface-extrude' ? 'sketchToast.cannotExtrudeEdgeSurface' : 'sketchToast.cannotThinExtrudeEdge'),
            hint: studioT(locale, 'sketchToast.finishProfileBeforeEdgeExtrude'),
            detail: '',
          });
          return;
        }
        const nextSelection: Selection = extracted.allEdges
          ? { ...emptySel, sketches: [outcome.sketchIndex] }
          : { ...emptySel, sketchEdges: { sketch: outcome.sketchIndex, indices: [...extracted.edgeIndices] } };
        setSelection(nextSelection);
        onExtracted?.({
          nextDoc: outcome.nextDoc,
          sketchIndex: outcome.sketchIndex,
          nextSelection,
        });
      },
    });
    return true;
  }, [sketch, canChangeDocument, finishSketch, setSelection, setToast]);

  const finishError = sketch && finishRefusal?.generation === sketchGeneration.current ? finishRefusal.message : null;
  const finishOpenChainToken = sketch && finishRefusal?.generation === sketchGeneration.current ? (finishRefusal.openChainToken ?? null) : null;
  return { fitActiveSketch, currentSketchSource, makeSketchBand, editSketchBand, removeSketchBand, placeSketch, sketchToCurves, explodeSketchText, edgesToCurves, offsetSketch, editSketchOffset, removeSketchOffsetRelation, useFaceOutline, clearSketchProfile, deleteSketchSelection, trimSketch, trimSelectedEdge, dragTrim, editSketch, linkSketchInset, finishSketch, extrudeSelectedEdges, finishError, finishOpenChainToken };
}
