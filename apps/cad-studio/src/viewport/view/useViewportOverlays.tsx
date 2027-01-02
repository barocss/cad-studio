import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { Vec3 } from '@barocss/cad-model/engine';
import { toWorld } from '@barocss/cad-model/sketch';
import { Button } from '@/components/ui/button';
import type { OrbitCamera } from '../camera';
import type { EdgeRef, ThemeName, ViewRenderer, ViewState } from '../renderer';
import { modelFitArea, stageVisibleBox } from '../modelFitArea';
import { pmiSvgAnchorVisible, pmiSvgCameraKey, type PmiSvgCommit } from '../pmiSvgBounds';
import { handleLayout, type FeatureHandle } from '../gizmo';
import { gizmoMarks } from '../GizmoMarks';
import { HandleValueBox } from '../HandleValueBox';
import { InlineModelDimension } from '../../ui/InlineModelDimension';
import { SketchCornerSizeHandle } from '../SketchCornerSizeHandle';
import { RealScaleOverlay } from '../RealScaleOverlay';
import { ViewCube } from '../ViewCube';
import type { SketchBandCache } from '../sketchOverlay';
import { modelSketchSnaps, type ModelSketchSnaps } from '../modelSketchSnaps';
import type { ModelSnapTarget2D } from '../../sketch/sketch2dTransform';
import type { SketchLengthLabelLayout } from '../sketchLengthLabelLayout';
import type { ConstraintInspection } from '../../sketch/constraintInspection';
import { banding, cutting, picking, type useViewportPointerInput, type ViewportHover } from '../viewportPointerInput';
import { DEFAULT_MATE_TRIAD_ORIENTATION, type MateTriadOrientation } from '../../assembly/mateConnectorTriad';
import type { MeasureOverlay } from '../measureOverlayModel';
import type { MeasureDriveEditState, MeasurePullState, ViewportLiveProps, ViewportProps } from './viewportTypes';
import { fmtLen } from './viewportHelpers';
import { buildMeasureOverlays } from './viewportMeasureOverlay';
import type { useStudioT } from '../../i18n/StudioLocaleContext';
import type { useViewportSketchFraming } from '../useViewportSketchFraming';
import {
  buildMidModelOverlays,
  buildPostMeasureModelOverlays,
  buildPreSketchModelOverlays,
  buildTnpReviewAndTriadOverlays,
} from './viewportModelOverlays';

import { lazyNamed } from '../../app/resilientLazy';
const CanvasVectorNetworkOverlay = lazyNamed(() => import('../../ui/CanvasVectorNetworkOverlay'), 'CanvasVectorNetworkOverlay');

export interface UseViewportOverlaysArgs {
  sourceProps: ViewportProps;
  props: ViewportProps;
  propsRef: React.MutableRefObject<ViewportLiveProps>;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  camera: React.MutableRefObject<OrbitCamera>;
  renderer: React.MutableRefObject<ViewRenderer | null>;
  themeName: ThemeName;
  studioT: ReturnType<typeof useStudioT>;
  constraintInspection: ConstraintInspection | null;
  nonPickableBodies: ReadonlySet<number> | undefined;
  sketchRail: ReturnType<typeof useViewportSketchFraming>['sketchRail'];
  lengthLabelLayout: SketchLengthLabelLayout;
  pmiSvgCommit: React.MutableRefObject<PmiSvgCommit | null>;
  hover: React.MutableRefObject<ViewportHover>;
  gizmoInteracting: React.MutableRefObject<boolean>;
  turning: React.MutableRefObject<number>;
  offsetsOf: (p: ViewportProps) => ViewState['offsets'];
  renderedEdgeSelection: () => EdgeRef[];
  lookFrom: (from: Vec3) => void;
  request: () => void;
  redrawOverlay: () => void;
  input: ReturnType<typeof useViewportPointerInput>;
  activeMeasureOverlay: MeasureOverlay | null;
  measureOverlayKey: string;
  measureDriveEdit: MeasureDriveEditState | null;
  setMeasureDriveEdit: React.Dispatch<React.SetStateAction<MeasureDriveEditState | null>>;
}

export function useViewportOverlays({
  sourceProps,
  props,
  propsRef,
  canvas,
  camera,
  renderer,
  themeName,
  studioT,
  constraintInspection,
  nonPickableBodies,
  sketchRail,
  lengthLabelLayout,
  pmiSvgCommit,
  hover,
  gizmoInteracting,
  turning,
  offsetsOf,
  renderedEdgeSelection,
  lookFrom,
  request,
  redrawOverlay,
  input,
  activeMeasureOverlay,
  measureOverlayKey,
  measureDriveEdit,
  setMeasureDriveEdit,
}: UseViewportOverlaysArgs) {
  const [activeMeasurePull, setActiveMeasurePull] = useState<{ key: string; offsetVec: Vec3 } | null>(null);
  const activeMeasurePullRef = useRef<MeasurePullState | null>(null);
  const clearActiveMeasurePull = useCallback(() => {
    activeMeasurePullRef.current = null;
    setActiveMeasurePull(null);
  }, []);
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeMeasurePullRef.current) {
        clearActiveMeasurePull();
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [clearActiveMeasurePull]);

  const sketchOverlayMod = useRef<typeof import('../sketchOverlay') | null>(null);
  const [, setSketchOverlayReady] = useState(0);
  useEffect(() => {
    if (!props.sketch || sketchOverlayMod.current) return;
    let alive = true;
    void import('../sketchOverlay').then(mod => {
      sketchOverlayMod.current = mod;
      if (alive) setSketchOverlayReady(v => v + 1);
    });
    return () => { alive = false; };
  }, [props.sketch]);

  const measureDriveInputRef = useRef<HTMLInputElement | null>(null);
  const [mateTriadOrient, setMateTriadOrient] = useState<MateTriadOrientation>(DEFAULT_MATE_TRIAD_ORIENTATION);
  useEffect(() => {
    if (!props.assembleMateConnectors || props.sketch) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const lower = event.key.toLowerCase();
      if (lower === 'f') {
        event.preventDefault();
        setMateTriadOrient(prev => ({ ...prev, flipped: !prev.flipped }));
      } else if (lower === 'q') {
        event.preventDefault();
        setMateTriadOrient(prev => ({ ...prev, quarterTurns: ((prev.quarterTurns + 1) % 4) as 0 | 1 | 2 | 3 }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [props.assembleMateConnectors, props.sketch]);

  /** The band's derived outline, recomputed only when the band or the shapes change. */
  const bandCache = useRef<SketchBandCache | null>(null);
  const overlayModelSnapCache = useRef<{ cache: ModelSketchSnaps | null; targets: readonly ModelSnapTarget2D[] }>({
    cache: null,
    targets: [],
  });

  const { drag, gizmoHot, valueBox, sketchDraft, direct3dPullOut, twoPointHover, bezierDraft, ellipseDraft, carc, liveShape, toolView, projector } = input.overlay;

  // Overlay: sketch preview, dimension labels and the move gizmo, projected each frame.
  /** G24 on WebGL2 (no engine labels): each annotation text at its point, facing the eye, in the SVG overlay. */
  const pmiSvg = (items: PmiSvgCommit['items'], selected: string | null) => {
    const c = canvas.current; if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight, texts: React.ReactNode[] = [];
    const r = renderer.current; if (!r || r.setOverlayLabels) return null;
    const owner = { items, renderer: r, canvas: c, cameraKey: pmiSvgCameraKey(camera.current, c) };
    let committed: PmiSvgCommit | null = null;
    for (const [ai, a] of items.entries()) for (const [k, t] of a.texts.entries()) {
      if (!t.text.trim() || !pmiSvgAnchorVisible(t.at, camera.current)) continue;
      const q = camera.current.project(t.at as Vec3, w, h);
      if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) continue;
      texts.push(<text data-pmi-id={a.id} data-pmi-item={ai} data-pmi-text={k} key={a.id + ':' + k} x={q[0]} y={q[1]} textAnchor={t.align} className={'pmi-text' + (a.id === selected ? ' sel' : '')}>{t.text}</text>);
    }
    return <svg ref={element => {
      if (element) { committed = { ...owner, element }; pmiSvgCommit.current = committed; }
      else if (pmiSvgCommit.current === committed) pmiSvgCommit.current = null;
    }} className="vp-overlay pmi" width={w} height={h} aria-hidden="true">{texts}</svg>;
  };

  const overlay = () => {
    /** The overlay lines are the engine's (G7): only their labels, points and texts stay SVG. */
    const engineLines = !!renderer.current?.setOverlayLines;
    const c = canvas.current; if (!c) return null;
    const w = c.clientWidth, h = c.clientHeight; const cam = camera.current;
    const items: React.ReactNode[] = [];

    const errorCallout = buildPreSketchModelOverlays({
      props,
      cam,
      c,
      w,
      h,
      studioT,
      gizmoInteracting,
      hover,
      offsetsOf,
      renderedEdgeSelection,
      items,
    });

    const sk = props.sketch;
    const workArea = sk?.editDim ? modelFitArea(c) : undefined;
    const dimensionArea = sk?.editDim ? workArea ? {
      x: workArea.left * w, y: workArea.top * h,
      width: (workArea.right - workArea.left) * w, height: (workArea.bottom - workArea.top) * h,
    } : { x: 4, y: 4, width: w - 8, height: h - 8 } : undefined;
    const pointDrag = input.pointDragPreview(sk);
    const pointDragDone = input.pointDragDonePreview(sk);
    const skForOverlay = sk && pointDragDone && sk.done
      ? { ...sk, done: sk.done.map((item, idx) => (idx === pointDragDone.doneIndex ? pointDragDone.shape : item)) }
      : sk;
    const inspection = constraintInspection?.owner === sk && drag.current.mode !== 'spline' && !pointDrag && !pointDragDone ? constraintInspection : null;
    const cornerHandle = sk?.tool === 'select' && !sk.editDim && sk.shape?.kind === 'polygon' &&
      inspection?.target === 'corner' && props.constraintInspection
      ? <SketchCornerSizeHandle draft={inspection} source={sk.shape} store={props.constraintInspection}
        project={point => {
          const [x, y] = cam.project(toWorld(sk.plane, point), w, h);
          return [x, y];
        }}
        pointUnderPointer={event => input.sketchPointFromClient(event, sk.plane)} /> : null;
    const reference = props.sketchSnaps?.twoPoint.read();
    const extension = props.sketchSnaps?.extension.read(sk);
    const referenceHit = reference?.preview ? { at: reference.preview, kind: 'calculated' as const }
      : reference?.picking && twoPointHover.current?.points === reference.points ? twoPointHover.current.hit : null;
    const editor = sk && skForOverlay && sketchOverlayMod.current ? sketchOverlayMod.current.drawSketchOverlay({
      sk: skForOverlay, shape: pointDrag ?? (drag.current.mode === 'spline' ? liveShape.current : skForOverlay.shape), cam, w, h, rail: sketchRail.current, dimensionArea,
      draft: reference ? { cursor: referenceHit?.at ?? null, snap: referenceHit } : sketchDraft.current, bezierPoles: bezierDraft.current.poles, ellipse: ellipseDraft.current, centreArc: carc.current,
      extensionGuide: extension?.stage === 'guide' ? extension.guide : undefined,
      pathGap: props.pathGap?.read(sk) ?? undefined,
      circleChord: props.circleChord?.read(sk) ?? undefined,
      overlaidLine: props.overlaidLine,
      openEnds: props.openEnds,
      dragTrim: input.dragTrimPreview(),
      inspected: inspection?.target === 'row' ? inspection.entry.involves
        : inspection?.target === 'mobility' ? [inspection.entity] : undefined,
      constraintComparison: inspection?.target === 'comparison' && inspection.result.ok ? inspection.result.display : undefined,
      cornerPreview: inspection?.target === 'corner' ? {
        corners: inspection.corners, shape: 'display' in inspection.result && inspection.result.display !== sk.shape
          ? inspection.result.display : undefined,
      } : undefined,
      bandCache, picking: picking(sk), cutting: cutting(sk), banding: banding(sk), pointDragging: Boolean(pointDrag || pointDragDone), parameters: props.sketchParameters,
      doc: props.modelDimDoc,
      ...(() => {
        const extraParameters: Record<string, number> = {};
        const extraExpressions: Record<string, string> = {};
        for (const item of [...(sk.done ?? []), ...(sk.shape ? [sk.shape] : [])]) {
          for (const [k, v] of Object.entries(item.pendingParams ?? {})) {
            extraParameters[k] = v.value;
            if (v.expr) extraExpressions[k] = v.expr;
          }
        }
        return { extraParameters, extraExpressions };
      })(),
      quickDrawActive: Boolean(props.quickDrawActive),
      stabilityTone: props.sketchStabilityTone,
      lengthLabelLayout, items,
      dimensions: { onDimClick: props.onDimClick, onDimEdit: props.onDimEdit, onDimCommit: props.onDimCommit, onRemoveConstraint: props.onRemoveConstraintGlyph },
    }) : null;

    buildMidModelOverlays({
      props,
      propsRef,
      cam,
      w,
      h,
      engineLines,
      hover,
      mateTriadOrient,
      studioT,
      items,
    });

    const { measureDriveControl, pinnedMeasureControls } = buildMeasureOverlays({
      props,
      cam,
      w,
      h,
      studioT,
      activeMeasureOverlay,
      measureOverlayKey,
      direct3dPullOut,
      measureDriveEdit,
      setMeasureDriveEdit,
      measureDriveInputRef,
      activeMeasurePull,
      setActiveMeasurePull,
      activeMeasurePullRef,
      redrawOverlay,
      items,
    });

    buildPostMeasureModelOverlays({
      sourceProps,
      props,
      cam,
      w,
      h,
      engineLines,
      themeName,
      renderer,
      drag,
      toolView,
      projector,
      offsetsOf,
      studioT,
      items,
    });

    // The gizmo and feature handles, and while one is dragged what the drag means.
    // Cursor-anchored inline gizmo numeric input (#160, #432):
    // Hidden while actively dragging (live drag readout pill next to arrow shows the value) and parked
    // cleanly at the handle tip on click/release so users can type exact mm/deg values with Enter/Esc.
    // When parked with HandleValueBox visible, suppress the redundant hover dim-chip for that handle (#432).
    const vb = valueBox.current;
    const isSmartTransition = !!vb && vb.id.startsWith('smart-');
    const sameOwner = (hd: FeatureHandle) =>
      !!vb && ((hd.id === vb.id && hd.owner === vb.owner) || (isSmartTransition && !!hd.editing && !!hd.onType && !hd.plane));
    const mine = (hd: FeatureHandle) => sameOwner(hd) && !!hd.editing;
    const draggingHandle = drag.current.mode === 'gizmo' && drag.current.hit?.kind === 'handle'
      ? props.handles?.[drag.current.hit.index]
      : undefined;
    const liveDragBox = draggingHandle && draggingHandle.onType && !draggingHandle.plane ? draggingHandle : undefined;
    const settledBox = !drag.current.mode && vb ? props.handles?.find(hd => mine(hd) && hd.onType && !hd.plane) : undefined;
    const activeEditingHandle = !drag.current.mode
      ? props.handles?.find(hd => !!hd.editing && !!hd.onType && !hd.plane && !/:p[xyz]$/.test(hd.id))
      : undefined;
    if (isSmartTransition && settledBox) {
      valueBox.current = { id: settledBox.id, owner: settledBox.owner, focus: true };
    }
    const boxed = liveDragBox ?? settledBox ?? activeEditingHandle;
    if (vb && !boxed && !isSmartTransition && !props.handles?.some(sameOwner)) valueBox.current = null;
    const boxedAt: [number, number] | null = boxed
      ? (liveDragBox ? [drag.current.x, drag.current.y] : handleLayout(boxed, projector()).to)
      : null;
    const boxedVal = liveDragBox ? (drag.current.value ?? liveDragBox.value) : (boxed?.value ?? 0);
    const shouldFocus = !liveDragBox && (Boolean(vb?.focus) || Boolean(activeEditingHandle));
    const hudAvoidRect = (() => {
      if (!c) return null;
      const hudEl = c.closest('.stage')?.querySelector<HTMLElement>('.hud');
      if (!hudEl) return null;
      const hr = hudEl.getBoundingClientRect();
      if (hr.width <= 0 || hr.height <= 0) return null;
      const cr = c.getBoundingClientRect();
      return {
        left: hr.left - cr.left,
        top: hr.top - cr.top,
        right: hr.right - cr.left,
        bottom: hr.bottom - cr.top,
      };
    })();
    const valueEditor = boxed && boxedAt
      ? <HandleValueBox key={boxed.id} label={boxed.label} value={boxedVal} unit={boxed.unit ?? ''} at={boxedAt} width={w} height={h} bounds={stageVisibleBox(c)} avoidRect={hudAvoidRect} autoFocus={shouldFocus} dragging={!!liveDragBox} onType={boxed.onType!} onConfirm={() => { valueBox.current = null; }} />
      : null;
    if (props.gizmo || props.handles?.length) {
      const g = drag.current.mode === 'gizmo' ? drag.current : null, hit = g?.hit;
      const readout = !g || !hit ? null : { at: [g.x, g.y] as [number, number], text: hit.kind === 'handle' ? (props.handles?.[hit.index] ? (() => {
        const hd = props.handles![hit.index];
        // Sync live drag readout pill with exact clamped Dock/preview value (`hd.value`), while preserving signed negative-flip labels (`Cut X mm`) (#168).
        const rawVal = g.value ?? g.start ?? 0;
        const shownVal =
          hd.editing && Number.isFinite(hd.value) && !(rawVal < 0 && hd.value > 0)
            ? hd.value
            : rawVal;
        return `${hd.label} ${hd.format(shownVal)}${hd.plane ? ', ' + hd.format(g.value2 ?? g.start2 ?? 0) : ''}`;
      })() : '')
        : hit.kind === 'move' ? `Δ${'XYZ'[hit.axis]} ${fmtLen(g.delta?.[hit.axis] ?? 0)} mm`
        : hit.kind === 'move-along' ? `Δ${g.gizmo?.moveAlong?.label ?? ''} ${fmtLen(g.value ?? 0)} mm`
        : hit.kind === 'turn-along' ? `${g.gizmo?.turnAlong?.label ?? ''} ${fmtLen(g.degrees ?? 0)}°`
        : hit.kind === 'turn-ring' ? (() => {
          const ring = props.gizmo?.turnRings?.[hit.index] ?? g.gizmo?.turnRings?.[hit.index];
          const deg = ring?.style === 'draft-knob' && ring.valueDeg !== undefined ? ring.valueDeg : (g.degrees ?? 0);
          return `${ring?.label ?? ''} ${fmtLen(deg)}°`;
        })()
        : hit.kind === 'plane' ? hit.axes.map(a => `Δ${'XYZ'[a]} ${fmtLen(g.delta?.[a] ?? 0)}`).join('  ') + ' mm'
        : hit.kind === 'scale'
          ? (props.gizmo?.scaleMode === 'non-uniform' && hit.axis !== null
              ? `${'XYZ'[hit.axis]} × ${String(Math.round((g.factor ?? 1) * 100) / 100)}`
              : `relative × ${String(Math.round((g.factor ?? 1) * 100) / 100)}`)
          : `${'XYZ'[hit.axis]} ${fmtLen(g.degrees ?? 0)}°` };
      // Suppress redundant hover dim-chip when HandleValueBox is already open beside that parked handle (#432).
      const hotForMarks = !g && !liveDragBox && boxed && gizmoHot.current?.kind === 'handle'
        && props.handles?.[gizmoHot.current.index]?.id === boxed.id
        ? null
        : (g ? hit ?? null : gizmoHot.current);
      // (The readout chip stays inside the part of the canvas not under the docked panel.)
      const shows = !!readout || !!hotForMarks || Boolean(props.gizmo?.patternGuide || props.gizmo?.linearPatternGuide || props.gizmo?.curvePatternGuide);
      items.push(...gizmoMarks(props.gizmo, props.handles ?? [], projector(), hotForMarks, readout, g?.hit ? { hit: g.hit, degrees: g.degrees } : null, shows ? stageVisibleBox(c) : null));
    }

    const { basis, isQuadSplit } = buildTnpReviewAndTriadOverlays({
      props,
      propsRef,
      cam,
      c,
      w,
      h,
      items,
    });

    const editingModelDim = !sk && props.modelDimEdit && props.modelDims
      ? props.modelDims.find(d => d.sketchIndex === props.modelDimEdit!.sketchIndex && d.key === props.modelDimEdit!.key)
      : undefined;
    const rawModelDimPoint = editingModelDim ? cam.project(editingModelDim.anchor, w, h) : null;
    const modelDimPoint: [number, number] | null = (() => {
      if (!editingModelDim || !rawModelDimPoint || !rawModelDimPoint.every(Number.isFinite)) return null;
      const chipW = Math.max(40, editingModelDim.text.length * 7.6 + 16), chipH = 22;
      const chipX = rawModelDimPoint[0];
      let chipY = rawModelDimPoint[1];
      if (chipY + chipH / 2 > h - 136 && chipX - chipW / 2 < 360) {
        chipY = Math.max(chipH / 2 + 16, h - 142 - chipH / 2);
      }
      return [chipX, chipY];
    })();
    const modelFitBox = editingModelDim ? modelFitArea(c) : null;
    const modelDimArea = modelFitBox
      ? {
          x: Math.max(8, modelFitBox.left * w),
          y: Math.max(8, modelFitBox.top * h),
          width: Math.max(120, (modelFitBox.right - modelFitBox.left) * w),
          height: Math.max(80, (modelFitBox.bottom - modelFitBox.top) * h),
        }
      : { x: 8, y: 8, width: Math.max(120, w - 16), height: Math.max(80, h - 16) };
    const modelDimEditor = editingModelDim && modelDimPoint && modelDimPoint.every(Number.isFinite) ? (
      <InlineModelDimension
        key={editingModelDim.id}
        callout={editingModelDim}
        at={[modelDimPoint[0], modelDimPoint[1]]}
        area={modelDimArea}
        parameters={props.modelDimParams}
        doc={props.modelDimDoc}
        error={props.modelDimEdit?.error ?? null}
        onCommit={(raw, promotions) => props.onCommitModelDim?.(editingModelDim, raw, promotions)}
        onCancel={() => props.onCancelModelDim?.()}
      />
    ) : null;
    const modelSnapTargets: readonly ModelSnapTarget2D[] = (() => {
      if (!sk || !props.canvasVectorNetwork) return [];
      const prevCache = overlayModelSnapCache.current.cache;
      const nextCache = modelSketchSnaps(
        prevCache,
        props.bodies,
        nonPickableBodies ?? props.hiddenBodies,
        sk.plane,
        props.sketchSnaps?.crossingBodies,
      );
      if (nextCache === prevCache) {
        return overlayModelSnapCache.current.targets;
      }
      const nextTargets: ModelSnapTarget2D[] = [
        ...nextCache.points.map(sp => ({ point: [sp.at[0], sp.at[1]] as [number, number], kind: sp.kind })),
        ...nextCache.crossings.map(sp => ({ point: [sp.at[0], sp.at[1]] as [number, number], kind: sp.kind })),
      ];
      overlayModelSnapCache.current = { cache: nextCache, targets: nextTargets };
      return nextTargets;
    })();
    const canvasVnOverlay = sk && props.canvasVectorNetwork ? (
      <Suspense key="canvas-vn-suspense" fallback={null}>
        <CanvasVectorNetworkOverlay
          key="canvas-vn"
          sketch={sk}
          activeMode={props.canvasVectorNetwork.activeMode}
          snapStep={props.canvasVectorNetwork.snapStep}
          symmetryAxis={props.canvasVectorNetwork.symmetryAxis}
          selectedShapeIndices={props.canvasVectorNetwork.selectedShapeIndices}
          hoveredShapeIndex={props.canvasVectorNetwork.hoveredShapeIndex}
          onChangeSelectedShapes={props.canvasVectorNetwork.onChangeSelectedShapes}
          toolLocked={props.canvasVectorNetwork.toolLocked}
          onToggleToolLocked={props.canvasVectorNetwork.onToggleToolLocked}
          centerRectangleMode={props.canvasVectorNetwork.centerRectangleMode}
          onChangeCenterRectangleMode={props.canvasVectorNetwork.onChangeCenterRectangleMode}
          instantSizingIndex={props.canvasVectorNetwork.instantSizingIndex}
          onClearInstantSizing={props.canvasVectorNetwork.onClearInstantSizing}
          autoPathEditTarget={props.canvasVectorNetwork.autoPathEditTarget}
          onConsumeAutoPathEdit={props.canvasVectorNetwork.onConsumeAutoPathEdit}
          diagnostics={props.canvasVectorNetwork.diagnostics}
          focusedDiagnosticId={props.canvasVectorNetwork.focusedDiagnosticId}
          onApplyDiagnosticRepair={props.canvasVectorNetwork.onApplyDiagnosticRepair}
          regionShadeEnabled={props.canvasVectorNetwork.regionShadeEnabled}
          onToggleRegionShade={props.canvasVectorNetwork.onToggleRegionShade}
          extrudePreview={props.canvasVectorNetwork.extrudePreview}
          onToggleExtrudePreview={props.canvasVectorNetwork.onToggleExtrudePreview}
          onFinishSketch={props.canvasVectorNetwork.onFinishSketch}
          onFinishAndExtrude={props.canvasVectorNetwork.onFinishAndExtrude}
          onChangeExtrudePreview={props.canvasVectorNetwork.onChangeExtrudePreview}
          onApplyExtrudePreview={props.canvasVectorNetwork.onApplyExtrudePreview}
          onCloseExtrudePreview={props.canvasVectorNetwork.onCloseExtrudePreview}
          spacePanActive={props.spacePanActive}
          parameters={props.sketchParameters}
          bodies={props.bodies}
          hiddenBodies={nonPickableBodies ?? props.hiddenBodies}
          selection3D={props.selection}
          onDeclareParameter={props.canvasVectorNetwork.onDeclareParameter}
          fileName={props.canvasVectorNetwork.fileName}
          modelSnapTargets={modelSnapTargets}
          onChangeMode={props.canvasVectorNetwork.onChangeMode}
          onChangeSymmetryAxis={props.canvasVectorNetwork.onChangeSymmetryAxis}
          onTriggerTraceImage={props.canvasVectorNetwork.onTriggerTraceImage}
          onOpenParametricProfile={props.canvasVectorNetwork.onOpenParametricProfile}
          onSelectSketchTool={props.canvasVectorNetwork.onSelectSketchTool}
          onToggleConstruction={props.canvasVectorNetwork.onToggleConstruction}
          onClearProfile={props.canvasVectorNetwork.onClearProfile}
          onCycleSnapStep={props.canvasVectorNetwork.onCycleSnapStep}
          onUpdateSketch={props.canvasVectorNetwork.onUpdateSketch}
          onCommitSketchHistory={props.canvasVectorNetwork.onCommitSketchHistory}
          onNotify={props.canvasVectorNetwork.onNotify}
          width={w}
          height={h}
          project={pt => {
            const [x, y] = cam.project(toWorld(sk.plane, pt), w, h);
            return [x, y] as const;
          }}
          unproject={(clientX, clientY) => input.sketchPointFromClient({ clientX, clientY }, sk.plane)}
          onWheelPassthrough={event => input.canvasHandlers.onWheel(event as unknown as React.WheelEvent<HTMLCanvasElement>)}
          onPointerPassthrough={{
            onPointerDown: event => input.canvasHandlers.onPointerDown(event as unknown as React.PointerEvent<HTMLCanvasElement>),
            onPointerMove: event => input.canvasHandlers.onPointerMove(event as unknown as React.PointerEvent<HTMLCanvasElement>),
            onPointerUp: event => input.canvasHandlers.onPointerUp(event as unknown as React.PointerEvent<HTMLCanvasElement>),
          }}
        />
      </Suspense>
    ) : null;
    const splitAxisBar = !sk && props.gizmo?.axisBar ? (() => {
      const axisBar = props.gizmo!.axisBar!;
      const [ox, oy] = cam.project(props.gizmo!.origin, w, h);
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
      const box = stageVisibleBox(c);
      const pillW = 164;
      const pillH = 30;
      const visLeft = Math.max(0, box?.left ?? 0) + 12;
      const visRight = Math.min(w, box?.right ?? w) - 12;
      const visTop = Math.max(0, box?.top ?? 0) + 12;
      const visBottom = Math.min(h, box?.bottom ?? h) - 12;
      const left = Math.min(Math.max(visLeft, ox - pillW / 2), Math.max(visLeft, visRight - pillW));
      const top = Math.min(Math.max(visTop, oy + 32), Math.max(visTop, visBottom - pillH));
      const options = [
        { axis: 'x' as const, label: 'X' },
        { axis: 'y' as const, label: 'Y' },
        { axis: 'z' as const, label: 'Z' },
        { axis: 'n' as const, label: studioT('viewport.splitGizmo.any') },
      ];
      return (
        <div
          key="split-gizmo-axis-bar"
          data-split-gizmo-axis-bar="true"
          role="group"
          aria-label={studioT('viewport.splitGizmo.axisGroup')}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          style={{ left: `${left}px`, top: `${top}px` }}
          className="pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-popover/95 p-0.5 shadow-md backdrop-blur-sm"
        >
          {options.map(opt => {
            const isActive = axisBar.activeAxis === opt.axis;
            return (
              <Button
                key={opt.axis}
                type="button"
                variant="ghost"
                size="xs"
                data-split-gizmo-axis={opt.axis}
                aria-pressed={isActive}
                onClick={() => axisBar.onSelectAxis(opt.axis)}
                className={
                  isActive
                    ? 'h-6 min-w-[30px] rounded-full border border-primary bg-primary/15 px-2 text-xs font-semibold text-foreground hover:bg-primary/20'
                    : 'h-6 min-w-[30px] rounded-full border border-transparent px-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      );
    })() : null;
    const mirrorPlaneBar = !sk && props.gizmo?.mirrorPlaneBar ? (() => {
      const planeBar = props.gizmo!.mirrorPlaneBar!;
      const [ox, oy] = cam.project(props.gizmo!.origin, w, h);
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
      const box = stageVisibleBox(c);
      const pillW = 136;
      const pillH = 30;
      const visLeft = Math.max(0, box?.left ?? 0) + 12;
      const visRight = Math.min(w, box?.right ?? w) - 12;
      const visTop = Math.max(0, box?.top ?? 0) + 12;
      const visBottom = Math.min(h, box?.bottom ?? h) - 12;
      const left = Math.min(Math.max(visLeft, ox - pillW / 2), Math.max(visLeft, visRight - pillW));
      const anchorTopY = boxed && boxedAt ? Math.min(oy, boxedAt[1]) : oy;
      const top = Math.min(Math.max(visTop, anchorTopY - pillH - 24), Math.max(visTop, visBottom - pillH));
      const options = [
        { plane: 'yz' as const, label: 'YZ' },
        { plane: 'xz' as const, label: 'XZ' },
        { plane: 'xy' as const, label: 'XY' },
      ];
      return (
        <div
          key="mirror-gizmo-plane-bar"
          data-mirror-plane-bar="true"
          role="group"
          aria-label={studioT('viewport.mirrorGizmo.planeGroup')}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          style={{ left: `${left}px`, top: `${top}px` }}
          className="pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full border border-border/80 bg-popover/95 p-0.5 shadow-md backdrop-blur-sm"
        >
          {options.map(opt => {
            const isActive = planeBar.activePlane === opt.plane;
            return (
              <Button
                key={opt.plane}
                type="button"
                variant="ghost"
                size="xs"
                data-mirror-plane={opt.plane}
                aria-pressed={isActive}
                onClick={() => planeBar.onSelectPlane(opt.plane)}
                className={
                  isActive
                    ? 'h-6 min-w-[34px] rounded-full border border-primary bg-primary/15 px-2 text-xs font-semibold text-foreground hover:bg-primary/20'
                    : 'h-6 min-w-[34px] rounded-full border border-transparent px-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                }
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      );
    })() : null;
    return <><svg className="vp-overlay" width={w} height={h} aria-hidden="true">{items}</svg>{canvasVnOverlay}{editor}{valueEditor}{splitAxisBar}{mirrorPlaneBar}{modelDimEditor}{measureDriveControl}{pinnedMeasureControls}{cornerHandle}{errorCallout}
      {!propsRef.current.render && !isQuadSplit && (
        <RealScaleOverlay
          camera={cam}
          viewportWidthPx={w}
          viewportHeightPx={h}
          visible={Boolean(props.showRealScaleOverlay)}
          referenceSilhouette={props.realScaleReference ?? 'none'}
        />
      )}
      {!propsRef.current.sketch && !isQuadSplit && <ViewCube right={basis.right} up={basis.up} forward={basis.forward} onLook={lookFrom} onOrbit={(dx, dy) => { ++turning.current; camera.current.orbit(dx, dy); propsRef.current.onUserCameraInteract?.(); request(); }} />}</>;
  };

  const drawOverlay = () => (
    <>
      {overlay()}
      {!renderer.current?.setOverlayLabels && !!props.annotations?.length && pmiSvg(props.annotations, props.annotationSelected ?? null)}
    </>
  );

  return { drawOverlay };
}
