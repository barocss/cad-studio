import { PATTERN_MAX_SAFE_COUNT } from '../../app/gizmoSafeLimits';
import type { CurvePatternGuideSpec } from '../curvePatternGuide';
import { resolveSketchNodePlane } from '../../app/splitToolPicker';
import { sketchShapes, toWorld } from '@barocss/cad-model/sketch';
import { dimNumber, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { HandleSpec, Values } from '@barocss/cad-model/app';
import {
  bodyBoundsCenter,
  clampGizmoAngle,
  isFiniteVec3,
  normalizeVec3,
  orthonormalTangentAxes,
  parseOptionalNumber,
  parseOptionalVec3,
  sketchCenter2D,
  targetBodyOf,
  type GizmoActiveInput,
  type RotationalArcGizmoSpec,
} from './shared';

/**
 * Computes the 3D rotational span ring gizmo for `circular-pattern` and `circular-feature-pattern`,
 * supporting world `x`, `y`, `z`, and arbitrary custom `axisVector` / `axisDir` axes around `(pivotX/px, pivotY/py, pivotZ/pz)`.
 */
export function resolveCircularPatternRingSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): (RotationalArcGizmoSpec & { readonly orbitRadius: number; readonly count: number }) | null {
  if (!active || (active.cmd.id !== 'circular-pattern' && active.cmd.id !== 'circular-feature-pattern' && !(active.cmd.id === 'edit' && active.cmd.icon === 'cad-pattern-circular'))) return null;
  const values = active.values;
  const customVec =
    parseOptionalVec3(values.axisVector)
    ?? (values.axis === 'picked' || values.axis === 'custom' ? parseOptionalVec3(values.axisDir) : null);
  const axis: Vec3 | null = customVec
    ? normalizeVec3(customVec)
    : values.axis === 'x'
      ? [1, 0, 0]
      : values.axis === 'y'
        ? [0, 1, 0]
        : [0, 0, 1];
  if (!axis) return null;

  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  const customOrigin = values.axis === 'picked' || values.axis === 'custom' ? parseOptionalVec3(values.axisOrigin) : null;
  const axisAt0 = parseOptionalNumber(values.axisAt0);
  const axisAt1 = parseOptionalNumber(values.axisAt1);
  const axisAtOrigin: Vec3 | null = axisAt0 !== null && axisAt1 !== null
    ? (values.axis === 'x'
        ? [center[0], axisAt0, axisAt1]
        : values.axis === 'y'
          ? [axisAt0, center[1], axisAt1]
          : [axisAt0, axisAt1, center[2]])
    : null;
  const origin: Vec3 = customOrigin ?? [
    parseOptionalNumber(values.pivotX) ?? parseOptionalNumber(values.px) ?? axisAtOrigin?.[0] ?? center[0],
    parseOptionalNumber(values.pivotY) ?? parseOptionalNumber(values.py) ?? axisAtOrigin?.[1] ?? center[1],
    parseOptionalNumber(values.pivotZ) ?? parseOptionalNumber(values.pz) ?? axisAtOrigin?.[2] ?? center[2],
  ];

  // Project body center relative to pivot onto the plane orthogonal to axis for a natural radial reference.
  const dx = center[0] - origin[0];
  const dy = center[1] - origin[1];
  const dz = center[2] - origin[2];
  const axial = dx * axis[0] + dy * axis[1] + dz * axis[2];
  const projected: Vec3 = [dx - axial * axis[0], dy - axial * axis[1], dz - axial * axis[2]];
  const orbitRadius = Math.hypot(projected[0], projected[1], projected[2]);
  const radial = normalizeVec3(projected) ?? orthonormalTangentAxes(axis)[0];

  const rawCount = parseOptionalNumber(values.count);
  if (rawCount !== null && (!Number.isInteger(rawCount) || rawCount < 2 || rawCount > PATTERN_MAX_SAFE_COUNT)) {
    return null;
  }
  const rawSpan = parseOptionalNumber(values.span);
  const value = clampGizmoAngle(rawSpan ?? 360, 1, 360, 1);
  const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 4)));
  return {
    origin,
    axis,
    radial,
    value,
    min: 1,
    max: 360,
    orbitRadius,
    count,
  };
}

/**
 * Computes the linear offset drag arrow perpendicular to the active `mirror` plane (`yz`, `xz`, `xy`, or custom plane).
 */
export function resolveMirrorOffsetHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'mirror') return null;
  const values = active.values;
  const plane = String(values.plane ?? 'yz');
  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  const key = values.offset !== undefined && values.offset !== '' ? 'offset' : 'at';
  const rawOffset = parseOptionalNumber(values[key]);

  if (plane === 'yz' || plane === 'xz' || plane === 'xy') {
    const axisIndex: 0 | 1 | 2 = plane === 'yz' ? 0 : plane === 'xz' ? 1 : 2;
    const dir: Vec3 = [0, 0, 0];
    dir[axisIndex] = 1;
    const anchor: Vec3 = [...center];
    if (rawOffset !== null) {
      anchor[axisIndex] = rawOffset;
    } else if (body?.mesh?.bounds && isFiniteVec3(body.mesh.bounds.max)) {
      anchor[axisIndex] = body.mesh.bounds.max[axisIndex];
    }
    return { key, at: anchor, dir, step: 0.5 };
  }

  const customNormal = normalizeVec3(parseOptionalVec3(values.planeNormal));
  if (!customNormal) return null;
  const baseOrigin = parseOptionalVec3(values.planeOrigin) ?? center;
  const shift = rawOffset ?? 0;
  const anchor: Vec3 = [
    baseOrigin[0] + customNormal[0] * shift,
    baseOrigin[1] + customNormal[1] * shift,
    baseOrigin[2] + customNormal[2] * shift,
  ];
  return { key, at: anchor, dir: customNormal, step: 0.5 };
}

/**
 * Interactive 3D viewport instance count handle for Linear and Circular Pattern commands (#1358).
 */
export function resolvePatternCountHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec | null {
  if (!active) return null;
  const id = active.cmd.id;
  const isLinear = id === 'linear-pattern' || id === 'linear-feature-pattern' || (id === 'edit' && active.cmd.icon === 'cad-pattern-linear');
  const isCircular = id === 'circular-pattern' || id === 'circular-feature-pattern' || (id === 'edit' && active.cmd.icon === 'cad-pattern-circular');
  if (!isLinear && !isCircular) return null;
  const body = targetBodyOf(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const center = bodyBoundsCenter(body);
  const spanX = Math.max(10, bounds.max[0] - bounds.min[0]);
  const spanY = Math.max(10, bounds.max[1] - bounds.min[1]);
  const spanZ = Math.max(10, bounds.max[2] - bounds.min[2]);
  if (isLinear) {
    const axisRaw = String(active.values.axis ?? 'x');
    const dir: Vec3 = axisRaw === 'y' ? [0, 1, 0] : axisRaw === 'z' ? [0, 0, 1] : [1, 0, 0];
    const spacing = parseOptionalNumber(active.values.step ?? active.values.spacing) ?? 20;
    const rawCount = parseOptionalNumber(active.values.count);
    const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 3)));
    const tipDist = Number.isFinite(spacing) ? spacing * (count - 1) : spanX;
    const perp: Vec3 = axisRaw === 'z' ? [1, 0, 0] : [0, 0, 1];
    const perpOffset = (axisRaw === 'z' ? spanX : spanZ) * 0.55 + 8;
    return {
      key: 'count',
      at: [
        center[0] + dir[0] * tipDist + perp[0] * perpOffset,
        center[1] + dir[1] * tipDist + perp[1] * perpOffset,
        center[2] + dir[2] * tipDist + perp[2] * perpOffset,
      ],
      dir,
      scale: 0.1,
      min: 2,
      max: PATTERN_MAX_SAFE_COUNT,
      step: 1,
      unit: '',
    };
  }
  const axisRaw = String(active.values.axis ?? 'z');
  const dir: Vec3 = axisRaw === 'x' ? [1, 0, 0] : axisRaw === 'y' ? [0, 1, 0] : [0, 0, 1];
  const radius = Math.max(spanX, spanY, spanZ) * 0.6 + 8;
  return {
    key: 'count',
    at: [
      center[0] + dir[0] * radius,
      center[1] + dir[1] * radius,
      center[2] + dir[2] * radius,
    ],
    dir,
    scale: 0.1,
    min: 2,
    max: PATTERN_MAX_SAFE_COUNT,
    step: 1,
    unit: '',
  };
}

/**
 * Computes start & end tangent magnitude 3D drag handles for `loft` anchored at the first and last
 * selected sketch/face section centroids along their section normals (#1322).
 */
export function resolveLoftHandleSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): HandleSpec[] {
  if (!active || (active.cmd.id !== 'loft' && active.cmd.id !== 'surface-loft')) return [];
  const sel = active.ctx?.selection;
  const doc = active.ctx?.doc;
  const frames: { centroid: Vec3; normal: Vec3 }[] = [];

  for (const skIdx of sel?.sketches ?? []) {
    const node = doc?.nodes[skIdx];
    if (!node || node.kind !== 'sketch') continue;
    try {
      const plane = resolveSketchNodePlane(doc!, skIdx);
      const mid = sketchCenter2D(node, doc!.parameters);
      const centroid = toWorld(plane, mid) as Vec3;
      const normal = normalizeVec3(plane.normal) ?? [0, 0, 1];
      if (isFiniteVec3(centroid)) frames.push({ centroid, normal });
    } catch {
      // Skip unresolvable sketch plane
    }
  }
  for (const fp of sel?.faces ?? []) {
    const face = bodies[fp.body]?.mesh.faces[fp.face];
    if (face && isFiniteVec3(face.centroid)) {
      frames.push({ centroid: face.centroid, normal: normalizeVec3(face.normal) ?? [0, 0, 1] });
    }
  }
  if (frames.length < 2) return [];
  const start = frames[0]!;
  const end = frames[frames.length - 1]!;
  const spanVec: Vec3 = [end.centroid[0] - start.centroid[0], end.centroid[1] - start.centroid[1], end.centroid[2] - start.centroid[2]];
  const spanDir = normalizeVec3(spanVec) ?? start.normal;
  const startSign = (start.normal[0] * spanDir[0] + start.normal[1] * spanDir[1] + start.normal[2] * spanDir[2]) >= 0 ? 1 : -1;
  const endSign = (end.normal[0] * spanDir[0] + end.normal[1] * spanDir[1] + end.normal[2] * spanDir[2]) <= 0 ? 1 : -1;
  const startDir: Vec3 = [start.normal[0] * startSign, start.normal[1] * startSign, start.normal[2] * startSign];
  const endDir: Vec3 = [end.normal[0] * endSign, end.normal[1] * endSign, end.normal[2] * endSign];
  return [
    { key: 'startMagnitude', at: start.centroid, dir: startDir, min: 0, max: 5, step: 0.1, unit: '×', scale: 0.05 },
    { key: 'endMagnitude', at: end.centroid, dir: endDir, min: 0, max: 5, step: 0.1, unit: '×', scale: 0.05 },
  ];
}

/**
 * Computes start & end tangent magnitude 3D drag handles directly from a committed `surface-loft`
 * (or `loft`) node's section sketch indices for timeline re-edit (#1509).
 */
export function resolveLoftHandleSpecsFromNode(
  node: ModelNode | undefined,
  doc: StudioDoc | undefined,
  bodies: readonly BodyResult[],
): HandleSpec[] {
  if (!node || !doc || (node.kind !== 'surface-loft' && node.kind !== 'loft') || !Array.isArray(node.sections) || node.sections.length < 2) {
    return [];
  }
  const sketchIndices = node.sections
    .map(sec => (typeof sec === 'number' ? sec : (sec && typeof sec === 'object' && 'sketch' in sec && typeof sec.sketch === 'number' ? sec.sketch : -1)))
    .filter(idx => idx >= 0);
  if (sketchIndices.length < 2) return [];
  return resolveLoftHandleSpecs(
    {
      cmd: { id: node.kind },
      ctx: {
        doc,
        selection: { bodies: [], faces: [], edges: [], sketches: sketchIndices },
      },
      values: {},
    },
    bodies,
  );
}

export interface SweepCurveGizmoSpecs {
  readonly twistRing: RotationalArcGizmoSpec;
  readonly scaleHandle: HandleSpec;
}

/**
 * Resolves end-of-path 3D `sweepTwist` rotational arc and `sweepScale` radial drag handle
 * directly from a committed `sweep-curve` node for timeline re-edit (#1494).
 */
export function resolveSweepCurveGizmoSpecsFromNode(
  node: ModelNode | undefined,
  bodies: readonly BodyResult[],
  values?: Values,
): SweepCurveGizmoSpecs | null {
  if (!node || node.kind !== 'sweep-curve') return null;
  let endOrigin: Vec3 | null = null;
  let endTangent: Vec3 | null = null;

  const pts = (node.path as { controlPoints?: readonly (readonly number[])[] } | undefined)?.controlPoints;
  if (Array.isArray(pts) && pts.length >= 2) {
    const last = pts[pts.length - 1]!;
    const prev = pts[pts.length - 2]!;
    if (isFiniteVec3(last) && isFiniteVec3(prev)) {
      endOrigin = [last[0], last[1], last[2]];
      endTangent = normalizeVec3([last[0] - prev[0], last[1] - prev[1], last[2] - prev[2]]);
    }
  }
  if (!endOrigin) {
    const body = bodies.find(b => b?.mesh?.bounds && isFiniteVec3(b.mesh.bounds.min) && isFiniteVec3(b.mesh.bounds.max));
    const bounds = body?.mesh?.bounds;
    if (bounds) {
      endOrigin = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, bounds.max[2]];
      endTangent = [0, 0, 1];
    } else {
      return null;
    }
  }

  const axis = endTangent ?? [0, 0, 1];
  const [radial] = orthonormalTangentAxes(axis);
  const rawTwist = values?.sweepTwist ?? node.sectionLaw?.twist ?? 0;
  const twistVal = clampGizmoAngle(parseOptionalNumber(rawTwist) ?? 0, -180, 180, 1);
  return {
    twistRing: {
      origin: endOrigin,
      axis,
      radial,
      value: twistVal,
      min: -180,
      max: 180,
    },
    scaleHandle: {
      key: 'sweepScale',
      at: endOrigin,
      dir: radial,
      min: 0.1,
      max: 5,
      step: 0.05,
      unit: '×',
      scale: 0.05,
    },
  };
}

/**
 * Computes end-of-path 3D `sweepTwist` rotational arc and `sweepScale` radial drag handle for `sweep-curve` (#1322, #1318, #1494).
 */
export function resolveSweepCurveGizmoSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): SweepCurveGizmoSpecs | null {
  if (!active || active.cmd.id !== 'sweep-curve') return null;
  const sel = active.ctx?.selection;
  const doc = active.ctx?.doc;
  let endOrigin: Vec3 | null = null;
  let endTangent: Vec3 | null = null;

  const edgePick = sel?.edges?.[0];
  if (edgePick) {
    const edge = bodies[edgePick.body]?.mesh.edges[edgePick.edge];
    if (edge && isFiniteVec3(edge.a) && isFiniteVec3(edge.b)) {
      endOrigin = [edge.b[0], edge.b[1], edge.b[2]];
      endTangent = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
    }
  }
  if (!endOrigin && doc) {
    const skelIdx = doc.nodes.findIndex(n => n.kind === 'skeleton' && Array.isArray(n.points) && n.points.length >= 2);
    if (skelIdx >= 0) {
      const skel = doc.nodes[skelIdx];
      if (skel.kind === 'skeleton' && Array.isArray(skel.points) && skel.points.length >= 2) {
        const lastRaw = skel.points[skel.points.length - 1];
        const prevRaw = skel.points[skel.points.length - 2];
        const last: Vec3 = [dimNumber(lastRaw[0], doc.parameters), dimNumber(lastRaw[1], doc.parameters), dimNumber(lastRaw[2], doc.parameters)];
        const prev: Vec3 = [dimNumber(prevRaw[0], doc.parameters), dimNumber(prevRaw[1], doc.parameters), dimNumber(prevRaw[2], doc.parameters)];
        if (isFiniteVec3(last) && isFiniteVec3(prev)) {
          endOrigin = last;
          endTangent = normalizeVec3([last[0] - prev[0], last[1] - prev[1], last[2] - prev[2]]);
        }
      }
    }
  }
  if (!endOrigin && doc && (sel?.sketches?.length ?? 0) >= 1) {
    const lastSkIdx = sel!.sketches![sel!.sketches!.length - 1]!;
    const skNode = doc.nodes[lastSkIdx];
    if (skNode?.kind === 'sketch') {
      try {
        const plane = resolveSketchNodePlane(doc, lastSkIdx);
        const { shape, done } = sketchShapes(skNode, doc.parameters);
        const openShape = [...done, ...(shape ? [shape] : [])].find(
          s => !s.construction && ((s.kind === 'polygon' && !s.closed && s.points.length >= 2) || (s.kind === 'bezier' && s.poles.length >= 2)),
        );
        if (openShape?.kind === 'polygon' && openShape.points.length >= 2) {
          const pLast = toWorld(plane, openShape.points[openShape.points.length - 1]!) as Vec3;
          const pPrev = toWorld(plane, openShape.points[openShape.points.length - 2]!) as Vec3;
          endOrigin = pLast;
          endTangent = normalizeVec3([pLast[0] - pPrev[0], pLast[1] - pPrev[1], pLast[2] - pPrev[2]]);
        } else if (openShape?.kind === 'bezier' && openShape.poles.length >= 2) {
          const pLast = toWorld(plane, openShape.poles[openShape.poles.length - 1]!) as Vec3;
          const pPrev = toWorld(plane, openShape.poles[openShape.poles.length - 2]!) as Vec3;
          endOrigin = pLast;
          endTangent = normalizeVec3([pLast[0] - pPrev[0], pLast[1] - pPrev[1], pLast[2] - pPrev[2]]);
        } else {
          const mid = sketchCenter2D(skNode, doc.parameters);
          endOrigin = toWorld(plane, mid) as Vec3;
          endTangent = normalizeVec3(plane.normal);
        }
      } catch {
        // Fallback below
      }
    }
  }
  if (!endOrigin) {
    const body = targetBodyOf(active, bodies);
    const bounds = body?.mesh?.bounds;
    if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
      endOrigin = [bounds.max[0], (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
      endTangent = [1, 0, 0];
    } else {
      return null;
    }
  }
  const axis = endTangent ?? [1, 0, 0];
  const [radial] = orthonormalTangentAxes(axis);
  const twistVal = clampGizmoAngle(parseOptionalNumber(active.values.sweepTwist) ?? 0, -180, 180, 1);
  return {
    twistRing: {
      origin: endOrigin,
      axis,
      radial,
      value: twistVal,
      min: -180,
      max: 180,
    },
    scaleHandle: {
      key: 'sweepScale',
      at: endOrigin,
      dir: radial,
      min: 0.1,
      max: 5,
      step: 0.05,
      unit: '×',
      scale: 0.05,
    },
  };
}

function resolveSketchPathEndpoint(
  doc: StudioDoc | undefined,
  sketchIndex: number | undefined,
): { readonly origin: Vec3; readonly tangent: Vec3 } | null {
  if (!doc || typeof sketchIndex !== 'number') return null;
  const skNode = doc.nodes[sketchIndex];
  if (!skNode || skNode.kind !== 'sketch') return null;
  try {
    const plane = resolveSketchNodePlane(doc, sketchIndex);
    const { shape, done } = sketchShapes(skNode, doc.parameters);
    const shapes = [...done, ...(shape ? [shape] : [])].filter(s => !s.construction);
    const openShape = shapes.find(
      s => (s.kind === 'polygon' && !s.closed && s.points.length >= 2) || (s.kind === 'bezier' && s.poles.length >= 2),
    ) ?? shapes.find(
      s => (s.kind === 'polygon' && s.points.length >= 2) || (s.kind === 'bezier' && s.poles.length >= 2),
    );
    if (openShape?.kind === 'polygon' && openShape.points.length >= 2) {
      const pLast = toWorld(plane, openShape.points[openShape.points.length - 1]!) as Vec3;
      const pPrev = toWorld(plane, openShape.points[openShape.points.length - 2]!) as Vec3;
      const tan = normalizeVec3([pLast[0] - pPrev[0], pLast[1] - pPrev[1], pLast[2] - pPrev[2]]) ?? normalizeVec3(plane.normal);
      if (isFiniteVec3(pLast) && tan) return { origin: pLast, tangent: tan };
    } else if (openShape?.kind === 'bezier' && openShape.poles.length >= 2) {
      const pLast = toWorld(plane, openShape.poles[openShape.poles.length - 1]!) as Vec3;
      const pPrev = toWorld(plane, openShape.poles[openShape.poles.length - 2]!) as Vec3;
      const tan = normalizeVec3([pLast[0] - pPrev[0], pLast[1] - pPrev[1], pLast[2] - pPrev[2]]) ?? normalizeVec3(plane.normal);
      if (isFiniteVec3(pLast) && tan) return { origin: pLast, tangent: tan };
    }
    const mid = sketchCenter2D(skNode, doc.parameters);
    const origin = toWorld(plane, mid) as Vec3;
    const tan = normalizeVec3(plane.normal);
    if (isFiniteVec3(origin) && tan) return { origin, tangent: tan };
  } catch {
    // Fallback below
  }
  return null;
}

/**
 * Resolves end-of-path 3D `twistAngle` rotational arc and `endScale` radial drag handle
 * for `surface-sweep` creation (#1540).
 */
export function resolveSurfaceSweepGizmoSpecs(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
): SweepCurveGizmoSpecs | null {
  if (!active || active.cmd.id !== 'surface-sweep') return null;
  const doc = active.ctx?.doc;
  const sks = active.ctx?.selection?.sketches ?? [];
  const pathIdx = sks.length === 2
    ? (active.values.order === 'ba' ? sks[0] : sks[1])
    : sks[sks.length - 1];
  let endOrigin: Vec3 | null = null;
  let endTangent: Vec3 | null = null;
  const endpoint = resolveSketchPathEndpoint(doc, pathIdx);
  if (endpoint) {
    endOrigin = endpoint.origin;
    endTangent = endpoint.tangent;
  }
  if (!endOrigin) {
    const body = targetBodyOf(active, bodies) ?? bodies[0];
    const bounds = body?.mesh?.bounds;
    if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
      endOrigin = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, bounds.max[2]];
      endTangent = [0, 0, 1];
    } else {
      return null;
    }
  }
  const axis = endTangent ?? [0, 0, 1];
  const [radial] = orthonormalTangentAxes(axis);
  const twistVal = clampGizmoAngle(parseOptionalNumber(active.values.twistAngle) ?? 0, -360, 360, 1);
  return {
    twistRing: {
      origin: endOrigin,
      axis,
      radial,
      value: twistVal,
      min: -360,
      max: 360,
    },
    scaleHandle: {
      key: 'endScale',
      at: endOrigin,
      dir: radial,
      min: 0.05,
      max: 20,
      step: 0.05,
      unit: '×',
      scale: 0.05,
    },
  };
}

/**
 * Resolves end-of-path 3D `twistAngle` rotational arc and `endScale` radial drag handle
 * directly from a committed `surface-sweep` node for timeline/inspector re-edit (#1540).
 */
export function resolveSurfaceSweepGizmoSpecsFromNode(
  node: ModelNode | undefined,
  doc: StudioDoc | undefined,
  bodies: readonly BodyResult[],
  values?: Values,
): SweepCurveGizmoSpecs | null {
  if (!node || node.kind !== 'surface-sweep') return null;
  let endOrigin: Vec3 | null = null;
  let endTangent: Vec3 | null = null;
  const endpoint = resolveSketchPathEndpoint(doc, node.path);
  if (endpoint) {
    endOrigin = endpoint.origin;
    endTangent = endpoint.tangent;
  }
  if (!endOrigin) {
    const body = bodies.find(b => b?.mesh?.bounds && isFiniteVec3(b.mesh.bounds.min) && isFiniteVec3(b.mesh.bounds.max));
    const bounds = body?.mesh?.bounds;
    if (bounds) {
      endOrigin = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, bounds.max[2]];
      endTangent = [0, 0, 1];
    } else {
      return null;
    }
  }
  const axis = endTangent ?? [0, 0, 1];
  const [radial] = orthonormalTangentAxes(axis);
  const rawTwist = values?.twistAngle ?? node.twistAngle ?? 0;
  const twistVal = clampGizmoAngle(parseOptionalNumber(rawTwist) ?? 0, -360, 360, 1);
  return {
    twistRing: {
      origin: endOrigin,
      axis,
      radial,
      value: twistVal,
      min: -360,
      max: 360,
    },
    scaleHandle: {
      key: 'endScale',
      at: endOrigin,
      dir: radial,
      min: 0.05,
      max: 20,
      step: 0.05,
      unit: '×',
      scale: 0.05,
    },
  };
}

/**
 * Computes interactive 3D drag handles (`spacing`, `count`, `startOffset`) along the active
 * `curve-body-pattern` guide curve (#1322).
 */
export function resolveCurvePatternHandleSpecs(
  active: GizmoActiveInput,
  guideSpec: CurvePatternGuideSpec | null,
): HandleSpec[] {
  if (!active || (active.cmd.id !== 'curve-body-pattern' && active.cmd.id !== 'edit') || !guideSpec || guideSpec.pathPoints.length < 2) return [];
  const pts = guideSpec.pathPoints;
  const stations = guideSpec.stationPoints;
  const startPt = stations[0] ?? pts[0]!;
  const startTan = normalizeVec3([pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1], pts[1]![2] - pts[0]![2]]) ?? [1, 0, 0];
  const lastIdx = pts.length - 1;
  const endTan = normalizeVec3([pts[lastIdx]![0] - pts[lastIdx - 1]![0], pts[lastIdx]![1] - pts[lastIdx - 1]![1], pts[lastIdx]![2] - pts[lastIdx - 1]![2]]) ?? startTan;
  const spacingMode = String(active.values.spacingMode ?? 'count');
  const out: HandleSpec[] = [];

  if (spacingMode === 'spacing') {
    const secondPt = stations[1] ?? pts[Math.min(1, lastIdx)]!;
    const dir = normalizeVec3([secondPt[0] - startPt[0], secondPt[1] - startPt[1], secondPt[2] - startPt[2]]) ?? startTan;
    out.push({ key: 'spacing', at: secondPt, dir, min: 0.5, step: 0.5 });
  } else if (spacingMode === 'count') {
    const endStation = stations[stations.length - 1] ?? pts[lastIdx]!;
    out.push({ key: 'count', at: endStation, dir: endTan, min: 2, max: PATTERN_MAX_SAFE_COUNT, step: 1, unit: '×', scale: 0.2 });
  }
  out.push({ key: 'startOffset', at: startPt, dir: startTan, min: 0, max: Math.max(0, guideSpec.totalLengthMm - 0.5), step: 0.5 });
  return out;
}

/**
 * Computes a perpendicular wall-thickness drag arrow (`wall`) for the `pipe` command (#1318).
 */
export function resolvePipeWallHandleSpec(
  active: GizmoActiveInput,
  bodies: readonly BodyResult[],
  existingHandles?: readonly HandleSpec[],
): HandleSpec | null {
  if (!active || active.cmd.id !== 'pipe') return null;
  const runHandle = existingHandles?.find(h => h.key === 'h');
  if (runHandle && isFiniteVec3(runHandle.at)) {
    const axis = normalizeVec3(runHandle.dir) ?? [0, 0, 1];
    const [radial] = orthonormalTangentAxes(axis);
    return {
      key: 'wall',
      at: runHandle.at,
      dir: radial,
      min: 0,
      max: 50,
      step: 0.25,
    };
  }
  const body = targetBodyOf(active, bodies);
  const center = bodyBoundsCenter(body);
  return {
    key: 'wall',
    at: center,
    dir: [1, 0, 0],
    min: 0,
    max: 50,
    step: 0.25,
  };
}
