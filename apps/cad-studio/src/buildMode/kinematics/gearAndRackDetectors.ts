import { dimNumber, type Dim, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  axisToIndex,
  crossVec3,
  extractBodyPartPrefix,
  normalizeVec3,
  parseFiniteVec3,
  rotatePointAroundPivot,
} from './elasticSpringCoupling';

export interface DetectedInvoluteGearInfo {
  readonly bodyIndex: number;
  readonly internal: boolean;
  readonly teeth: number;
  readonly mod: number;
  readonly pitchRadius: number;
  readonly tipRadius: number;
  readonly rootRadius: number;
  readonly outerRadius: number;
  readonly center: readonly [number, number, number];
  readonly axialMin: number;
  readonly axialMax: number;
  readonly faceWidth: number;
  readonly partPrefix: string | null;
  readonly gearId?: string;
  readonly meshingPeerIndices?: readonly number[];
}

export interface DetectedInvoluteRackInfo {
  readonly bodyIndex: number;
  readonly mod: number;
  readonly pitchLinePoint: readonly [number, number, number];
  readonly outwardToothNormal: readonly [number, number, number];
  readonly travelDir: readonly [number, number, number];
  readonly extrudeAxis: 'x' | 'y' | 'z';
  readonly halfLength: number;
  readonly axialMin: number;
  readonly axialMax: number;
  readonly faceWidth: number;
  readonly partPrefix: string | null;
}

type RigidNodeTransformStep =
  | { readonly kind: 'translate'; readonly offset: readonly [number, number, number] }
  | { readonly kind: 'rotate'; readonly axis: 'x' | 'y' | 'z'; readonly angle: number; readonly pivot: readonly [number, number, number] };

function readFiniteDim(raw: unknown, parameters: Readonly<Record<string, number>> | null | undefined): number {
  if (typeof raw === 'number') return raw;
  const resolved = dimNumber(raw as Dim, parameters);
  return Number.isFinite(resolved) ? resolved : Number(raw);
}

interface TracedExtrudeSketchChain {
  readonly extrudeNode: Record<string, unknown>;
  readonly skNode: Record<string, unknown>;
  readonly reverseTransforms: readonly RigidNodeTransformStep[];
  readonly pureRigidChain: boolean;
}

function traceExtrudeSketchChain(body: BodyResult, doc: StudioDoc): TracedExtrudeSketchChain | null {
  if (body.mesh.indices.length === 0) return null;
  const keyMatch = /^b(\d+)$/.exec(body.key);
  if (!keyMatch) return null;

  let nodeIdx = Number(keyMatch[1]);
  const visited = new Set<number>();
  const reverseTransforms: RigidNodeTransformStep[] = [];
  let pureRigidChain = true;
  let extrudeNode: Record<string, unknown> | null = null;

  while (Number.isInteger(nodeIdx) && nodeIdx >= 0 && nodeIdx < doc.nodes.length && !visited.has(nodeIdx)) {
    visited.add(nodeIdx);
    const node = doc.nodes[nodeIdx] as unknown as Record<string, unknown>;
    if (!node || typeof node !== 'object') break;
    const kind = typeof node.kind === 'string' ? node.kind : '';

    if (kind === 'extrude') {
      extrudeNode = node;
      break;
    }
    if (kind === 'translate') {
      reverseTransforms.push({ kind: 'translate', offset: parseFiniteVec3(node.offset, [0, 0, 0]) });
    } else if (kind === 'rotate') {
      const rotAxis = node.axis === 'x' || node.axis === 'y' || node.axis === 'z' ? node.axis : 'z';
      const angle = Number.isFinite(Number(node.angle)) ? Number(node.angle) : 0;
      reverseTransforms.push({ kind: 'rotate', axis: rotAxis, angle, pivot: parseFiniteVec3(node.pivot, [0, 0, 0]) });
    } else if (kind !== 'fillet' && kind !== 'chamfer' && !(kind === 'boolean' && node.op === 'subtract')) {
      pureRigidChain = false;
    }

    const parent = node.parent as Record<string, unknown> | undefined;
    if (parent && typeof parent.node === 'number') { nodeIdx = parent.node; continue; }
    if (kind === 'boolean' && node.op === 'subtract') {
      const sideA = node.a as Record<string, unknown> | undefined;
      if (sideA && typeof sideA.node === 'number') { nodeIdx = sideA.node; continue; }
    }
    break;
  }

  if (!extrudeNode || typeof extrudeNode.sketch !== 'number') return null;
  const skIdx = extrudeNode.sketch;
  if (!Number.isInteger(skIdx) || skIdx < 0 || skIdx >= doc.nodes.length) return null;
  const skNode = doc.nodes[skIdx] as unknown as Record<string, unknown>;
  if (!skNode || skNode.kind !== 'sketch') return null;

  return { extrudeNode, skNode, reverseTransforms, pureRigidChain };
}

interface ParsedInvoluteToothLoop {
  readonly teeth: number;
  readonly rMin: number;
  readonly rMax: number;
  readonly c0x: number;
  readonly c0y: number;
}

function parseInvoluteToothLoop(
  segments: readonly Record<string, unknown>[],
  parameters: Readonly<Record<string, number>> | null | undefined,
): ParsedInvoluteToothLoop | null {
  if (segments.length < 24) return null;

  const arcRadii: number[] = [];
  let c0x = 0;
  let c0y = 0;
  let hasCenter = false;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || typeof seg !== 'object') return null;
    if (seg.kind !== 'arc') continue;

    const nextSeg = segments[(i + 1) % segments.length];
    if (nextSeg && nextSeg.kind === 'arc') return null;

    const start = seg.start;
    const center = seg.center;
    if (!Array.isArray(start) || start.length < 2 || !Array.isArray(center) || center.length < 2) {
      return null;
    }
    const sx = readFiniteDim(start[0], parameters);
    const sy = readFiniteDim(start[1], parameters);
    const cx = readFiniteDim(center[0], parameters);
    const cy = readFiniteDim(center[1], parameters);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
      return null;
    }
    if (!hasCenter) {
      c0x = cx;
      c0y = cy;
      hasCenter = true;
    } else if (Math.hypot(cx - c0x, cy - c0y) > 1e-2) {
      return null;
    }

    const r = Math.hypot(sx - cx, sy - cy);
    if (!Number.isFinite(r) || r <= 1e-4) return null;
    arcRadii.push(r);
  }

  if (arcRadii.length < 12 || arcRadii.length % 2 !== 0) return null;
  const teeth = arcRadii.length / 2;
  if (teeth < 6 || teeth > 200) return null;

  let rMax = -Infinity;
  let rMin = Infinity;
  for (const r of arcRadii) {
    if (r > rMax) rMax = r;
    if (r < rMin) rMin = r;
  }
  const radialBand = rMax - rMin;
  if (!Number.isFinite(radialBand) || radialBand <= 1e-3) return null;

  const bandTol = 0.06 * radialBand;
  let prevIsMax: boolean | null = null;
  let firstIsMax: boolean | null = null;
  let maxCount = 0;

  for (const r of arcRadii) {
    const isMax = Math.abs(r - rMax) <= bandTol;
    const isMin = Math.abs(r - rMin) <= bandTol;
    if (!isMax && !isMin) return null;
    if (prevIsMax !== null && isMax === prevIsMax) return null;
    if (firstIsMax === null) firstIsMax = isMax;
    prevIsMax = isMax;
    if (isMax) maxCount++;
  }
  if (maxCount !== teeth || prevIsMax === firstIsMax) return null;

  return { teeth, rMin, rMax, c0x, c0y };
}

function extractOuterCircularRimRadius(
  skNode: Record<string, unknown>,
  parameters: Readonly<Record<string, number>> | null | undefined,
): number | null {
  if (skNode.profile === 'circle') {
    const r = readFiniteDim(skNode.radius, parameters);
    return Number.isFinite(r) && r > 1e-4 ? r : null;
  }
  if (skNode.profile === 'loop' && skNode.closed !== false && Array.isArray(skNode.segments)) {
    const segs = skNode.segments as readonly Record<string, unknown>[];
    if (segs.length === 0) return null;
    let c0x = 0;
    let c0y = 0;
    let r0 = 0;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (!seg || typeof seg !== 'object' || seg.kind !== 'arc') return null;
      const start = seg.start;
      const center = seg.center;
      if (!Array.isArray(start) || start.length < 2 || !Array.isArray(center) || center.length < 2) {
        return null;
      }
      const sx = readFiniteDim(start[0], parameters);
      const sy = readFiniteDim(start[1], parameters);
      const cx = readFiniteDim(center[0], parameters);
      const cy = readFiniteDim(center[1], parameters);
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(cx) || !Number.isFinite(cy)) {
        return null;
      }
      const r = Math.hypot(sx - cx, sy - cy);
      if (!Number.isFinite(r) || r <= 1e-4) return null;
      if (i === 0) {
        c0x = cx;
        c0y = cy;
        r0 = r;
      } else if (Math.hypot(cx - c0x, cy - c0y) > 1e-2 || Math.abs(r - r0) > 1e-2) {
        return null;
      }
    }
    return r0;
  }
  return null;
}

export function detectInvoluteGearBody(
  body: BodyResult,
  bodyIndex: number,
  targetAxis: 'x' | 'y' | 'z',
  doc: StudioDoc,
): DetectedInvoluteGearInfo | null {
  const traced = traceExtrudeSketchChain(body, doc);
  if (!traced) return null;
  const { extrudeNode, skNode, reverseTransforms, pureRigidChain } = traced;
  const params = doc.parameters;

  let internal = false;
  let teeth = 0;
  let mod = 0;
  let tipRadius = 0;
  let rootRadius = 0;
  let outerRadius = 0;
  let c0x = 0;
  let c0y = 0;

  if (skNode.profile === 'loop' && Array.isArray(skNode.segments)) {
    const extLoop = parseInvoluteToothLoop(skNode.segments as readonly Record<string, unknown>[], params);
    if (extLoop) {
      const Ra = extLoop.rMax;
      const Rf = extLoop.rMin;
      const candidateMod = (Ra - Rf) / 2.25;
      if (
        Number.isFinite(candidateMod)
        && candidateMod > 1e-3
        && Math.abs(Ra - (extLoop.teeth / 2 + 1) * candidateMod) <= 0.15 * candidateMod
      ) {
        internal = false;
        teeth = extLoop.teeth;
        mod = candidateMod;
        tipRadius = Ra;
        rootRadius = Rf;
        outerRadius = Ra;
        c0x = extLoop.c0x;
        c0y = extLoop.c0y;
      }
    }
  }

  if (mod <= 0 && Array.isArray(skNode.holes) && skNode.holes.length > 0) {
    const outerRimR = extractOuterCircularRimRadius(skNode, params);
    if (outerRimR !== null) {
      for (const rawHole of skNode.holes) {
        if (!Array.isArray(rawHole)) continue;
        const intLoop = parseInvoluteToothLoop(rawHole as readonly Record<string, unknown>[], params);
        if (!intLoop || intLoop.teeth < 12) continue;
        const rTipIn = intLoop.rMin;
        const rRootOut = intLoop.rMax;
        const candidateMod = (rRootOut - rTipIn) / 2.25;
        if (!Number.isFinite(candidateMod) || candidateMod <= 1e-3) continue;
        if (Math.abs(rTipIn - (intLoop.teeth / 2 - 1) * candidateMod) > 0.15 * candidateMod) continue;
        if (outerRimR <= rRootOut + 1e-3) continue;

        internal = true;
        teeth = intLoop.teeth;
        mod = candidateMod;
        tipRadius = rTipIn;
        rootRadius = rRootOut;
        outerRadius = outerRimR;
        c0x = intLoop.c0x;
        c0y = intLoop.c0y;
        break;
      }
    }
  }

  if (mod <= 0) return null;
  const pitchRadius = 0.5 * teeth * mod;

  const axisIdx = axisToIndex(targetAxis);
  const uAxis = ((axisIdx + 1) % 3) as 0 | 1 | 2;
  const vAxis = ((axisIdx + 2) % 3) as 0 | 1 | 2;
  const b = body.mesh.bounds;
  const expectedDiam = 2 * outerRadius;
  if (
    Math.abs(b.max[uAxis] - b.min[uAxis] - expectedDiam) > 0.15 * expectedDiam
    || Math.abs(b.max[vAxis] - b.min[vAxis] - expectedDiam) > 0.15 * expectedDiam
  ) {
    return null;
  }

  const boundsCenter: readonly [number, number, number] = [
    0.5 * (b.min[0] + b.max[0]),
    0.5 * (b.min[1] + b.max[1]),
    0.5 * (b.min[2] + b.max[2]),
  ];

  // Reconstruct exact analytical 3D shaft center from sketch plane + extrude mid-height + transform chain.
  let center: readonly [number, number, number] = boundsCenter;
  if (pureRigidChain) {
    const planeObj = (skNode.plane ?? {}) as Record<string, unknown>;
    const origin = parseFiniteVec3(planeObj.origin, [0, 0, 0]);
    const normal = normalizeVec3(parseFiniteVec3(planeObj.normal, [0, 0, 1]));
    const xAxis = normalizeVec3(parseFiniteVec3(planeObj.xAxis, [1, 0, 0]));
    const yAxis = normalizeVec3(crossVec3(normal, xAxis));
    const rawHeight = readFiniteDim(extrudeNode.height ?? extrudeNode.depth ?? 0, params);
    const height = Number.isFinite(rawHeight) ? rawHeight : 0;
    const zMidLocal = extrudeNode.symmetric === true ? 0 : 0.5 * height;

    let pt: readonly [number, number, number] = [
      origin[0] + c0x * xAxis[0] + c0y * yAxis[0] + zMidLocal * normal[0],
      origin[1] + c0x * xAxis[1] + c0y * yAxis[1] + zMidLocal * normal[1],
      origin[2] + c0x * xAxis[2] + c0y * yAxis[2] + zMidLocal * normal[2],
    ];
    let worldNormal = normal;

    for (let ti = reverseTransforms.length - 1; ti >= 0; ti--) {
      const step = reverseTransforms[ti];
      if (step.kind === 'translate') {
        pt = [pt[0] + step.offset[0], pt[1] + step.offset[1], pt[2] + step.offset[2]];
      } else {
        pt = rotatePointAroundPivot(pt, step.axis, step.angle, step.pivot);
        worldNormal = rotatePointAroundPivot(worldNormal, step.axis, step.angle, [0, 0, 0]);
      }
    }

    if (Math.abs(worldNormal[axisIdx]) < 0.96) return null;
    if (
      Math.hypot(pt[0] - boundsCenter[0], pt[1] - boundsCenter[1], pt[2] - boundsCenter[2])
      <= 0.35 * outerRadius
    ) {
      center = pt;
    }
  }

  const axialMin = b.min[axisIdx];
  const axialMax = b.max[axisIdx];
  const faceWidth = Math.max(1e-3, axialMax - axialMin);
  return {
    bodyIndex, internal, teeth, mod, pitchRadius, tipRadius, rootRadius,
    outerRadius, center, axialMin, axialMax, faceWidth,
    partPrefix: extractBodyPartPrefix(body, doc),
  };
}

export function detectInvoluteRackBody(
  body: BodyResult,
  bodyIndex: number,
  doc: StudioDoc,
): DetectedInvoluteRackInfo | null {
  const traced = traceExtrudeSketchChain(body, doc);
  if (!traced || !traced.pureRigidChain) return null;
  const { extrudeNode, skNode, reverseTransforms } = traced;
  const params = doc.parameters;

  if (skNode.closed === false) return null;
  if (skNode.profile !== 'polygon' && skNode.profile !== 'loop') return null;

  const rawPts: [number, number][] = [];
  const rawIsLine: boolean[] = [];

  if (skNode.profile === 'polygon') {
    if (!Array.isArray(skNode.points)) return null;
    for (const pt of skNode.points) {
      if (!Array.isArray(pt) || pt.length < 2) return null;
      const x = readFiniteDim(pt[0], params);
      const y = readFiniteDim(pt[1], params);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      rawPts.push([x, y]);
      rawIsLine.push(true);
    }
  } else {
    if (!Array.isArray(skNode.segments)) return null;
    const segs = skNode.segments as readonly Record<string, unknown>[];
    if (parseInvoluteToothLoop(segs, params) !== null) return null;
    if (extractOuterCircularRimRadius(skNode, params) !== null) return null;
    for (const seg of segs) {
      if (!seg || typeof seg !== 'object' || !Array.isArray(seg.start) || seg.start.length < 2) {
        return null;
      }
      const x = readFiniteDim(seg.start[0], params);
      const y = readFiniteDim(seg.start[1], params);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      rawPts.push([x, y]);
      rawIsLine.push(seg.kind === 'line');
    }
  }

  const pts: [number, number][] = [];
  const edgeIsLine: boolean[] = [];
  for (let i = 0; i < rawPts.length; i++) {
    const cur = rawPts[i];
    if (pts.length > 0 && Math.hypot(cur[0] - pts[pts.length - 1][0], cur[1] - pts[pts.length - 1][1]) <= 1e-6) {
      continue;
    }
    pts.push(cur);
    edgeIsLine.push(rawIsLine[i]);
  }
  if (pts.length >= 2 && Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) <= 1e-6) {
    pts.pop();
    edgeIsLine.pop();
  }

  const m = pts.length;
  if (m < 16) return null;

  const candidateNormals: [number, number][] = [];
  const seenNormalKeys = new Set<string>();
  for (let i = 0; i < m; i++) {
    if (!edgeIsLine[i]) continue;
    const a = pts[i];
    const b = pts[(i + 1) % m];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len <= 1e-4) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    for (const [nx, ny] of [[-uy, ux], [uy, -ux]] as const) {
      const key = `${Math.round(nx * 1000)},${Math.round(ny * 1000)}`;
      if (!seenNormalKeys.has(key)) {
        seenNormalKeys.add(key);
        candidateNormals.push([nx, ny]);
      }
    }
  }

  const hArr = new Float64Array(m);
  const sArr = new Float64Array(m);
  let matchedMod = 0;
  let matchedTeeth = 0;
  let matchedPitch = 0;
  let matchedPitch2D: [number, number] = [0, 0];
  let matchedNormal2D: [number, number] = [0, 1];
  let matchedTravel2D: [number, number] = [1, 0];

  for (const [nx, ny] of candidateNormals) {
    const tx = -ny;
    const ty = nx;
    let hMax = -Infinity;
    let hMin = Infinity;
    for (let i = 0; i < m; i++) {
      const h = nx * pts[i][0] + ny * pts[i][1];
      hArr[i] = h;
      sArr[i] = tx * pts[i][0] + ty * pts[i][1];
      if (h > hMax) hMax = h;
      if (h < hMin) hMin = h;
    }

    const totalH = hMax - hMin;
    if (!Number.isFinite(totalH) || totalH <= 1e-3) continue;
    const topTol = Math.max(1e-3, 1e-3 * totalH);

    let startAnchor = -1;
    for (let i = 0; i < m; i++) {
      if (hMax - hArr[i] > topTol) {
        startAnchor = i;
        break;
      }
    }
    if (startAnchor < 0) continue;

    interface CrestRun {
      readonly firstIdx: number;
      readonly lastIdx: number;
      readonly sMid: number;
      readonly width: number;
    }

    const runs: CrestRun[] = [];
    let step = 1;
    let validCrests = true;
    while (step < m) {
      const idx = (startAnchor + step) % m;
      if (hMax - hArr[idx] > topTol) {
        step++;
        continue;
      }
      const runIndices: number[] = [idx];
      let sMin = sArr[idx];
      let sMax = sArr[idx];
      while (step + 1 < m) {
        const prevIdx = runIndices[runIndices.length - 1];
        const nextIdx = (startAnchor + step + 1) % m;
        if (hMax - hArr[nextIdx] > topTol) break;
        if (!edgeIsLine[prevIdx]) {
          validCrests = false;
          break;
        }
        runIndices.push(nextIdx);
        if (sArr[nextIdx] < sMin) sMin = sArr[nextIdx];
        if (sArr[nextIdx] > sMax) sMax = sArr[nextIdx];
        step++;
      }
      if (!validCrests) break;
      const width = sMax - sMin;
      if (runIndices.length >= 2 && width > 1e-3) {
        runs.push({
          firstIdx: runIndices[0],
          lastIdx: runIndices[runIndices.length - 1],
          sMid: 0.5 * (sMin + sMax),
          width,
        });
      }
      step++;
    }

    if (!validCrests || runs.length < 4) continue;
    const nTeeth = runs.length;

    let idxMinS = 0;
    for (let i = 1; i < nTeeth; i++) {
      if (runs[i].sMid < runs[idxMinS].sMid) idxMinS = i;
    }

    let incOk = true;
    let decOk = true;
    for (let k = 0; k < nTeeth - 1; k++) {
      if (runs[(idxMinS + k + 1) % nTeeth].sMid <= runs[(idxMinS + k) % nTeeth].sMid) incOk = false;
      if (runs[(idxMinS - k - 1 + 2 * nTeeth) % nTeeth].sMid <= runs[(idxMinS - k + nTeeth) % nTeeth].sMid) {
        decOk = false;
      }
    }
    const cycDir: 1 | -1 | 0 = incOk ? 1 : decOk ? -1 : 0;
    if (cycDir === 0) continue;

    const ordered: CrestRun[] = [];
    for (let k = 0; k < nTeeth; k++) {
      ordered.push(runs[(idxMinS + cycDir * k + 2 * nTeeth) % nTeeth]);
    }

    const pitch = (ordered[nTeeth - 1].sMid - ordered[0].sMid) / (nTeeth - 1);
    const mod = pitch / Math.PI;
    if (!Number.isFinite(mod) || mod < 0.05) continue;

    let widthSum = 0;
    for (const c of ordered) widthSum += c.width;
    const meanWidth = widthSum / nTeeth;
    if (meanWidth < 0.06 * pitch || meanWidth > 0.80 * pitch) continue;

    let uniformPitchAndWidth = true;
    for (let k = 0; k < nTeeth; k++) {
      if (Math.abs(ordered[k].width - meanWidth) > 0.12 * pitch) {
        uniformPitchAndWidth = false;
        break;
      }
      if (k < nTeeth - 1 && Math.abs(ordered[k + 1].sMid - ordered[k].sMid - pitch) > 0.06 * pitch) {
        uniformPitchAndWidth = false;
        break;
      }
    }
    if (!uniformPitchAndWidth) continue;

    let minRootH = Infinity;
    let depthSum = 0;
    let valleysValid = true;

    for (let k = 0; k < nTeeth - 1; k++) {
      const cA = ordered[k];
      const cB = ordered[k + 1];
      let vIdx = cycDir === 1 ? (cA.lastIdx + 1) % m : (cB.lastIdx + 1) % m;
      const stopIdx = cycDir === 1 ? cB.firstIdx : cA.firstIdx;
      let valleyMinH = Infinity;
      let valleyCount = 0;
      let guard = 0;
      while (vIdx !== stopIdx && guard < m) {
        if (hArr[vIdx] < valleyMinH) valleyMinH = hArr[vIdx];
        valleyCount++;
        vIdx = (vIdx + 1) % m;
        guard++;
      }
      if (valleyCount === 0 || !Number.isFinite(valleyMinH) || Math.abs(hMax - valleyMinH - 2.25 * mod) > 0.28 * mod) {
        valleysValid = false;
        break;
      }
      if (valleyMinH < minRootH) minRootH = valleyMinH;
      depthSum += hMax - valleyMinH;
    }
    if (!valleysValid) continue;
    if (Math.abs(depthSum / (nTeeth - 1) - 2.25 * mod) > 0.22 * mod) continue;
    if (hMin >= minRootH - 0.05 * mod) continue;

    const sCenter = 0.5 * (ordered[0].sMid + ordered[nTeeth - 1].sMid);
    const hPitch = hMax - mod;
    matchedMod = mod;
    matchedTeeth = nTeeth;
    matchedPitch = pitch;
    matchedPitch2D = [sCenter * tx + hPitch * nx, sCenter * ty + hPitch * ny];
    matchedNormal2D = [nx, ny];
    matchedTravel2D = [tx, ty];
    break;
  }

  if (matchedMod <= 0 || matchedTeeth < 4) return null;

  const planeObj = (skNode.plane ?? {}) as Record<string, unknown>;
  const origin = parseFiniteVec3(planeObj.origin, [0, 0, 0]);
  const normal = normalizeVec3(parseFiniteVec3(planeObj.normal, [0, 0, 1]));
  const xAxis = normalizeVec3(parseFiniteVec3(planeObj.xAxis, [1, 0, 0]));
  const yAxis = normalizeVec3(crossVec3(normal, xAxis));
  const rawHeight = readFiniteDim(extrudeNode.height ?? extrudeNode.depth ?? 0, params);
  const height = Number.isFinite(rawHeight) ? rawHeight : 0;
  const zMidLocal = extrudeNode.symmetric === true ? 0 : 0.5 * height;

  let pitchLinePoint: readonly [number, number, number] = [
    origin[0] + matchedPitch2D[0] * xAxis[0] + matchedPitch2D[1] * yAxis[0] + zMidLocal * normal[0],
    origin[1] + matchedPitch2D[0] * xAxis[1] + matchedPitch2D[1] * yAxis[1] + zMidLocal * normal[1],
    origin[2] + matchedPitch2D[0] * xAxis[2] + matchedPitch2D[1] * yAxis[2] + zMidLocal * normal[2],
  ];
  let outwardToothNormal: readonly [number, number, number] = [
    matchedNormal2D[0] * xAxis[0] + matchedNormal2D[1] * yAxis[0],
    matchedNormal2D[0] * xAxis[1] + matchedNormal2D[1] * yAxis[1],
    matchedNormal2D[0] * xAxis[2] + matchedNormal2D[1] * yAxis[2],
  ];
  let travelDir: readonly [number, number, number] = [
    matchedTravel2D[0] * xAxis[0] + matchedTravel2D[1] * yAxis[0],
    matchedTravel2D[0] * xAxis[1] + matchedTravel2D[1] * yAxis[1],
    matchedTravel2D[0] * xAxis[2] + matchedTravel2D[1] * yAxis[2],
  ];
  let worldExtrudeAxis = normal;

  for (let ti = reverseTransforms.length - 1; ti >= 0; ti--) {
    const step = reverseTransforms[ti];
    if (step.kind === 'translate') {
      pitchLinePoint = [
        pitchLinePoint[0] + step.offset[0],
        pitchLinePoint[1] + step.offset[1],
        pitchLinePoint[2] + step.offset[2],
      ];
    } else {
      pitchLinePoint = rotatePointAroundPivot(pitchLinePoint, step.axis, step.angle, step.pivot);
      outwardToothNormal = rotatePointAroundPivot(outwardToothNormal, step.axis, step.angle, [0, 0, 0]);
      travelDir = rotatePointAroundPivot(travelDir, step.axis, step.angle, [0, 0, 0]);
      worldExtrudeAxis = rotatePointAroundPivot(worldExtrudeAxis, step.axis, step.angle, [0, 0, 0]);
    }
  }

  outwardToothNormal = normalizeVec3(outwardToothNormal);
  travelDir = normalizeVec3(travelDir);
  worldExtrudeAxis = normalizeVec3(worldExtrudeAxis);

  let extrudeAxis: 'x' | 'y' | 'z' | null = null;
  if (Math.abs(worldExtrudeAxis[0]) >= 0.96) extrudeAxis = 'x';
  else if (Math.abs(worldExtrudeAxis[1]) >= 0.96) extrudeAxis = 'y';
  else if (Math.abs(worldExtrudeAxis[2]) >= 0.96) extrudeAxis = 'z';
  if (!extrudeAxis) return null;

  const b = body.mesh.bounds;
  const boundMargin = 2 * matchedMod + 1;
  if (
    pitchLinePoint[0] < b.min[0] - boundMargin || pitchLinePoint[0] > b.max[0] + boundMargin
    || pitchLinePoint[1] < b.min[1] - boundMargin || pitchLinePoint[1] > b.max[1] + boundMargin
    || pitchLinePoint[2] < b.min[2] - boundMargin || pitchLinePoint[2] > b.max[2] + boundMargin
  ) {
    return null;
  }

  const axisIdx = axisToIndex(extrudeAxis);
  const axialMin = b.min[axisIdx];
  const axialMax = b.max[axisIdx];
  const faceWidth = Math.max(1e-3, axialMax - axialMin);
  return {
    bodyIndex, mod: matchedMod, pitchLinePoint, outwardToothNormal, travelDir,
    extrudeAxis, halfLength: 0.5 * matchedTeeth * matchedPitch, axialMin, axialMax, faceWidth,
    partPrefix: extractBodyPartPrefix(body, doc),
  };
}
