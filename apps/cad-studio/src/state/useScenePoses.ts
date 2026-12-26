import { useMemo } from 'react';
import type { BodyResult } from '@barocss/cad-model/engine';
import { type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { placementOf } from '@barocss/cad-model/engine';
import { previewMatrix, type InstanceDrag } from '@barocss/cad-model/assembly';
import { multiply } from '@barocss/gpu/viewer';
import { instancePoses, poseMatrix, relativeRigidPlacementMotion } from '../viewport/instancePose';
import { sectionedInstances, type Section } from '../viewport/sectionView';
import type { SketchState } from '@barocss/cad-model/sketch';
import { samePlacement } from '../app/bodyResults';

/**
 * The placed parts as the viewport shows them (R1c (3a), moved out of App as it was): each with its placement (copies of
 * one tessellation share a geometry, G10), posed by the joints' forward kinematics and exploded (G1: a matrix per
 * instance on its meshes), a live drag included under a CPU section, and sectioned.
 *
 * Also applies a synchronous rigid delta (`placementDelta`) when `doc.instances` changes before async placed-body
 * evaluation catches up (e.g. Undo/Redo of baked joint poses, #2011), and exposes `assembledInstancePoseMap`
 * (`explode = 0`) so Clearance Check always measures true assembled coordinates (#1967).
 */
export function useScenePoses(
  doc: StudioDoc,
  instanceBodies: ReadonlyMap<string, { key: string; sourceKey: string; inst: PartInstance; bodies: BodyResult[] }>,
  bodies: BodyResult[],
  jointFk: Parameters<typeof instancePoses>[2],
  explode: number,
  section: Section | null,
  sketch: SketchState | null,
  gpuSection: boolean,
  instDrag: { id: string; drag: InstanceDrag; settling: boolean; key: string } | null,
  excludedInstances?: readonly string[],
  previewInstances?: readonly PartInstance[] | null,
  instanceSources?: ReadonlyMap<string, { readonly ok: boolean; readonly key?: string }>,
) {
  const instancesPlaced = useMemo(() => (doc.instances ?? []).filter(i => !i.hidden && instanceBodies.has(i.id)).map(i => {
    const b = instanceBodies.get(i.id)!;
    const p = placementOf(i);
    const src = instanceSources?.get(i.id);
    const sameGeometry = b.inst.doc === i.doc || Boolean(src?.ok && src.key && src.key === b.sourceKey);
    const placementDelta = sameGeometry && !samePlacement(b.inst, i)
      ? relativeRigidPlacementMotion(placementOf(b.inst), p) ?? undefined
      : undefined;
    return {
      id: i.id,
      bodies: b.bodies,
      placement: poseMatrix({ R: Float64Array.from(p.m), t: Float64Array.from(p.t) }, undefined),
      grounded: !!i.grounded,
      ...(placementDelta ? { placementDelta } : {}),
    };
  }), [doc.instances, instanceBodies, instanceSources]);
  // (G1: posed and exploded by a matrix per instance on its meshes, not by moved copies of them: the meshes are made once.)
  const assembledBasePoseMap = useMemo(
    () => instancePoses(bodies, instancesPlaced, jointFk, 0, doc.robot?.base),
    [instancesPlaced, bodies, jointFk, doc.robot?.base],
  );
  const basePoseMap = useMemo(
    () => (explode ? instancePoses(bodies, instancesPlaced, jointFk, explode, doc.robot?.base) : assembledBasePoseMap),
    [instancesPlaced, explode, bodies, jointFk, doc.robot?.base, assembledBasePoseMap],
  );
  const applyPreview = (base: Map<string, Float64Array>): Map<string, Float64Array> => {
    if (!previewInstances?.length) return base;
    let poses: Map<string, Float64Array> | null = null;
    for (const inst of previewInstances) {
      const entry = instanceBodies.get(inst.id);
      if (!entry) continue;
      const dx = inst.position[0] - entry.inst.position[0];
      const dy = inst.position[1] - entry.inst.position[1];
      const dz = inst.position[2] - entry.inst.position[2];
      if (!dx && !dy && !dz) continue;
      if (!poses) poses = new Map(base);
      const shift = poseMatrix(undefined, [dx, dy, dz]);
      const prior = poses.get(inst.id);
      poses.set(inst.id, prior ? multiply(shift, prior) : shift);
    }
    return poses ?? base;
  };
  const instancePoseMap = useMemo(() => applyPreview(basePoseMap), [basePoseMap, previewInstances, instanceBodies]);
  const assembledInstancePoseMap = useMemo(
    () => (explode ? applyPreview(assembledBasePoseMap) : instancePoseMap),
    [explode, assembledBasePoseMap, instancePoseMap, previewInstances, instanceBodies],
  );
  const cpuInstanceSection = !!section && !sketch && !gpuSection;
  // A CPU section cuts the complete displayed placement, including a live drag, in world space.
  // The clipped copy must not receive that drag a second time after its cap has been made.
  const instanceSectionPoses = useMemo(() => {
    if (!cpuInstanceSection || !instDrag) return instancePoseMap;
    const poses = new Map(instancePoseMap), drag = previewMatrix(instDrag.drag), pose = poses.get(instDrag.id);
    poses.set(instDrag.id, pose ? multiply(drag, pose) : drag);
    return poses;
  }, [cpuInstanceSection, instDrag, instancePoseMap]);
  // (The flow's bounds hook, __studioInstanceBounds, is SceneViewport's: it follows the pose in each frame, R1c (3b).)
  // The section view cuts the placed parts too: on WebGPU by the clip plane where their matrices put them (G2), on WebGL2
  // as moved copies clipped and capped.
  const instancesShown = useMemo(() => !section || sketch ? instancesPlaced : sectionedInstances(instancesPlaced, instanceSectionPoses, section, gpuSection, excludedInstances), [instancesPlaced, instanceSectionPoses, section, sketch, gpuSection, excludedInstances]);
  // (The CPU's clipped copies are already moved; otherwise the meshes take the matrices.)
  const instanceTransforms = cpuInstanceSection ? undefined : instancePoseMap;
  return { instancesPlaced, instancePoseMap, assembledInstancePoseMap, cpuInstanceSection, instanceSectionPoses, instancesShown, instanceTransforms };
}
