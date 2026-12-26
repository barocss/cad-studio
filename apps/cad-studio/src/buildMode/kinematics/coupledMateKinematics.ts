import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { BarocadGearInstanceSpec, BarocadMateSpec } from '../barocadCompiler';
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

const DOC_GEAR_METADATA_CACHE = new WeakMap<StudioDoc, readonly BarocadGearInstanceSpec[]>();

/**
 * Associates compiled `.barocad` analytic gear metadata (`compiled.gears`) with a `StudioDoc`
 * so Try It kinematics and collision clamping reuse exact gear axes, centers, and tooth counts
 * without re-inferring involute tooth loops from meshes/sketches.
 */
export function registerDocGearMetadata(
  doc: StudioDoc,
  gears: readonly BarocadGearInstanceSpec[] | undefined,
): void {
  if (gears && gears.length > 0) {
    DOC_GEAR_METADATA_CACHE.set(doc, gears);
  }
}

function principalAxisOfVec3(v: readonly [number, number, number]): 'x' | 'y' | 'z' | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-9) return null;
  if (Math.abs(v[0]) / len >= 0.96) return 'x';
  if (Math.abs(v[1]) / len >= 0.96) return 'y';
  if (Math.abs(v[2]) / len >= 0.96) return 'z';
  return null;
}

function addPartRefAxis(
  map: Map<string, Set<'x' | 'y' | 'z'>>,
  ref: string | null | undefined,
  axis: 'x' | 'y' | 'z',
): void {
  if (!ref) return;
  let set = map.get(ref);
  if (!set) {
    set = new Set<'x' | 'y' | 'z'>();
    map.set(ref, set);
  }
  set.add(axis);
}

function resolveHintBodyIndex(
  hint: BarocadGearInstanceSpec,
  bodies: readonly BodyResult[],
  bodyIndexByKey: ReadonlyMap<string, number>,
  doc: StudioDoc,
): number | null {
  const byKey = bodyIndexByKey.get(hint.bodyKey);
  if (byKey !== undefined && bodies[byKey].mesh.indices.length > 0) {
    return byKey;
  }
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i].mesh.indices.length === 0) continue;
    const label = doc.bodies?.[bodies[i].key]?.name;
    if (label && (label === hint.id || label === hint.partName)) {
      return i;
    }
  }
  return null;
}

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
  gearHints?: readonly BarocadGearInstanceSpec[],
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

  const effectiveGearHints = gearHints ?? DOC_GEAR_METADATA_CACHE.get(doc);
  const detectedByIndex = new Map<number, DetectedInvoluteGearInfo>();
  const annotatedBodyIndices = new Set<number>();
  const partRefAxes = new Map<string, Set<'x' | 'y' | 'z'>>();
  const hintsByPartRef = new Map<string, BarocadGearInstanceSpec>();

  if (effectiveGearHints && effectiveGearHints.length > 0) {
    const bodyIndexByKey = new Map<string, number>();
    for (let i = 0; i < bodies.length; i++) {
      bodyIndexByKey.set(bodies[i].key, i);
    }
    const hintBodyIndexById = new Map<string, number>();
    const resolvedHintEntries: {
      readonly hint: BarocadGearInstanceSpec;
      readonly bodyIndex: number | null;
      readonly pAxis: 'x' | 'y' | 'z' | null;
    }[] = [];

    for (const hint of effectiveGearHints) {
      const pAxis = principalAxisOfVec3(hint.axis);
      const bodyIndex = resolveHintBodyIndex(hint, bodies, bodyIndexByKey, doc);
      if (bodyIndex !== null) {
        annotatedBodyIndices.add(bodyIndex);
        hintBodyIndexById.set(hint.id, bodyIndex);
      }
      if (pAxis) {
        addPartRefAxis(partRefAxes, hint.id, pAxis);
        addPartRefAxis(partRefAxes, hint.partName, pAxis);
        addPartRefAxis(partRefAxes, hint.bodyKey, pAxis);
        if (bodyIndex !== null) {
          const bodyLabel = doc.bodies?.[bodies[bodyIndex].key]?.name;
          addPartRefAxis(partRefAxes, bodyLabel, pAxis);
          addPartRefAxis(partRefAxes, extractBodyPartPrefix(bodies[bodyIndex], doc), pAxis);
        }
      }
      hintsByPartRef.set(hint.id, hint);
      if (!hintsByPartRef.has(hint.partName)) {
        hintsByPartRef.set(hint.partName, hint);
      }
      hintsByPartRef.set(hint.bodyKey, hint);
      resolvedHintEntries.push({ hint, bodyIndex, pAxis });
    }

    for (const { hint, bodyIndex, pAxis } of resolvedHintEntries) {
      if (bodyIndex === null || pAxis !== gearAxis) continue;
      if (detectedByIndex.has(bodyIndex)) continue;
      const body = bodies[bodyIndex];
      const b = body.mesh.bounds;
      const internal = Boolean(hint.internal);
      const teeth = hint.teeth;
      const mod = hint.module;
      if (!Number.isFinite(teeth) || teeth <= 0 || !Number.isFinite(mod) || mod <= 0) continue;
      const pitchRadius =
        Number.isFinite(hint.pitchRadius) && hint.pitchRadius > 0
          ? hint.pitchRadius
          : 0.5 * teeth * mod;
      const tipRadius = internal ? (teeth / 2 - 1) * mod : (teeth / 2 + 1) * mod;
      const rootRadius = internal
        ? (teeth / 2 + 1.25) * mod
        : Math.max(0.1 * mod, (teeth / 2 - 1.25) * mod);
      const boundsOuterR = 0.25 * ((b.max[uAxis] - b.min[uAxis]) + (b.max[vAxis] - b.min[vAxis]));
      const outerRadius = internal ? Math.max(rootRadius, boundsOuterR) : tipRadius;
      const axialMin = b.min[gearAxisIdx];
      const axialMax = b.max[gearAxisIdx];
      const faceWidth = Math.max(1e-3, axialMax - axialMin);
      const peerIndices: number[] = [];
      for (const peer of hint.meshingWith ?? []) {
        const peerIdx = bodyIndexByKey.get(peer.bodyKey) ?? hintBodyIndexById.get(peer.id);
        if (peerIdx !== undefined && peerIdx !== bodyIndex && !peerIndices.includes(peerIdx)) {
          peerIndices.push(peerIdx);
        }
      }
      detectedByIndex.set(bodyIndex, {
        bodyIndex,
        internal,
        teeth,
        mod,
        pitchRadius,
        tipRadius,
        rootRadius,
        outerRadius,
        center: [hint.center[0], hint.center[1], hint.center[2]],
        axialMin,
        axialMax,
        faceWidth,
        partPrefix: extractBodyPartPrefix(body, doc) ?? (hint.partName || null),
        gearId: hint.id,
        ...(peerIndices.length > 0 ? { meshingPeerIndices: peerIndices } : {}),
      });
    }
  }

  for (let i = 0; i < bodies.length; i++) {
    if (annotatedBodyIndices.has(i)) continue;
    const info = detectInvoluteGearBody(bodies[i], i, gearAxis, doc);
    if (info) {
      detectedByIndex.set(i, info);
      addPartRefAxis(partRefAxes, info.partPrefix, gearAxis);
      addPartRefAxis(partRefAxes, doc.bodies?.[bodies[i].key]?.name, gearAxis);
      addPartRefAxis(partRefAxes, bodies[i].key, gearAxis);
    }
  }

  const queue: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const activeGears: { readonly gear: DetectedInvoluteGearInfo; readonly ratio: number }[] = [];
  const visitedGears = new Set<number>();
  const followersByBody = new Map<number, CoupledGearFollowerSpec>();
  const knownPartRatios = new Map<string, { readonly ratio: number; readonly gear?: DetectedInvoluteGearInfo }>();

  const registerKnownRatioRef = (
    ref: string | null | undefined,
    ratio: number,
    gearInfo?: DetectedInvoluteGearInfo,
  ) => {
    if (!ref || ref === mate.partA) return;
    if (!knownPartRatios.has(ref)) {
      knownPartRatios.set(ref, { ratio, gear: gearInfo });
    }
  };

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
    const primaryLabel = doc.bodies?.[bodies[primaryBodyIndex].key]?.name;
    if (gearInfo?.gearId && gearInfo.gearId !== mate.partB) {
      registerKnownRatioRef(gearInfo.gearId, ratio, gearInfo);
    }
    if (primaryLabel && primaryLabel !== mate.partB) {
      registerKnownRatioRef(primaryLabel, ratio, gearInfo);
    }
    if (partPrefix && partPrefix !== mate.partA && partPrefix !== mate.partB) {
      registerKnownRatioRef(partPrefix, ratio, gearInfo);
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
          registerKnownRatioRef(siblingGear.gearId, ratio, siblingGear);
          registerKnownRatioRef(doc.bodies?.[bodies[j].key]?.name, ratio, siblingGear);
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

    let fallbackDriverGear: DetectedInvoluteGearInfo | undefined;
    for (const idx of partBIndices) {
      visitedGears.add(idx);
      const bodyLabel = doc.bodies?.[bodies[idx].key]?.name;
      const g = detectedByIndex.get(idx);
      if (!g) {
        registerKnownRatioRef(bodyLabel, 1);
        continue;
      }
      if (!fallbackDriverGear) fallbackDriverGear = g;
      const pivotDist2D = Math.hypot(g.center[uAxis] - matePivot[uAxis], g.center[vAxis] - matePivot[vAxis]);
      if (pivotDist2D <= Math.max(0.5, 0.15 * g.mod)) {
        queue.push({ gear: g, ratio: 1 });
        activeGears.push({ gear: g, ratio: 1 });
        knownPartRatios.set(mate.partB, { ratio: 1, gear: g });
        registerKnownRatioRef(g.partPrefix, 1, g);
        registerKnownRatioRef(g.gearId, 1, g);
        registerKnownRatioRef(bodyLabel, 1, g);
      }
    }
    if (!knownPartRatios.has(mate.partB)) {
      knownPartRatios.set(mate.partB, { ratio: 1, gear: fallbackDriverGear });
    }
  }

  const inferExplicitGearMateAxis = (gm: BarocadMateSpec): 'x' | 'y' | 'z' | undefined => {
    if (gm.axis !== undefined) return gm.axis;
    const axesA = partRefAxes.get(gm.partA);
    const axesB = partRefAxes.get(gm.partB);
    if (axesA?.has(gearAxis!) || axesB?.has(gearAxis!)) {
      return gearAxis!;
    }
    const firstA = axesA ? [...axesA][0] : undefined;
    const firstB = axesB ? [...axesB][0] : undefined;
    return firstA ?? firstB;
  };

  const explicitGearMates = (allMates ?? []).filter(
    m => (m.kind as string) === 'gear' && (inferExplicitGearMateAxis(m) ?? gearAxis) === gearAxis,
  );

  let progressed = true;
  while (queue.length > 0 || progressed) {
    while (queue.length > 0) {
      const { gear: a, ratio: ratioA } = queue.shift()!;

      if (a.meshingPeerIndices && a.meshingPeerIndices.length > 0) {
        for (const peerIdx of a.meshingPeerIndices) {
          const b = detectedByIndex.get(peerIdx);
          if (!b || visitedGears.has(b.bodyIndex) || partBSet.has(b.bodyIndex) || partASet.has(b.bodyIndex)) {
            continue;
          }
          let ratioB: number;
          if (!a.internal && !b.internal) {
            ratioB = -ratioA * (a.teeth / b.teeth);
          } else if (a.internal !== b.internal) {
            const ring = a.internal ? a : b;
            const ext = a.internal ? b : a;
            if (ring.teeth <= ext.teeth + 2) continue;
            ratioB = ratioA * (a.teeth / b.teeth);
          } else {
            continue;
          }
          visitedGears.add(b.bodyIndex);
          recordFollowerPart(b.bodyIndex, ratioB, b.center, b.partPrefix, b);
          queue.push({ gear: b, ratio: ratioB });
        }
      }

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
        let effectiveExplicitRatio = rawExplicitRatio;
        const hintA = hintsByPartRef.get(gm.partA);
        const hintB = hintsByPartRef.get(gm.partB);
        if (hintA && hintB && dotVec3(hintA.axis, hintB.axis) < 0) {
          const autoLocalRatio =
            (Boolean(hintA.internal) !== Boolean(hintB.internal) ? 1 : -1)
            * -1
            * (hintA.teeth / hintB.teeth);
          if (Math.abs(rawExplicitRatio - autoLocalRatio) <= 1e-9) {
            effectiveExplicitRatio = -rawExplicitRatio;
          }
        }
        ratioTarget = forward
          ? srcInfo.ratio * effectiveExplicitRatio
          : srcInfo.ratio / effectiveExplicitRatio;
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
  gearHints?: readonly BarocadGearInstanceSpec[],
): readonly CoupledGearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates, gearHints)
    .coupledGearFollowers;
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
  gearHints?: readonly BarocadGearInstanceSpec[],
): readonly CoupledLinearFollowerSpec[] {
  return solveCoupledMateKinematics(mate, partBIndices, bodies, doc, allMates, gearHints)
    .coupledLinearFollowers;
}
