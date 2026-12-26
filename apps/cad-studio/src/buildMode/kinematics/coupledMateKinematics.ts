import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BarocadMateSpec } from '../barocadCompiler';
import {
  axisToIndex,
  axisToUnitVec3,
  bodyMatchesPartName,
  crossVec3,
  dotVec3,
  extractBodyPartPrefix,
  scaleVec3,
  subVec3,
  unionBoundsForIndices,
} from './elasticSpringCoupling';
import {
  detectInvoluteGearBody,
  detectInvoluteRackBody,
  type DetectedInvoluteGearInfo,
  type DetectedInvoluteRackInfo,
} from './gearAndRackDetectors';

export interface CoupledGearFollowerSpec {
  readonly bodyIndex: number;
  readonly ratio: number;
  readonly pivot: readonly [number, number, number];
  readonly axis?: 'x' | 'y' | 'z';
}

export interface CoupledLinearFollowerSpec {
  readonly bodyIndex: number;
  readonly offsetPerDeg: readonly [number, number, number];
}

export interface SolvedCoupledMateKinematics {
  readonly coupledGearFollowers: readonly CoupledGearFollowerSpec[];
  readonly coupledLinearFollowers: readonly CoupledLinearFollowerSpec[];
}

export function solveCoupledMateKinematics(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): SolvedCoupledMateKinematics {
  if (
    (mate.kind !== 'revolute' && mate.kind !== 'cylindrical' && mate.kind !== 'slider')
    || partBIndices.length === 0
    || bodies.length < 2
  ) {
    return { coupledGearFollowers: [], coupledLinearFollowers: [] };
  }

  const boundsB = unionBoundsForIndices(bodies, partBIndices);
  if (!boundsB) return { coupledGearFollowers: [], coupledLinearFollowers: [] };

  const partBSet = new Set(partBIndices);
  const partASet = new Set<number>();
  for (let i = 0; i < bodies.length; i++) {
    if (!partBSet.has(i) && bodyMatchesPartName(bodies[i], mate.partA, doc)) {
      partASet.add(i);
    }
  }

  const racksByIndex = new Map<number, DetectedInvoluteRackInfo>();
  for (let i = 0; i < bodies.length; i++) {
    const rack = detectInvoluteRackBody(bodies[i], i, doc);
    if (rack) {
      racksByIndex.set(i, rack);
    }
  }

  let gearAxis: 'x' | 'y' | 'z' | null = null;
  const drivingRacks: DetectedInvoluteRackInfo[] = [];

  if (mate.kind === 'slider') {
    const sliderVec = axisToUnitVec3(mate.axis ?? 'z');
    for (const idx of partBIndices) {
      const rack = racksByIndex.get(idx);
      if (!rack) continue;
      if (Math.abs(dotVec3(sliderVec, rack.travelDir)) < 0.96) continue;
      if (!gearAxis) gearAxis = rack.extrudeAxis;
      if (rack.extrudeAxis === gearAxis) {
        drivingRacks.push(rack);
      }
    }
    if (!gearAxis || drivingRacks.length === 0) {
      return { coupledGearFollowers: [], coupledLinearFollowers: [] };
    }
  } else {
    gearAxis = mate.axis ?? 'z';
  }

  const gearAxisIdx = axisToIndex(gearAxis);
  const uAxis = ((gearAxisIdx + 1) % 3) as 0 | 1 | 2;
  const vAxis = ((gearAxisIdx + 2) % 3) as 0 | 1 | 2;
  const gearAxisVec = axisToUnitVec3(gearAxis);

  const detectedByIndex = new Map<number, DetectedInvoluteGearInfo>();
  for (let i = 0; i < bodies.length; i++) {
    const info = detectInvoluteGearBody(bodies[i], i, gearAxis, doc);
    if (info) {
      detectedByIndex.set(i, info);
    }
  }

  const queue: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const activeGears: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const visitedGears = new Set<number>();
  const followersByBody = new Map<number, CoupledGearFollowerSpec>();
  const knownPartRatios = new Map<string, { readonly ratio: number; readonly gear?: DetectedInvoluteGearInfo }>();

  const recordFollowerPart = (
    primaryBodyIndex: number,
    ratio: number,
    pivot: readonly [number, number, number],
    partPrefix: string | null,
    gearInfo?: DetectedInvoluteGearInfo,
  ) => {
    followersByBody.set(primaryBodyIndex, {
      bodyIndex: primaryBodyIndex,
      ratio,
      pivot,
      axis: gearAxis!,
    });
    if (gearInfo) {
      activeGears.push({ gear: gearInfo, ratio });
    }
    if (partPrefix && partPrefix !== mate.partA && partPrefix !== mate.partB) {
      if (!knownPartRatios.has(partPrefix)) {
        knownPartRatios.set(partPrefix, { ratio, gear: gearInfo });
      }
      for (let j = 0; j < bodies.length; j++) {
        if (partBSet.has(j) || partASet.has(j) || followersByBody.has(j)) continue;
        if (bodies[j].mesh.indices.length === 0) continue;
        if (extractBodyPartPrefix(bodies[j], doc) !== partPrefix) continue;
        const siblingGear = detectedByIndex.get(j);
        if (siblingGear) {
          const d2 = Math.hypot(siblingGear.center[uAxis] - pivot[uAxis], siblingGear.center[vAxis] - pivot[vAxis]);
          if (d2 > Math.max(0.5, 0.15 * siblingGear.mod)) {
            continue;
          }
          followersByBody.set(j, { bodyIndex: j, ratio, pivot, axis: gearAxis! });
          if (!visitedGears.has(j)) {
            visitedGears.add(j);
            queue.push({ gear: siblingGear, ratio });
            activeGears.push({ gear: siblingGear, ratio });
          }
        } else {
          followersByBody.set(j, { bodyIndex: j, ratio, pivot, axis: gearAxis! });
        }
      }
    }
  };

  if (mate.kind === 'slider') {
    const sliderVec = axisToUnitVec3(mate.axis ?? 'z');
    for (const rack of drivingRacks) {
      const contactVelUnit = crossVec3(rack.outwardToothNormal, gearAxisVec);
      for (const g of detectedByIndex.values()) {
        if (g.internal || visitedGears.has(g.bodyIndex) || partBSet.has(g.bodyIndex) || partASet.has(g.bodyIndex)) {
          continue;
        }
        if (Math.abs(rack.mod - g.mod) > 0.08 * g.mod) continue;
        const axialOverlap = Math.min(rack.axialMax, g.axialMax) - Math.max(rack.axialMin, g.axialMin);
        if (axialOverlap < 0.2 * Math.min(rack.faceWidth, g.faceWidth)) continue;

        const rel = subVec3(g.center, rack.pitchLinePoint);
        const perpDist = dotVec3(rel, rack.outwardToothNormal);
        if (Math.abs(perpDist - g.pitchRadius) > 0.35 * g.mod) continue;
        const alongDist = Math.abs(dotVec3(rel, rack.travelDir));
        if (alongDist > rack.halfLength + g.pitchRadius + rack.mod) continue;

        const ratioG = (dotVec3(sliderVec, contactVelUnit) / g.pitchRadius) * (180 / Math.PI);
        if (Math.abs(ratioG) <= 1e-9) continue;

        visitedGears.add(g.bodyIndex);
        recordFollowerPart(g.bodyIndex, ratioG, g.center, g.partPrefix, g);
        queue.push({ gear: g, ratio: ratioG });
      }
    }
  } else {
    const matePivot: readonly [number, number, number] = mate.at ?? [
      0.5 * (boundsB.min[0] + boundsB.max[0]),
      0.5 * (boundsB.min[1] + boundsB.max[1]),
      0.5 * (boundsB.min[2] + boundsB.max[2]),
    ];

    for (const idx of partBIndices) {
      visitedGears.add(idx);
      const g = detectedByIndex.get(idx);
      if (!g) continue;
      const pivotDist2D = Math.hypot(g.center[uAxis] - matePivot[uAxis], g.center[vAxis] - matePivot[vAxis]);
      if (pivotDist2D <= Math.max(0.5, 0.15 * g.mod)) {
        queue.push({ gear: g, ratio: 1 });
        activeGears.push({ gear: g, ratio: 1 });
        knownPartRatios.set(mate.partB, { ratio: 1, gear: g });
        if (g.partPrefix) {
          knownPartRatios.set(g.partPrefix, { ratio: 1, gear: g });
        }
      }
    }
    if (!knownPartRatios.has(mate.partB)) {
      knownPartRatios.set(mate.partB, { ratio: 1 });
    }
  }

  const explicitGearMates = (allMates ?? []).filter(
    m => (m.kind as string) === 'gear' && (m.axis ?? 'z') === gearAxis,
  );

  let progressed = true;
  while (queue.length > 0 || progressed) {
    while (queue.length > 0) {
      const { gear: a, ratio: ratioA } = queue.shift()!;
      for (const b of detectedByIndex.values()) {
        if (visitedGears.has(b.bodyIndex) || partBSet.has(b.bodyIndex) || partASet.has(b.bodyIndex)) {
          continue;
        }
        if (Math.abs(a.mod - b.mod) > 0.05 * Math.max(1, a.mod)) continue;
        const axialOverlap = Math.min(a.axialMax, b.axialMax) - Math.max(a.axialMin, b.axialMin);
        if (axialOverlap < 0.2 * Math.min(a.faceWidth, b.faceWidth)) continue;

        const dist2D = Math.hypot(
          a.center[uAxis] - b.center[uAxis],
          a.center[vAxis] - b.center[vAxis],
        );

        let ratioB: number;
        if (!a.internal && !b.internal) {
          if (Math.abs(dist2D - (a.pitchRadius + b.pitchRadius)) > 0.28 * a.mod) continue;
          ratioB = -ratioA * (a.teeth / b.teeth);
        } else if (a.internal !== b.internal) {
          const ring = a.internal ? a : b;
          const ext = a.internal ? b : a;
          if (ring.teeth <= ext.teeth + 2) continue;
          if (Math.abs(dist2D - Math.abs(a.pitchRadius - b.pitchRadius)) > 0.28 * a.mod) continue;
          ratioB = ratioA * (a.teeth / b.teeth);
        } else {
          continue;
        }

        visitedGears.add(b.bodyIndex);
        recordFollowerPart(b.bodyIndex, ratioB, b.center, b.partPrefix, b);
        queue.push({ gear: b, ratio: ratioB });
      }
    }

    progressed = false;
    for (const gm of explicitGearMates) {
      const knownA = knownPartRatios.get(gm.partA);
      const knownB = knownPartRatios.get(gm.partB);
      if ((knownA && knownB) || (!knownA && !knownB)) continue;

      const forward = Boolean(knownA);
      const srcInfo = (forward ? knownA : knownB)!;
      const targetPart = forward ? gm.partB : gm.partA;
      if (targetPart === mate.partA || targetPart === mate.partB) continue;

      const targetIndices: number[] = [];
      for (let j = 0; j < bodies.length; j++) {
        if (partBSet.has(j) || partASet.has(j) || followersByBody.has(j)) continue;
        if (bodies[j].mesh.indices.length === 0) continue;
        if (bodyMatchesPartName(bodies[j], targetPart, doc)) {
          targetIndices.push(j);
        }
      }
      if (targetIndices.length === 0) continue;

      const targetGear = targetIndices
        .map(idx => detectedByIndex.get(idx))
        .find((g): g is DetectedInvoluteGearInfo => Boolean(g));
      const rawExplicitRatio = (gm as unknown as { readonly ratio?: number }).ratio;
      let ratioTarget: number;
      if (typeof rawExplicitRatio === 'number' && Number.isFinite(rawExplicitRatio) && Math.abs(rawExplicitRatio) > 1e-6) {
        ratioTarget = forward ? srcInfo.ratio * rawExplicitRatio : srcInfo.ratio / rawExplicitRatio;
      } else if (srcInfo.gear && targetGear) {
        const sign = srcInfo.gear.internal !== targetGear.internal ? 1 : -1;
        ratioTarget = sign * srcInfo.ratio * (srcInfo.gear.teeth / targetGear.teeth);
      } else {
        ratioTarget = -srcInfo.ratio;
      }

      const tb = unionBoundsForIndices(bodies, targetIndices)!;
      const pivot: readonly [number, number, number] = gm.at ?? targetGear?.center ?? [
        0.5 * (tb.min[0] + tb.max[0]),
        0.5 * (tb.min[1] + tb.max[1]),
        0.5 * (tb.min[2] + tb.max[2]),
      ];

      knownPartRatios.set(targetPart, { ratio: ratioTarget, gear: targetGear });
      for (const idx of targetIndices) {
        const g = detectedByIndex.get(idx);
        recordFollowerPart(idx, ratioTarget, g?.center ?? pivot, g?.partPrefix ?? targetPart, g);
        if (g && !visitedGears.has(idx)) {
          visitedGears.add(idx);
          queue.push({ gear: g, ratio: ratioTarget });
        }
      }
      progressed = true;
    }
  }

  const linearFollowersByBody = new Map<number, CoupledLinearFollowerSpec>();
  for (const { gear: g, ratio: ratioG } of activeGears) {
    if (g.internal) continue;
    for (const rack of racksByIndex.values()) {
      if (
        rack.extrudeAxis !== gearAxis
        || partBSet.has(rack.bodyIndex)
        || partASet.has(rack.bodyIndex)
        || followersByBody.has(rack.bodyIndex)
        || linearFollowersByBody.has(rack.bodyIndex)
      ) {
        continue;
      }
      if (Math.abs(rack.mod - g.mod) > 0.08 * g.mod) continue;
      const axialOverlap = Math.min(rack.axialMax, g.axialMax) - Math.max(rack.axialMin, g.axialMin);
      if (axialOverlap < 0.2 * Math.min(rack.faceWidth, g.faceWidth)) continue;

      const rel = subVec3(g.center, rack.pitchLinePoint);
      const perpDist = dotVec3(rel, rack.outwardToothNormal);
      if (Math.abs(perpDist - g.pitchRadius) > 0.35 * g.mod) continue;
      const alongDist = Math.abs(dotVec3(rel, rack.travelDir));
      if (alongDist > rack.halfLength + g.pitchRadius + rack.mod) continue;

      const vPerRad = scaleVec3(crossVec3(gearAxisVec, rack.outwardToothNormal), -g.pitchRadius);
      const tangentScalar = dotVec3(vPerRad, rack.travelDir);
      if (Math.abs(tangentScalar) <= 1e-9) continue;

      const offsetPerDeg = scaleVec3(
        rack.travelDir,
        (Math.PI / 180) * ratioG * tangentScalar,
      );
      linearFollowersByBody.set(rack.bodyIndex, {
        bodyIndex: rack.bodyIndex,
        offsetPerDeg,
      });

      if (rack.partPrefix && rack.partPrefix !== mate.partA && rack.partPrefix !== mate.partB) {
        for (let j = 0; j < bodies.length; j++) {
          if (
            partBSet.has(j)
            || partASet.has(j)
            || followersByBody.has(j)
            || linearFollowersByBody.has(j)
            || bodies[j].mesh.indices.length === 0
          ) {
            continue;
          }
          if (extractBodyPartPrefix(bodies[j], doc) !== rack.partPrefix) continue;
          linearFollowersByBody.set(j, { bodyIndex: j, offsetPerDeg });
        }
      }
    }
  }

  return {
    coupledGearFollowers: [...followersByBody.values()],
    coupledLinearFollowers: [...linearFollowersByBody.values()],
  };
}

/**
 * Detects coupled involute spur & internal ring gear followers (plus rack-driven pinions
 * and explicit `kind === 'gear'` mates), propagating signed meshing ratios via BFS.
 */
export function findCoupledGearFollowers(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): readonly CoupledGearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates).coupledGearFollowers;
}

/**
 * Detects linear involute rack followers coupled to rotating pinion gears.
 */
export function findCoupledLinearFollowers(
  mate: BarocadMateSpec,
  partBIndices: readonly number[],
  bodies: readonly BodyResult[],
  doc: StudioDoc,
  allMates?: readonly BarocadMateSpec[],
): readonly CoupledLinearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates).coupledLinearFollowers;
}
