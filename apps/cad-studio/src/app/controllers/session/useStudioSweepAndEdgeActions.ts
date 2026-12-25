import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildOpenPathSweepDocument, buildPathPreservingSweepDocument, detachSweepToEmbeddedPath, findDependentOpenPathSweeps, isOpenPathSketchNode, readOpenPathSweepMeta, updateEmbeddedPathSweep, updateOpenPathSweepSection, type OpenPathSweepOptions, type OpenPathSweepSectionPatch } from '../../../sketch/openPathSweepBridge';
import { getSketchShapes } from '../../../sketch/sketch2dTransform';
import { translateNoticeText } from '../../../i18n/fieldsRibbonI18n';
import { prepareSketchLaunch } from '../../../sketch/sketchLaunch';
import { carrySelection, commands, refOf, type Ctx, type Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { startPicking, xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { build3DSkeletonSweepDocument, lift2DSweepPathTo3D } from '../../../skeleton/skeletonCurveBridge';
import { buildSweepFromSelectedEdges, resolveEdgeSourceSketch } from '../../selectionFirstEdgeActions';
import { build3DLineFromTwoVertices, build3DPipeFromTwoVertices, buildThreePointPlaneFromVertices, measureTwoVertices, resolveVertexPlanarFace } from '../../selectionFirstVertexActions';
import { sanitizeSelectionForBodies } from '../../tabSwitchSafety';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { sketchRegion } from '../../sketchControls';
import { countPickedSketchEdges, type SketchEdgeExtrudeKind } from '../../../sketch/sketchEdgeExtrude';
import { emptySel } from '../../studioConstants';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioSimulationAndHandles } from './useStudioSimulationAndHandles';

export interface StudioSweepAndEdgeActionsParams {
  readonly core: StudioCoreBootstrap;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly simulationAndHandles: StudioSimulationAndHandles;
}

/**
 * Selection-first edge/vertex actions, 3D skeleton lifting, embedded sweep path editing, and open-path sweep workflows.
 */
export function useStudioSweepAndEdgeActions({ core, evalAndCommits, tnpAndCommands, sketchAndGestures, simulationAndHandles }: StudioSweepAndEdgeActionsParams) {
  const {
    sketch, setPalette, setPendingSketchLaunch, docNow, setEditNode, setActive, setPreviewBodies, setSelection, setSketch, bodiesRef, viewport, doc, canChangeDocument, setToast, selection, bodies, marker, instanceSel, editNode, sketchGeneration, revision, engine, commitRef, setUndo, setBodies, setProjectedCurves, claimBodies, layout, sweepEditSeqRef, editNodeNow,
  } = core;
  const {
    skel, commit, ctx, clearSweepDraftRef,
  } = evalAndCommits;
  const {
    createSweepFromSelectedEdgesRef, createSweepFrom3DSkeletonRef, startStandaloneSweepPathEditorRef, createOpenPathSweepFromDocSketchRef,
  } = tnpAndCommands;
  const {
    sketchSession, setEmbeddedSweepSession, setPendingAutoPathEditTarget, navigationPreferences, embeddedSweepSessionRef, finishEmbeddedSweepRef,
  } = sketchAndGestures;
  const {
    dockDocked,
  } = simulationAndHandles;

  const selectedSketchEdgeCount = countPickedSketchEdges(sketch);
  const extrudePickedSketchEdges = useCallback((kind: SketchEdgeExtrudeKind) => {
    const cmd = commands.find(item => item.id === kind);
    if (!cmd) return;
    setPalette(false);
    sketchSession.sketchActions.extrudeSelectedEdges(kind, outcome => {
      setPendingSketchLaunch({
        cmd,
        empty: false,
        expectedDoc: outcome.nextDoc,
        sketchIndex: outcome.sketchIndex,
      });
    });
  }, [sketchSession.sketchActions, setPalette]);

  const openEmbeddedSweepPathEditor = useCallback(
    (sweepIndex: number) => {
      const currentDoc = docNow.current;
      const meta = readOpenPathSweepMeta(currentDoc.nodes[sweepIndex]);
      if (!meta) return;
      if (meta.pathSkeleton !== null && meta.pathSkeleton !== undefined && currentDoc.nodes[meta.pathSkeleton]?.kind === 'skeleton') {
        setEditNode(null);
        setActive(null);
        setPreviewBodies(null);
        setSelection(prev => sanitizeSelectionForBodies(prev, []));
        skel.begin(meta.pathSkeleton);
        return;
      }
      if (meta.pathSketch !== null && currentDoc.nodes[meta.pathSketch]?.kind === 'sketch') {
        sketchSession.sketchActions.editSketch(meta.pathSketch, currentDoc, { enterPathEdit: true });
        return;
      }
      if (!meta.embeddedPath) return;
      const plane = {
        origin: [...meta.embeddedPath.plane.origin] as [number, number, number],
        normal: [...meta.embeddedPath.plane.normal] as [number, number, number],
        xAxis: [...meta.embeddedPath.plane.xAxis] as [number, number, number],
      };
      const clonedShapes = JSON.parse(JSON.stringify(meta.embeddedPath.shapes)) as ReturnType<typeof getSketchShapes>[number][];
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEmbeddedSweepSession({ kind: 'edit', sweepIndex });
      const draft = startPicking(
        {
          plane,
          tool: 'select',
          shape: clonedShapes[0] ?? null,
          done: clonedShapes.slice(1),
          base: null,
        },
        'select',
      );
      setSketch(draft);
      setPendingAutoPathEditTarget(0);
      if (navigationPreferences.preferences.autoLookAtSketch) {
        const [min, max] = sketchRegion(bodiesRef.current, plane);
        viewport.current?.frameSketch(min, max, plane);
      }
    },
    [bodiesRef, docNow, navigationPreferences.preferences.autoLookAtSketch, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, skel, sketchSession.sketchActions, viewport],
  );

  const [pendingSkeletonEdit, setPendingSkeletonEdit] = useState<{
    readonly expectedDoc: StudioDoc;
    readonly skeletonIndex: number;
    readonly sweepIndex?: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingSkeletonEdit) return;
    if (doc !== pendingSkeletonEdit.expectedDoc) return;
    const { skeletonIndex: targetIdx, sweepIndex: targetSweepIdx } = pendingSkeletonEdit;
    setPendingSkeletonEdit(null);
    if (targetSweepIdx !== undefined) {
      const sweepBodyIdx = bodiesRef.current.findIndex(b => b.ref?.node === targetSweepIdx);
      if (sweepBodyIdx >= 0) {
        setSelection({ faces: [], edges: [], bodies: [sweepBodyIdx] });
      }
      return;
    }
    if (doc.nodes[targetIdx]?.kind === 'skeleton') {
      skel.begin(targetIdx);
    }
  }, [bodiesRef, doc, pendingSkeletonEdit, setSelection, skel]);

  const liftSweepPathTo3D = useCallback(
    (sweepIndex: number) => {
      if (!canChangeDocument()) return false;
      const locale = loadStudioLocale();
      const res = lift2DSweepPathTo3D(docNow.current, sweepIndex);
      if (!res.ok) {
        setToast({ title: studioT(locale, 'sessionToast.cannotLiftPath3D'), hint: res.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      const keepBodyIdx = bodiesRef.current.findIndex(b => b.ref?.node === res.sweepIndex);
      if (keepBodyIdx >= 0) {
        setSelection({ faces: [], edges: [], bodies: [keepBodyIdx] });
      }
      if (res.nextDoc !== docNow.current) {
        setPendingSkeletonEdit({ expectedDoc: res.nextDoc, skeletonIndex: res.skeletonIndex, sweepIndex: res.sweepIndex });
        commit(res.nextDoc);
      }
      setToast({
        title: studioT(locale, 'sketch.sweepBridge.liftedTitle'),
        hint: studioT(locale, 'sketch.sweepBridge.liftedHint'),
        detail: '',
        autoDismissMs: 3600,
      });
      return true;
    },
    [bodiesRef, canChangeDocument, commit, docNow, setActive, setEditNode, setPreviewBodies, setSelection, setToast],
  );

  const createSweepFromSelectedEdges = useCallback(
    (opts: OpenPathSweepOptions): boolean => {
      if (!canChangeDocument()) return false;
      const locale = loadStudioLocale();
      const built = buildSweepFromSelectedEdges(docNow.current, bodiesRef.current, selection.edges, opts);
      if (!built.ok) {
        setToast({ title: studioT(locale, 'edgeAction.pipeFailedTitle'), hint: built.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      commit(built.nextDoc);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setToast({
        title: studioT(locale, 'edgeAction.pipeCreatedTitle'),
        hint: studioT(locale, 'edgeAction.pipeCreatedHint'),
        detail: '',
        action: built.is3DPath && built.skeletonNodeIndex !== null
          ? {
              label: studioT(locale, 'pill.action.edit3DPath'),
              run: () => {
                setToast(null);
                skel.begin(built.skeletonNodeIndex!);
              },
            }
          : undefined,
      });
      return true;
    },
    [bodiesRef, canChangeDocument, commit, docNow, selection.edges, setActive, setEditNode, setPreviewBodies, setSelection, setToast, skel],
  );
  createSweepFromSelectedEdgesRef.current = createSweepFromSelectedEdges;

  const edgeSourceSketch = useMemo(() => {
    if (selection.edges.length !== 1 || selection.faces.length > 0 || selection.bodies.length > 0) return null;
    return resolveEdgeSourceSketch(doc, bodies, selection.edges[0], marker ?? undefined);
  }, [bodies, doc, marker, selection.bodies.length, selection.edges, selection.faces.length]);

  const editSelectedEdgeSourceSketch = useCallback((): boolean => {
    if (!edgeSourceSketch || !canChangeDocument()) return false;
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    sketchSession.sketchActions.editSketch(edgeSourceSketch.sketchIndex, docNow.current, { enterPathEdit: true });
    return true;
  }, [canChangeDocument, docNow, edgeSourceSketch, setActive, setEditNode, setPreviewBodies, sketchSession.sketchActions]);

  // Wave B (#175): Direct 1 / 2 / 3 Vertex spatial actions
  const vertexPlanarFace = useMemo(() => {
    if (selection.vertices?.length !== 1 || selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0) {
      return null;
    }
    return resolveVertexPlanarFace(bodies, selection.vertices[0]);
  }, [bodies, selection.bodies.length, selection.edges.length, selection.faces.length, selection.vertices]);

  const start3DSketchAtSelectedVertex = useCallback((): boolean => {
    const v = selection.vertices?.[0];
    if (!v || !canChangeDocument()) return false;
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    skel.begin(null, [v.at[0], v.at[1], v.at[2]]);
    return true;
  }, [canChangeDocument, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, skel]);

  const startHoleAtSelectedVertex = useCallback((): boolean => {
    if (!vertexPlanarFace || !canChangeDocument()) return false;
    const holeCmd = commands.find(c => c.id === 'hole');
    if (!holeCmd) return false;
    const faceSel: Selection = { faces: [vertexPlanarFace], edges: [], bodies: [] };
    const faceCtx: Ctx = { ...ctx, doc: docNow.current, bodies: bodiesRef.current, selection: faceSel };
    const avail = holeCmd.available(faceCtx);
    if (!avail.ok) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.holeNotStarted'), hint: avail.reason, detail: '' });
      return false;
    }
    setSelection(faceSel);
    setEditNode(null);
    setPreviewBodies(null);
    const values = holeCmd.defaults ? holeCmd.defaults(faceCtx) : {};
    setActive({ cmd: holeCmd, ctx: faceCtx, values, preview: 'busy' });
    return true;
  }, [bodiesRef, canChangeDocument, ctx, docNow, setActive, setEditNode, setPreviewBodies, setSelection, setToast, vertexPlanarFace]);

  const create3DLineFromSelectedVertices = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2 || !canChangeDocument()) return false;
    const built = build3DLineFromTwoVertices(docNow.current, verts[0].at, verts[1].at);
    const locale = loadStudioLocale();
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.lineFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    commit(built.nextDoc);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setToast({
      title: studioT(locale, 'inspector.vertex.lineCreated', { length: built.lengthMm }),
      hint: studioT(locale, 'inspector.vertex.lineCreatedHint'),
      detail: '',
      action: {
        label: studioT(locale, 'inspector.vertex.edit3DPath'),
        run: () => {
          setToast(null);
          skel.begin(built.skeletonNodeIndex);
        },
      },
    });
    return true;
  }, [canChangeDocument, commit, docNow, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setToast, skel]);

  const create3DPipeFromSelectedVertices = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2 || !canChangeDocument()) return false;
    const locale = loadStudioLocale();
    const built = build3DPipeFromTwoVertices(docNow.current, verts[0].at, verts[1].at, {
      profileKind: 'circle',
      diameterMm: 8,
      wallMm: 0,
    });
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.pipeFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    commit(built.nextDoc);
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setToast({
      title: studioT(locale, 'inspector.vertex.pipeCreated', { length: built.lengthMm }),
      hint: studioT(locale, 'inspector.vertex.pipeCreatedHint'),
      detail: '',
    });
    return true;
  }, [canChangeDocument, commit, docNow, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setToast]);

  const measureSelectedVerticesDistance = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 2) return false;
    const locale = loadStudioLocale();
    const m = measureTwoVertices(verts[0].at, verts[1].at);
    setToast({
      title: `${studioT(locale, 'measure.distance')}: ${m.distanceMm} mm`,
      hint: `ΔX ${m.dx} mm · ΔY ${m.dy} mm · ΔZ ${m.dz} mm`,
      detail: '',
    });
    return true;
  }, [selection.vertices, setToast]);

  const createThreePointPlaneAndSketch = useCallback((): boolean => {
    const verts = selection.vertices;
    if (!verts || verts.length !== 3 || !canChangeDocument()) return false;
    const locale = loadStudioLocale();
    const built = buildThreePointPlaneFromVertices(docNow.current, verts[0].at, verts[1].at, verts[2].at);
    if (!built.ok) {
      setToast({ title: studioT(locale, 'inspector.vertex.planeFailed'), hint: built.reason, detail: '' });
      return false;
    }
    setEditNode(null);
    setActive(null);
    setPreviewBodies(null);
    if (!commit(built.nextDoc)) return false;
    setSelection(prev => sanitizeSelectionForBodies(prev, []));
    setSketch({
      plane: built.sketchPlane,
      anchor: { kind: 'construction', offset: 0, planeRef: built.planeNodeIndex, constructionPlane: built.sketchPlane },
      tool: 'rectangle',
      shape: null,
      done: [],
      picked: [],
      editDim: null,
      base: null,
    });
    if (navigationPreferences.preferences.autoLookAtSketch) {
      const [min, max] = sketchRegion(bodiesRef.current, built.sketchPlane);
      viewport.current?.frameSketch(min, max, built.sketchPlane);
    }
    return true;
  }, [bodiesRef, canChangeDocument, commit, docNow, navigationPreferences.preferences.autoLookAtSketch, selection.vertices, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, setToast, viewport]);

  const createSweepFrom3DSkeleton = useCallback(
    (skeletonIndex: number, opts: OpenPathSweepOptions) => {
      if (!canChangeDocument()) return false;
      const built = build3DSkeletonSweepDocument(docNow.current, skeletonIndex, opts);
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotCreateSweep3D'), hint: built.reason, detail: '' });
        return false;
      }
      setEditNode(null);
      if (commit(built.nextDoc)) {
        setEditNode(built.sweepNodeIndex);
      }
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.sweep3DCreated'),
        hint: studioT(locale, 'sessionToast.sweep3DRebuildHint'),
        detail: '',
        action: {
          label: studioT(locale, 'pill.action.edit3DPath'),
          run: () => {
            setToast(null);
            skel.begin(skeletonIndex);
          },
        },
      });
      return true;
    },
    [canChangeDocument, commit, docNow, setEditNode, setSelection, setToast, skel],
  );
  createSweepFrom3DSkeletonRef.current = createSweepFrom3DSkeleton;

  const startStandaloneSweepPathEditor = useCallback(
    (defaultProfileKind: 'circle' | 'rectangle'): boolean => {
      if (!canChangeDocument()) return false;
      const launch = prepareSketchLaunch({
        command: 'sketch',
        doc: docNow.current,
        ctx,
        hasPlacedSelection: instanceSel.length > 0,
        constructionPlaneRef: editNode,
      });
      const plane = launch.ok ? launch.sketch.plane : xyPlane();
      const existingProfileSketchIndex = (() => {
        const pickedSk = selection.sketches?.length === 1 ? selection.sketches[0] : undefined;
        if (pickedSk !== undefined && docNow.current.nodes[pickedSk]?.kind === 'sketch' && !isOpenPathSketchNode(docNow.current.nodes[pickedSk])) {
          return pickedSk;
        }
        const freeClosed = docNow.current.nodes.flatMap((node, idx) =>
          node.kind === 'sketch' && !node.suppressed && !isOpenPathSketchNode(node) ? [idx] : [],
        );
        return freeClosed.length === 1 ? freeClosed[0] : undefined;
      })();
      setEditNode(null);
      setActive(null);
      setPreviewBodies(null);
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEmbeddedSweepSession({
        kind: 'create',
        defaultProfileKind,
        ...(existingProfileSketchIndex !== undefined ? { existingProfileSketchIndex } : {}),
      });
      setSketch({
        plane,
        ...(launch.ok && launch.sketch.anchor
          ? { anchor: launch.sketch.anchor }
          : { anchor: { kind: 'xy', offset: 0 } }),
        tool: 'arc',
        shape: null,
        done: [],
        picked: [],
        editDim: null,
        base: launch.ok ? launch.sketch.base : null,
      });
      if (navigationPreferences.preferences.autoLookAtSketch) {
        const [min, max] = sketchRegion(bodiesRef.current, plane);
        viewport.current?.frameSketch(min, max, plane);
      }
      return true;
    },
    [bodiesRef, canChangeDocument, ctx, docNow, editNode, instanceSel.length, navigationPreferences.preferences.autoLookAtSketch, setActive, setEditNode, setPreviewBodies, setSelection, setSketch, viewport],
  );
  startStandaloneSweepPathEditorRef.current = startStandaloneSweepPathEditor;

  const commitEmbeddedSweepFromSketch = useCallback(
    (activeSketch: SketchState, optsOverride?: OpenPathSweepOptions): boolean => {
      const session = embeddedSweepSessionRef.current;
      if (!session) return false;
      const shapes = getSketchShapes(activeSketch).filter(sh => !sh.construction);
      if (shapes.length === 0) {
        setEmbeddedSweepSession(null);
        setSketch(null);
        if (session.kind === 'create') {
          const locale = loadStudioLocale();
          setToast({ title: studioT(locale, 'sessionToast.emptySweepPathTitle'), hint: studioT(locale, 'sessionToast.emptySweepPathHint'), detail: '' });
        }
        return true;
      }
      const currentDoc = docNow.current;
      let built:
        | { readonly ok: true; readonly pathDoc: StudioDoc | null; readonly nextDoc: StudioDoc; readonly sweepIndex: number }
        | { readonly ok: false; readonly reason: string };
      if (session.kind === 'create') {
        const opts: OpenPathSweepOptions = optsOverride ?? (
          session.existingProfileSketchIndex !== undefined
            ? {
                profileKind: 'existing-sketch',
                existingProfileSketchIndex: session.existingProfileSketchIndex,
                diameterMm: 8,
                wallMm: 0,
                widthMm: 8,
                heightMm: 6,
              }
            : {
                profileKind: session.defaultProfileKind,
                diameterMm: 8,
                wallMm: 0,
                widthMm: 8,
                heightMm: 6,
              }
        );
        const res = buildPathPreservingSweepDocument(currentDoc, activeSketch.plane, shapes, opts);
        built = res.ok ? { ok: true, pathDoc: res.pathDoc, nextDoc: res.nextDoc, sweepIndex: res.sweepNodeIndex } : res;
      } else {
        const res = updateEmbeddedPathSweep(currentDoc, session.sweepIndex, activeSketch.plane, shapes);
        built = res.ok ? { ok: true, pathDoc: null, nextDoc: res.nextDoc, sweepIndex: session.sweepIndex } : res;
        if (built.ok && optsOverride) {
          const secUpdated = updateOpenPathSweepSection(built.nextDoc, session.sweepIndex, {
            profileKind: optsOverride.profileKind,
            diameterMm: optsOverride.diameterMm,
            wallMm: optsOverride.wallMm,
            widthMm: optsOverride.widthMm,
            heightMm: optsOverride.heightMm,
            existingProfileSketchIndex: optsOverride.existingProfileSketchIndex,
            twistDeg: optsOverride.twistDeg,
            scaleFactor: optsOverride.scaleFactor,
            frameLawMode: optsOverride.frameLawMode,
          });
          if (!secUpdated.ok) {
            built = secUpdated;
          } else {
            built = { ok: true, pathDoc: null, nextDoc: secUpdated.nextDoc, sweepIndex: session.sweepIndex };
          }
        }
      }
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'), hint: built.reason, detail: '' });
        return true;
      }
      const targetDoc = built.nextDoc;
      const intermediatePathDoc = built.pathDoc;
      const targetSweepIndex = built.sweepIndex;
      const expectedGen = sketchGeneration.current;
      const evalRev = revision.current++;
      void engine.part(targetDoc, evalRev, 'read').then(
        reply => {
          if (docNow.current !== currentDoc || sketchGeneration.current !== expectedGen) return;
          if (!reply.ok) {
            const locale = loadStudioLocale();
            setToast({
              ...reply.error,
              title: translateNoticeText(locale, reply.error.title),
              hint: translateNoticeText(locale, reply.error.hint),
            });
            return;
          }
          if (!commitRef.current(targetDoc, true, false, true)) return;
          // Preserve the original open path sketch as the immediate Undo target so Undo removes
          // ONLY the 3D Pipe and keeps the drawn path intact while Redo restores the Pipe (#410).
          if (intermediatePathDoc) {
            setUndo(u => [...u.slice(-49), { doc: intermediatePathDoc, marker: null }]);
          }
          setBodies(reply.bodies);
          setProjectedCurves(reply.projectedCurves ?? []);
          claimBodies.current = false;
          setEmbeddedSweepSession(null);
          setSketch(null);
          const createdBodyIdx = reply.bodies.findIndex(b => refOf(b).node === targetSweepIndex);
          setSelection(createdBodyIdx >= 0 ? { faces: [], edges: [], bodies: [createdBodyIdx] } : emptySel);
          if (layout.dockCollapsed) layout.setDockCollapsed(false);
          if (!dockDocked) layout.setDockSheet(true);
          setEditNode(targetSweepIndex);
          const locale = loadStudioLocale();
          setToast({
            title: studioT(locale, session.kind === 'create' ? 'sessionToast.sweep3DCreated' : 'sessionToast.sweep3DRebuilt'),
            hint: studioT(locale, 'sessionToast.sweep3DPathSectionHint'),
            detail: '',
            action: {
              label: studioT(locale, 'sessionToast.editPathAction'),
              run: () => {
                setToast(null);
                openEmbeddedSweepPathEditor(targetSweepIndex);
              },
            },
          });
        },
        err => {
          setToast({
            title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'),
            hint: err instanceof Error ? err.message : String(err ?? ''),
            detail: '',
          });
        },
      );
      return true;
    },
    [claimBodies, docNow, engine, openEmbeddedSweepPathEditor, revision, setBodies, setEditNode, setProjectedCurves, setSelection, setSketch, setToast, setUndo, sketchGeneration],
  );
  finishEmbeddedSweepRef.current = commitEmbeddedSweepFromSketch;

  const createOpenPathSweepFromDocSketch = useCallback(
    (pathSketchIndex: number, opts: OpenPathSweepOptions) => {
      if (!canChangeDocument()) return false;
      const currentDoc = docNow.current;
      const built = buildOpenPathSweepDocument(currentDoc, pathSketchIndex, opts);
      if (!built.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweep3DUnavailable'), hint: built.reason, detail: '' });
        return false;
      }
      if (!commit(built.nextDoc, true, false, true)) return false;
      setSelection(prev => sanitizeSelectionForBodies(prev, []));
      setEditNode(built.sweepNodeIndex);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.sweep3DCreated'),
        hint: studioT(locale, 'sessionToast.sweep3DPathSectionHint'),
        detail: '',
        action: {
          label: studioT(locale, 'sessionToast.editPathAction'),
          run: () => {
            setToast(null);
            openEmbeddedSweepPathEditor(built.sweepNodeIndex);
          },
        },
      });
      return true;
    },
    [canChangeDocument, commit, docNow, openEmbeddedSweepPathEditor, setEditNode, setSelection, setToast],
  );
  createOpenPathSweepFromDocSketchRef.current = createOpenPathSweepFromDocSketch;

  const [pendingOpenPathSweep, setPendingOpenPathSweep] = useState<{
    readonly expectedDoc: StudioDoc;
    readonly sketchIndex: number;
    readonly opts: OpenPathSweepOptions;
    readonly existingSweepIndex?: number;
  } | null>(null);
  clearSweepDraftRef.current = () => {
    setEmbeddedSweepSession(null);
    setPendingOpenPathSweep(null);
    setPendingSketchLaunch(null);
  };

  const launchOpenPathSweepFromSketch = useCallback(
    (opts: OpenPathSweepOptions) => {
      if (!sketch) return;
      setPalette(false);
      // Standalone embedded-path session -> commit directly into sweep-curve with ZERO Sketch clutter (#153)
      if (embeddedSweepSessionRef.current) {
        commitEmbeddedSweepFromSketch(sketch, opts);
        return;
      }
      const existingDep =
        sketch.editNode !== undefined
          ? findDependentOpenPathSweeps(docNow.current, sketch.editNode)[0]
          : undefined;
      sketchSession.finishSketch({
        allowOpen: true,
        onFinished: outcome => {
          if (outcome.empty || outcome.sketchIndex === undefined) return;
          setPendingOpenPathSweep({
            expectedDoc: outcome.nextDoc,
            sketchIndex: outcome.sketchIndex,
            opts,
            existingSweepIndex: existingDep?.sweepIndex,
          });
        },
      });
    },
    [commitEmbeddedSweepFromSketch, docNow, setPalette, sketch, sketchSession],
  );

  const editOpenPathSweepSection = useCallback(
    (sweepIndex: number, patch: OpenPathSweepSectionPatch) => {
      if (!canChangeDocument()) return false;
      const currentDoc = docNow.current;
      const res = updateOpenPathSweepSection(currentDoc, sweepIndex, patch);
      if (!res.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotUpdateSweepProps'), hint: res.reason, detail: '' });
        return false;
      }
      if (res.unchanged) {
        return false;
      }
      const seq = ++sweepEditSeqRef.current;
      const evalRev = revision.current++;
      // Pre-validate candidate on the dedicated `part:read` lane so concurrent `engine.evaluate`
      // calls never supersede the user's `Apply Sweep` click (#472) AND exact mass/volume are computed
      // immediately rather than returning `preview`'s null mass/volume (`---`, #516).
      void engine.part(res.nextDoc, evalRev, 'read').then(
        reply => {
          if (seq !== sweepEditSeqRef.current || docNow.current !== currentDoc) return;
          if (!reply.ok) {
            const locale = loadStudioLocale();
            setToast({
              ...reply.error,
              title: translateNoticeText(locale, reply.error.title),
              hint: translateNoticeText(locale, reply.error.hint),
            });
            return;
          }
          const wasEditingSweep = editNodeNow.current === sweepIndex;
          const prevBodies = bodiesRef.current;
          if (!commitRef.current(res.nextDoc, true, false, true)) return;
          if (wasEditingSweep) setEditNode(sweepIndex);
          setBodies(reply.bodies);
          setProjectedCurves(reply.projectedCurves ?? []);
          claimBodies.current = false;
          setSelection(sel => {
            const carried = carrySelection(sel, prevBodies, reply.bodies);
            return sel.sketchEdges && !carried.sketchEdges ? { ...carried, sketchEdges: sel.sketchEdges } : carried;
          });
          setToast({ title: studioT(loadStudioLocale(), 'sessionToast.sweepPropsUpdated'), hint: '', detail: '' });
        },
        err => {
          if (seq !== sweepEditSeqRef.current) return;
          setToast({
            title: studioT(loadStudioLocale(), 'sessionToast.cannotUpdateSweepProps'),
            hint: err instanceof Error ? err.message : String(err ?? ''),
            detail: '',
          });
        },
      );
      return true;
    },
    [bodiesRef, canChangeDocument, claimBodies, docNow, editNodeNow, engine, revision, setBodies, setEditNode, setProjectedCurves, setSelection, setToast],
  );

  const detachOpenPathSweep = useCallback(
    (sweepIndex: number) => {
      if (!canChangeDocument()) return false;
      const res = detachSweepToEmbeddedPath(docNow.current, sweepIndex);
      if (!res.ok) {
        setToast({ title: studioT(loadStudioLocale(), 'sessionToast.cannotDetachSweepPath'), hint: res.reason, detail: '' });
        return false;
      }
      const wasEditingSweep = editNodeNow.current === sweepIndex;
      if (!commit(res.nextDoc, true, false, true)) return false;
      if (wasEditingSweep) setEditNode(sweepIndex);
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'sessionToast.detachedSweepPathTitle'),
        hint: studioT(locale, 'sessionToast.detachedSweepPathHint'),
        detail: '',
      });
      return true;
    },
    [canChangeDocument, commit, docNow, editNodeNow, setEditNode, setToast],
  );

  return {
    pendingOpenPathSweep, setPendingOpenPathSweep, editOpenPathSweepSection, createOpenPathSweepFromDocSketch, selectedSketchEdgeCount, extrudePickedSketchEdges, launchOpenPathSweepFromSketch, openEmbeddedSweepPathEditor, detachOpenPathSweep, liftSweepPathTo3D, createSweepFrom3DSkeleton, createSweepFromSelectedEdges, edgeSourceSketch, editSelectedEdgeSourceSketch, vertexPlanarFace, start3DSketchAtSelectedVertex, startHoleAtSelectedVertex, create3DLineFromSelectedVertices, create3DPipeFromSelectedVertices, measureSelectedVerticesDistance, createThreePointPlaneAndSketch,
  };
}

export type StudioSweepAndEdgeActions = ReturnType<typeof useStudioSweepAndEdgeActions>;
