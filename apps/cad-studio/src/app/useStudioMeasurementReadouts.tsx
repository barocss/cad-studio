import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { SilentLazyBoundary, lazyNamed } from './resilientLazy';
import { measureBetween, type MeasurePick, type MeasureResult } from '@barocss/cad-model/app';
import { bodyKeyFor, type BodyRef, type DrivenDimensionSpec, type StudioDoc } from '@barocss/cad-model/doc';
import { setDrivenDimension } from '@barocss/cad-model/engine';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { ProjectStore } from '../storage/store';
import { measurementLineFor, type useLiveMeasurement } from '../state/useLiveMeasurement';
import { usePinnedFaceReadout, usePinnedFaceSession } from '../state/usePinnedFaceMeasurement';
import { usePinnedMass } from '../state/usePinnedMass';
const MeasurementInspector = lazyNamed(() => import('../ui/MeasurementInspector'), 'MeasurementInspector');
const PinnedMeasurement = lazyNamed(() => import('../ui/MeasurementInspector'), 'PinnedMeasurement');
const MeshCircleInspector = lazyNamed(() => import('../ui/MeshCircleInspector'), 'MeshCircleInspector');
const PinnedMassControls = lazyNamed(() => import('../ui/PinnedMassControls'), 'PinnedMassControls');
import type { MeasurePickFilter } from '../ui/measurePickHint';
import { advanceMeasureTargetsBodyKey, captureMeasureTarget, type MeasureTarget } from './measureTargets';
import { buildMeasurementAttachment, type MeasurementChatAttachment } from '../chat/viewportHandoff';
import { useMeshCircleMeasurement, type MeshCircleHit, type MeshCircleMode } from './useMeshCircleMeasurement';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import {
  applyCircleDiameterDrive,
  applyEdgeLengthDrive,
  applyParallelFaceDriveOffset,
  buildMeasureOverlay,
  buildSingleEntityMeasureOverlay,
  resolveParallelFaceDrivePlan,
  resolvePrimaryMeasuredDistance,
  type MeasureDiameterOverlay,
  type MeasureDistanceOverlay,
  type MeasureEdgeLengthOverlay,
  type MeasureOverlay,
} from '../viewport/measureOverlayModel';
import {
  buildMeasuredDistanceTranslateDoc,
  computeMeasuredBodyTranslation,
  parseMeasureDistanceExpression,
  resolveMeasuredBodyDriveTarget,
} from './applyMeasuredDrivingDistance';
import {
  addPinnedMeasureDimension,
  clearPinnedMeasureDimensions,
  pinnedMeasurePairKey,
  refreshPinnedMeasureDimensions,
  removePinnedMeasureDimension,
  setPinnedMeasureExpression,
  togglePinnedMeasureVisibility,
  updatePinnedMeasureOffset,
  type PinnedMeasureDimension,
} from './pinnedMeasureDimensions';
import type { Vec3 } from '@barocss/cad-model/engine';

export function useStudioMeasurementSession(generation: number, worker: number, project: ProjectStore | null) {
  // A null target list means the measurement tool is closed.
  const [measure, setMeasure] = useState<MeasureTarget[] | null>(null);
  const [pinnedDims, setPinnedDims] = useState<readonly PinnedMeasureDimension[]>([]);
  const meshCirclePick = useRef<((hit: MeshCircleHit) => boolean) | null>(null);
  const [measurementFocus, setMeasurementFocus] = useState(false);
  const measureNativeReady = useRef(false);
  const pinnedFaces = usePinnedFaceSession(generation, worker, project);
  useEffect(() => {
    setPinnedDims([]);
  }, [generation, worker, project]);
  return {
    generation, worker, project, measure, setMeasure, pinnedDims, setPinnedDims, meshCirclePick, measurementFocus, setMeasurementFocus,
    measureNativeReady, pinnedFaces, clearPinnedFaces: pinnedFaces.clear,
  };
}

interface MeasurementReadouts {
  session: ReturnType<typeof useStudioMeasurementSession>;
  model: {
    doc: StudioDoc;
    bodies: readonly BodyResult[];
    liveBodies?: readonly BodyResult[];
    dragTransforms?: ReadonlyMap<number, Float64Array> | null;
    isCurrent(): boolean;
  };
  live: ReturnType<typeof useLiveMeasurement>;
  view: { showActive: boolean; showPin: boolean; nativeReady: boolean; meshCircleReady: boolean; pickFilter: MeasurePickFilter };
  mass: { show: boolean; idle: boolean; current: boolean; canPin: boolean; selected: readonly number[]; material: string };
  onSaveDrivenDimension?(name: string, spec: DrivenDimensionSpec): void;
  onPromoteMeasuredVariable?(name: string, value: number, label: string): { ok: true } | { error: string };
  onSendMeasurementToAi?(attachment: MeasurementChatAttachment): void;
  onDriveParallelFace?(nextDoc: StudioDoc, targetMm: number): boolean;
  onApplyDrivingDistance?(nextDoc: StudioDoc, targetMm: number, bodyLabel: string): boolean;
}

export interface Direct3dPullOutHit {
  readonly edge: { readonly body: number; readonly edge: number } | null;
  readonly face: { readonly body: number; readonly face: number } | null;
  readonly vertex?: { readonly body: number; readonly at: Vec3 };
  readonly allowFacePair?: boolean;
}

export type Direct3dPullOutSession =
  | {
      readonly kind: 'single-edge';
      readonly target: MeasureTarget;
      readonly overlay: MeasureEdgeLengthOverlay | MeasureDiameterOverlay;
    }
  | {
      readonly kind: 'two-target';
      readonly targets: readonly [MeasureTarget, MeasureTarget];
      readonly measured: MeasureResult;
      readonly approximate: boolean;
      readonly overlay: MeasureDistanceOverlay;
      readonly driveTargetBodyRef?: BodyRef | null;
      readonly driveTargetBodyLabel?: string;
      readonly canDriveDistance: boolean;
      readonly fallbackNormal?: Vec3;
    };

/** Keep session-owned measurement tools and overlays bound to the displayed model. */
export function useStudioMeasurementReadouts({ session, model, live, view, mass, onSaveDrivenDimension, onPromoteMeasuredVariable, onSendMeasurementToAi, onDriveParallelFace, onApplyDrivingDistance }: MeasurementReadouts) {
  const { generation, worker, project, measure, setMeasure, pinnedDims, setPinnedDims, pinnedFaces, meshCirclePick, measureNativeReady } = session;
  const { doc, bodies, liveBodies, dragTransforms, isCurrent } = model;
  const massSession = useMemo(() => ({}), [generation, worker, project]);
  const massPin = usePinnedMass({ session: massSession, doc, bodies, current: mass.current,
    canPin: mass.canPin, selected: mass.selected, material: mass.material });

  const meshSession = useMemo(() => ({}), [worker, generation, project]);
  const meshCircle = useMeshCircleMeasurement(doc, bodies, meshSession, measure !== null, view.meshCircleReady);
  meshCirclePick.current = meshCircle.pick;
  measureNativeReady.current = view.nativeReady;
  const pinnedReadout = usePinnedFaceReadout({ session: pinnedFaces, doc, bodies, ready: view.nativeReady,
    picks: live.picks, targetCount: measure?.length,
    isCurrent: () => measureNativeReady.current && isCurrent(), stopMeasuring: () => setMeasure(null) });

  const close = () => setMeasure(null);
  const changeCircle = (circle: MeshCircleMode, targets: MeasureTarget[] | null) => {
    meshCircle.choose(circle);
    setMeasure(targets);
  };
  const hasActiveMeasurement = Boolean(view.showActive && measure);
  const showPinnedMass = Boolean(mass.show && (massPin.pinned || mass.idle));
  const showPinnedFace = Boolean(view.showPin && pinnedFaces.pair && !measure);
  const buildDrivenSpec = (): DrivenDimensionSpec | null => {
    const picks = live.picks;
    if (!picks?.length) return null;
    if (picks.length === 2 && picks.every(p => p.face !== undefined)) {
      const ba = bodies[picks[0].body], bb = bodies[picks[1].body];
      const fa = ba?.mesh.faces[picks[0].face!], fb = bb?.mesh.faces[picks[1].face!];
      const faceA = fa?.nativePlaneName ?? fa?.name;
      const faceB = fb?.nativePlaneName ?? fb?.name;
      if (!ba?.ref || !bb?.ref || !faceA || !faceB) return null;
      return {
        kind: 'face-distance',
        a: { body: ba.ref, face: faceA },
        b: { body: bb.ref, face: faceB },
        mode: live.result && resolvePrimaryMeasuredDistance(live.result).kind === 'normal' ? 'normal' : 'min',
      };
    }
    if (picks.length === 1 && picks[0].edge !== undefined) {
      const b = bodies[picks[0].body];
      const e = b?.mesh.edges[picks[0].edge!];
      const edgeName = e?.names[0];
      if (!b?.ref || !edgeName) return null;
      return { kind: 'edge-length', target: { body: b.ref, edge: edgeName } };
    }
    return null;
  };
  const drivenSpec = onSaveDrivenDimension ? buildDrivenSpec() : null;
  const handleSaveDriven = drivenSpec && onSaveDrivenDimension
    ? (rawName: string): { ok: true } | { error: string } => {
        const name = rawName.trim();
        try {
          setDrivenDimension(doc, name, drivenSpec);
          onSaveDrivenDimension(name, drivenSpec);
          close();
          return { ok: true };
        } catch (err) {
          return { error: err instanceof Error ? err.message.replace(/^\[\w+\] /, '') : String(err) };
        }
      }
    : undefined;
  const activeMeasurementAttachment = hasActiveMeasurement && measure
    ? buildMeasurementAttachment({
        targets: measure,
        items: live.items ?? [],
        measured: live.result,
        approximateDistance: live.approximateDistance,
      })
    : null;
  const pinnedNormalDistance = pinnedReadout.result?.normalDistance ?? null;
  const sendPinnedToAi = onSendMeasurementToAi && pinnedNormalDistance !== null
    ? () => {
        const rounded = Math.round(pinnedNormalDistance * 1000) / 1000;
        onSendMeasurementToAi(Object.freeze({
          id: `measurement:pinned:${rounded}`,
          kind: 'measurement' as const,
          measureKind: 'distance' as const,
          value: rounded,
          unit: 'mm' as const,
          normalDistance: rounded,
          entities: Object.freeze(['Pinned faces']),
          label: `Measure: ${rounded.toFixed(2)} mm (Pinned)`,
          detail: `Pinned normal distance: ${rounded.toFixed(3)} mm`,
        }));
      }
    : undefined;
  const bodyDriveTarget = hasActiveMeasurement
    ? resolveMeasuredBodyDriveTarget(measure, live.items, bodies)
    : { sameBody: false, targetBodyRef: null, targetBodyLabel: '' };
  const handleApplyDrivingDistance = onApplyDrivingDistance && live.result && bodyDriveTarget.targetBodyRef
    ? (targetInput: number | string): { ok: true } | { error: string } => {
        const parsed = typeof targetInput === 'number'
          ? { ok: true as const, valueMm: targetInput, expression: null, references: [] as readonly string[] }
          : parseMeasureDistanceExpression(targetInput, doc, { allowZero: true });
        if (!parsed.ok) return { error: parsed.error };
        const targetMm = parsed.valueMm;
        const computed = computeMeasuredBodyTranslation(live.result!, targetMm, {
          bodyAKey: bodyDriveTarget.bodyAKey,
          bodyBKey: bodyDriveTarget.bodyBKey,
          fallbackNormal: bodyDriveTarget.fallbackNormal,
        });
        if (!computed.ok) return { error: computed.error };
        if (Math.abs(computed.delta) < 1e-6 && !parsed.expression) return { ok: true };
        const nextDoc = buildMeasuredDistanceTranslateDoc(
          doc,
          bodyDriveTarget.targetBodyRef!,
          computed.offset,
          parsed.expression
            ? { expression: parsed.expression, currentDistance: computed.currentDistance, dir: computed.dir }
            : undefined,
        );
        const committed = onApplyDrivingDistance(nextDoc, targetMm, bodyDriveTarget.targetBodyLabel);
        if (committed && measure && measure.length === 2 && measure[0] && measure[1] && live.result) {
          const movedNodeIndex = nextDoc.nodes.length - 1;
          const nextMovedKey = movedNodeIndex >= doc.nodes.length && bodyDriveTarget.targetBodyRef
            ? bodyKeyFor(nextDoc.nodes, movedNodeIndex, bodyDriveTarget.targetBodyRef.side)
            : undefined;
          const nextTargets = bodyDriveTarget.bodyBKey && nextMovedKey
            ? advanceMeasureTargetsBodyKey(measure, bodyDriveTarget.bodyBKey, nextMovedKey)
            : measure;
          if (nextTargets !== measure && nextMovedKey && bodyDriveTarget.bodyBKey && nextMovedKey !== bodyDriveTarget.bodyBKey) {
            setMeasure(prev => (prev ? advanceMeasureTargetsBodyKey(prev, bodyDriveTarget.bodyBKey!, nextMovedKey) : prev));
          }
          const pinnedTargets: readonly [MeasureTarget, MeasureTarget] = [nextTargets[0] ?? measure[0], nextTargets[1] ?? measure[1]];
          setPinnedDims(prev =>
            addPinnedMeasureDimension(prev, {
              targets: pinnedTargets,
              measured: live.result!,
              approximate: live.approximateDistance,
              driveTargetBodyRef: nextMovedKey
                ? { node: movedNodeIndex, side: bodyDriveTarget.targetBodyRef!.side }
                : bodyDriveTarget.targetBodyRef,
              driveTargetBodyLabel: bodyDriveTarget.targetBodyLabel,
              canDriveDistance: Boolean(bodyDriveTarget.targetBodyRef && !bodyDriveTarget.sameBody),
              fallbackNormal: bodyDriveTarget.fallbackNormal,
              expression: parsed.expression ?? '',
            }),
          );
        }
        return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
    : undefined;
  const displayedBodies = liveBodies ?? bodies;
  const livePinnedDimensions = useMemo(
    () => refreshPinnedMeasureDimensions(pinnedDims, displayedBodies, doc, live.placedSources, dragTransforms),
    [pinnedDims, displayedBodies, doc, live.placedSources, dragTransforms],
  );
  const activeSingleOverlay = hasActiveMeasurement && measure && measure.length === 1 && measure[0] && live.items?.[0]
    ? buildSingleEntityMeasureOverlay(live.items[0], doc.drawing?.units)
    : null;
  const activeMeasureKey = hasActiveMeasurement && measure
    ? (measure.length === 2 && measure[0] && measure[1]
        ? pinnedMeasurePairKey([measure[0], measure[1]])
        : measure.length === 1 && measure[0]
          ? pinnedMeasurePairKey([measure[0]])
          : null)
    : null;
  const activePinnedMatch = activeMeasureKey
    ? livePinnedDimensions.find(item => pinnedMeasurePairKey(item.targets) === activeMeasureKey)
    : undefined;
  const activeMeasurePinId = activePinnedMatch?.id ?? null;
  const isActiveMeasurePinned = Boolean(activePinnedMatch);
  const canPinTwoTarget = Boolean(
    hasActiveMeasurement
      && measure
      && measure.length === 2
      && measure[0]
      && measure[1]
      && live.result
      && live.result.distance > 1e-6,
  );
  const canPinSingleEntity = Boolean(
    hasActiveMeasurement
      && measure
      && measure.length === 1
      && measure[0]
      && activeSingleOverlay,
  );
  const canPinActiveMeasure = !isActiveMeasurePinned && (canPinTwoTarget || canPinSingleEntity);
  const pinActiveMeasureWithOffset = measure
    ? (offsetVec?: Vec3): PinnedMeasureDimension | null => {
        if (canPinTwoTarget && live.result && measure[0] && measure[1]) {
          const parallelPlan = onDriveParallelFace
            ? resolveParallelFaceDrivePlan(measure, live.items, live.result)
            : null;
          const canDrive = Boolean(
            (onApplyDrivingDistance && bodyDriveTarget.targetBodyRef && !bodyDriveTarget.sameBody)
            || parallelPlan,
          );
          let created: PinnedMeasureDimension | null = null;
          setPinnedDims(prev => {
            const next = addPinnedMeasureDimension(prev, {
              targets: [measure[0], measure[1]],
              measured: live.result!,
              approximate: live.approximateDistance,
              driveTargetBodyRef: bodyDriveTarget.targetBodyRef,
              driveTargetBodyLabel: bodyDriveTarget.targetBodyLabel,
              canDriveDistance: canDrive,
              fallbackNormal: bodyDriveTarget.fallbackNormal,
              offsetVec,
            });
            const pairKey = pinnedMeasurePairKey([measure[0], measure[1]]);
            created = next.find(item => pinnedMeasurePairKey(item.targets) === pairKey) ?? null;
            return next;
          });
          if (created) return created;
          const pairKey = pinnedMeasurePairKey([measure[0], measure[1]]);
          return {
            id: activeMeasurePinId ?? `pin-dim:${pairKey}`,
            kind: 'distance',
            targets: [measure[0], measure[1]],
            measured: live.result,
            label: `${resolvePrimaryMeasuredDistance(live.result).value} mm`,
            points: [live.result.a, live.result.b],
            offsetVec,
            valueMm: resolvePrimaryMeasuredDistance(live.result).value,
            canDriveDistance: canDrive,
          };
        }
        if (canPinSingleEntity && activeSingleOverlay && measure[0]) {
          let created: PinnedMeasureDimension | null = null;
          setPinnedDims(prev => {
            const next = addPinnedMeasureDimension(prev, {
              kind: activeSingleOverlay.kind,
              targets: [measure[0]],
              overlay: activeSingleOverlay,
              offsetVec,
            });
            const pairKey = pinnedMeasurePairKey([measure[0]]);
            created = next.find(item => pinnedMeasurePairKey(item.targets) === pairKey) ?? null;
            return next;
          });
          if (created) return created;
          const pairKey = pinnedMeasurePairKey([measure[0]]);
          return {
            id: activeMeasurePinId ?? `pin-dim:${pairKey}`,
            kind: activeSingleOverlay.kind,
            targets: [measure[0]],
            label: activeSingleOverlay.label,
            points: [activeSingleOverlay.a, activeSingleOverlay.b],
            offsetVec,
            valueMm: activeSingleOverlay.kind === 'diameter' ? activeSingleOverlay.diameterMm : activeSingleOverlay.lengthMm,
            canDriveDistance: false,
          };
        }
        return null;
      }
    : undefined;
  const pinActiveMeasureDimension = canPinActiveMeasure && pinActiveMeasureWithOffset
    ? () => { pinActiveMeasureWithOffset(undefined); }
    : undefined;
  const previewDirect3dPullOut = hasActiveMeasurement && measure
    ? (hit: Direct3dPullOutHit): Direct3dPullOutSession | null => {
        const source = liveBodies ?? bodies;
        if (hit.edge && !hit.vertex) {
          const body = source[hit.edge.body];
          if (!body) return null;
          const pick: MeasurePick = { body: hit.edge.body, edge: hit.edge.edge };
          const target = captureMeasureTarget(pick, doc, body, measureNativeReady.current);
          if (!target) return null;
          const overlay = buildSingleEntityMeasureOverlay({ pick: target.pick, mesh: body.mesh }, doc.drawing?.units);
          if (!overlay) return null;
          return { kind: 'single-edge', target, overlay };
        }
        if (measure.length === 1 && measure[0] && live.items?.[0] && (hit.vertex || (hit.face && hit.allowFacePair))) {
          const p2: MeasurePick = hit.vertex
            ? { body: hit.vertex.body, vertex: hit.vertex.at }
            : { body: hit.face!.body, face: hit.face!.face };
          const body2 = source[p2.body];
          if (!body2) return null;
          const target2 = captureMeasureTarget(p2, doc, body2, measureNativeReady.current);
          if (!target2) return null;
          const item0 = live.items[0];
          const item1 = { pick: target2.pick, mesh: body2.mesh };
          const measured = measureBetween(item0.mesh, item0.pick, item1.mesh, item1.pick);
          if (!(measured.distance > 1e-6)) return null;
          const pairTargets: readonly [MeasureTarget, MeasureTarget] = [measure[0], target2];
          const pairItems = [item0, item1];
          const driveTarget = resolveMeasuredBodyDriveTarget(pairTargets, pairItems, bodies);
          const parallelPlan = onDriveParallelFace
            ? resolveParallelFaceDrivePlan(pairTargets, pairItems, measured)
            : null;
          const canDrive = Boolean(
            (onApplyDrivingDistance && driveTarget.targetBodyRef && !driveTarget.sameBody)
            || parallelPlan,
          );
          const overlay = buildMeasureOverlay({
            targets: pairTargets,
            items: pairItems,
            measured,
            approximate: false,
            canDriveParallel: Boolean(parallelPlan),
            canDriveDistance: Boolean(onApplyDrivingDistance && driveTarget.targetBodyRef && !driveTarget.sameBody),
            units: doc.drawing?.units,
          });
          if (!overlay || overlay.kind !== 'distance') return null;
          return {
            kind: 'two-target',
            targets: pairTargets,
            measured,
            approximate: false,
            overlay,
            driveTargetBodyRef: driveTarget.targetBodyRef,
            driveTargetBodyLabel: driveTarget.targetBodyLabel,
            canDriveDistance: canDrive,
            fallbackNormal: driveTarget.fallbackNormal,
          };
        }
        return null;
      }
    : undefined;
  const commitDirect3dPullOut = hasActiveMeasurement && measure
    ? (session: Direct3dPullOutSession, offsetVec: Vec3): PinnedMeasureDimension | null => {
        if (session.kind === 'single-edge') {
          setMeasure([session.target]);
          let created: PinnedMeasureDimension | null = null;
          const pairKey = pinnedMeasurePairKey([session.target]);
          setPinnedDims(prev => {
            const next = addPinnedMeasureDimension(prev, {
              kind: session.overlay.kind,
              targets: [session.target],
              overlay: session.overlay,
              offsetVec,
            });
            created = next.find(item => pinnedMeasurePairKey(item.targets) === pairKey) ?? null;
            return next;
          });
          return created ?? {
            id: `pin-dim:${pairKey}`,
            kind: session.overlay.kind,
            targets: [session.target],
            label: session.overlay.label,
            points: [session.overlay.a, session.overlay.b],
            ...(session.overlay.kind === 'diameter' ? { center: session.overlay.center } : { offsetDir: session.overlay.offsetDir }),
            offsetVec,
            valueMm: session.overlay.kind === 'diameter' ? session.overlay.diameterMm : session.overlay.lengthMm,
            canDriveDistance: false,
          };
        }
        setMeasure([session.targets[0], session.targets[1]]);
        let created: PinnedMeasureDimension | null = null;
        const pairKey = pinnedMeasurePairKey(session.targets);
        setPinnedDims(prev => {
          const next = addPinnedMeasureDimension(prev, {
            targets: session.targets,
            measured: session.measured,
            approximate: session.approximate,
            driveTargetBodyRef: session.driveTargetBodyRef,
            driveTargetBodyLabel: session.driveTargetBodyLabel,
            canDriveDistance: session.canDriveDistance,
            fallbackNormal: session.fallbackNormal,
            offsetVec,
          });
          created = next.find(item => pinnedMeasurePairKey(item.targets) === pairKey) ?? null;
          return next;
        });
        return created ?? {
          id: `pin-dim:${pairKey}`,
          kind: 'distance',
          targets: session.targets,
          measured: session.measured,
          label: session.overlay.label,
          points: [session.measured.a, session.measured.b],
          offsetVec,
          valueMm: resolvePrimaryMeasuredDistance(session.measured).value,
          canDriveDistance: session.canDriveDistance,
        };
      }
    : undefined;
  const updatePinnedMeasureOffsetById = (id: string, offsetVec: Vec3) => {
    setPinnedDims(prev => updatePinnedMeasureOffset(prev, id, offsetVec));
  };
  const removePinnedMeasureById = (id: string) => {
    setPinnedDims(prev => removePinnedMeasureDimension(prev, id));
  };
  const togglePinnedMeasureVisibilityById = (id: string) => {
    setPinnedDims(prev => togglePinnedMeasureVisibility(prev, id));
  };
  const inspectPinnedMeasureById = (id: string) => {
    const entry = livePinnedDimensions.find(item => item.id === id) ?? pinnedDims.find(item => item.id === id);
    if (!entry) return;
    setMeasure([...entry.targets]);
  };
  const clearAllPinnedMeasures = () => {
    setPinnedDims(clearPinnedMeasureDimensions());
  };
  const drivePinnedMeasureDistance = (onApplyDrivingDistance || onDriveParallelFace)
    ? (id: string, targetInput: number | string): { ok: true } | { error: string } => {
        const entry = livePinnedDimensions.find(item => item.id === id);
        if (!entry || !entry.measured || entry.targets.length !== 2) {
          return { error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
        }
        const parsed = typeof targetInput === 'number'
          ? { ok: true as const, valueMm: targetInput, expression: null, references: [] as readonly string[] }
          : parseMeasureDistanceExpression(targetInput, doc, { allowZero: true });
        if (!parsed.ok) return { error: parsed.error };
        const targetMm = parsed.valueMm;

        // 1. Two-body rigid translation drive when distinct movable body exists
        if (onApplyDrivingDistance && entry.driveTargetBodyRef && entry.targets[0].body !== entry.targets[1].body) {
          const computed = computeMeasuredBodyTranslation(entry.measured, targetMm, {
            bodyAKey: entry.targets[0].body,
            bodyBKey: entry.targets[1].body,
            fallbackNormal: entry.fallbackNormal,
          });
          if (!computed.ok) return { error: computed.error };
          if (Math.abs(computed.delta) < 1e-6 && !parsed.expression) return { ok: true };
          const nextDoc = buildMeasuredDistanceTranslateDoc(
            doc,
            entry.driveTargetBodyRef,
            computed.offset,
            parsed.expression
              ? { expression: parsed.expression, currentDistance: computed.currentDistance, dir: computed.dir }
              : undefined,
          );
          const committed = onApplyDrivingDistance(nextDoc, targetMm, entry.driveTargetBodyLabel ?? entry.targets[1].label);
          if (committed) {
            setPinnedDims(prev => setPinnedMeasureExpression(prev, id, parsed.expression));
          }
          return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
        }

        // 2. Same-body parallel planar face offset drive
        if (onDriveParallelFace) {
          const itemsForPlan = entry.targets.map(t => {
            const b = bodies[t.pick.body];
            return b ? { pick: t.pick, mesh: b.mesh, instance: t.occurrence?.id } : null;
          });
          const plan = resolveParallelFaceDrivePlan(entry.targets, itemsForPlan, entry.measured);
          if (plan) {
            const applied = applyParallelFaceDriveOffset(doc, bodies, plan, targetMm);
            if (!applied.ok) return { error: applied.error };
            if (applied.unchanged) return { ok: true };
            const committed = onDriveParallelFace(applied.doc, targetMm);
            if (committed) {
              setPinnedDims(prev => setPinnedMeasureExpression(prev, id, parsed.expression));
            }
            return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
          }
        }

        return { error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
      }
    : undefined;
  const parallelDrivePlan = hasActiveMeasurement && onDriveParallelFace
    ? resolveParallelFaceDrivePlan(measure, live.items, live.result)
    : null;
  const driveParallelFaceDistance = parallelDrivePlan && onDriveParallelFace
    ? (targetInput: number | string): { ok: true } | { error: string } => {
        const parsed = typeof targetInput === 'number'
          ? { ok: true as const, valueMm: targetInput, expression: null, references: [] as readonly string[] }
          : parseMeasureDistanceExpression(targetInput, doc, { allowZero: false });
        if (!parsed.ok) return { error: parsed.error };
        const applied = applyParallelFaceDriveOffset(doc, bodies, parallelDrivePlan, parsed.valueMm);
        if (!applied.ok) return { error: applied.error };
        if (applied.unchanged) return { ok: true };
        const committed = onDriveParallelFace(applied.doc, parsed.valueMm);
        if (committed && measure && measure.length === 2 && measure[0] && measure[1] && live.result) {
          setPinnedDims(prev =>
            addPinnedMeasureDimension(prev, {
              targets: [measure[0], measure[1]],
              measured: live.result!,
              approximate: live.approximateDistance,
              canDriveDistance: false,
              expression: parsed.expression ?? '',
            }),
          );
        }
        return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
    : undefined;
  const driveSingleEntityDimension = hasActiveMeasurement && onDriveParallelFace && measure?.length === 1 && live.items?.[0]
    ? (kind: 'circle-diameter' | 'edge-length', targetInput: number | string): { ok: true } | { error: string } => {
        const parsed = typeof targetInput === 'number'
          ? { ok: true as const, valueMm: targetInput, expression: null, references: [] as readonly string[] }
          : parseMeasureDistanceExpression(targetInput, doc, { allowZero: false });
        if (!parsed.ok) return { error: parsed.error };
        const item = live.items![0];
        if (!item) return { error: studioT(loadStudioLocale(), 'measure.driveErrorFailed') };
        const applied = kind === 'circle-diameter'
          ? applyCircleDiameterDrive(doc, bodies, item, parsed.valueMm)
          : applyEdgeLengthDrive(doc, bodies, item, parsed.valueMm);
        if (!applied.ok) return { error: applied.error };
        if (applied.unchanged) return { ok: true };
        const committed = onDriveParallelFace(applied.doc, parsed.valueMm);
        return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
    : undefined;
  const driveMeasureDistance = handleApplyDrivingDistance ?? driveParallelFaceDistance;
  const panel = hasActiveMeasurement && measure ? (
    <SilentLazyBoundary>
      <Suspense fallback={null}>
        {meshCircle.mode
          ? <MeshCircleInspector state={meshCircle.state} ready={meshCircle.ready}
              requireStl={meshCircle.mode === 'stl'} onRequireStl={checked => changeCircle(checked ? 'stl' : 'evaluated', [])}
              onReset={meshCircle.reset} onBack={() => changeCircle(null, [])} onClose={() => changeCircle(null, null)} />
          : <MeasurementInspector onMeshCircle={() => changeCircle('evaluated', [])}
              pickFilter={view.pickFilter} targets={measure} items={live.items ?? []} measured={live.result}
              approximateDistance={live.approximateDistance} units={doc.drawing?.units} onClose={close}
              onClearTargets={measure.length > 0 ? () => setMeasure([]) : undefined}
              onPin={pinnedReadout.pin}
              canPinCanvasDim={canPinActiveMeasure}
              pinnedCanvasDimCount={livePinnedDimensions.length}
              onPinCanvasDim={pinActiveMeasureDimension}
              onClearPinnedCanvasDims={livePinnedDimensions.length > 0 ? clearAllPinnedMeasures : undefined}
              onSendToAi={onSendMeasurementToAi && activeMeasurementAttachment ? () => onSendMeasurementToAi(activeMeasurementAttachment) : undefined}
              canSaveDriven={!!handleSaveDriven} onSaveDriven={handleSaveDriven}
              onPromoteVariable={onPromoteMeasuredVariable}
              onApplyDrivingDistance={driveMeasureDistance}
              onApplyDrivingSingle={driveSingleEntityDimension}
              drivingDistanceSameBody={bodyDriveTarget.sameBody && !parallelDrivePlan}
              parameters={doc.parameters} />}
      </Suspense>
    </SilentLazyBoundary>
  ) : null;
  const pinnedPanel = (showPinnedMass || showPinnedFace) ? <SilentLazyBoundary><Suspense fallback={null}>
    {showPinnedMass && <PinnedMassControls pinned={massPin.pinned} result={massPin.result}
      canPin={massPin.canPin} onPin={massPin.pin} onClear={massPin.clear} />}
    {showPinnedFace && <PinnedMeasurement distance={pinnedNormalDistance}
      onClear={pinnedFaces.clear} onSendToAi={sendPinnedToAi} />}
  </Suspense></SilentLazyBoundary> : null;
  const measureOverlay: MeasureOverlay | null = measure
    ? (hasActiveMeasurement
        ? buildMeasureOverlay({
            targets: measure,
            items: live.items,
            measured: live.result,
            approximate: live.approximateDistance,
            canDriveParallel: Boolean(onDriveParallelFace),
            canDriveDistance: Boolean(handleApplyDrivingDistance),
            units: doc.drawing?.units,
          })
        : null)
    : (showPinnedFace && pinnedReadout.result
        ? buildMeasureOverlay({
            targets: null,
            items: undefined,
            measured: pinnedReadout.result,
            approximate: false,
            canDriveParallel: false,
            canDriveDistance: false,
            units: doc.drawing?.units,
          })
        : null);
  return {
    hasActiveMeasurement,
    activeMeasurementAttachment,
    panel,
    pinnedPanel,
    measurementLine: measurementLineFor(measure ? live.result : pinnedReadout.result, measure !== null && live.approximateDistance),
    measureOverlay,
    driveParallelFaceDistance,
    driveMeasureDistance,
    pinnedMeasureDimensions: livePinnedDimensions,
    activeMeasurePinId,
    isActiveMeasurePinned,
    canPinActiveMeasure,
    pinActiveMeasureDimension,
    pinActiveMeasureWithOffset,
    previewDirect3dPullOut,
    commitDirect3dPullOut,
    updatePinnedMeasureOffsetById,
    removePinnedMeasureById,
    togglePinnedMeasureVisibilityById,
    inspectPinnedMeasureById,
    clearAllPinnedMeasures,
    drivePinnedMeasureDistance,
    centreOfMass: mass.show && massPin.result?.ok ? massPin.result.centroid : null,
  };
}
