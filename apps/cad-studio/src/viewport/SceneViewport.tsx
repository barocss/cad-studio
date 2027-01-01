import { forwardRef, memo, useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import type { JointTree } from '@barocss/cad-model/robot';
import { Viewport, type FrameTriad, type ViewportHandle } from './Viewport';
import type { HiddenCursorHit } from './hiddenUnderCursor';
import { boundsUnder, instancePoses } from './instancePose';
import {
  computeBodyExplodeTrails,
  computeExplodeDragHandles,
  computeExplodedBounds,
  computeExplodeTrails,
  computeSafeExplodeOffsets,
  getExplodeMode,
  subscribeExplodeMode,
  type ExplodeTrailSegment,
} from './assemblyExplode';
import { framePoses } from '@barocss/cad-model/robot/frames';
import { poseKinematics } from '../state/useJoints';
import { createValueStore, useStoreValue, type ValueStore } from '../state/valueStore';
import type { Section } from './sectionView';
import type { SceneSelection } from './sceneSelection';
import type { SceneDisplayMode } from './useSceneDisplayMode';
import { countRender } from '../devRenders';

type ViewportProps = ComponentPropsWithoutRef<typeof Viewport>;

export type SceneSketchActions = Pick<ViewportProps,
  'onSketchShape' | 'onSketchDoneShape' | 'onDegenerateSketchAttempt' | 'onSketchPick' | 'onSketchBoxPick' | 'onSketchBandPick' | 'onSketchTrim' | 'onSketchContextMenu' | 'onSketchTextPlace' | 'onSketchFinishSpline' | 'dragTrim' | 'onDimClick' | 'onDimEdit' | 'onDimCommit' | 'pathGap' | 'circleChord' | 'overlaidLine' | 'openEnds' | 'onSketchDragChange'>;

type SceneSelectionProps = Omit<SceneSelection, 'actions'> & SceneSelection['actions'];

export interface SceneViewportProps extends Omit<ViewportProps, 'instanceTransforms' | keyof SceneSelectionProps | keyof SceneSketchActions | keyof SceneDisplayMode> {
  poses: ScenePoseInputs;
  liveSection: LiveSection | null;
  modelSelection: SceneSelection;
  sketchActions: SceneSketchActions;
  display: SceneDisplayMode;
  hoverBodyStore?: ValueStore<number | null> | null;
  peekTargetStore?: ValueStore<HiddenCursorHit | null> | null;
}

/** What the placed parts' matrices are made from, beside the pose and the explode factor (useScenePoses' inputs). */
export interface ScenePoseInputs {
  poseStore: ValueStore<Record<string, number>>;
  explodeStore: ValueStore<number>;
  manualExplodeStore?: ValueStore<ReadonlyMap<string, Vec3>>;
  jointTree: JointTree | null;
  bodies: BodyResult[];
  instancesPlaced: Parameters<typeof instancePoses>[1];
  /** The CPU's section copies are already moved: the meshes take no matrices then. */
  cpuInstanceSection: boolean;
  /** Optional live command pose overrides (e.g., Place on Face drag preview for instances). */
  extraInstanceTransforms?: ReadonlyMap<string, Float64Array> | null;
}

/** A section plane being dragged (R1c (3c)): its store, and its clip and handles as the App makes them. */
export interface LiveSection {
  store: ValueStore<Section | null>;
  clip(s: Section): NonNullable<ViewportProps['clip']>;
  handles(s: Section): NonNullable<ViewportProps['handles']>;
}
const NO_SECTION = createValueStore<Section | null>(null);
const NO_MANUAL_EXPLODE = createValueStore<ReadonlyMap<string, Vec3>>(new Map());
const NO_HOVER_BODY = createValueStore<number | null>(null);
const NO_PEEK_TARGET = createValueStore<HiddenCursorHit | null>(null);

/**
 * The viewport with the placed parts posed and exploded (R1c (3b)): subscribed to the pose and the explode factor, so a
 * joint played or an explode dragged renders this, not the App. The matrices as useScenePoses makes them. A section plane
 * dragged on WebGPU likewise: its clip and handles from the plane as it is dragged.
 */
export const SceneViewport = memo(forwardRef<ViewportHandle, SceneViewportProps>(function SceneViewport({ poses, liveSection, modelSelection, sketchActions, display, hoverBodyStore, peekTargetStore, ...props }, ref) {
  countRender('SceneViewport');
  const values = useStoreValue(poses.poseStore), explode = useStoreValue(poses.explodeStore);
  const manualExplodeOffsets = useStoreValue(poses.manualExplodeStore ?? NO_MANUAL_EXPLODE);
  const fk = useMemo(() => poseKinematics(poses.jointTree, values), [poses.jointTree, values]);
  const basePoseMap = useMemo(
    () => instancePoses(poses.bodies, poses.instancesPlaced, fk, explode, poses.jointTree?.base, manualExplodeOffsets),
    [poses.bodies, poses.instancesPlaced, fk, explode, poses.jointTree?.base, manualExplodeOffsets],
  );
  // Radial explode offsets for multi-body solid parts (root bodies with 0 or more instances, #561).
  const bodyExplodeOffsets = useMemo((): Map<number, Vec3> | undefined => {
    if (!explode || poses.bodies.length < 2) return props.offsets;
    const centers: Vec3[] = [];
    let cx = 0, cy = 0, cz = 0;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const b of poses.bodies) {
      const bounds = b?.mesh?.bounds;
      if (!bounds) {
        centers.push([0, 0, 0]);
        continue;
      }
      const { min, max } = bounds;
      const mx = (min[0] + max[0]) * 0.5;
      const my = (min[1] + max[1]) * 0.5;
      const mz = (min[2] + max[2]) * 0.5;
      centers.push([mx, my, mz]);
      cx += mx; cy += my; cz += mz;
      if (min[0] < minX) minX = min[0]; if (max[0] > maxX) maxX = max[0];
      if (min[1] < minY) minY = min[1]; if (max[1] > maxY) maxY = max[1];
      if (min[2] < minZ) minZ = min[2]; if (max[2] > maxZ) maxZ = max[2];
    }
    const n = poses.bodies.length;
    cx /= n; cy /= n; cz /= n;
    const span = Math.max(10, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
    const minShift = span * 0.25;
    const out = new Map<number, Vec3>(props.offsets);
    for (let i = 1; i < n; i++) {
      let dx = centers[i][0] - cx;
      let dy = centers[i][1] - cy;
      let dz = centers[i][2] - cz;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-4) {
        const angle = ((i - 1) * Math.PI * 2) / Math.max(1, n - 1);
        dx = Math.cos(angle) * minShift;
        dy = Math.sin(angle) * minShift;
        dz = minShift * 0.35 * i;
      } else if (len < minShift) {
        const s = minShift / len;
        dx *= s; dy *= s; dz *= s;
      }
      const prev = out.get(i);
      out.set(i, [
        (prev?.[0] ?? 0) + dx * explode,
        (prev?.[1] ?? 0) + dy * explode,
        (prev?.[2] ?? 0) + dz * explode,
      ]);
    }
    return out;
  }, [explode, poses.bodies, props.offsets]);
  const poseMap = useMemo(() => {
    const extra = poses.extraInstanceTransforms;
    if (!extra?.size) return basePoseMap;
    const merged = new Map(basePoseMap);
    for (const [id, matrix] of extra) merged.set(id, matrix);
    return merged;
  }, [basePoseMap, poses.extraInstanceTransforms]);
  const { instancesPlaced } = poses;
  const localViewportRef = useRef<ViewportHandle | null>(null);
  const setViewportRef = useCallback((handle: ViewportHandle | null) => {
    localViewportRef.current = handle;
    if (typeof ref === 'function') ref(handle);
    else if (ref) ref.current = handle;
  }, [ref]);
  const explodeMode = useSyncExternalStore(subscribeExplodeMode, getExplodeMode, getExplodeMode);
  const explodeTrails = useMemo((): readonly ExplodeTrailSegment[] | undefined => {
    if (!(explode > 0.01)) return undefined;
    const instOffsets = instancesPlaced.length > 0
      ? computeSafeExplodeOffsets(poses.bodies, instancesPlaced, explode, null, { mode: explodeMode })
      : new Map<string, Vec3>();
    const instTrails = computeExplodeTrails(instancesPlaced, instOffsets);
    const bodyTrails = computeBodyExplodeTrails(poses.bodies, bodyExplodeOffsets);
    const combined = [...instTrails, ...bodyTrails];
    return combined.length > 0 ? combined : undefined;
  }, [explode, explodeMode, poses.bodies, instancesPlaced, bodyExplodeOffsets]);
  // Issue #1188: Auto-fit camera to exploded bounds when explode transitions significantly
  // (entering explode, stepping >= 25%, reaching 100%, or resetting to 0%) so parts never clip
  // outside the viewport or hide behind the right inspector panel.
  const lastAutoFitExplodeRef = useRef(explode);
  useEffect(() => {
    const prev = lastAutoFitExplodeRef.current;
    if (prev === explode) return;
    const crossedZero = (prev <= 0.01 && explode > 0.01) || (prev > 0.01 && explode <= 0.01);
    const reachedFull = prev < 0.99 && explode >= 0.99;
    const bigStep = Math.abs(explode - prev) >= 0.24;
    if (!crossedZero && !reachedFull && !bigStep) return;
    lastAutoFitExplodeRef.current = explode;
    const bounds = computeExplodedBounds(poses.bodies, instancesPlaced, poseMap, bodyExplodeOffsets);
    if (bounds) {
      localViewportRef.current?.fit(bounds);
    }
  }, [explode, poses.bodies, instancesPlaced, poseMap, bodyExplodeOffsets]);
  // (G13: tool/sensor frames plus movable joint rotation/slide axis triads (#2048), posed by FK's link motions.)
  const frames = useMemo((): FrameTriad[] | undefined => {
    const tree = poses.jointTree;
    if (!tree) return undefined;
    const at = fk ? framePoses(tree, fk.motions) : null;
    const out: FrameTriad[] = [];
    for (const f of tree.frames ?? []) {
      const p = at ? at.get(f.name) : f;
      if (p) out.push({ name: f.name, ...(f.kind ? { kind: f.kind } : {}), o: [...p.o] as Vec3, R: p.R });
    }
    for (const j of tree.joints ?? []) {
      if (j.type === 'fixed') continue;
      const pm = fk?.motions.get(j.parent);
      const ax: Vec3 = pm
        ? [
            pm.R[0] * j.axis[0] + pm.R[1] * j.axis[1] + pm.R[2] * j.axis[2],
            pm.R[3] * j.axis[0] + pm.R[4] * j.axis[1] + pm.R[5] * j.axis[2],
            pm.R[6] * j.axis[0] + pm.R[7] * j.axis[1] + pm.R[8] * j.axis[2],
          ]
        : [j.axis[0], j.axis[1], j.axis[2]];
      const alen = Math.hypot(ax[0], ax[1], ax[2]);
      if (!(alen > 1e-9)) continue;
      const z: Vec3 = [ax[0] / alen, ax[1] / alen, ax[2] / alen];
      const ref: Vec3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const ux = ref[1] * z[2] - ref[2] * z[1];
      const uy = ref[2] * z[0] - ref[0] * z[2];
      const uz = ref[0] * z[1] - ref[1] * z[0];
      const ulen = Math.hypot(ux, uy, uz);
      if (!(ulen > 1e-9)) continue;
      const x: Vec3 = [ux / ulen, uy / ulen, uz / ulen];
      const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      const o: Vec3 = pm
        ? [
            pm.R[0] * j.origin[0] + pm.R[1] * j.origin[1] + pm.R[2] * j.origin[2] + pm.t[0],
            pm.R[3] * j.origin[0] + pm.R[4] * j.origin[1] + pm.R[5] * j.origin[2] + pm.t[1],
            pm.R[6] * j.origin[0] + pm.R[7] * j.origin[1] + pm.R[8] * j.origin[2] + pm.t[2],
          ]
        : [j.origin[0], j.origin[1], j.origin[2]];
      out.push({ name: j.key, o, R: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]] });
    }
    return out.length ? out : undefined;
  }, [poses.jointTree, fk]);
  const frameSize = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    // (The parts' own bounds, not as placed, so the triads keep their size as the arm moves.)
    for (const i of instancesPlaced) for (const b of i.bodies) { const m = b.mesh.bounds; lo = Math.min(lo, m.min[0], m.min[1], m.min[2]); hi = Math.max(hi, m.max[0], m.max[1], m.max[2]); }
    return Number.isFinite(hi - lo) && hi > lo ? Math.max(5, (hi - lo) / 5) : 25;
  }, [instancesPlaced]);
  // (The flow's view of what is shown, RM2: each instance's bounds as placed, posed or exploded.)
  useEffect(() => {
    if (import.meta.env.DEV) {
      (window as unknown as { __studioInstanceBounds: () => unknown }).__studioInstanceBounds = () => instancesPlaced.map(i => {
        const M = poseMap.get(i.id);
        const min: Vec3 = [Infinity, Infinity, Infinity];
        const max: Vec3 = [-Infinity, -Infinity, -Infinity];
        let any = false;
        for (const body of i.bodies) {
          const box = M ? boundsUnder(body.mesh.positions, M) : body.mesh.bounds;
          any = true;
          for (let k = 0; k < 3; k++) {
            if (box.min[k] < min[k]) min[k] = box.min[k];
            if (box.max[k] > max[k]) max[k] = box.max[k];
          }
        }
        return { id: i.id, min: any ? min : undefined, max: any ? max : undefined };
      });
    }
  }, [instancesPlaced, poseMap]);
  const dragged = useStoreValue(liveSection?.store ?? NO_SECTION);
  const liveHoverBody = useStoreValue(hoverBodyStore ?? NO_HOVER_BODY, !!hoverBodyStore);
  const livePeekTarget = useStoreValue(peekTargetStore ?? NO_PEEK_TARGET, !!peekTargetStore);
  const live = useMemo(() => {
    if (!dragged || !liveSection) return null;
    const handles = liveSection.handles(dragged);
    return { clip: liveSection.clip(dragged), ...(handles?.length ? { handles } : {}) };
  }, [dragged, liveSection]);
  const placed = props.sketchSnaps?.placed;
  const hasClip = !!props.clip;
  const hasInstancePreview = !!props.instancePreview;
  const hasIsolatedInstances = !!props.isolatedInstances;
  const hasIsolatedBodies = !!props.isolatedBodies?.size;
  const placedSnaps = useMemo(() => (
    placed && explode === 0 && !poses.jointTree && !dragged && !poses.cpuInstanceSection
      && !hasClip && !hasInstancePreview && !hasIsolatedInstances && !hasIsolatedBodies
      ? {
          sources: placed.sources,
          current: () => placed.current() && poses.explodeStore.get() === 0 && !liveSection?.store.get(),
        }
      : undefined
  ), [placed, explode, poses.jointTree, poses.cpuInstanceSection, poses.explodeStore, dragged, hasClip, hasInstancePreview, hasIsolatedInstances, hasIsolatedBodies, liveSection]);
  const sketchSnaps = useMemo(
    () => (props.sketchSnaps ? { ...props.sketchSnaps, placed: placedSnaps } : undefined),
    [props.sketchSnaps, placedSnaps],
  );
  const { actions: picking, ...selection } = modelSelection;
  const hoverBody = hoverBodyStore ? liveHoverBody : selection.hoverBody;
  const peekTarget = peekTargetStore ? livePeekTarget : props.peekTarget;
  const explodeDragBaseRef = useRef<number | null>(null);
  const explodeHandles = useMemo(() => {
    if (!(explode > 0.01) || !instancesPlaced.length || props.clip || props.handles?.length || live?.handles?.length) {
      return undefined;
    }
    const bounds = computeExplodedBounds(poses.bodies, instancesPlaced, poseMap, bodyExplodeOffsets, 0);
    return computeExplodeDragHandles(bounds, explode, explodeMode, (next, done) => {
      if (explodeDragBaseRef.current === null) explodeDragBaseRef.current = poses.explodeStore.get();
      poses.explodeStore.set(next);
      if (done) {
        const base = explodeDragBaseRef.current;
        explodeDragBaseRef.current = null;
        if (base !== null) (poses.explodeStore as { recordUndo?(before: number, after?: number): void }).recordUndo?.(base, next);
      }
    });
  }, [explode, explodeMode, instancesPlaced, poses.bodies, poses.explodeStore, poseMap, bodyExplodeOffsets, props.clip, props.handles?.length, live?.handles?.length]);
  const effectiveHandles = live?.handles?.length ? live.handles : props.handles?.length ? props.handles : explodeHandles;
  return <Viewport ref={setViewportRef} {...props} {...display} {...selection} {...picking} {...sketchActions} {...live} handles={effectiveHandles} offsets={bodyExplodeOffsets} explodeTrails={explodeTrails} hoverBody={hoverBody} peekTarget={peekTarget} sketchSnaps={sketchSnaps}
    frames={frames} frameSize={frameSize} instanceTransforms={poses.cpuInstanceSection ? undefined : poseMap} />;
}));
