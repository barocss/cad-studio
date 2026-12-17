import { Suspense, useMemo, useRef, useState } from 'react';
import { SilentLazyBoundary, lazyNamed } from './resilientLazy';
import type { DrivenDimensionSpec, StudioDoc } from '@barocss/cad-model/doc';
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
import type { MeasureTarget } from './measureTargets';
import { buildMeasurementAttachment, type MeasurementChatAttachment } from '../chat/viewportHandoff';
import { useMeshCircleMeasurement, type MeshCircleHit, type MeshCircleMode } from './useMeshCircleMeasurement';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { assemblyMeasurementUxT } from '../i18n/assemblyMeasurementUxI18n';
import { promoteMeasuredVariable } from './measuredVariablePromotion';
import { commitPromotedMeasuredVariable, recordPromotedMeasuredVariable } from '../state/promotedMeasuredVariablesStore';
import {
  applyParallelFaceDriveOffset,
  buildMeasureOverlay,
  resolveParallelFaceDrivePlan,
  type MeasureOverlay,
} from '../viewport/measureOverlayModel';

export function useStudioMeasurementSession(generation: number, worker: number, project: ProjectStore | null) {
  // A null target list means the measurement tool is closed.
  const [measure, setMeasure] = useState<MeasureTarget[] | null>(null);
  const meshCirclePick = useRef<((hit: MeshCircleHit) => boolean) | null>(null);
  const [measurementFocus, setMeasurementFocus] = useState(false);
  const measureNativeReady = useRef(false);
  const pinnedFaces = usePinnedFaceSession(generation, worker, project);
  return {
    generation, worker, project, measure, setMeasure, meshCirclePick, measurementFocus, setMeasurementFocus,
    measureNativeReady, pinnedFaces, clearPinnedFaces: pinnedFaces.clear,
  };
}

interface MeasurementReadouts {
  session: ReturnType<typeof useStudioMeasurementSession>;
  model: { doc: StudioDoc; bodies: readonly BodyResult[]; isCurrent(): boolean };
  live: ReturnType<typeof useLiveMeasurement>;
  view: { showActive: boolean; showPin: boolean; nativeReady: boolean; meshCircleReady: boolean; pickFilter: MeasurePickFilter };
  mass: { show: boolean; idle: boolean; current: boolean; canPin: boolean; selected: readonly number[]; material: string };
  onSaveDrivenDimension?(name: string, spec: DrivenDimensionSpec): void;
  onSendMeasurementToAi?(attachment: MeasurementChatAttachment): void;
  onDriveParallelFace?(nextDoc: StudioDoc, targetMm: number): boolean;
}

/** Keep session-owned measurement tools and overlays bound to the displayed model. */
export function useStudioMeasurementReadouts({ session, model, live, view, mass, onSaveDrivenDimension, onSendMeasurementToAi, onDriveParallelFace }: MeasurementReadouts) {
  const { generation, worker, project, measure, setMeasure, pinnedFaces, meshCirclePick, measureNativeReady } = session;
  const { doc, bodies, isCurrent } = model;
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
        mode: live.result?.normalDistance !== undefined ? 'normal' : 'min',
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
  const handlePromoteParameter = (input: { readonly name: string; readonly value: number; readonly label: string }) => {
    const promoted = promoteMeasuredVariable(doc, {
      name: input.name,
      value: input.value,
      source: { kind: 'measurement', label: input.label },
    });
    if (!promoted.ok) return { ok: false as const, error: promoted.error };
    if (!commitPromotedMeasuredVariable(promoted.doc)) {
      return { ok: false as const, error: assemblyMeasurementUxT(loadStudioLocale(), 'measurePromoteUnavailable') };
    }
    recordPromotedMeasuredVariable(promoted.record);
    return { ok: true as const, name: promoted.record.name, value: promoted.record.value };
  };
  const panel = hasActiveMeasurement && measure ? (
    <SilentLazyBoundary>
      <Suspense fallback={null}>
        {meshCircle.mode
          ? <MeshCircleInspector state={meshCircle.state} ready={meshCircle.ready}
              requireStl={meshCircle.mode === 'stl'} onRequireStl={checked => changeCircle(checked ? 'stl' : 'evaluated', [])}
              onReset={meshCircle.reset} onBack={() => changeCircle(null, [])} onClose={() => changeCircle(null, null)} />
          : <MeasurementInspector onMeshCircle={() => changeCircle('evaluated', [])}
              pickFilter={view.pickFilter} targets={measure} items={live.items ?? []} measured={live.result}
              approximateDistance={live.approximateDistance} onClose={close} onPin={pinnedReadout.pin}
              onSendToAi={onSendMeasurementToAi && activeMeasurementAttachment ? () => onSendMeasurementToAi(activeMeasurementAttachment) : undefined}
              canSaveDriven={!!handleSaveDriven} onSaveDriven={handleSaveDriven}
              onPromoteParameter={handlePromoteParameter} />}
      </Suspense>
    </SilentLazyBoundary>
  ) : null;
  const pinnedPanel = (showPinnedMass || showPinnedFace) ? <SilentLazyBoundary><Suspense fallback={null}>
    {showPinnedMass && <PinnedMassControls pinned={massPin.pinned} result={massPin.result}
      canPin={massPin.canPin} onPin={massPin.pin} onClear={massPin.clear} />}
    {showPinnedFace && <PinnedMeasurement distance={pinnedNormalDistance}
      onClear={pinnedFaces.clear} onSendToAi={sendPinnedToAi} />}
  </Suspense></SilentLazyBoundary> : null;
  const parallelDrivePlan = hasActiveMeasurement && onDriveParallelFace
    ? resolveParallelFaceDrivePlan(measure, live.items, live.result)
    : null;
  const driveParallelFaceDistance = parallelDrivePlan && onDriveParallelFace
    ? (targetMm: number): { ok: true } | { error: string } => {
        const applied = applyParallelFaceDriveOffset(doc, bodies, parallelDrivePlan, targetMm);
        if (!applied.ok) return { error: applied.error };
        if (applied.unchanged) return { ok: true };
        const committed = onDriveParallelFace(applied.doc, targetMm);
        return committed ? { ok: true } : { error: studioT(loadStudioLocale(), 'measure.driveErrorLocked') };
      }
    : undefined;
  const measureOverlay: MeasureOverlay | null = measure
    ? (hasActiveMeasurement
        ? buildMeasureOverlay({
            targets: measure,
            items: live.items,
            measured: live.result,
            approximate: live.approximateDistance,
            canDriveParallel: Boolean(onDriveParallelFace),
          })
        : null)
    : (showPinnedFace && pinnedReadout.result
        ? buildMeasureOverlay({
            targets: null,
            items: undefined,
            measured: pinnedReadout.result,
            approximate: false,
            canDriveParallel: false,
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
    centreOfMass: mass.show && massPin.result?.ok ? massPin.result.centroid : null,
  };
}
