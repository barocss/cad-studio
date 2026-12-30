import type { MutableRefObject } from 'react';
import { dimNumber, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { toWorld } from '@barocss/cad-model/sketch';
import { evaluateConstructionPlaneNode, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import { bodyName, editCommand, featureOfPick, refOf, selectedBodies, type Command, type Ctx, type Field, type HandleSpec, type Selection, type Values } from '@barocss/cad-model/app';
import { coilHistoryEditCommand, isParametricCoilNode } from '../../app/coilHistoryEdit';
import { isParametricRevolvePrimitiveNode, revolvePrimitiveHistoryEditCommand } from '../../app/torusHistoryEdit';
import { syncSplitPlanesFromConstructionPlanes } from '../../app/mcadCommands/splitPlaneCommandWrapper';
import {
  createPatternHistoryEditCommand,
  isPatternHistoryEditTarget,
} from '../../app/mcadAxisUnconstrainedCommands';
import { withKeywayEditHandles, withRackEditHandles, withSpringEditHandles, withWormEditHandles } from '../../app/mcadCommands/machineElementsCommands';
import { resolveSketchNodePlane } from '../../app/splitToolPicker';
import { brepsForDoc } from '../constructionPlaneGeometry';
import type { SplitGizmoAxis, TransformGizmo } from '../gizmo';
import {
  ALL_GIZMO_AXES,
  bodyBoundsCenter,
  isFiniteVec3,
  resolveBodyPivotOrigin,
  sketchCenter2D,
} from './shared';
import {
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
  splitPlaneTangentAxes,
  switchSplitPlaneAxis,
} from './splitGizmo';
import { resolveCurvePatternGuideSpec } from '../curvePatternGuide';
import {
  resolveCircularPatternRingSpec,
  resolveCurvePatternHandleSpecs,
  resolveLoftHandleSpecsFromNode,
  resolveSurfaceSweepGizmoSpecsFromNode,
  resolveSweepCurveGizmoSpecsFromNode,
} from './sweepLoftPatternGizmo';
import { clampGizmoAngle, parseOptionalNumber } from './shared';
import { computeThickenHistorySafeMaxMm, PATTERN_MAX_SAFE_COUNT } from '../../app/gizmoSafeLimits';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../../i18n/studioI18n';
import { readOpenPathSweepMeta, updateOpenPathSweepSection } from '../../sketch/openPathSweepBridge';
import {
  applyCylindricalHoleAngle,
  extractCylindricalHoleAngle,
} from '../../app/holePlaneAngleEdit';
import { getCommandSpec, getRequiredReEditHandles } from '../../app/commandSpecRegistry';
import { resolveDraftEditFallbackHandle } from './draftExtrudeGizmo';
import { detectHollowDrainHole } from '../../features/mesh/meshConversionAndHollowGuards';

/**
 * Attaches guide-curve startOffset / spacing / count 3D arrow handles to a `curve-body-pattern`
 * history edit command so timeline re-edit mounts the exact same 3D gizmos as creation (#1495).
 */
export function withCurveBodyPatternEditHandles(
  baseEdit: Command,
  index: number,
  doc: StudioDoc,
): Command {
  const targetNode = doc.nodes[index];
  if (!targetNode || targetNode.kind !== 'curve-body-pattern') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-pattern-curve',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const guideSpec = resolveCurvePatternGuideSpec(c.doc, c.bodies, v, targetNode);
      if (!guideSpec) return existing;
      return resolveCurvePatternHandleSpecs({ cmd: { id: 'curve-body-pattern' }, ctx: c, values: v }, guideSpec);
    },
  };
}

/**
 * Attaches the end-of-path `sweepScale` radial arrow handle to a `sweep-curve` history edit command
 * and keeps `made.values.{twistDeg,scaleFactor}` synced when dragging 3D Twist/Scale gizmos (#1494).
 */
export function withSweepCurveEditHandles(
  baseEdit: Command | null,
  index: number,
  doc: StudioDoc,
): Command | null {
  const targetNode = doc.nodes[index];
  if (!targetNode || targetNode.kind !== 'sweep-curve') return baseEdit;
  if (!baseEdit) {
    const meta = readOpenPathSweepMeta(targetNode);
    if (!meta) {
      return {
        id: 'edit',
        label: 'Edit Sweep',
        icon: 'cad-sweep',
        group: 'modify',
        available: () => ({ ok: true }),
        fields: () => [
          { key: 'sweepTwist', label: 'Twist', kind: 'deg', min: -360, max: 360 },
          { key: 'sweepScale', label: 'End scale', kind: 'ratio', min: 0.05, max: 10 },
        ],
        defaults: () => ({
          sweepTwist: targetNode.sectionLaw?.twist ?? 0,
          sweepScale: targetNode.sectionLaw?.scale ?? 1,
        }),
        build: (c, v) => {
          const cur = c.doc.nodes[index];
          if (!cur || cur.kind !== 'sweep-curve') return c.doc;
          const nextTwist = Number.isFinite(Number(v.sweepTwist)) ? Number(v.sweepTwist) : (cur.sectionLaw?.twist ?? 0);
          const nextScale = Number.isFinite(Number(v.sweepScale)) ? Number(v.sweepScale) : (cur.sectionLaw?.scale ?? 1);
          const nextNodes = [...c.doc.nodes];
          nextNodes[index] = {
            ...cur,
            sectionLaw: { ...(cur.sectionLaw ?? {}), twist: nextTwist, scale: nextScale },
          };
          return { ...c.doc, nodes: nextNodes };
        },
        handles: (c, v) => {
          const specs = resolveSweepCurveGizmoSpecsFromNode(targetNode, c.bodies, v);
          return specs ? [specs.scaleHandle] : [];
        },
      };
    }
    const isSquareSection =
      (meta.profileKind === 'rectangle' && Math.abs(meta.widthMm - meta.heightMm) <= 1e-4)
      || meta.profileKind === 'existing-sketch';
    if (!isSquareSection) return null;
    return {
      id: 'edit',
      label: 'Edit Sweep',
      icon: 'cad-sweep',
      group: 'modify',
      available: () => ({ ok: true }),
      fields: () => [],
      defaults: () => ({
        sweepTwist: meta.twistDeg ?? 0,
        sweepScale: meta.scaleFactor ?? 1,
      }),
      build: (c, v) => {
        const nextTwist = Number.isFinite(Number(v.sweepTwist)) ? Number(v.sweepTwist) : meta.twistDeg;
        const nextScale = Number.isFinite(Number(v.sweepScale)) ? Number(v.sweepScale) : meta.scaleFactor;
        const res = updateOpenPathSweepSection(c.doc, index, {
          twistDeg: nextTwist,
          scaleFactor: nextScale,
        });
        if (!res.ok) throw new Error(res.reason);
        return res.nextDoc;
      },
      handles: (c, v) => {
        const specs = resolveSweepCurveGizmoSpecsFromNode(targetNode, c.bodies, v);
        return specs ? [specs.scaleHandle] : [];
      },
    };
  }
  return {
    ...baseEdit,
    build: (c, v) => {
      const built = baseEdit.build ? baseEdit.build(c, v) : c.doc;
      const updated = built.nodes[index];
      const updatedWithMade = updated as (ModelNode & { made?: { tool?: string; values?: Record<string, unknown> } }) | undefined;
      if (updated?.kind === 'sweep-curve' && updatedWithMade?.made?.tool === 'open-path-sweep') {
        const nextTwist = Number.isFinite(Number(v.sweepTwist)) ? Number(v.sweepTwist) : updated.sectionLaw?.twist ?? 0;
        const nextScale = Number.isFinite(Number(v.sweepScale)) ? Number(v.sweepScale) : updated.sectionLaw?.scale ?? 1;
        const nextNodes = [...built.nodes];
        nextNodes[index] = {
          ...updated,
          made: {
            ...updatedWithMade.made,
            values: {
              ...(updatedWithMade.made.values ?? {}),
              twistDeg: nextTwist,
              scaleFactor: nextScale,
            },
          },
        } as unknown as ModelNode;
        return { ...built, nodes: nextNodes };
      }
      return built;
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      const specs = resolveSweepCurveGizmoSpecsFromNode(targetNode, c.bodies, v);
      if (!specs || existing.some(h => h.key === 'sweepScale')) return existing;
      return [...existing, specs.scaleHandle];
    },
  };
}

export interface ResolveIdleEditCommandInput {
  readonly active: unknown;
  readonly sketch: object | null;
  readonly rendering: boolean;
  readonly drawing: boolean;
  readonly measure: readonly unknown[] | null;
  readonly assemblyDraft: object | null;
  readonly instanceCount: number;
  readonly idleEditDisabled?: boolean;
  readonly selection: Selection;
  readonly editNode: number | null;
  readonly bodies: readonly BodyResult[];
  readonly evaluated: StudioDoc;
  readonly doc: StudioDoc;
  readonly marker: number | null;
}

/**
 * Resolves the true outward surface normal for `surface-emboss` on both planar and curved
 * (e.g. cylindrical) target faces (#1592). On a full 360° cylinder face, `face.normal` is a
 * degenerate/seam vector (often `-Z`); projecting from the cylinder axis toward the sketch plane
 * origin (or using the sketch plane normal oriented outward) aligns the depth gizmo accurately.
 */
export function resolveEmbossOutwardDirection(
  face: BodyResult['mesh']['faces'][number] | undefined,
  sketchPlane?: { readonly origin?: readonly [number, number, number]; readonly normal?: readonly [number, number, number] } | null,
): Vec3 {
  if (face?.exact?.kind === 'cylinder') {
    const cyl = face.exact as {
      readonly origin?: readonly [number, number, number];
      readonly axis?: readonly [number, number, number];
      readonly out?: number;
    };
    const orig = cyl.origin;
    const ax = cyl.axis;
    const skOrig = sketchPlane?.origin;
    if (orig && ax && skOrig) {
      const axLen = Math.hypot(ax[0], ax[1], ax[2]);
      if (axLen > 1e-6) {
        const ux = ax[0] / axLen, uy = ax[1] / axLen, uz = ax[2] / axLen;
        const dx = skOrig[0] - orig[0], dy = skOrig[1] - orig[1], dz = skOrig[2] - orig[2];
        const proj = dx * ux + dy * uy + dz * uz;
        const rx = dx - proj * ux, ry = dy - proj * uy, rz = dz - proj * uz;
        const rLen = Math.hypot(rx, ry, rz);
        if (rLen > 1e-6) {
          const outSign = (cyl.out ?? 1) < 0 ? -1 : 1;
          return [(rx / rLen) * outSign, (ry / rLen) * outSign, (rz / rLen) * outSign];
        }
      }
    }
    if (sketchPlane?.normal) {
      const pn = sketchPlane.normal;
      const pLen = Math.hypot(pn[0], pn[1], pn[2]);
      if (pLen > 1e-6) {
        let nx = pn[0] / pLen, ny = pn[1] / pLen, nz = pn[2] / pLen;
        if (orig && skOrig) {
          const dot = (skOrig[0] - orig[0]) * nx + (skOrig[1] - orig[1]) * ny + (skOrig[2] - orig[2]) * nz;
          if (dot < 0) { nx = -nx; ny = -ny; nz = -nz; }
        }
        return [nx, ny, nz];
      }
    }
  }
  if (face && face.kind === 'plane') {
    const nLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
    if (nLen > 1e-6) return [face.normal[0] / nLen, face.normal[1] / nLen, face.normal[2] / nLen];
  }
  if (sketchPlane?.normal) {
    const pn = sketchPlane.normal;
    const pLen = Math.hypot(pn[0], pn[1], pn[2]);
    if (pLen > 1e-6) return [pn[0] / pLen, pn[1] / pLen, pn[2] / pLen];
  }
  if (face) {
    const nLen = Math.hypot(face.normal[0], face.normal[1], face.normal[2]);
    if (nLen > 1e-6) return [face.normal[0] / nLen, face.normal[1] / nLen, face.normal[2] / nLen];
  }
  return [0, 0, 1];
}

/**
 * Attaches the target-face-normal depth arrow handle (and text origin puck when text-sourced)
 * to a `surface-emboss` history edit command so timeline/tree re-edit mounts the exact same
 * in-canvas 3D gizmos and floating input chip as creation (#1390).
 */
export function withSurfaceEmbossEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'surface-emboss') return baseEdit;
  const sketchNode = typeof targetNode.sketch === 'number' ? nodes[targetNode.sketch] : undefined;
  const embossSketchPlane = sketchNode?.kind === 'sketch' && sketchNode.plane && typeof sketchNode.plane === 'object'
    ? (sketchNode.plane as { readonly origin?: readonly [number, number, number]; readonly normal?: readonly [number, number, number] })
    : targetNode.text?.plane;
  return {
    ...baseEdit,
    defaults: (c) => {
      const base = baseEdit.defaults?.(c) ?? {};
      return {
        source: targetNode.text ? 'text' : 'sketch',
        ...base,
      };
    },
    fields: (c, v) => {
      const raw = baseEdit.fields?.(c, v) ?? [];
      const normalized = raw.map(f =>
        (f.key === 'dx' || f.key === 'dy' || f.key === 'dz') && f.kind === 'mm'
          ? { ...f, kind: 'number' as const }
          : f,
      );
      if (normalized.some(f => f.key === 'source')) return normalized;
      const sourceField = {
        key: 'source',
        label: 'Source',
        kind: 'choice' as const,
        options: targetNode.text
          ? [{ value: 'text', label: 'Text' }]
          : [{ value: 'sketch', label: 'Sketch' }],
      };
      return [sourceField, ...normalized];
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0 && !embossSketchPlane) return existing;
      const out: HandleSpec[] = [];
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return out;
      const meshFaces = ownerBody.mesh.faces;
      const targetNames = targetNode.faces ?? [];
      let face = targetNames.length > 0
        ? meshFaces.find(f => targetNames.some(tn => f.name === tn || f.name.startsWith(`${tn}+`) || f.name.startsWith(`${tn}#`)))
        : undefined;
      if (!face && embossSketchPlane?.normal) {
        const pn = embossSketchPlane.normal;
        let bestDot = -Infinity;
        for (const f of meshFaces) {
          const d = f.normal[0] * pn[0] + f.normal[1] * pn[1] + f.normal[2] * pn[2];
          if (d > bestDot) {
            bestDot = d;
            face = f;
          }
        }
      }
      if (!face) {
        face = meshFaces.reduce<typeof meshFaces[number] | undefined>(
          (best, f) => (!best || f.area > best.area ? f : best),
          undefined,
        );
      }
      const { min, max } = ownerBody.mesh.bounds;
      const fallbackCentroid: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
      const baseNormal: Vec3 = resolveEmbossOutwardDirection(face, embossSketchPlane);
      const centroid: Vec3 = face
        ? [face.centroid[0], face.centroid[1], face.centroid[2]]
        : embossSketchPlane?.origin && Math.hypot(embossSketchPlane.origin[0], embossSketchPlane.origin[1], embossSketchPlane.origin[2]) > 1e-4
          ? [embossSketchPlane.origin[0], embossSketchPlane.origin[1], embossSketchPlane.origin[2]]
          : fallbackCentroid;

      if (v.mode !== 'split-face') {
        const depth = Number(v.depth ?? 2);
        if (Number.isFinite(depth)) {
          const dx = Number(v.dx ?? 0), dy = Number(v.dy ?? 0), dz = Number(v.dz ?? 0);
          const customLen = Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dz) ? Math.hypot(dx, dy, dz) : 0;
          const rawDir: Vec3 = customLen > 1e-6
            ? [dx / customLen, dy / customLen, dz / customLen]
            : baseNormal;
          const nLen = Math.hypot(rawDir[0], rawDir[1], rawDir[2]);
          if (nLen >= 1e-6) {
            const sign = v.mode === 'deboss' ? -1 : 1;
            const dir: Vec3 = [
              (rawDir[0] / nLen) * sign,
              (rawDir[1] / nLen) * sign,
              (rawDir[2] / nLen) * sign,
            ];
            out.push({
              key: 'depth',
              at: [
                centroid[0] + dir[0] * depth,
                centroid[1] + dir[1] * depth,
                centroid[2] + dir[2] * depth,
              ],
              dir,
              min: 0.05,
              step: 0.5,
              flipOnZero: { key: 'mode', normal: 'emboss', flipped: 'deboss', minAbs: 0.05 },
            });
          }
        }
      }

      if (targetNode.text) {
        const tx = Number(v.textX ?? targetNode.text.at?.[0] ?? 0);
        const ty = Number(v.textY ?? targetNode.text.at?.[1] ?? 0);
        if (Number.isFinite(tx) && Number.isFinite(ty)) {
          const plane = targetNode.text.plane;
          if (plane) {
            const xAx: Vec3 = [plane.xAxis[0], plane.xAxis[1], plane.xAxis[2]];
            const n: Vec3 = [plane.normal[0], plane.normal[1], plane.normal[2]];
            const yAx: Vec3 = [
              n[1] * xAx[2] - n[2] * xAx[1],
              n[2] * xAx[0] - n[0] * xAx[2],
              n[0] * xAx[1] - n[1] * xAx[0],
            ];
            out.push({
              key: 'textX',
              at: [
                plane.origin[0] + xAx[0] * tx + yAx[0] * ty,
                plane.origin[1] + xAx[1] * tx + yAx[1] * ty,
                plane.origin[2] + xAx[2] * tx + yAx[2] * ty,
              ],
              dir: xAx,
              pair: { key: 'textY', dir: yAx },
            });
          } else {
            out.push({
              key: 'textX',
              at: [tx, ty, centroid[2]],
              dir: [1, 0, 0],
              pair: { key: 'textY', dir: [0, 1, 0] },
            });
          }
        }
      }
      return out;
    },
  };
}

function faceUVBasisForGizmo(normal: readonly [number, number, number]): { uAxis: Vec3; vAxis: Vec3; nAxis: Vec3 } {
  const nl = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nAxis: Vec3 = [normal[0] / nl, normal[1] / nl, normal[2] / nl];
  // Match `@barocss/cad-model`'s `faceUVBasis` convention identically so re-edit gizmos
  // land on the exact world `(U, V)` geometry position on every cardinal & tilted face (#1452).
  const ax = Math.abs(nAxis[0]), ay = Math.abs(nAxis[1]), az = Math.abs(nAxis[2]);
  if (az >= 1 - 1e-6) return { uAxis: [1, 0, 0], vAxis: [0, 1, 0], nAxis };
  if (ax >= 1 - 1e-6) return { uAxis: [0, 1, 0], vAxis: [0, 0, 1], nAxis };
  if (ay >= 1 - 1e-6) return { uAxis: [1, 0, 0], vAxis: [0, 0, 1], nAxis };
  const h = Math.hypot(nAxis[0], nAxis[1]);
  const uAxis: Vec3 = h > 1e-9 ? [-nAxis[1] / h, nAxis[0] / h, 0] : [1, 0, 0];
  const vAxis: Vec3 = [
    nAxis[1] * uAxis[2] - nAxis[2] * uAxis[1],
    nAxis[2] * uAxis[0] - nAxis[0] * uAxis[2],
    nAxis[0] * uAxis[1] - nAxis[1] * uAxis[0],
  ];
  return { uAxis, vAxis, nAxis };
}

/**
 * Computes an anchor point lying directly on the actual material of a planar rim face
 * (e.g. a shelled enclosure's open rim ring) rather than `face.centroid`, which falls in the
 * hollow center of the enclosure (often right on top of a mounting boss) (#1885).
 */
export function resolveRimFaceAnchor(
  mesh: BodyResult['mesh'] | undefined,
  faceIndex: number,
  fallbackCentroid: Vec3,
): Vec3 {
  if (!mesh || faceIndex < 0 || !mesh.positions?.length || !mesh.indices?.length || !mesh.faceOfVertex?.length) {
    return fallbackCentroid;
  }
  const P = mesh.positions;
  const I = mesh.indices;
  const fov = mesh.faceOfVertex;
  let bestScore = -1;
  let bestPt: Vec3 | null = null;
  for (let t = 0; t + 2 < I.length; t += 3) {
    const i0 = I[t]!, i1 = I[t + 1]!, i2 = I[t + 2]!;
    if (
      Math.round(fov[i0] ?? -1) !== faceIndex
      || Math.round(fov[i1] ?? -1) !== faceIndex
      || Math.round(fov[i2] ?? -1) !== faceIndex
    ) {
      continue;
    }
    const ax = P[i0 * 3]!, ay = P[i0 * 3 + 1]!, az = P[i0 * 3 + 2]!;
    const bx = P[i1 * 3]!, by = P[i1 * 3 + 1]!, bz = P[i1 * 3 + 2]!;
    const cx = P[i2 * 3]!, cy = P[i2 * 3 + 1]!, cz = P[i2 * 3 + 2]!;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (!Number.isFinite(area2) || area2 < 1e-6) continue;
    const tx = (ax + bx + cx) / 3;
    const ty = (ay + by + cy) / 3;
    const tz = (az + bz + cz) / 3;
    const distFromCenter = Math.hypot(tx - fallbackCentroid[0], ty - fallbackCentroid[1], tz - fallbackCentroid[2]);
    const score = area2 * (1 + distFromCenter * 0.25);
    if (score > bestScore) {
      bestScore = score;
      bestPt = [tx, ty, tz];
    }
  }
  return bestPt ?? fallbackCentroid;
}

function resolveTargetPlanarFace(
  bodies: readonly BodyResult[],
  index: number,
  parentNode: number | undefined,
  faceName: string | undefined,
): { centroid: Vec3; normal: Vec3; rimAnchor: Vec3 } | null {
  const ownerBody = bodies.find(b => refOf(b).node === index)
    ?? (parentNode !== undefined ? bodies.find(b => refOf(b).node === parentNode) : undefined)
    ?? bodies[0];
  if (!ownerBody) return null;
  const faces = ownerBody.mesh.faces;
  let faceIdx = faceName
    ? faces.findIndex(f => f.name === faceName || f.name.startsWith(`${faceName}+`) || f.name.startsWith(`${faceName}#`))
    : -1;
  if (faceIdx < 0) {
    faceIdx = faces.findIndex(f => f.kind === 'plane' && Math.abs(f.normal[2]) > 0.9);
  }
  if (faceIdx < 0 && faces.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < faces.length; i++) {
      if (faces[i]!.area > faces[bestIdx]!.area) bestIdx = i;
    }
    faceIdx = bestIdx;
  }
  const face = faceIdx >= 0 ? faces[faceIdx] : undefined;
  if (face) {
    const centroid: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
    return {
      centroid,
      normal: [face.normal[0], face.normal[1], face.normal[2]],
      rimAnchor: resolveRimFaceAnchor(ownerBody.mesh, faceIdx, centroid),
    };
  }
  const { min, max } = ownerBody.mesh.bounds;
  const fallback: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
  return {
    centroid: fallback,
    normal: [0, 0, 1],
    rimAnchor: fallback,
  };
}

/**
 * Attaches the normal offset drag handle to an `offset-plane` history edit command (#1393).
 */
const CONSTRUCTION_PLANE_EDIT_TARGET_NODES = new WeakMap<Command, number>();

/** Returns the target construction plane node index for an `edit` command created by `withOffsetPlaneEditHandles`. */
export function constructionPlaneEditTargetIndex(cmd: Command | null | undefined): number | null {
  if (!cmd) return null;
  const idx = CONSTRUCTION_PLANE_EDIT_TARGET_NODES.get(cmd);
  return typeof idx === 'number' ? idx : null;
}

const OFFSET_PLANE_DATUM_PLANES = {
  xy: { origin: [0, 0, 0] as Vec3, normal: [0, 0, 1] as Vec3, xAxis: [1, 0, 0] as Vec3 },
  xz: { origin: [0, 0, 0] as Vec3, normal: [0, -1, 0] as Vec3, xAxis: [1, 0, 0] as Vec3 },
  yz: { origin: [0, 0, 0] as Vec3, normal: [1, 0, 0] as Vec3, xAxis: [0, 1, 0] as Vec3 },
};

function offsetPlaneDatumKey(plane: { readonly origin: readonly number[]; readonly normal: readonly number[] }): 'datum:xy' | 'datum:xz' | 'datum:yz' | null {
  const [ox, oy, oz] = plane.origin;
  if (Math.hypot(ox, oy, oz) > 1e-6) return null;
  const [nx, ny, nz] = plane.normal;
  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-9) return null;
  const ux = nx / len, uy = ny / len, uz = nz / len;
  if (Math.abs(ux) < 1e-6 && Math.abs(uy) < 1e-6 && Math.abs(Math.abs(uz) - 1) < 1e-6) return 'datum:xy';
  if (Math.abs(ux) < 1e-6 && Math.abs(Math.abs(uy) - 1) < 1e-6 && Math.abs(uz) < 1e-6) return 'datum:xz';
  if (Math.abs(Math.abs(ux) - 1) < 1e-6 && Math.abs(uy) < 1e-6 && Math.abs(uz) < 1e-6) return 'datum:yz';
  return null;
}

function describeOffsetPlaneSource(
  source: Extract<ModelNode, { kind: 'offset-plane' }>['source'],
  nodes: readonly ModelNode[],
): { readonly value: string; readonly label: string } {
  if (source.kind === 'plane') {
    const datumKey = offsetPlaneDatumKey(source.plane);
    if (datumKey === 'datum:xy') return { value: 'datum:xy', label: 'XY (top datum)' };
    if (datumKey === 'datum:xz') return { value: 'datum:xz', label: 'XZ (front datum)' };
    if (datumKey === 'datum:yz') return { value: 'datum:yz', label: 'YZ (right datum)' };
    const [ox, oy, oz] = source.plane.origin.map(v => Math.round(v * 100) / 100);
    return { value: 'source:current', label: `Plane (${ox}, ${oy}, ${oz})` };
  }
  if (source.kind === 'plane-ref') {
    const refNode = nodes[source.planeRef];
    const refLabel = refNode && 'name' in refNode && typeof refNode.name === 'string' && refNode.name.trim()
      ? refNode.name.trim()
      : `Plane #${source.planeRef + 1}`;
    return { value: `plane:${source.planeRef}`, label: refLabel };
  }
  if (source.kind === 'face') {
    const faceLabel = source.faces?.length ? source.faces.join(', ') : 'Face';
    return { value: 'source:current', label: faceLabel };
  }
  return { value: 'source:current', label: 'Reference plane' };
}

export function withOffsetPlaneEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'offset-plane') return baseEdit;
  const currentSource = describeOffsetPlaneSource(targetNode.source, nodes);
  const datumOptions = [
    { value: 'datum:xy', label: 'XY (top datum)' },
    { value: 'datum:xz', label: 'XZ (front datum)' },
    { value: 'datum:yz', label: 'YZ (right datum)' },
  ];
  const sourceOptions = datumOptions.some(o => o.value === currentSource.value)
    ? datumOptions
    : [currentSource, ...datumOptions];
  const wrapped: Command = {
    ...baseEdit,
    defaults: c => ({
      source: currentSource.value,
      ...(baseEdit.defaults ? baseEdit.defaults(c) : {}),
    }),
    fields: (c, v) => {
      const existing = baseEdit.fields ? baseEdit.fields(c, v) : [];
      if (existing.some(f => f.key === 'source')) return existing;
      return [
        {
          key: 'source',
          label: 'Reference plane / face',
          kind: 'choice' as const,
          options: sourceOptions,
        },
        ...existing,
      ];
    },
    build: baseEdit.build
      ? (c, v) => {
          const built = baseEdit.build!(c, v);
          const sourceVal = String(v.source ?? currentSource.value);
          const nextNodes = sourceVal !== currentSource.value && (sourceVal === 'datum:xy' || sourceVal === 'datum:xz' || sourceVal === 'datum:yz')
            ? built.nodes.map((n, k) => {
                if (k !== index || n.kind !== 'offset-plane') return n;
                const datum = sourceVal === 'datum:xy'
                  ? OFFSET_PLANE_DATUM_PLANES.xy
                  : sourceVal === 'datum:xz'
                    ? OFFSET_PLANE_DATUM_PLANES.xz
                    : OFFSET_PLANE_DATUM_PLANES.yz;
                return { ...n, source: { kind: 'plane' as const, plane: datum } };
              })
            : built.nodes;
          const nextDoc = nextNodes === built.nodes ? built : { ...built, nodes: nextNodes };
          const synced = syncSplitPlanesFromConstructionPlanes(nextDoc, c.doc.nodes, nextDoc.nodes);
          return synced === nextDoc.nodes ? nextDoc : { ...nextDoc, nodes: synced };
        }
      : undefined,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const offsetVal = Number(v.offset ?? targetNode.offset ?? 0);
      if (!Number.isFinite(offsetVal)) return [];
      const flipped = v.flip === 'flipped';
      try {
        const previewNodes = c.doc.nodes.map((n, k) => {
          if (k !== index || n.kind !== 'offset-plane') return n;
          const next = { ...n, offset: offsetVal };
          if (flipped) next.flip = true;
          else delete next.flip;
          return next;
        });
        const previewDoc = { ...c.doc, nodes: previewNodes };
        const brepMap = brepsForDoc(previewDoc);
        const res = evaluateConstructionPlaneNode(previewDoc, index, undefined, brepMap);
        const dir: Vec3 = [res.plane.normal[0], res.plane.normal[1], res.plane.normal[2]];
        return [{ key: 'offset', at: [res.plane.origin[0], res.plane.origin[1], res.plane.origin[2]], dir, min: -500, max: 500, step: 1 }];
      } catch {
        return [{ key: 'offset', at: [0, 0, offsetVal], dir: flipped ? [0, 0, -1] : [0, 0, 1], min: -500, max: 500, step: 1 }];
      }
    },
  };
  CONSTRUCTION_PLANE_EDIT_TARGET_NODES.set(wrapped, index);
  return wrapped;
}

/**
 * Attaches the rotational arc drag handle(s) (`angle`, and `angle2` for two-sided extent) to a
 * `surface-revolve` history edit command so timeline/inspector re-edit mounts the same orange
 * 3D circular angle gizmo as creation (#1540).
 */
export function withSurfaceRevolveEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'surface-revolve') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const sketchIdx = typeof targetNode.sketch === 'number' ? targetNode.sketch : -1;
      const skNode = sketchIdx >= 0 ? c.doc.nodes[sketchIdx] : undefined;
      const plane = sketchIdx >= 0 ? resolveSketchNodePlane(c.doc, sketchIdx) : null;
      if (skNode?.kind === 'sketch' && plane) {
        const rawOrigin = targetNode.axis?.origin;
        const ox = Array.isArray(rawOrigin) ? dimNumber(rawOrigin[0], c.doc.parameters) : 0;
        const oy = Array.isArray(rawOrigin) ? dimNumber(rawOrigin[1], c.doc.parameters) : 0;
        const origin2: [number, number] = [Number.isFinite(ox) ? ox : 0, Number.isFinite(oy) ? oy : 0];
        const rawDir = targetNode.axis?.direction;
        const dir2: [number, number] = rawDir === 'x'
          ? [1, 0]
          : Array.isArray(rawDir) && rawDir.length >= 2
            ? (() => {
                const len = Math.hypot(Number(rawDir[0]), Number(rawDir[1])) || 1;
                return [Number(rawDir[0]) / len, Number(rawDir[1]) / len];
              })()
            : [0, 1];
        const mid2 = sketchCenter2D(skNode, c.doc.parameters);
        const dx = mid2[0] - origin2[0];
        const dy = mid2[1] - origin2[1];
        const along = dx * dir2[0] + dy * dir2[1];
        const centre2: [number, number] = [origin2[0] + along * dir2[0], origin2[1] + along * dir2[1]];
        const rx = mid2[0] - centre2[0];
        const ry = mid2[1] - centre2[1];
        const rLen = Math.hypot(rx, ry);
        const armLen = Math.max(8, rLen > 1e-4 ? rLen : 15);
        const perp2: [number, number] = rLen > 1e-4 ? [rx / rLen, ry / rLen] : (rawDir === 'x' ? [0, 1] : [1, 0]);
        const from2: [number, number] = [centre2[0] + perp2[0] * armLen, centre2[1] + perp2[1] * armLen];
        const centre = toWorld(plane, centre2) as Vec3;
        const from = toWorld(plane, from2) as Vec3;
        const axisTip = toWorld(plane, [origin2[0] + dir2[0], origin2[1] + dir2[1]]) as Vec3;
        const axisOriginW = toWorld(plane, origin2) as Vec3;
        const rawAxis: Vec3 = [
          axisTip[0] - axisOriginW[0],
          axisTip[1] - axisOriginW[1],
          axisTip[2] - axisOriginW[2],
        ];
        const aLen = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]);
        if (aLen > 1e-6) {
          const axisDir: Vec3 = [rawAxis[0] / aLen, rawAxis[1] / aLen, rawAxis[2] / aLen];
          const mode = (v.direction ?? targetNode.direction ?? 'one') as string;
          if (mode === 'symmetric') {
            return [{
              key: 'angle',
              at: from,
              dir: axisDir,
              scale: 2,
              min: 1,
              max: 360,
              step: 15,
              arc: { centre, axis: axisDir, from, worldPlane: true },
            }];
          }
          if (mode === 'two') {
            const negAx: Vec3 = [-axisDir[0], -axisDir[1], -axisDir[2]];
            return [
              {
                key: 'angle',
                at: from,
                dir: axisDir,
                min: 1,
                max: 359,
                step: 15,
                arc: { centre, axis: axisDir, from, worldPlane: true },
              },
              {
                key: 'angle2',
                at: from,
                dir: negAx,
                min: 1,
                max: 359,
                step: 15,
                arc: { centre, axis: negAx, from, worldPlane: true },
              },
            ];
          }
          const flipped = v.flip === 'flip' || (v.flip === undefined && Boolean(targetNode.flip));
          const sign = flipped ? -1 : 1;
          const ax: Vec3 = [axisDir[0] * sign, axisDir[1] * sign, axisDir[2] * sign];
          return [{
            key: 'angle',
            at: from,
            dir: ax,
            min: 1,
            max: 360,
            step: 15,
            arc: { centre, axis: ax, from, worldPlane: true },
          }];
        }
      }
      const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
      if (!ownerBody?.mesh?.bounds) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const centre: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const radius = Math.max(8, (max[0] - min[0]) / 2);
      const from: Vec3 = [centre[0] + radius, centre[1], centre[2]];
      const ax: Vec3 = [0, 0, 1];
      return [{
        key: 'angle',
        at: from,
        dir: ax,
        min: 1,
        max: 360,
        step: 15,
        arc: { centre, axis: ax, from, worldPlane: true },
      }];
    },
  };
}

/**
 * Attaches the end-of-path `endScale` radial arrow handle to a `surface-sweep` history edit
 * command and ensures `endScale` is a continuous ratio in `[0.05, 20]` (never integer) (#1540).
 */
export function withSurfaceSweepEditHandles(
  baseEdit: Command,
  index: number,
  doc: StudioDoc,
): Command {
  const targetNode = doc.nodes[index];
  if (!targetNode || targetNode.kind !== 'surface-sweep') return baseEdit;
  return {
    ...baseEdit,
    fields: (c, v) => {
      const base = baseEdit.fields?.(c, v) ?? [];
      return base.map(f => (f.key === 'endScale'
        ? { ...f, kind: 'ratio' as const, min: 0.05, max: 20, step: 0.05 }
        : f));
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      const specs = resolveSurfaceSweepGizmoSpecsFromNode(targetNode, c.doc, c.bodies, v);
      if (!specs || existing.some(h => h.key === 'endScale')) return existing;
      return [...existing, specs.scaleHandle];
    },
  };
}

/**
 * Attaches the 3D `offset` (Step offset) and `length` (Return length) arrow handles to a
 * `sheet-jog` history edit command so timeline/inspector re-edit matches creation (#1540).
 */
export function withSheetJogEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-jog') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody?.mesh?.bounds) return [];
      const offset = Number(v.offset ?? dimNumber(targetNode.offset ?? 10, c.doc.parameters));
      const length = Number(v.length ?? dimNumber(targetNode.length ?? 15, c.doc.parameters));
      if (!Number.isFinite(offset) || !Number.isFinite(length) || offset <= 0 || length <= 0) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const flip = v.direction === 'down' || (v.direction === undefined && Boolean(targetNode.flip));
      const nDir: Vec3 = [0, 0, flip ? -1 : 1];
      const edgeName = targetNode.edges?.[0];
      const matchedEdge = edgeName
        ? ownerBody.mesh.edges.find(e => e.names.includes(edgeName))
        : undefined;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      let mDir: Vec3 = [1, 0, 0];
      if (matchedEdge) {
        const ex = matchedEdge.b[0] - matchedEdge.a[0];
        const ey = matchedEdge.b[1] - matchedEdge.a[1];
        const eLen = Math.hypot(ex, ey);
        if (eLen > 1e-6) {
          const ux = ex / eLen;
          const uy = ey / eLen;
          const midX = (matchedEdge.a[0] + matchedEdge.b[0]) / 2;
          const midY = (matchedEdge.a[1] + matchedEdge.b[1]) / 2;
          let mx = -uy;
          let my = ux;
          if ((midX - cx) * mx + (midY - cy) * my < 0) {
            mx = -mx;
            my = -my;
          }
          mDir = [mx, my, 0];
        }
      }
      const stepTopZ = flip ? min[2] : max[2];
      const offsetAt: Vec3 = [
        cx + mDir[0] * Math.max(0, (max[0] - min[0]) * 0.25),
        cy + mDir[1] * Math.max(0, (max[1] - min[1]) * 0.25),
        stepTopZ,
      ];
      const tipAt: Vec3 = [
        mDir[0] > 0.5 ? max[0] : mDir[0] < -0.5 ? min[0] : cx,
        mDir[1] > 0.5 ? max[1] : mDir[1] < -0.5 ? min[1] : cy,
        stepTopZ,
      ];
      return [
        { key: 'offset', at: offsetAt, dir: nDir, min: 0.5, step: 0.5 },
        { key: 'length', at: tipAt, dir: mDir, min: 0.5, step: 0.5 },
      ];
    },
  };
}

/**
 * Attaches the 3D `lipHeight` and `lipThickness` arrow handles to a `lip-groove` history edit
 * command so timeline/inspector re-edit matches creation (#1540).
 */
export function withLipGrooveEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'lip-groove') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const lipHeight = Number(v.lipHeight ?? dimNumber(targetNode.lipHeight, c.doc.parameters));
      const lipThickness = Number(v.lipThickness ?? dimNumber(targetNode.lipThickness, c.doc.parameters));
      if (!Number.isFinite(lipHeight) || !Number.isFinite(lipThickness)) return [];
      const mode = String(v.mode ?? targetNode.mode ?? 'lip');
      const sign = mode === 'groove' ? -1 : 1;
      const hDir: Vec3 = [nAxis[0] * sign || 0, nAxis[1] * sign || 0, nAxis[2] * sign || 0];
      const anchor = face.rimAnchor;
      return [
        {
          key: 'lipHeight',
          at: [anchor[0] + hDir[0] * lipHeight, anchor[1] + hDir[1] * lipHeight, anchor[2] + hDir[2] * lipHeight],
          dir: hDir,
          min: 0.1,
          step: 0.5,
        },
        {
          key: 'lipThickness',
          at: [anchor[0] + uAxis[0] * lipThickness, anchor[1] + uAxis[1] * lipThickness, anchor[2] + uAxis[2] * lipThickness],
          dir: uAxis,
          min: 0.1,
          step: 0.1,
        },
      ];
    },
  };
}

/**
 * Attaches the extrusion distance drag handle(s) to a `surface-extrude` history edit command (#1393).
 */
export function withSurfaceExtrudeEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'surface-extrude') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
      const sketchIdx = 'sketch' in targetNode && typeof targetNode.sketch === 'number' ? targetNode.sketch : -1;
      const plane = sketchIdx >= 0 ? resolveSketchNodePlane(c.doc, sketchIdx) : null;
      let origin: Vec3;
      let baseNormal: Vec3;
      if (ownerBody) {
        const { min, max } = ownerBody.mesh.bounds;
        origin = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
        baseNormal = plane ? [plane.normal[0], plane.normal[1], plane.normal[2]] : [0, 0, 1];
      } else if (plane) {
        origin = [plane.origin[0], plane.origin[1], plane.origin[2]];
        baseNormal = [plane.normal[0], plane.normal[1], plane.normal[2]];
      } else {
        return [];
      }
      const nLen = Math.hypot(baseNormal[0], baseNormal[1], baseNormal[2]) || 1;
      const sign = v.flip === 'flip' && (!v.direction || v.direction === 'one') ? -1 : 1;
      const dir: Vec3 = [(baseNormal[0] / nLen) * sign, (baseNormal[1] / nLen) * sign, (baseNormal[2] / nLen) * sign];
      const dist = Number(v.distance ?? targetNode.distance ?? 10);
      if (!Number.isFinite(dist)) return [];
      const halfSpan = ownerBody
        ? Math.max(
            0,
            ((ownerBody.mesh.bounds.max[0] - ownerBody.mesh.bounds.min[0]) * Math.abs(dir[0])
              + (ownerBody.mesh.bounds.max[1] - ownerBody.mesh.bounds.min[1]) * Math.abs(dir[1])
              + (ownerBody.mesh.bounds.max[2] - ownerBody.mesh.bounds.min[2]) * Math.abs(dir[2])) / 2,
          )
        : dist / 2;
      const out: HandleSpec[] = [{
        key: 'distance',
        at: [origin[0] + dir[0] * halfSpan, origin[1] + dir[1] * halfSpan, origin[2] + dir[2] * halfSpan],
        dir,
        min: 0.1,
        step: 0.5,
      }];
      if (v.direction === 'two') {
        const negDir: Vec3 = [-dir[0], -dir[1], -dir[2]];
        out.push({
          key: 'distance2',
          at: [origin[0] + negDir[0] * halfSpan, origin[1] + negDir[1] * halfSpan, origin[2] + negDir[2] * halfSpan],
          dir: negDir,
          min: 0.1,
          step: 0.5,
        });
      }
      return out;
    },
  };
}

/**
 * Preserves the selected `chain` mode (`tangent` vs `single`) and localizes labels
 * when re-editing a `band-surface` feature (#1744).
 */
export function withBandSurfaceEditCommand(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'band-surface') return baseEdit;
  const savedChain = (() => {
    const rawMade = (targetNode as { made?: { values?: Record<string, unknown> } }).made?.values?.chain;
    if (rawMade === 'single' || rawMade === 'tangent') return rawMade;
    const direct = (targetNode as { chain?: unknown }).chain;
    return direct === 'single' || direct === 'tangent' ? direct : 'tangent';
  })();
  const baseDefaults = baseEdit.defaults;
  const baseBuild = baseEdit.build;
  const locale = loadStudioLocale();
  return {
    ...baseEdit,
    label: studioT(locale, 'surface.band.editTitle'),
    defaults: c => ({
      ...(baseDefaults?.(c) ?? {}),
      chain: savedChain,
    }),
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const chosenChain = v.chain === 'single' ? 'single' : 'tangent';
      return {
        ...next,
        nodes: next.nodes.map((item, k) => {
          if (k !== index || item.kind !== 'band-surface') return item;
          const prevMade = (item as { made?: { command: string; values: Values; nodes?: number } }).made;
          return {
            ...item,
            made: {
              command: 'band-surface',
              values: { ...(prevMade?.values ?? {}), chain: chosenChain },
              ...(prevMade?.nodes !== undefined ? { nodes: prevMade.nodes } : {}),
            },
          } as ModelNode;
        }),
      };
    },
  };
}

/**
 * Attaches UV center, width, length, and height 3D handles to a `plastic-rest` history edit command (#1749).
 */
export function withPlasticRestEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'plastic-rest') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: c => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'plastic-rest' && Array.isArray(cur.center) ? cur.center : targetNode.center;
      return {
        ...d,
        x: Number.isFinite(Number(center[0])) ? Number(center[0]) : 0,
        y: Number.isFinite(Number(center[1])) ? Number(center[1]) : 0,
        width: Number.isFinite(Number(d.width ?? targetNode.width)) ? Number(d.width ?? targetNode.width) : 20,
        length: Number.isFinite(Number(d.length ?? targetNode.length ?? targetNode.width)) ? Number(d.length ?? targetNode.length ?? targetNode.width) : 14,
        height: Number.isFinite(Number(d.height ?? targetNode.height)) ? Number(d.height ?? targetNode.height) : 3,
      };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Centre U', kind: 'mm' }, { key: 'y', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'plastic-rest' ? { ...item, center: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const u = Number(v.x ?? targetNode.center[0] ?? 0);
      const w = Number(v.y ?? targetNode.center[1] ?? 0);
      const width = Number(v.width ?? targetNode.width ?? 20);
      const length = Number(v.length ?? targetNode.length ?? width);
      const height = Number(v.height ?? targetNode.height ?? 3);
      if (![u, w, width, length, height].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      return [
        { key: 'x', at: base, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        { key: 'height', at: [base[0] + nAxis[0] * height, base[1] + nAxis[1] * height, base[2] + nAxis[2] * height], dir: nAxis, min: 0.2 },
        { key: 'width', at: [base[0] + uAxis[0] * (width / 2), base[1] + uAxis[1] * (width / 2), base[2] + uAxis[2] * (width / 2)], dir: uAxis, scale: 2, min: 1 },
        { key: 'length', at: [base[0] + vAxis[0] * (length / 2), base[1] + vAxis[1] * (length / 2), base[2] + vAxis[2] * (length / 2)], dir: vAxis, scale: 2, min: 1 },
      ];
    },
  };
}

/**
 * Attaches UV center, bend length, and bend width 3D handles to a `living-hinge` history edit command (#1749).
 */
export function withLivingHingeEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'living-hinge') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: c => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'living-hinge' && Array.isArray(cur.center) ? cur.center : targetNode.center;
      return {
        ...d,
        x: Number.isFinite(Number(center[0])) ? Number(center[0]) : 0,
        y: Number.isFinite(Number(center[1])) ? Number(center[1]) : 0,
        hingeLength: Number.isFinite(Number(d.hingeLength ?? targetNode.hingeLength)) ? Number(d.hingeLength ?? targetNode.hingeLength) : 20,
        hingeWidth: Number.isFinite(Number(d.hingeWidth ?? targetNode.hingeWidth)) ? Number(d.hingeWidth ?? targetNode.hingeWidth) : 12,
      };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Centre U', kind: 'mm' }, { key: 'y', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'living-hinge' ? { ...item, center: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const u = Number(v.x ?? targetNode.center[0] ?? 0);
      const w = Number(v.y ?? targetNode.center[1] ?? 0);
      const len = Number(v.hingeLength ?? targetNode.hingeLength ?? 20);
      const wid = Number(v.hingeWidth ?? targetNode.hingeWidth ?? 12);
      if (![u, w, len, wid].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      return [
        { key: 'x', at: base, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        { key: 'hingeLength', at: [base[0] + uAxis[0] * (len / 2), base[1] + uAxis[1] * (len / 2), base[2] + uAxis[2] * (len / 2)], dir: uAxis, scale: 2, min: 2 },
        { key: 'hingeWidth', at: [base[0] + vAxis[0] * (wid / 2), base[1] + vAxis[1] * (wid / 2), base[2] + vAxis[2] * (wid / 2)], dir: vAxis, scale: 2, min: 2 },
      ];
    },
  };
}

/**
 * Attaches a 3D cap-plane offset arrow handle to a `boundary-fill` history edit command (#1744).
 */
export function withBoundaryFillEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'boundary-fill') return baseEdit;
  const planeTool = targetNode.tools.find((tool): tool is { kind: 'plane'; id?: string; origin: [number, number, number]; normal: [number, number, number] } => tool.kind === 'plane');
  if (!planeTool) return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const n = planeTool.normal;
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      const dir: Vec3 = [n[0] / len, n[1] / len, n[2] / len];
      const offsetVal = Number(v.planeOffset);
      const baseOrigin: Vec3 = [...planeTool.origin];
      const at: Vec3 = Number.isFinite(offsetVal)
        ? [dir[0] * offsetVal + (Math.abs(dir[0]) > 0.9 ? 0 : baseOrigin[0]), dir[1] * offsetVal + (Math.abs(dir[1]) > 0.9 ? 0 : baseOrigin[1]), dir[2] * offsetVal + (Math.abs(dir[2]) > 0.9 ? 0 : baseOrigin[2])]
        : baseOrigin;
      return [{ key: 'planeOffset', at, dir, step: 1 }];
    },
  };
}

/**
 * Attaches a 3D surface-normal arrow handle to a `reverse-surface` history edit command (#1744).
 */
export function withReverseSurfaceEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'reverse-surface') return baseEdit;
  return {
    ...baseEdit,
    handles: (c) => {
      const ownerBody = c.bodies.find(b => refOf(b).node === targetNode.parent.node) ?? c.bodies.find(b => Boolean(b.sheet));
      const face = ownerBody?.mesh?.faces?.[0];
      if (!face) return [];
      const n = face.normal ?? [0, 0, 1];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      return [{
        key: 'flipPreview',
        at: [face.centroid[0], face.centroid[1], face.centroid[2]],
        dir: [n[0] / len, n[1] / len, n[2] / len],
        step: 1,
      }];
    },
  };
}

/**
 * Attaches the height, outer diameter, and UV position handles to a `mounting-boss` history edit command (#1393).
 */
export function withMountingBossEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'mounting-boss') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: (c) => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'mounting-boss' ? cur.center : targetNode.center;
      const xNum = Number(center[0]);
      const yNum = Number(center[1]);
      return { ...d, x: Number.isFinite(xNum) ? xNum : 0, y: Number.isFinite(yNum) ? yNum : 0 };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Centre U', kind: 'mm' }, { key: 'y', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'mounting-boss' ? { ...item, center: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const u = Number(v.x ?? targetNode.center[0]);
      const w = Number(v.y ?? targetNode.center[1]);
      const h = Number(v.height ?? targetNode.height);
      const od = Number(v.outerDiameter ?? targetNode.outerDiameter);
      if (![u, w, h, od].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      return [
        { key: 'x', at: base, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        { key: 'height', at: [base[0] + nAxis[0] * h, base[1] + nAxis[1] * h, base[2] + nAxis[2] * h], dir: nAxis, min: 0.1 },
        {
          key: 'outerDiameter',
          at: [
            base[0] + uAxis[0] * (od / 2) + nAxis[0] * (h / 2),
            base[1] + uAxis[1] * (od / 2) + nAxis[1] * (h / 2),
            base[2] + uAxis[2] * (od / 2) + nAxis[2] * (h / 2),
          ],
          dir: uAxis,
          min: 0.4,
          scale: 2,
        },
      ];
    },
  };
}

/**
 * Attaches the beam length and UV position handles to a `snap-fit` history edit command (#1393).
 */
export function withSnapFitEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'snap-fit') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: (c) => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const pos = cur?.kind === 'snap-fit' ? cur.position : targetNode.position;
      const xNum = Number(pos[0]);
      const yNum = Number(pos[1]);
      return { ...d, x: Number.isFinite(xNum) ? xNum : 0, y: Number.isFinite(yNum) ? yNum : 0 };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Position U', kind: 'mm' }, { key: 'y', label: 'Position V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'snap-fit' ? { ...item, position: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const u = Number(v.x ?? targetNode.position[0]);
      const w = Number(v.y ?? targetNode.position[1]);
      const len = Number(v.beamLength ?? targetNode.beamLength);
      if (![u, w, len].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      return [
        { key: 'x', at: base, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        { key: 'beamLength', at: [base[0] + nAxis[0] * len, base[1] + nAxis[1] * len, base[2] + nAxis[2] * len], dir: nAxis, min: 0.5 },
      ];
    },
  };
}

/**
 * Attaches the UV move-cross and width/height size arrow handles to a `vent` history edit command (#1444, #1429).
 * Offsets the 2D move-cross puck just outside the lower vent rim so it never occludes the central spar.
 */
export function withVentEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'vent') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: (c) => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'vent' && Array.isArray(cur.center) ? cur.center : targetNode.center;
      const xNum = Array.isArray(center) ? Number(center[0]) : 0;
      const yNum = Array.isArray(center) ? Number(center[1]) : 0;
      return { ...d, x: Number.isFinite(xNum) ? xNum : 0, y: Number.isFinite(yNum) ? yNum : 0 };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Centre U', kind: 'mm' }, { key: 'y', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'vent' ? { ...item, center: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const fallbackCenter = Array.isArray(targetNode.center) ? targetNode.center : [0, 0];
      const u = Number(v.x ?? fallbackCenter[0]);
      const w = Number(v.y ?? fallbackCenter[1]);
      const width = Number(v.width ?? targetNode.width ?? 20);
      const height = Number(v.height ?? targetNode.height ?? width);
      if (![u, w, width].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      const halfW = width / 2;
      const isCircle = (v.boundary ?? targetNode.boundary) === 'circle';
      const halfH = isCircle ? halfW : (Number.isFinite(height) ? height / 2 : halfW);
      // Place the 2D move-cross puck just below the vent opening so the central spar remains unobstructed (#1429).
      const puckOffset = halfH + 3.5;
      const puckAt: Vec3 = [
        base[0] - vAxis[0] * puckOffset,
        base[1] - vAxis[1] * puckOffset,
        base[2] - vAxis[2] * puckOffset,
      ];
      const out: HandleSpec[] = [
        { key: 'x', at: puckAt, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        { key: 'width', at: [base[0] + uAxis[0] * halfW, base[1] + uAxis[1] * halfW, base[2] + uAxis[2] * halfW], dir: uAxis, scale: 2, min: 2 },
      ];
      if (!isCircle && Number.isFinite(height)) {
        out.push({
          key: 'height',
          at: [base[0] + vAxis[0] * halfH, base[1] + vAxis[1] * halfH, base[2] + vAxis[2] * halfH],
          dir: vAxis,
          scale: 2,
          min: 2,
        });
      }
      return out;
    },
  };
}

/**
 * Attaches 3D move-cross, bore diameter, flat-span/key-depth, and mounting-ear handles to a
 * `panel-cutout` history edit command so timeline/inspector re-edit matches creation (#1551).
 */
export function withPanelCutoutEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'panel-cutout') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: (c) => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'panel-cutout' && Array.isArray(cur.center) ? cur.center : targetNode.center;
      const xNum = Array.isArray(center) ? Number(center[0]) : 0;
      const yNum = Array.isArray(center) ? Number(center[1]) : 0;
      return { ...d, x: Number.isFinite(xNum) ? xNum : 0, y: Number.isFinite(yNum) ? yNum : 0 };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'x')) return f;
      return [...f, { key: 'x', label: 'Centre U', kind: 'mm' }, { key: 'y', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const x = Number(v.x), y = Number(v.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'panel-cutout' ? { ...item, center: [x, y] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const fallbackCenter = Array.isArray(targetNode.center) ? targetNode.center : [0, 0];
      const u = Number(v.x ?? fallbackCenter[0]);
      const w = Number(v.y ?? fallbackCenter[1]);
      const dia = Number(v.diameter ?? targetNode.diameter ?? 16);
      const flat = Number(v.flatSpan ?? targetNode.flatSpan ?? dia * 0.85);
      const keyD = Number(v.keyDepth ?? targetNode.keyDepth ?? 1.8);
      const earDia = Number(v.mountHoleDiameter ?? targetNode.mountHoleDiameter ?? 0);
      const earSpan = Number(v.mountHoleSpacing ?? targetNode.mountHoleSpacing ?? dia + 10);
      const ang = (Number(v.angle ?? targetNode.angle ?? 0) * Math.PI) / 180;
      if (![u, w, dia, flat, keyD, earDia, earSpan, ang].every(Number.isFinite)) return [];
      const planeDist = face.centroid[0] * nAxis[0] + face.centroid[1] * nAxis[1] + face.centroid[2] * nAxis[2];
      const base: Vec3 = [
        u * uAxis[0] + w * vAxis[0] + planeDist * nAxis[0],
        u * uAxis[1] + w * vAxis[1] + planeDist * nAxis[1],
        u * uAxis[2] + w * vAxis[2] + planeDist * nAxis[2],
      ];
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      const rotU: Vec3 = [
        uAxis[0] * cosA + vAxis[0] * sinA,
        uAxis[1] * cosA + vAxis[1] * sinA,
        uAxis[2] * cosA + vAxis[2] * sinA,
      ];
      const rotV: Vec3 = [
        -uAxis[0] * sinA + vAxis[0] * cosA,
        -uAxis[1] * sinA + vAxis[1] * cosA,
        -uAxis[2] * sinA + vAxis[2] * cosA,
      ];
      const r = dia / 2;
      const style = String(v.style ?? targetNode.style ?? 'double-d');
      const out: HandleSpec[] = [
        { key: 'x', at: base, dir: uAxis, pair: { key: 'y', dir: vAxis } },
        {
          key: 'diameter',
          at: [base[0] + rotU[0] * r, base[1] + rotU[1] * r, base[2] + rotU[2] * r],
          dir: rotU,
          min: 4,
          scale: 2,
        },
      ];
      if (style === 'keyed') {
        out.push({
          key: 'keyDepth',
          at: [base[0] + rotV[0] * (r + keyD), base[1] + rotV[1] * (r + keyD), base[2] + rotV[2] * (r + keyD)],
          dir: rotV,
          min: 0.8,
          scale: 1,
        });
      } else {
        const yFlat = style === 'd-flat' ? flat - r : flat / 2;
        out.push({
          key: 'flatSpan',
          at: [base[0] + rotV[0] * yFlat, base[1] + rotV[1] * yFlat, base[2] + rotV[2] * yFlat],
          dir: rotV,
          min: 2,
          scale: style === 'd-flat' ? 1 : 2,
        });
      }
      if (earDia > 0) {
        out.push({
          key: 'mountHoleSpacing',
          at: [base[0] - rotU[0] * (earSpan / 2), base[1] - rotU[1] * (earSpan / 2), base[2] - rotU[2] * (earSpan / 2)],
          dir: [-rotU[0], -rotU[1], -rotU[2]],
          min: dia + earDia + 2,
          scale: 2,
        });
      }
      return out;
    },
  };
}

/**
 * Attaches 3D move, height (with flipOnZero), and length drag handles to a `sheet-louver`
 * history edit command so timeline/inspector re-edit matches creation (#1550).
 */
export function withSheetLouverEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-louver') return baseEdit;
  const baseDefaults = baseEdit.defaults;
  const baseFields = baseEdit.fields;
  const baseBuild = baseEdit.build;
  return {
    ...baseEdit,
    defaults: (c) => {
      const d = baseDefaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const center = cur?.kind === 'sheet-louver' && Array.isArray(cur.center) ? cur.center : targetNode.center;
      const uNum = Array.isArray(center) ? Number(center[0]) : 0;
      const vNum = Array.isArray(center) ? Number(center[1]) : 0;
      return { ...d, u: Number.isFinite(uNum) ? uNum : 0, v: Number.isFinite(vNum) ? vNum : 0 };
    },
    fields: (c, v) => {
      const f = baseFields?.(c, v) ?? [];
      if (f.some(item => item.key === 'u')) return f;
      return [...f, { key: 'u', label: 'Centre U', kind: 'mm' }, { key: 'v', label: 'Centre V', kind: 'mm' }];
    },
    build: (c, v) => {
      const next = baseBuild ? baseBuild(c, v) : c.doc;
      const u = Number(v.u), vv = Number(v.v);
      if (!Number.isFinite(u) || !Number.isFinite(vv)) return next;
      return {
        ...next,
        nodes: next.nodes.map((item, k) => (k === index && item.kind === 'sheet-louver' ? { ...item, center: [u, vv] as [number, number] } : item)),
      };
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const { uAxis, vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const fallbackCenter = Array.isArray(targetNode.center) ? targetNode.center : [0, 0];
      const u = Number(v.u ?? fallbackCenter[0]);
      const vv = Number(v.v ?? fallbackCenter[1]);
      const length = Number(v.length ?? targetNode.length ?? 20);
      const height = Number(v.height ?? targetNode.height ?? 4);
      if (![u, vv, length, height].every(Number.isFinite)) return [];
      const cPos: Vec3 = [
        face.centroid[0] + uAxis[0] * u + vAxis[0] * vv,
        face.centroid[1] + uAxis[1] * u + vAxis[1] * vv,
        face.centroid[2] + uAxis[2] * u + vAxis[2] * vv,
      ];
      const sign = (v.direction ?? targetNode.direction) === 'down' ? -1 : 1;
      const hDir: Vec3 = [nAxis[0] * sign, nAxis[1] * sign, nAxis[2] * sign];
      return [
        { key: 'u', at: cPos, dir: uAxis, pair: { key: 'v', dir: vAxis } },
        {
          key: 'height',
          at: [cPos[0] + hDir[0] * height, cPos[1] + hDir[1] * height, cPos[2] + hDir[2] * height],
          dir: hDir,
          min: 1,
          step: 0.5,
          flipOnZero: { key: 'direction', normal: 'up', flipped: 'down', minAbs: 1 },
        },
        {
          key: 'length',
          at: [cPos[0] + uAxis[0] * (length / 2), cPos[1] + uAxis[1] * (length / 2), cPos[2] + uAxis[2] * (length / 2)],
          dir: uAxis,
          scale: 2,
          min: 4,
          step: 1,
        },
      ];
    },
  };
}

/**
 * Attaches 3D height, baseW, and topD arrow drag handles to a `sheet-lofted-flange` history edit
 * command so timeline/inspector re-edit restores the exact 3 orange handles from creation (#1541).
 */
export function withSheetLoftedFlangeEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-lofted-flange') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const skA = nodes[targetNode.sketchA];
      const skB = nodes[targetNode.sketchB];
      const zA = skA?.kind === 'sketch' && skA.plane ? skA.plane.origin[2] : 0;
      const zB = skB?.kind === 'sketch' && skB.plane ? skB.plane.origin[2] : 45;
      const h = Number(v.height ?? Math.abs(zB - zA));
      const bw = Number(v.baseW ?? 60);
      const td = Number(v.topD ?? 36);
      if (![h, bw, td].every(Number.isFinite)) return [];
      const dirZ = zB >= zA ? 1 : -1;
      const topZ = zA + dirZ * h;
      return [
        { key: 'height', at: [0, 0, topZ], dir: [0, 0, dirZ], min: 4, step: 2 },
        { key: 'baseW', at: [bw / 2, 0, zA], dir: [1, 0, 0], scale: 2, min: 8, step: 2 },
        { key: 'topD', at: [td / 2, 0, topZ], dir: [1, 0, 0], scale: 2, min: 6, step: 2 },
      ];
    },
  };
}

/**
 * Attaches 3D offset, width, and leg1 drag handles to a `sheet-gusset` history edit command
 * so timeline/inspector re-edit mounts the same bend-face gizmos as creation (#1550).
 */
export function withSheetGussetEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-gusset') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent?.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const faceName = targetNode.face;
      const bendFace = ownerBody.mesh.faces.find(f =>
        f.name === faceName || f.name.split('+')[0] === faceName,
      ) ?? ownerBody.mesh.faces.find(f => f.exact?.kind === 'cylinder');
      const width = Number(v.width ?? targetNode.width ?? 6);
      const leg1 = Number(v.leg1 ?? targetNode.leg1 ?? 10);
      const offset = Number(v.offset ?? targetNode.offset ?? 0);
      if (![width, leg1, offset].every(Number.isFinite)) return [];
      const rawAxis = bendFace?.exact?.kind === 'cylinder' ? bendFace.exact.a : [1, 0, 0];
      const aLen = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]) || 1;
      const axis: Vec3 = [rawAxis[0] / aLen, rawAxis[1] / aLen, rawAxis[2] / aLen];
      const rawN = bendFace?.normal ?? [0, 0, 1];
      const nLen = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
      const n: Vec3 = [rawN[0] / nLen, rawN[1] / nLen, rawN[2] / nLen];
      const baseC: Vec3 = bendFace
        ? [bendFace.centroid[0], bendFace.centroid[1], bendFace.centroid[2]]
        : [
            (ownerBody.mesh.bounds.min[0] + ownerBody.mesh.bounds.max[0]) * 0.5,
            (ownerBody.mesh.bounds.min[1] + ownerBody.mesh.bounds.max[1]) * 0.5,
            (ownerBody.mesh.bounds.min[2] + ownerBody.mesh.bounds.max[2]) * 0.5,
          ];
      const center: Vec3 = [
        baseC[0] + axis[0] * offset,
        baseC[1] + axis[1] * offset,
        baseC[2] + axis[2] * offset,
      ];
      return [
        { key: 'offset', at: center, dir: axis, step: 1 },
        {
          key: 'width',
          at: [center[0] + axis[0] * (width / 2), center[1] + axis[1] * (width / 2), center[2] + axis[2] * (width / 2)],
          dir: axis,
          scale: 2,
          min: 1,
          step: 0.5,
        },
        {
          key: 'leg1',
          at: [center[0] + n[0] * (leg1 / 2), center[1] + n[1] * (leg1 / 2), center[2] + n[2] * (leg1 / 2)],
          dir: n,
          scale: 2,
          min: 2,
          step: 1,
        },
      ];
    },
  };
}

/**
 * Attaches 3D depth (with flipOnZero) and width drag handles to a `sheet-bead` history edit
 * command so timeline/inspector re-edit mounts the same gizmos as creation (#1550).
 */
export function withSheetBeadEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-bead') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const face = resolveTargetPlanarFace(c.bodies, index, targetNode.parent?.node, targetNode.face);
      if (!face) return [];
      const width = Number(v.width ?? targetNode.width ?? 8);
      const depth = Number(v.depth ?? targetNode.depth ?? 2.5);
      if (!Number.isFinite(width) || !Number.isFinite(depth)) return [];
      const { vAxis, nAxis } = faceUVBasisForGizmo(face.normal);
      const center: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
      const sign = (v.direction ?? targetNode.direction) === 'down' ? -1 : 1;
      const depthDir: Vec3 = [nAxis[0] * sign, nAxis[1] * sign, nAxis[2] * sign];
      return [
        {
          key: 'depth',
          at: [center[0] + depthDir[0] * depth, center[1] + depthDir[1] * depth, center[2] + depthDir[2] * depth],
          dir: depthDir,
          min: 0.2,
          step: 0.5,
          flipOnZero: { key: 'direction', normal: 'up', flipped: 'down', minAbs: 0.2 },
        },
        {
          key: 'width',
          at: [center[0] + vAxis[0] * (width / 2), center[1] + vAxis[1] * (width / 2), center[2] + vAxis[2] * (width / 2)],
          dir: vAxis,
          scale: 2,
          min: 0.5,
          step: 0.5,
        },
      ];
    },
  };
}

/**
 * Attaches a 3D thickness drag handle to a `sheet-base` history edit command so
 * timeline/inspector re-edit mounts the same in-canvas thickness gizmo as creation (#1651).
 */
export function withSheetBaseEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-base') return baseEdit;
  return {
    ...baseEdit,
    icon: 'cad-sheet-plate',
    fields: (c, v) => {
      const base = baseEdit.fields?.(c, v) ?? [];
      return base.map(field => {
        if (field.key === 't') return { ...field, min: 0.1, step: 0.5 };
        if (field.key === 'r') return { ...field, min: 0.1, step: 0.5 };
        if (field.key === 'k') return { ...field, kind: 'ratio' as const, min: 0, max: 1, step: 0.01 };
        return field;
      });
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const t = Number(v.t ?? dimNumber(targetNode.thickness, c.doc.parameters));
      if (!Number.isFinite(t) || t <= 0) return [];
      const sign = targetNode.reverse ? -1 : 1;
      const sk = nodes[targetNode.sketch];
      if (sk && sk.kind === 'sketch') {
        const plane = resolveSketchNodePlane(c.doc, targetNode.sketch);
        const mid2d = sketchCenter2D(sk, c.doc.parameters);
        if (plane && mid2d) {
          const origin = toWorld(plane, mid2d);
          const dir: Vec3 = [plane.normal[0] * sign, plane.normal[1] * sign, plane.normal[2] * sign];
          return [{
            key: 't',
            at: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t],
            dir,
            min: 0.1,
            step: 0.5,
          }];
        }
      }
      const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const dir: Vec3 = [0, 0, sign];
      const baseZ = sign > 0 ? min[2] : max[2];
      return [{
        key: 't',
        at: [cx, cy, baseZ + dir[2] * t],
        dir,
        min: 0.1,
        step: 0.5,
      }];
    },
  };
}

const SHEET_FLANGE_CORNER_OVERLAP_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'butt', label: 'Butt' },
  { value: 'partial', label: 'Partial overlap' },
  { value: 'full', label: 'Full overlap' },
] as const;

/**
 * Attaches 3D length (and angle) drag handles to a `sheet-flange` history edit command so
 * timeline/inspector re-edit mounts the same in-canvas gizmos as creation (#1405, #1651).
 * Preserves the full creation schema (angle 1~179°, cornerOverlap, cornerGap, overlapRatio)
 * so dragging a gizmo never pollutes the HUD into a generic fallback schema.
 */
export function withSheetFlangeEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-flange') return baseEdit;
  return {
    ...baseEdit,
    icon: 'cad-sheet-flange',
    defaults: (c) => {
      const base = baseEdit.defaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const node = cur?.kind === 'sheet-flange' ? cur : targetNode;
      return {
        ...base,
        cornerOverlap: node.cornerOverlap ?? 'none',
        cornerGap: Number(node.cornerGap ?? node.gap ?? 0.2),
        overlapRatio: Number(node.overlapRatio ?? 0.5),
      };
    },
    fields: (c, v) => {
      const raw = baseEdit.fields?.(c, v) ?? [];
      const normalized = raw.map(field => {
        if (field.key === 'length') return { ...field, min: 0.1 };
        if (field.key === 'angle') return { ...field, kind: 'deg' as const, min: 1, max: 179, step: 5 };
        if (field.key === 'cornerGap') return { ...field, min: 0.01, step: 0.05 };
        if (field.key === 'overlapRatio') return { ...field, kind: 'ratio' as const, min: 0.05, max: 0.95, step: 0.05 };
        return field;
      });
      const out = normalized.filter(f => f.key !== 'cornerGap' && f.key !== 'overlapRatio');
      if (!out.some(f => f.key === 'cornerOverlap')) {
        out.push({
          key: 'cornerOverlap',
          label: 'Corner overlap',
          kind: 'choice' as const,
          options: [...SHEET_FLANGE_CORNER_OVERLAP_OPTIONS],
        });
      }
      const overlap = String(v?.cornerOverlap ?? targetNode.cornerOverlap ?? 'none');
      if (overlap !== 'none') {
        out.push({ key: 'cornerGap', label: 'Corner gap', kind: 'mm' as const, min: 0.01, step: 0.05 });
        if (overlap === 'partial') {
          out.push({ key: 'overlapRatio', label: 'Overlap ratio', kind: 'ratio' as const, min: 0.05, max: 0.95, step: 0.05 });
        }
      }
      return out;
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const length = Number(v.length ?? targetNode.length ?? 20);
      const angle = Number(v.angle ?? targetNode.angle ?? 90);
      if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(angle)) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const dirSign = v.direction === 'down' || targetNode.flip ? -1 : 1;
      const nodePrefix = `${targetNode.id ?? `n${index}`}.`;
      const norm3 = (vec: Vec3): Vec3 | null => {
        const len = Math.hypot(vec[0], vec[1], vec[2]);
        return len > 1e-6 && Number.isFinite(len) ? [vec[0] / len, vec[1] / len, vec[2] / len] : null;
      };
      const cross3 = (a: Vec3, b: Vec3): Vec3 => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];

      // Resolve the actual built flange faces/edges (`nX.tip`, `nX.leg.outer`, `nX.leg.inner`) so re-edit
      // gizmos stay locked onto the real flange tip & bend hinge regardless of which edge was bent (#2036).
      const tipFace = ownerBody.mesh.faces.find(f => f.name === `${nodePrefix}tip` || f.nativePlaneName === `${nodePrefix}tip`);
      const legFace = ownerBody.mesh.faces.find(f => f.name === `${nodePrefix}leg.outer` || f.nativePlaneName === `${nodePrefix}leg.outer`)
        ?? ownerBody.mesh.faces.find(f => f.name === `${nodePrefix}leg.inner` || f.nativePlaneName === `${nodePrefix}leg.inner`);
      const tipEdge = ownerBody.mesh.edges.find(e =>
        e.names.some(nm => nm.includes(`${nodePrefix}tip`) && (nm.includes(`${nodePrefix}leg.outer`) || nm.includes(`${nodePrefix}leg.inner`))),
      );
      if (tipFace || legFace || tipEdge) {
        const tipCenter: Vec3 = tipFace
          ? [tipFace.centroid[0], tipFace.centroid[1], tipFace.centroid[2]]
          : [(tipEdge!.a[0] + tipEdge!.b[0]) / 2, (tipEdge!.a[1] + tipEdge!.b[1]) / 2, (tipEdge!.a[2] + tipEdge!.b[2]) / 2];
        const edgeAxis: Vec3 = tipEdge
          ? (norm3([tipEdge.b[0] - tipEdge.a[0], tipEdge.b[1] - tipEdge.a[1], tipEdge.b[2] - tipEdge.a[2]]) ?? [1, 0, 0])
          : [1, 0, 0];
        let legDir: Vec3 | null = null;
        if (tipFace) {
          legDir = norm3([tipFace.normal[0], tipFace.normal[1], tipFace.normal[2]]);
        }
        if (!legDir && legFace) {
          const dx = tipCenter[0] - legFace.centroid[0];
          const dy = tipCenter[1] - legFace.centroid[1];
          const dz = tipCenter[2] - legFace.centroid[2];
          const proj = dx * edgeAxis[0] + dy * edgeAxis[1] + dz * edgeAxis[2];
          legDir = norm3([dx - proj * edgeAxis[0], dy - proj * edgeAxis[1], dz - proj * edgeAxis[2]]);
        }
        const resolvedLegDir: Vec3 = legDir ?? [0, 0, dirSign];
        const hingeAnchor: Vec3 = [
          tipCenter[0] - resolvedLegDir[0] * length,
          tipCenter[1] - resolvedLegDir[1] * length,
          tipCenter[2] - resolvedLegDir[2] * length,
        ];
        const legNormal = legFace ? norm3([legFace.normal[0], legFace.normal[1], legFace.normal[2]]) : null;
        const swingDir = legNormal ?? norm3(cross3(edgeAxis, resolvedLegDir)) ?? [0, 1, 0];
        const half = Math.max(8, length * 0.5);
        return [
          { key: 'length', at: tipCenter, dir: resolvedLegDir, min: 1, step: 1 },
          {
            key: 'angle',
            at: [
              hingeAnchor[0] + resolvedLegDir[0] * half,
              hingeAnchor[1] + resolvedLegDir[1] * half,
              hingeAnchor[2] + resolvedLegDir[2] * half,
            ],
            dir: swingDir,
            min: 1,
            max: 179,
            step: 1,
          },
        ];
      }

      // Fallback when built flange face names aren't present (e.g. synthetic preview stubs).
      const edgeName = targetNode.edges?.[0];
      const matchedEdge = edgeName
        ? ownerBody.mesh.edges.find(e => e.names.some(nm => nm === edgeName || nm.split('|').includes(edgeName)))
        : undefined;
      const anchor: Vec3 = matchedEdge
        ? [
            (matchedEdge.a[0] + matchedEdge.b[0]) / 2,
            (matchedEdge.a[1] + matchedEdge.b[1]) / 2,
            (matchedEdge.a[2] + matchedEdge.b[2]) / 2,
          ]
        : [cx, max[1], dirSign > 0 ? max[2] : min[2]];
      const upDir: Vec3 = [0, 0, dirSign];
      const angleRad = ((90 - Math.max(1, Math.min(179, angle))) * Math.PI) / 180;
      const legDir: Vec3 = [0, Math.sin(angleRad), Math.cos(angleRad) * dirSign];
      const tip: Vec3 = [
        anchor[0] + legDir[0] * length,
        anchor[1] + legDir[1] * length,
        anchor[2] + legDir[2] * length,
      ];
      return [
        { key: 'length', at: tip, dir: legDir, min: 1, step: 1 },
        {
          key: 'angle',
          at: [anchor[0], anchor[1] + Math.max(8, length * 0.5), anchor[2] + upDir[2] * Math.max(8, length * 0.5)],
          dir: [0, 1, 0],
          min: 1,
          max: 179,
          step: 1,
        },
      ];
    },
    build: (c, v) => {
      const clampedAngle = Number.isFinite(Number(v.angle)) ? Math.max(1, Math.min(179, Number(v.angle))) : v.angle;
      const built = baseEdit.build!(c, { ...v, angle: clampedAngle });
      const updated = built.nodes[index];
      if (!updated || updated.kind !== 'sheet-flange') return built;
      const nextNode = { ...updated };
      const rawOverlap = String(v.cornerOverlap ?? updated.cornerOverlap ?? 'none');
      if (rawOverlap === 'butt' || rawOverlap === 'partial' || rawOverlap === 'full') {
        nextNode.cornerOverlap = rawOverlap;
        const cg = Number(v.cornerGap);
        nextNode.cornerGap = Number.isFinite(cg) && cg > 0 ? cg : (updated.cornerGap ?? updated.gap ?? 0.2);
        delete nextNode.gap;
        if (rawOverlap === 'partial') {
          const or = Number(v.overlapRatio);
          nextNode.overlapRatio = Number.isFinite(or) && or > 0 && or < 1 ? or : (updated.overlapRatio ?? 0.5);
        } else {
          delete nextNode.overlapRatio;
        }
      } else {
        delete nextNode.cornerOverlap;
        delete nextNode.cornerGap;
        delete nextNode.gap;
        delete nextNode.overlapRatio;
      }
      const nextNodes = built.nodes.slice();
      nextNodes[index] = nextNode;
      return { ...built, nodes: nextNodes };
    },
  };
}

/**
 * Attaches a 3D length/radius drag handle to a `sheet-hem` history edit command so
 * timeline re-edit displays the viewport gizmo and preserves full creation schema
 * (start/end offsets, roll radius 0.5~13 mm, roll angle 185~270°/250°) (#1397, #1651).
 */
export function withSheetHemEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-hem') return baseEdit;
  return {
    ...baseEdit,
    icon: 'cad-sheet-hem',
    defaults: (c) => {
      const base = baseEdit.defaults?.(c) ?? {};
      const cur = c.doc.nodes[index];
      const node = cur?.kind === 'sheet-hem' ? cur : targetNode;
      const hemType = node.hemType ?? 'open';
      return {
        ...base,
        hemType,
        length: Number(base.length ?? (node.length !== undefined ? dimNumber(node.length, c.doc.parameters) : 8)),
        gap: Number(base.gap ?? (node.gap !== undefined ? dimNumber(node.gap, c.doc.parameters) : 2)),
        radius: Number(base.radius ?? (node.radius !== undefined ? dimNumber(node.radius, c.doc.parameters) : (hemType === 'rolled' ? 2.5 : 2))),
        angle: Number(base.angle ?? node.angle ?? (hemType === 'rolled' ? 250 : 220)),
        o0: Number(node.offsets?.[0] !== undefined ? dimNumber(node.offsets[0], c.doc.parameters) : 0),
        o1: Number(node.offsets?.[1] !== undefined ? dimNumber(node.offsets[1], c.doc.parameters) : 0),
        direction: node.flip ? 'down' : 'up',
      };
    },
    fields: (c, v) => {
      const hemType = String(v?.hemType ?? targetNode.hemType ?? 'open');
      const base = baseEdit.fields?.(c, v) ?? [];
      const hemTypeField = base.find(f => f.key === 'hemType');
      const directionField = base.find(f => f.key === 'direction');
      const out: Array<ReturnType<NonNullable<Command['fields']>>[number]> = [];
      if (hemTypeField) out.push(hemTypeField);
      if (hemType !== 'rolled') {
        out.push({ key: 'length', label: 'Length', kind: 'mm' as const, min: 0.5, step: 0.5 });
      }
      if (hemType === 'open') {
        out.push({ key: 'gap', label: 'Gap', kind: 'mm' as const, min: 0.1, step: 0.25 });
      }
      if (hemType === 'teardrop' || hemType === 'rolled') {
        out.push({ key: 'radius', label: 'Roll radius', kind: 'mm' as const, min: 0.5, step: 0.5 });
        out.push({
          key: 'angle',
          label: 'Roll angle',
          kind: 'deg' as const,
          min: 185,
          max: hemType === 'rolled' ? 270 : 250,
          step: 5,
        });
      }
      out.push({ key: 'o0', label: 'Offset at start', kind: 'mm' as const, min: 0, step: 0.5 });
      out.push({ key: 'o1', label: 'Offset at end', kind: 'mm' as const, min: 0, step: 0.5 });
      if (directionField) out.push(directionField);
      return out;
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const hemType = String(v.hemType ?? targetNode.hemType ?? 'open');
      const { min, max } = ownerBody.mesh.bounds;
      const edgeName = targetNode.edges?.[0];
      const matchedEdge = edgeName
        ? ownerBody.mesh.edges.find(e => e.names.includes(edgeName))
        : undefined;
      const anchor: Vec3 = matchedEdge
        ? [
            (matchedEdge.a[0] + matchedEdge.b[0]) / 2,
            (matchedEdge.a[1] + matchedEdge.b[1]) / 2,
            (matchedEdge.a[2] + matchedEdge.b[2]) / 2,
          ]
        : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
      const dir: Vec3 = [0, 0, -1];
      if (hemType === 'rolled') {
        const radius = Number(v.radius ?? targetNode.radius ?? 2.5);
        if (!Number.isFinite(radius) || radius <= 0) return [];
        return [{
          key: 'radius',
          at: [anchor[0], anchor[1], anchor[2] + radius],
          dir: [0, 0, 1],
          min: 0.5,
          step: 0.5,
        }];
      }
      const length = Number(v.length ?? targetNode.length ?? 8);
      if (!Number.isFinite(length) || length <= 0) return [];
      return [{
        key: 'length',
        at: [anchor[0] + dir[0] * length, anchor[1] + dir[1] * length, anchor[2] + dir[2] * length],
        dir,
        min: 1,
        step: 0.5,
      }];
    },
    build: (c, v) => {
      const hemType = (v.hemType === 'closed' || v.hemType === 'teardrop' || v.hemType === 'rolled' ? v.hemType : 'open') as 'open' | 'closed' | 'teardrop' | 'rolled';
      const maxAng = hemType === 'rolled' ? 270 : 250;
      const clampedAngle = Number.isFinite(Number(v.angle)) ? Math.max(185, Math.min(maxAng, Number(v.angle))) : v.angle;
      const built = baseEdit.build!(c, { ...v, hemType, angle: clampedAngle });
      const updated = built.nodes[index];
      if (!updated || updated.kind !== 'sheet-hem') return built;
      const nextNode = { ...updated, hemType };
      const o0 = Number(v.o0 ?? 0);
      const o1 = Number(v.o1 ?? 0);
      if (Number.isFinite(o0) && Number.isFinite(o1) && (o0 > 0 || o1 > 0)) {
        nextNode.offsets = [Math.max(0, o0), Math.max(0, o1)];
      } else {
        delete nextNode.offsets;
      }
      const nextNodes = built.nodes.slice();
      nextNodes[index] = nextNode;
      return { ...built, nodes: nextNodes };
    },
  };
}

/**
 * Augments `sheet-corner-relief` history edit with the `shape` (Square/Round) selector
 * and 3D `size` drag handle anchored at the actual cut corner relief center (#1397, #1651).
 */
export function withSheetCornerReliefEditCommand(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'sheet-corner-relief') return baseEdit;
  return {
    ...baseEdit,
    icon: 'cad-sheet-corner',
    defaults: (c) => {
      const base = baseEdit.defaults?.(c) ?? {};
      return { shape: targetNode.shape === 'round' ? 'round' : 'square', ...base };
    },
    fields: (c, v) => {
      const base = (baseEdit.fields?.(c, v) ?? []).map(f =>
        f.key === 'size'
          ? { ...f, label: 'Size (default R + T)' }
          : f,
      );
      if (base.some(f => f.key === 'shape')) return base;
      return [
        {
          key: 'shape',
          label: 'Shape',
          kind: 'choice' as const,
          options: [
            { value: 'square', label: 'Square' },
            { value: 'round', label: 'Round' },
          ],
        },
        ...base,
      ];
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const size = Number(v.size ?? targetNode.size ?? 3);
      if (!Number.isFinite(size) || size <= 0) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const sheetT = ownerBody.sheet?.thickness ?? 2;
      const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2] + sheetT * 0.5];
      const edgeName = targetNode.edges?.[0];
      const matchedEdge = edgeName
        ? ownerBody.mesh.edges.find(e => e.names.includes(edgeName))
        : undefined;
      // After cutting the corner relief, the original sharp corner edge is replaced by relief
      // faces/edges carrying this node's ID prefix (e.g. `n2.`). Compute their local centroid
      // so the gizmo stays anchored at the cut corner instead of floating in mid-air (#1651).
      const nodeIdPrefix = targetNode.id ? `${targetNode.id}.` : `n${index}.`;
      let reliefAnchor: Vec3 | null = null;
      if (matchedEdge) {
        reliefAnchor = [
          (matchedEdge.a[0] + matchedEdge.b[0]) / 2,
          (matchedEdge.a[1] + matchedEdge.b[1]) / 2,
          (matchedEdge.a[2] + matchedEdge.b[2]) / 2,
        ];
      } else {
        const reliefEdges = ownerBody.mesh.edges.filter(e =>
          e.names.some(name => name.startsWith(nodeIdPrefix) || name.includes(`|${nodeIdPrefix}`)),
        );
        if (reliefEdges.length > 0) {
          let sx = 0, sy = 0, sz = 0;
          for (const e of reliefEdges) {
            sx += (e.a[0] + e.b[0]) * 0.5;
            sy += (e.a[1] + e.b[1]) * 0.5;
            sz += (e.a[2] + e.b[2]) * 0.5;
          }
          reliefAnchor = [sx / reliefEdges.length, sy / reliefEdges.length, sz / reliefEdges.length];
        } else {
          const reliefFaces = ownerBody.mesh.faces.filter(f => f.name.startsWith(nodeIdPrefix));
          if (reliefFaces.length > 0 && ownerBody.mesh.positions.length >= 3) {
            const faceIndices = new Set(reliefFaces.map(f => ownerBody.mesh.faces.indexOf(f)));
            const P = ownerBody.mesh.positions;
            const fov = ownerBody.mesh.faceOfVertex;
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (let vi = 0; vi < fov.length; vi++) {
              if (!faceIndices.has(Math.round(fov[vi]))) continue;
              sx += P[vi * 3]; sy += P[vi * 3 + 1]; sz += P[vi * 3 + 2]; cnt++;
            }
            if (cnt > 0) reliefAnchor = [sx / cnt, sy / cnt, sz / cnt];
          }
        }
      }
      const mid: Vec3 = reliefAnchor ?? [min[0], min[1], min[2] + sheetT * 0.5];
      const toC: Vec3 = [center[0] - mid[0], center[1] - mid[1], 0];
      const len = Math.hypot(toC[0], toC[1]);
      const dir: Vec3 = len > 1e-6 ? [toC[0] / len, toC[1] / len, 0] : [1, 0, 0];
      return [{
        key: 'size',
        at: [mid[0] + dir[0] * size, mid[1] + dir[1] * size, mid[2]],
        dir,
        min: 0.1,
        step: 0.5,
      }];
    },
    build: (c, v) => {
      const built = baseEdit.build!(c, v);
      const nextShape = v.shape === 'round' ? 'round' : 'square';
      const updated = built.nodes[index];
      if (updated?.kind === 'sheet-corner-relief' && updated.shape !== nextShape) {
        const nextNodes = built.nodes.slice();
        nextNodes[index] = { ...updated, shape: nextShape };
        return { ...built, nodes: nextNodes };
      }
      return built;
    },
  };
}

const getTrimSurfaceAxisOptions = (locale: StudioLocale) => [
  { value: 'z', label: studioT(locale, 'trimSurface.axis.z') },
  { value: 'x', label: studioT(locale, 'trimSurface.axis.x') },
  { value: 'y', label: studioT(locale, 'trimSurface.axis.y') },
  { value: 'custom', label: studioT(locale, 'trimSurface.axis.custom') },
] as const;

function parseTrimPlaneAxis(normal: readonly [number, number, number]): {
  axis: 'x' | 'y' | 'z' | 'custom';
  nx: number;
  ny: number;
  nz: number;
  dir: Vec3;
} {
  const len = Math.hypot(normal[0], normal[1], normal[2]);
  const nx = len > 1e-9 ? normal[0] / len : 0;
  const ny = len > 1e-9 ? normal[1] / len : 0;
  const nz = len > 1e-9 ? normal[2] / len : 1;
  if (Math.abs(nx) > 0.999 && Math.abs(ny) < 1e-3 && Math.abs(nz) < 1e-3) {
    return { axis: 'x', nx: 1, ny: 0, nz: 0, dir: [Math.sign(nx) || 1, 0, 0] };
  }
  if (Math.abs(ny) > 0.999 && Math.abs(nx) < 1e-3 && Math.abs(nz) < 1e-3) {
    return { axis: 'y', nx: 0, ny: 1, nz: 0, dir: [0, Math.sign(ny) || 1, 0] };
  }
  if (Math.abs(nz) > 0.999 && Math.abs(nx) < 1e-3 && Math.abs(ny) < 1e-3) {
    return { axis: 'z', nx: 0, ny: 0, nz: 1, dir: [0, 0, Math.sign(nz) || 1] };
  }
  return { axis: 'custom', nx, ny, nz, dir: [nx, ny, nz] };
}

/**
 * Wraps a `trim-surface` history edit command so timeline re-edit preserves the creation
 * 3D orange plane-offset drag gizmo, inline viewport pill, and Plane normal dropdown (#1578).
 */
export function withTrimSurfaceEditCommand(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'trim-surface') {
    return baseEdit;
  }
  const initialToolKind = targetNode.tool.kind;
  const initialNormal: Vec3 = targetNode.tool.kind === 'plane' ? [...targetNode.tool.normal] : [0, 0, 1];
  const initialOrigin: Vec3 = targetNode.tool.kind === 'plane' ? [...targetNode.tool.origin] : [0, 0, 0];
  const parsed = parseTrimPlaneAxis(initialNormal);
  const initialOffset = Math.round(
    (initialOrigin[0] * parsed.dir[0] + initialOrigin[1] * parsed.dir[1] + initialOrigin[2] * parsed.dir[2]) * 1000,
  ) / 1000;
  const initialToolBodyNode = targetNode.tool.kind === 'body' ? targetNode.tool.target.node : -1;

  const listUniqueBodyToolOptions = (c: Ctx, locale: ReturnType<typeof loadStudioLocale>) => {
    const candidates = c.bodies.filter(b => refOf(b).node !== index && refOf(b).node !== targetNode.parent.node);
    const baseLabels = candidates.map(b => bodyName(c.doc, b));
    const counts = new Map<string, number>();
    for (const lbl of baseLabels) counts.set(lbl, (counts.get(lbl) ?? 0) + 1);
    const seen = new Map<string, number>();
    return candidates.map((b, idx) => {
      const baseLabel = baseLabels[idx]!;
      let label = baseLabel;
      if ((counts.get(baseLabel) ?? 0) > 1) {
        const ord = (seen.get(baseLabel) ?? 0) + 1;
        seen.set(baseLabel, ord);
        const n = c.doc.nodes[refOf(b).node];
        const isMoved = n?.kind === 'translate' || n?.kind === 'rotate';
        const suffix = isMoved ? ` · ${studioT(locale, 'trimSurface.movedSuffix')}` : '';
        label = `${baseLabel} #${ord}${suffix}`;
      }
      return { value: b.key, label };
    });
  };

  return {
    ...baseEdit,
    label: studioT(loadStudioLocale(), 'cmd.trimSurface'),
    icon: baseEdit.icon ?? 'cad-trim-surface',
    defaults: c => {
      const base = baseEdit.defaults?.(c) ?? {};
      const matchedTool = initialToolBodyNode >= 0
        ? c.bodies.find(b => refOf(b).node === initialToolBodyNode)
        : undefined;
      return {
        ...base,
        toolMode: initialToolKind === 'body' ? 'body' : 'plane',
        toolBody: matchedTool?.key ?? '',
        axis: parsed.axis,
        nx: parsed.nx,
        ny: parsed.ny,
        nz: parsed.nz,
        offset: initialOffset,
      };
    },
    fields: (c, v) => {
      const locale = loadStudioLocale();
      const baseFields = baseEdit.fields?.(c, v) ?? [];
      const keepFields = baseFields.filter(f => f.key !== 'offset' && f.key !== 'axis' && f.key !== 'nx' && f.key !== 'ny' && f.key !== 'nz' && f.key !== 'toolMode' && f.key !== 'toolBody');
      const bodyOptions = listUniqueBodyToolOptions(c, locale);
      const vals = v ?? {};
      const headerFields: Field[] = bodyOptions.length > 0 || vals.toolMode === 'body'
        ? [
            {
              key: 'toolMode',
              label: studioT(locale, 'trimSurface.toolMode'),
              kind: 'choice' as const,
              options: [
                { value: 'plane', label: studioT(locale, 'trimSurface.toolMode.plane') },
                { value: 'body', label: studioT(locale, 'trimSurface.toolMode.body') },
              ],
            },
            ...(vals.toolMode === 'body' && bodyOptions.length > 0
              ? [{
                  key: 'toolBody',
                  label: studioT(locale, 'trimSurface.toolBody'),
                  kind: 'choice' as const,
                  options: bodyOptions,
                }]
              : []),
          ]
        : [];
      if (vals.toolMode === 'body') {
        return [...headerFields, ...keepFields];
      }
      return [
        ...headerFields,
        ...keepFields,
        {
          key: 'axis',
          label: 'Plane normal (when 1 body)',
          kind: 'choice' as const,
          options: [...getTrimSurfaceAxisOptions(locale)],
        },
        { key: 'nx', label: 'Normal X', kind: 'number' as const, step: 0.1, when: vals => vals.axis === 'custom' },
        { key: 'ny', label: 'Normal Y', kind: 'number' as const, step: 0.1, when: vals => vals.axis === 'custom' },
        { key: 'nz', label: 'Normal Z', kind: 'number' as const, step: 0.1, when: vals => vals.axis === 'custom' },
        { key: 'offset', label: 'Plane offset', kind: 'mm' as const },
      ];
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      if (v.toolMode === 'body') {
        const face = ownerBody.mesh.faces[0];
        const fn = face?.normal ?? [0, 0, 1];
        const flen = Math.hypot(fn[0], fn[1], fn[2]) || 1;
        return [{
          key: 'offset',
          at: face ? [face.centroid[0], face.centroid[1], face.centroid[2]] : center,
          dir: [fn[0] / flen, fn[1] / flen, fn[2] / flen],
          step: 1,
        }];
      }
      const off = Number(v.offset ?? initialOffset);
      if (!Number.isFinite(off)) return [];
      let dir: Vec3;
      let at: Vec3;
      if (v.axis === 'custom') {
        const nx = Number(v.nx ?? parsed.nx);
        const ny = Number(v.ny ?? parsed.ny);
        const nz = Number(v.nz ?? parsed.nz);
        const len = Math.hypot(nx, ny, nz);
        if (![nx, ny, nz].every(Number.isFinite) || len <= 1e-9) return [];
        dir = [nx / len, ny / len, nz / len];
        const proj = center[0] * dir[0] + center[1] * dir[1] + center[2] * dir[2];
        const delta = off - proj;
        at = [center[0] + dir[0] * delta, center[1] + dir[1] * delta, center[2] + dir[2] * delta];
      } else if (v.axis === 'x') {
        dir = [1, 0, 0];
        at = [off, center[1], center[2]];
      } else if (v.axis === 'y') {
        dir = [0, 1, 0];
        at = [center[0], off, center[2]];
      } else {
        dir = [0, 0, 1];
        at = [center[0], center[1], off];
      }
      return [{ key: 'offset', at, dir, step: 1 }];
    },
    build: (c, v) => {
      const built = baseEdit.build ? baseEdit.build(c, v) : c.doc;
      const cur = built.nodes[index];
      if (!cur || cur.kind !== 'trim-surface') return built;
      if (v.toolMode === 'body' && typeof v.toolBody === 'string' && v.toolBody) {
        const chosen = c.bodies.find(b => b.key === v.toolBody);
        if (!chosen) return built;
        const nextNodes = [...built.nodes];
        nextNodes[index] = {
          ...cur,
          tool: { kind: 'body', target: refOf(chosen) },
        };
        return { ...built, nodes: nextNodes };
      }
      if (v.toolMode === 'plane' || cur.tool.kind === 'plane') {
        const off = Number(v.offset ?? initialOffset);
        if (!Number.isFinite(off)) return built;
        let normal: [number, number, number];
        if (v.axis === 'custom') {
          const nx = Number(v.nx ?? parsed.nx);
          const ny = Number(v.ny ?? parsed.ny);
          const nz = Number(v.nz ?? parsed.nz);
          const len = Math.hypot(nx, ny, nz);
          normal = len > 1e-9 ? [nx / len, ny / len, nz / len] : [...initialNormal];
        } else if (v.axis === 'x') {
          normal = [1, 0, 0];
        } else if (v.axis === 'y') {
          normal = [0, 1, 0];
        } else {
          normal = [0, 0, 1];
        }
        const origin: [number, number, number] = [normal[0] * off, normal[1] * off, normal[2] * off];
        const nextNodes = [...built.nodes];
        nextNodes[index] = {
          ...cur,
          tool: { kind: 'plane', normal, origin },
        };
        return { ...built, nodes: nextNodes };
      }
      return built;
    },
  };
}

/**
 * Attaches the yellow 3D `distance` drag handle to an `extend-surface` history edit command
 * so timeline re-edit preserves the creation drag gizmo (#1405).
 */
export function withExtendSurfaceEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'extend-surface') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return baseEdit.handles?.(c, v) ?? [];
      const dist = Number(v.distance ?? targetNode.distance ?? 10);
      if (!Number.isFinite(dist) || dist <= 0) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const edgeName = targetNode.edges?.[0];
      // Prefer the current extended boundary edge on the committed extended body (#1586)
      // rather than the pre-commit edge position.
      const matchedEdge = (edgeName
        ? ownerBody.mesh.edges.find(e => e.boundary && e.names.includes(edgeName))
          ?? ownerBody.mesh.edges.find(e => e.names.includes(edgeName))
        : undefined)
        ?? ownerBody.mesh.edges.find(e => e.boundary);
      if (matchedEdge) {
        const mid: Vec3 = [
          (matchedEdge.a[0] + matchedEdge.b[0]) / 2,
          (matchedEdge.a[1] + matchedEdge.b[1]) / 2,
          (matchedEdge.a[2] + matchedEdge.b[2]) / 2,
        ];
        const rx = mid[0] - center[0], ry = mid[1] - center[1], rz = mid[2] - center[2];
        const ex = matchedEdge.b[0] - matchedEdge.a[0];
        const ey = matchedEdge.b[1] - matchedEdge.a[1];
        const ez = matchedEdge.b[2] - matchedEdge.a[2];
        const eLen2 = ex * ex + ey * ey + ez * ez;
        let ox = rx, oy = ry, oz = rz;
        if (eLen2 > 1e-12) {
          const proj = (rx * ex + ry * ey + rz * ez) / eLen2;
          ox -= proj * ex;
          oy -= proj * ey;
          oz -= proj * ez;
        }
        const oLen = Math.hypot(ox, oy, oz);
        const dir: Vec3 = oLen > 1e-6 ? [ox / oLen, oy / oLen, oz / oLen] : [1, 0, 0];
        return [{
          key: 'distance',
          at: mid,
          dir,
          min: 0.1,
          step: 1,
        }];
      }
      const spanX = max[0] - min[0];
      const spanY = max[1] - min[1];
      const dir: Vec3 = spanX >= spanY ? [1, 0, 0] : [0, 1, 0];
      const basePt: Vec3 = spanX >= spanY ? [max[0], center[1], center[2]] : [center[0], max[1], center[2]];
      return [{
        key: 'distance',
        at: basePt,
        dir,
        min: 0.1,
        step: 1,
      }];
    },
  };
}

/**
 * Attaches a 3D rotational arc handle to a `plane-at-angle` history edit command (#1586, #1763).
 */
export function withAngledPlaneEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'plane-at-angle') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const body = c.bodies[0];
      const origin: Vec3 = body
        ? [
            (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
            (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
            (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
          ]
        : [0, 0, 0];
      const rawAxis = (targetNode as { axis?: unknown }).axis;
      let axisKey = 'z';
      if (typeof rawAxis === 'string') {
        axisKey = rawAxis.toLowerCase();
      } else if (rawAxis && typeof rawAxis === 'object' && 'kind' in rawAxis) {
        const obj = rawAxis as { kind?: string; axis?: string };
        if (obj.kind === 'datum' && typeof obj.axis === 'string') axisKey = obj.axis.toLowerCase();
      }
      const axis: Vec3 = axisKey === 'x' ? [1, 0, 0] : axisKey === 'y' ? [0, 1, 0] : [0, 0, 1];
      const radial: Vec3 = axisKey === 'x' ? [0, 1, 0] : [1, 0, 0];
      const angleKey = baseEdit.fields?.(c, v)?.find(f => f.kind === 'deg')?.key ?? 'angleDeg';
      return [{
        key: angleKey,
        at: [origin[0] + radial[0] * 18, origin[1] + radial[1] * 18, origin[2] + radial[2] * 18],
        dir: axis,
        arc: { centre: origin, axis, from: radial },
        min: -360,
        max: 360,
        step: 1,
      }];
    },
  };
}

/**
 * Attaches a 3D rotational arc handle to a `tangent-plane` history edit command (#1763).
 */
export function withTangentPlaneEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'tangent-plane') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const body = c.bodies[0];
      const origin: Vec3 = body
        ? [
            (body.mesh.bounds.min[0] + body.mesh.bounds.max[0]) / 2,
            (body.mesh.bounds.min[1] + body.mesh.bounds.max[1]) / 2,
            (body.mesh.bounds.min[2] + body.mesh.bounds.max[2]) / 2,
          ]
        : [0, 0, 0];
      const radius = body
        ? Math.max(8, Math.min(28, Math.hypot(body.mesh.bounds.max[0] - body.mesh.bounds.min[0], body.mesh.bounds.max[1] - body.mesh.bounds.min[1]) * 0.5 + 4))
        : 18;
      const angleDeg = Number(v.angleDeg ?? (targetNode as { angleDeg?: number }).angleDeg ?? 0);
      const rad = (Number.isFinite(angleDeg) ? angleDeg : 0) * (Math.PI / 180);
      const at: Vec3 = [origin[0] + Math.cos(rad) * radius, origin[1] + Math.sin(rad) * radius, origin[2]];
      return [{
        key: 'angleDeg',
        at,
        dir: [0, 0, 1],
        arc: { centre: origin, axis: [0, 0, 1], from: [1, 0, 0] },
        min: -360,
        max: 360,
        step: 1,
      }];
    },
  };
}

/**
 * Attaches the orange vertical depth arrow handle + inline depth input chip to a `text-relief`
 * history edit command so re-edit matches creation 1:1 (#1764).
 */
export function withTextReliefEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'text-relief') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent?.node)
        ?? c.bodies[0];
      const faceName = targetNode.faces?.[0];
      const targetFace = ownerBody && faceName
        ? ownerBody.mesh.faces.find(f => f.name === faceName || f.name.startsWith(`${faceName}+`))
        : undefined;
      const z = targetFace?.centroid?.[2] ?? ownerBody?.mesh.bounds.max[2] ?? 0;
      const rawX = Number(v.x ?? (Array.isArray(targetNode.at) ? targetNode.at[0] : 0));
      const rawY = Number(v.y ?? (Array.isArray(targetNode.at) ? targetNode.at[1] : 0));
      const x = Number.isFinite(rawX) ? rawX : (targetFace?.centroid?.[0] ?? 0);
      const y = Number.isFinite(rawY) ? rawY : (targetFace?.centroid?.[1] ?? 0);
      const rawDepth = Number(v.depth ?? targetNode.depth ?? 2);
      const depth = Number.isFinite(rawDepth) ? Math.abs(rawDepth) : 2;
      const sign = (v.mode ?? targetNode.mode) === 'engrave' ? -1 : 1;
      return [{
        key: 'depth',
        at: [x, y, z + sign * depth],
        dir: [0, 0, sign],
        min: 0.1,
        max: 10000,
        step: 0.25,
        unit: 'mm',
      }];
    },
  };
}

/**
 * Attaches the radial height arrow handle to a `cylindrical-wrap` history edit command (#1764).
 */
export function withCylindricalWrapEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'cylindrical-wrap') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent?.node)
        ?? c.bodies[0];
      const faceName = targetNode.faces?.[0];
      const displayFace = ownerBody?.mesh.faces.find(f => faceName && (f.name === faceName || f.name.startsWith(`${faceName}+`)))
        ?? ownerBody?.mesh.faces.find(f => f.kind === 'curved');
      if (!displayFace) return [];
      const h = Number(v.height ?? targetNode.height ?? 5);
      if (!Number.isFinite(h)) return [];
      const nLen = Math.hypot(displayFace.normal[0], displayFace.normal[1], displayFace.normal[2]);
      const dir: Vec3 = nLen > 1e-6
        ? [displayFace.normal[0] / nLen, displayFace.normal[1] / nLen, displayFace.normal[2] / nLen]
        : [0, 1, 0];
      const cPt = displayFace.centroid;
      return [{
        key: 'height',
        at: [cPt[0] + dir[0] * h, cPt[1] + dir[1] * h, cPt[2] + dir[2] * h],
        dir,
        min: 0.1,
        max: 10000,
        step: 0.5,
        unit: 'mm',
      }];
    },
  };
}

/**
 * Attaches a 3D distance arrow handle and target face summary to an `offset-surface` history edit command (#1586, #1554, #1731).
 */
export function withOffsetSurfaceEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'offset-surface') return baseEdit;
  return {
    ...baseEdit,
    icon: 'cad-offset-surface',
    steps: (c, v) => {
      const existing = baseEdit.steps?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const parentBody = c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies[0];
      const locale = loadStudioLocale();
      const targetText = parentBody
        ? bodyName(c.doc, parentBody)
        : studioT(locale, 'offsetSurface.faceSelectedFallback');
      return [{ label: studioT(locale, 'offsetSurface.targetFace'), text: targetText, done: true }];
    },
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const face = ownerBody.mesh.faces[0];
      const { min, max } = ownerBody.mesh.bounds;
      const center: Vec3 = face
        ? [face.centroid[0], face.centroid[1], face.centroid[2]]
        : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const n = face?.normal;
      const nLen = n ? Math.hypot(n[0], n[1], n[2]) : 0;
      const sign = v.flip === 'flip' ? -1 : 1;
      const dir: Vec3 = nLen > 1e-6
        ? [(n![0] / nLen) * sign, (n![1] / nLen) * sign, (n![2] / nLen) * sign]
        : [0, 0, sign];
      const distKey = baseEdit.fields?.(c, v)?.find(f => f.key === 'distance' || f.key === 'd')?.key ?? 'distance';
      return [{
        key: distKey,
        at: center,
        dir,
        min: -1000,
        max: 1000,
        step: 0.5,
        unit: 'mm',
      }];
    },
  };
}

/**
 * Attaches 3D width/depth/center-peak arrow handles to a `network-surface` history edit command (#1731).
 */
export function withNetworkSurfaceEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'network-surface') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-network-surface',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
      const bounds = ownerBody?.mesh.bounds;
      const cx = bounds ? (bounds.min[0] + bounds.max[0]) / 2 : 0;
      const cy = bounds ? (bounds.min[1] + bounds.max[1]) / 2 : 0;
      const cz = bounds ? bounds.max[2] : Number(v.centerHeight ?? 10);
      const halfW = bounds ? Math.max(2, (bounds.max[0] - bounds.min[0]) / 2) : Number(v.width ?? 40) / 2;
      const halfD = bounds ? Math.max(2, (bounds.max[1] - bounds.min[1]) / 2) : Number(v.depth ?? 30) / 2;
      const fields = baseEdit.fields?.(c, v) ?? [];
      const hasDims = fields.some(f => f.key === 'width');
      if (!hasDims) return [];
      const sign = v.flip === 'yes' ? -1 : 1;
      return [
        { key: 'centerHeight', at: [cx, cy, cz], dir: [0, 0, sign], min: -500, max: 500, step: 0.5, unit: 'mm' },
        { key: 'width', at: [cx + halfW, cy, bounds ? (bounds.min[2] + bounds.max[2]) / 2 : 0], dir: [1, 0, 0], min: 2, max: 10000, step: 1, unit: 'mm' },
        { key: 'depth', at: [cx, cy + halfD, bounds ? (bounds.min[2] + bounds.max[2]) / 2 : 0], dir: [0, 1, 0], min: 2, max: 10000, step: 1, unit: 'mm' },
      ];
    },
  };
}

/**
 * Attaches a 3D length arrow handle to a `ruled-surface` history edit command (#1731).
 */
export function withRuledSurfaceEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'ruled-surface') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-ruled-surface',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? (targetNode.parent ? c.bodies.find(b => refOf(b).node === targetNode.parent!.node) : undefined)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const face = ownerBody.mesh.faces[0];
      const at: Vec3 = face
        ? [face.centroid[0], face.centroid[1], face.centroid[2]]
        : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
      const n = face?.normal ?? [0, 0, 1];
      const nLen = Math.hypot(n[0], n[1], n[2]) || 1;
      const sign = v.flip === 'yes' ? -1 : 1;
      return [{
        key: 'length',
        at,
        dir: [(n[0] / nLen) * sign, (n[1] / nLen) * sign, (n[2] / nLen) * sign],
        min: 0.1,
        max: 10000,
        step: 0.5,
        unit: 'mm',
      }];
    },
  };
}

/**
 * Attaches a 3D bulge arrow handle to a `surface-patch` history edit command (#1716).
 */
export function withSurfacePatchEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'surface-patch') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-surface-patch',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
      if (!ownerBody) return [];
      const face = ownerBody.mesh.faces[0];
      const { min, max } = ownerBody.mesh.bounds;
      const at: Vec3 = face
        ? [face.centroid[0], face.centroid[1], face.centroid[2]]
        : [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const n = face?.normal ?? [0, 0, 1];
      const nLen = Math.hypot(n[0], n[1], n[2]) || 1;
      return [{
        key: 'bulge',
        at,
        dir: [n[0] / nLen, n[1] / nLen, n[2] / nLen],
        min: -2,
        max: 2,
        step: 0.05,
        unit: 'ratio',
      }];
    },
  };
}

/**
 * Attaches a 3D plane-offset arrow handle to a `fit-mesh-section` history edit command (#1553).
 */
export function withFitMeshSectionEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'fit-mesh-section') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const parentNode = 'parent' in targetNode && targetNode.parent && typeof targetNode.parent === 'object' && 'node' in targetNode.parent && typeof (targetNode.parent as { node?: unknown }).node === 'number'
        ? (targetNode.parent as { node: number }).node
        : -1;
      const ownerBody = c.bodies.find(b => refOf(b).node === parentNode)
        ?? c.bodies.find(b => b.family === 'faceted')
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const cz = (min[2] + max[2]) / 2;
      const plane = String(v.plane ?? ('plane' in targetNode ? targetNode.plane : 'xy') ?? 'xy');
      const axisIdx = plane === 'yz' ? 0 : plane === 'xz' ? 1 : 2;
      const dir: Vec3 = axisIdx === 0 ? [1, 0, 0] : axisIdx === 1 ? [0, 1, 0] : [0, 0, 1];
      const halfSpan = Math.max(10, Math.ceil(((max[axisIdx] - min[axisIdx]) / 2) * 1.25));
      const offset = Number(v.offset ?? ('offset' in targetNode ? targetNode.offset : 0) ?? 0);
      const safeOffset = Number.isFinite(offset) ? offset : 0;
      const at: Vec3 = [
        cx + dir[0] * safeOffset,
        cy + dir[1] * safeOffset,
        cz + dir[2] * safeOffset,
      ];
      return [{
        key: 'offset',
        at,
        dir,
        min: -halfSpan,
        max: halfSpan,
        step: 0.5,
        unit: 'mm',
      }];
    },
  };
}

/**
 * Builds a unified composite history edit command for a Hollow feature (`shell` + drain `hole`),
 * preserving Wall thickness, Voxel size, Drain hole diameter, and 3D wall/drain handles (#1553).
 */
export function createHollowHistoryEditCommand(
  index: number,
  doc: StudioDoc,
): Command | null {
  const match = detectHollowDrainHole(doc.nodes, index);
  if (!match) return null;
  const holeNode = doc.nodes[index];
  if (!holeNode || holeNode.kind !== 'hole') return null;
  const shellIdx = match.shellNodeIndex;
  const initT = match.wallThicknessMm ?? 2;
  const initDrain = match.drainDiameterMm ?? 4;
  return {
    id: 'hollow',
    label: 'Hollow for printing',
    icon: 'cad-hollow',
    group: 'modify',
    available: () => ({ ok: true }),
    fields: () => [
      { key: 't', label: 'Wall thickness', kind: 'mm', min: 0.2, max: 100, step: 0.5 },
      { key: 'h', label: 'Voxel size', kind: 'mm', min: 0.1, max: 10, step: 0.1 },
      { key: 'drain', label: 'Drain hole diameter', kind: 'mm', min: 0, max: 50, step: 0.5 },
    ],
    defaults: () => ({
      t: initT,
      h: 0.5,
      drain: initDrain,
    }),
    handles: (c, v) => {
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? (shellIdx !== null ? c.bodies.find(b => refOf(b).node === shellIdx) : undefined)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const cx = (min[0] + max[0]) / 2;
      const cy = (min[1] + max[1]) / 2;
      const drain = Number(v.drain ?? initDrain);
      return [
        { key: 't', at: [cx, cy, max[2]], dir: [0, 0, -1], min: 0.2, step: 0.5, unit: 'mm' },
        ...(Number.isFinite(drain) && drain >= 0
          ? [{ key: 'drain', at: [cx + drain / 2, cy, min[2]] as Vec3, dir: [1, 0, 0] as Vec3, scale: 2, min: 0, step: 0.5, unit: 'mm' }]
          : []),
      ];
    },
    build: (c, v) => {
      const nextT = Number(v.t);
      const nextDrain = Number(v.drain);
      if (!Number.isFinite(nextT) || nextT <= 0) {
        throw new Error('Wall thickness must be positive.');
      }
      if (!Number.isFinite(nextDrain) || nextDrain < 0) {
        throw new Error('Drain hole diameter must be zero or positive.');
      }
      return {
        ...c.doc,
        nodes: c.doc.nodes.map((node, nodeIdx) => {
          if (shellIdx !== null && nodeIdx === shellIdx && node.kind === 'shell') {
            return { ...node, thickness: nextT };
          }
          if (nodeIdx === index && node.kind === 'hole') {
            if (nextDrain <= 1e-6) {
              return { ...node, suppressed: true };
            }
            const nextDepth = typeof node.depth === 'number' && Number.isFinite(node.depth)
              ? Math.max(nextT + 0.2, node.depth)
              : nextT + 0.2;
            const nextNode = { ...node, radius: nextDrain / 2, depth: nextDepth };
            if ('suppressed' in nextNode && nextNode.suppressed) {
              delete (nextNode as { suppressed?: boolean }).suppressed;
            }
            return nextNode;
          }
          return node;
        }),
      };
    },
  };
}

/**
 * Attaches 3D count + angular span handles to a `circular-feature-pattern` history edit command (#1586).
 */
export function withCircularFeaturePatternEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'circular-feature-pattern') return baseEdit;
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
      const ownerBody = c.bodies.find(b => refOf(b).node === index)
        ?? c.bodies.find(b => refOf(b).node === targetNode.parent.node)
        ?? c.bodies[0];
      if (!ownerBody) return [];
      const { min, max } = ownerBody.mesh.bounds;
      const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
      const spanR = Math.max(12, Math.hypot(max[0] - min[0], max[1] - min[1]) * 0.4);
      const axisRaw = 'axis' in targetNode ? targetNode.axis : 'z';
      const axis: Vec3 = axisRaw === 'x' ? [1, 0, 0] : axisRaw === 'y' ? [0, 1, 0] : [0, 0, 1];
      const radial: Vec3 = axisRaw === 'x' ? [0, 1, 0] : [1, 0, 0];
      const out: HandleSpec[] = [];
      const fields = baseEdit.fields?.(c, v) ?? [];
      const spanField = fields.find(f => f.key === 'span' || f.kind === 'deg');
      if (spanField) {
        out.push({
          key: spanField.key,
          at: [center[0] + radial[0] * spanR, center[1] + radial[1] * spanR, center[2] + radial[2] * spanR],
          dir: axis,
          arc: { centre: center, axis, from: radial },
          min: 1,
          max: 360,
          step: 5,
        });
      }
      if (fields.some(f => f.key === 'count')) {
        out.push({
          key: 'count',
          at: [center[0], center[1], max[2] + 6],
          dir: [0, 0, 1],
          min: 2,
          max: 64,
          step: 1,
          unit: '',
        });
      }
      return out;
    },
  };
}

/**
 * Attaches 3D section roll (`roll`) arc gizmo to `frame` history re-edit (#1684).
 */
export function withFrameEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'frame') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-frame',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.some(h => h.key === 'roll')) return existing;
      const params = c.doc.parameters ?? {};
      // Resolve selected member body centroid so roll gizmo attaches to the edited member (e.g. #8), not hardcoded segment 0 (#1787).
      const selBodyIdx = c.selection.bodies[0] ?? c.selection.faces[0]?.body ?? c.selection.edges[0]?.body;
      const selBody = typeof selBodyIdx === 'number' ? c.bodies[selBodyIdx] : undefined;
      const selBounds = selBody?.mesh?.bounds;
      const selCenter: Vec3 | null = selBounds
        ? [
            (selBounds.min[0] + selBounds.max[0]) / 2,
            (selBounds.min[1] + selBounds.max[1]) / 2,
            (selBounds.min[2] + selBounds.max[2]) / 2,
          ]
        : null;
      let p0: Vec3 | null = null;
      let p1: Vec3 | null = null;
      const segments = targetNode.segments ?? [];
      if (segments.length > 0 && targetNode.points?.length) {
        let bestDist = Infinity;
        for (const seg of segments) {
          const [segA, segB] = Array.isArray(seg) ? seg : [seg.from, seg.to];
          const r0 = segA >= 0 ? targetNode.points[segA] : undefined;
          const r1 = segB >= 0 ? targetNode.points[segB] : undefined;
          if (!r0 || !r1) continue;
          const a: Vec3 = [dimNumber(r0[0], params), dimNumber(r0[1], params), dimNumber(r0[2], params)];
          const b: Vec3 = [dimNumber(r1[0], params), dimNumber(r1[1], params), dimNumber(r1[2], params)];
          if (!isFiniteVec3(a) || !isFiniteVec3(b)) continue;
          if (!selCenter) {
            p0 = a;
            p1 = b;
            break;
          }
          const smid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
          const d = Math.hypot(smid[0] - selCenter[0], smid[1] - selCenter[1], smid[2] - selCenter[2]);
          if (d < bestDist) {
            bestDist = d;
            p0 = a;
            p1 = b;
          }
        }
      }
      if ((!p0 || !p1) && selBounds && selCenter && isFiniteVec3(selCenter)) {
        const sx = selBounds.max[0] - selBounds.min[0];
        const sy = selBounds.max[1] - selBounds.min[1];
        const sz = selBounds.max[2] - selBounds.min[2];
        if (sx >= sy && sx >= sz && sx > 1e-3) {
          p0 = [selBounds.min[0], selCenter[1], selCenter[2]];
          p1 = [selBounds.max[0], selCenter[1], selCenter[2]];
        } else if (sy >= sx && sy >= sz && sy > 1e-3) {
          p0 = [selCenter[0], selBounds.min[1], selCenter[2]];
          p1 = [selCenter[0], selBounds.max[1], selCenter[2]];
        } else if (sz > 1e-3) {
          p0 = [selCenter[0], selCenter[1], selBounds.min[2]];
          p1 = [selCenter[0], selCenter[1], selBounds.max[2]];
        }
      }
      if (!p0 || !p1 || !isFiniteVec3(p0) || !isFiniteVec3(p1)) return existing;
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-6) return existing;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      const mid: Vec3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
      const refAxis: Vec3 = Math.abs(uz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const nx = uy * refAxis[2] - uz * refAxis[1];
      const ny = uz * refAxis[0] - ux * refAxis[2];
      const nz = ux * refAxis[1] - uy * refAxis[0];
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const from: Vec3 = [nx / nLen, ny / nLen, nz / nLen];
      const rollDeg = parseOptionalNumber(v.roll) ?? (typeof targetNode.roll === 'number' ? targetNode.roll : 0);
      const rad = rollDeg * Math.PI / 180;
      const bx = uy * from[2] - uz * from[1], by = uz * from[0] - ux * from[2], bz = ux * from[1] - uy * from[0];
      const dir: Vec3 = [from[0] * Math.cos(rad) + bx * Math.sin(rad), from[1] * Math.cos(rad) + by * Math.sin(rad), from[2] * Math.cos(rad) + bz * Math.sin(rad)];
      const reach = Math.max(18, Math.min(45, len * 0.18));
      return [
        ...existing,
        {
          key: 'roll',
          at: [mid[0] + dir[0] * reach, mid[1] + dir[1] * reach, mid[2] + dir[2] * reach],
          dir,
          arc: { centre: mid, axis: [ux, uy, uz], from },
          min: -180,
          max: 180,
          step: 15,
          unit: '°',
        },
      ];
    },
  };
}

/**
 * Attaches 3D section roll (`roll`) arc gizmo and length (`len`) arrow gizmo to `frame-member` history re-edit (#1684).
 */
export function withFrameMemberEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'frame-member') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-frame-member',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      const params = c.doc.parameters ?? {};
      const p0: Vec3 = [dimNumber(targetNode.start[0], params), dimNumber(targetNode.start[1], params), dimNumber(targetNode.start[2], params)];
      const p1: Vec3 = [dimNumber(targetNode.end[0], params), dimNumber(targetNode.end[1], params), dimNumber(targetNode.end[2], params)];
      if (!isFiniteVec3(p0) || !isFiniteVec3(p1)) return existing;
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-6) return existing;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      const out: HandleSpec[] = [...existing];
      if (!out.some(h => h.key === 'len')) {
        out.push({ key: 'len', at: p1, dir: [ux, uy, uz], min: 1, step: 5 });
      }
      if (!out.some(h => h.key === 'roll')) {
        const mid: Vec3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
        const refAxis: Vec3 = Math.abs(uz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const nx = uy * refAxis[2] - uz * refAxis[1];
        const ny = uz * refAxis[0] - ux * refAxis[2];
        const nz = ux * refAxis[1] - uy * refAxis[0];
        const nLen = Math.hypot(nx, ny, nz) || 1;
        const from: Vec3 = [nx / nLen, ny / nLen, nz / nLen];
        const rollDeg = parseOptionalNumber(v.roll) ?? (typeof targetNode.roll === 'number' ? targetNode.roll : 0);
        const rad = rollDeg * Math.PI / 180;
        const bx = uy * from[2] - uz * from[1], by = uz * from[0] - ux * from[2], bz = ux * from[1] - uy * from[0];
        const dir: Vec3 = [from[0] * Math.cos(rad) + bx * Math.sin(rad), from[1] * Math.cos(rad) + by * Math.sin(rad), from[2] * Math.cos(rad) + bz * Math.sin(rad)];
        const reach = Math.max(18, Math.min(45, len * 0.18));
        out.push({
          key: 'roll',
          at: [mid[0] + dir[0] * reach, mid[1] + dir[1] * reach, mid[2] + dir[2] * reach],
          dir,
          arc: { centre: mid, axis: [ux, uy, uz], from },
          min: -180,
          max: 180,
          step: 15,
          unit: '°',
        });
      }
      return out;
    },
  };
}

/**
 * Attaches 3D thickness arrow handle to `end-cap` history re-edit (#1684).
 */
export function withEndCapEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'end-cap') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-end-cap',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.some(h => h.key === 'thickness' || h.key === 't')) return existing;
      const capBody = c.bodies.find(b => refOf(b).node === index);
      if (!capBody) return existing;
      const center = bodyBoundsCenter(capBody);
      const face = capBody.mesh.faces.find(f => f.kind === 'plane') ?? capBody.mesh.faces[0];
      const rawN = face?.normal ?? [0, 0, 1];
      const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
      const dir: Vec3 = [rawN[0] / nl, rawN[1] / nl, rawN[2] / nl];
      const at: Vec3 = face && isFiniteVec3(face.centroid) ? [face.centroid[0], face.centroid[1], face.centroid[2]] : center;
      return [...existing, { key: 'thickness', at, dir, min: 0.5, max: 50, step: 0.5 }];
    },
  };
}

/**
 * Attaches 3D leg length (`l1`, `l2`) arrow handles to `gusset` history re-edit (#1684).
 */
export function withGussetEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'gusset') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-gusset',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.some(h => h.key === 'l1') && existing.some(h => h.key === 'l2')) return existing;
      const frameNode = typeof targetNode.frame === 'number' ? nodes[targetNode.frame] : undefined;
      const params = c.doc.parameters ?? {};
      const out: HandleSpec[] = [...existing];
      if (frameNode?.kind === 'frame' && Array.isArray(targetNode.members) && targetNode.members.length === 2) {
        const ptRaw = frameNode.points?.[targetNode.point];
        const joint: Vec3 | null = ptRaw ? [dimNumber(ptRaw[0], params), dimNumber(ptRaw[1], params), dimNumber(ptRaw[2], params)] : null;
        if (joint && isFiniteVec3(joint)) {
          const legs: readonly [string, number][] = [['l1', targetNode.members[0]!], ['l2', targetNode.members[1]!]];
          for (const [key, mIdx] of legs) {
            if (out.some(h => h.key === key)) continue;
            const seg = frameNode.segments?.[mIdx];
            if (!seg) continue;
            const [segA, segB] = Array.isArray(seg) ? seg : [seg.from, seg.to];
            const otherIdx = segA === targetNode.point ? segB : segA;
            const otherRaw = frameNode.points?.[otherIdx];
            if (!otherRaw) continue;
            const other: Vec3 = [dimNumber(otherRaw[0], params), dimNumber(otherRaw[1], params), dimNumber(otherRaw[2], params)];
            if (!isFiniteVec3(other)) continue;
            const dx = other[0] - joint[0], dy = other[1] - joint[1], dz = other[2] - joint[2];
            const dist = Math.hypot(dx, dy, dz);
            if (dist < 1e-6) continue;
            const dir: Vec3 = [dx / dist, dy / dist, dz / dist];
            const legLen = parseOptionalNumber(v[key]) ?? 40;
            out.push({
              key,
              at: [joint[0] + dir[0] * legLen, joint[1] + dir[1] * legLen, joint[2] + dir[2] * legLen],
              dir,
              min: 5,
              max: Math.max(20, Math.round(dist * 0.8)),
              step: 1,
            });
          }
          if (out.length > existing.length) return out;
        }
      }
      const gussetBody = c.bodies.find(b => refOf(b).node === index);
      if (!gussetBody) return existing;
      const { min, max } = gussetBody.mesh.bounds;
      const center = bodyBoundsCenter(gussetBody);
      if (!out.some(h => h.key === 'l1')) out.push({ key: 'l1', at: [max[0], center[1], center[2]], dir: [1, 0, 0], min: 5, step: 1 });
      if (!out.some(h => h.key === 'l2')) out.push({ key: 'l2', at: [center[0], max[1], center[2]], dir: [0, 1, 0], min: 5, step: 1 });
      return out;
    },
  };
}

/**
 * Attaches 3D weld leg size (`leg`) arrow handle to `weld-bead` history re-edit (#1684).
 */
export function withWeldBeadEditHandles(
  baseEdit: Command,
  index: number,
  nodes: readonly ModelNode[],
): Command {
  const targetNode = nodes[index];
  if (!targetNode || targetNode.kind !== 'weld-bead') return baseEdit;
  return {
    ...baseEdit,
    icon: baseEdit.icon ?? 'cad-weld-bead',
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.some(h => h.key === 'leg')) return existing;
      const beadBody = c.bodies.find(b => refOf(b).node === index);
      if (!beadBody) return existing;
      const center = bodyBoundsCenter(beadBody);
      const { max } = beadBody.mesh.bounds;
      return [...existing, { key: 'leg', at: [center[0], center[1], max[2]], dir: [0, 0, 1], min: 0.5, max: 30, step: 0.5 }];
    },
  };
}

/**
 * Resolves the idle-mode feature edit command for the currently selected body/feature,
 * including custom 3D handle builders for `coil`, `surface-emboss`, `offset-plane`,
 * `surface-extrude`, `mounting-boss`, `snap-fit`, `rib`, `face-dome`, `face-thread`, and `thicken`.
 */
export function resolveIdleEditCommand({
  active,
  sketch,
  rendering,
  drawing,
  measure,
  assemblyDraft,
  instanceCount,
  idleEditDisabled,
  selection,
  editNode,
  bodies,
  evaluated,
  doc,
  marker,
}: ResolveIdleEditCommandInput): Command | null {
  if (active || sketch || rendering || drawing || measure || assemblyDraft || instanceCount || idleEditDisabled) return null;
  // The feature open in the editor, else the one the picked face or edge comes from, else the body's last.
  const one = selectedBodies(selection);
  const index = editNode ?? featureOfPick(selection, bodies as BodyResult[], evaluated.nodes) ?? (one.length === 1 && bodies[one[0]] ? refOf(bodies[one[0]]).node : null);
  if (index === null || (marker !== null && index >= marker)) return null;
  // Sync idle handle placement immediately with committed `doc.nodes` for Hole re-edits so the
  // selection gizmo never lags behind at the previous hole position (#1312).
  const nodesForEdit =
    doc.nodes[index]?.kind === 'hole' && evaluated.nodes[index]?.kind === 'hole'
      ? doc.nodes
      : evaluated.nodes;
  const baseEdit = editCommand(index, nodesForEdit, doc);
  const targetNode = nodesForEdit[index];
  if (isParametricCoilNode(targetNode)) {
    const coilEdit = coilHistoryEditCommand(index, nodesForEdit);
    if (coilEdit) return coilEdit;
  }
  if (isParametricRevolvePrimitiveNode(targetNode)) {
    const primitiveEdit = revolvePrimitiveHistoryEditCommand(index, nodesForEdit);
    if (primitiveEdit) return primitiveEdit;
  }
  // Only mount enclosure/surface re-edit handles while the feature editor is actively open (`editNode === index`)
  // so closing/canceling/applying the edit panel cleanly unmounts the 3D gizmo with zero ghost handles (#1452, #1444, #1480).
  const isEditingThisNode = editNode !== null && editNode === index;
  if (baseEdit && targetNode?.kind === 'hole') {
    const angleInfo = extractCylindricalHoleAngle(targetNode, doc, bodies);
    if (angleInfo) {
      return {
        ...baseEdit,
        defaults: c => ({
          ...(baseEdit.defaults?.(c) ?? {}),
          angleDeg: angleInfo.angleDeg,
        }),
        build: (c, v) => {
          const built = baseEdit.build ? baseEdit.build(c, v) : c.doc;
          const nextAngle = Number(v.angleDeg);
          const updated = built.nodes[index];
          if (Number.isFinite(nextAngle) && updated?.kind === 'hole') {
            const currentInfo = extractCylindricalHoleAngle(updated, built, c.bodies) ?? angleInfo;
            const rotated = applyCylindricalHoleAngle(updated, nextAngle, currentInfo);
            if (rotated !== updated) {
              const nextNodes = [...built.nodes];
              nextNodes[index] = rotated;
              return { ...built, nodes: nextNodes };
            }
          }
          return built;
        },
      };
    }
  }
  if (baseEdit && targetNode?.kind === 'surface-emboss') {
    return isEditingThisNode ? withSurfaceEmbossEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-base') {
    return isEditingThisNode ? withSheetBaseEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-flange') {
    return isEditingThisNode ? withSheetFlangeEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'rack') {
    return isEditingThisNode ? withRackEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'worm') {
    return isEditingThisNode ? withWormEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'spring') {
    return isEditingThisNode ? withSpringEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'keyway') {
    return isEditingThisNode ? withKeywayEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-hem') {
    return isEditingThisNode ? withSheetHemEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-corner-relief') {
    return isEditingThisNode ? withSheetCornerReliefEditCommand(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'extend-surface') {
    return withExtendSurfaceEditHandles(baseEdit, index, nodesForEdit);
  }
  if (baseEdit && targetNode?.kind === 'trim-surface') {
    return isEditingThisNode ? withTrimSurfaceEditCommand(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'offset-plane') {
    return withOffsetPlaneEditHandles(baseEdit, index, nodesForEdit);
  }
  if (baseEdit && targetNode?.kind === 'plane-at-angle') {
    return isEditingThisNode ? withAngledPlaneEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'tangent-plane') {
    return isEditingThisNode ? withTangentPlaneEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'offset-surface') {
    return isEditingThisNode ? withOffsetSurfaceEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'network-surface') {
    return isEditingThisNode ? withNetworkSurfaceEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'ruled-surface') {
    return isEditingThisNode ? withRuledSurfaceEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'surface-patch') {
    return isEditingThisNode ? withSurfacePatchEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'fit-mesh-section') {
    return isEditingThisNode ? withFitMeshSectionEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'circular-feature-pattern') {
    return isEditingThisNode ? withCircularFeaturePatternEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'surface-extrude') {
    return isEditingThisNode ? withSurfaceExtrudeEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'surface-revolve') {
    return isEditingThisNode ? withSurfaceRevolveEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'surface-sweep') {
    return isEditingThisNode ? withSurfaceSweepEditHandles(baseEdit, index, doc) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-jog') {
    return isEditingThisNode ? withSheetJogEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'lip-groove') {
    return isEditingThisNode ? withLipGrooveEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'mounting-boss') {
    return isEditingThisNode ? withMountingBossEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'snap-fit') {
    return isEditingThisNode ? withSnapFitEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'vent') {
    return isEditingThisNode ? withVentEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'plastic-rest') {
    return isEditingThisNode ? withPlasticRestEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'living-hinge') {
    return isEditingThisNode ? withLivingHingeEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'band-surface') {
    return isEditingThisNode ? withBandSurfaceEditCommand(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'boundary-fill') {
    return isEditingThisNode ? withBoundaryFillEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'reverse-surface') {
    return isEditingThisNode ? withReverseSurfaceEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'panel-cutout') {
    return isEditingThisNode ? withPanelCutoutEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-louver') {
    return isEditingThisNode ? withSheetLouverEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-gusset') {
    return isEditingThisNode ? withSheetGussetEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-bead') {
    return isEditingThisNode ? withSheetBeadEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'sheet-lofted-flange') {
    return isEditingThisNode ? withSheetLoftedFlangeEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'frame') {
    return isEditingThisNode ? withFrameEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'frame-member') {
    return isEditingThisNode ? withFrameMemberEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'end-cap') {
    return isEditingThisNode ? withEndCapEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'gusset') {
    return isEditingThisNode ? withGussetEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'weld-bead') {
    return isEditingThisNode ? withWeldBeadEditHandles(baseEdit, index, nodesForEdit) : null;
  }
  if (baseEdit && targetNode?.kind === 'curve-body-pattern') {
    return isEditingThisNode ? withCurveBodyPatternEditHandles(baseEdit, index, doc) : null;
  }
  if (targetNode?.kind === 'sweep-curve') {
    return isEditingThisNode ? withSweepCurveEditHandles(baseEdit, index, doc) : null;
  }
  if (targetNode?.kind === 'surface-loft' || targetNode?.kind === 'loft') {
    return isEditingThisNode ? withSurfaceLoftEditHandles(baseEdit, index, doc) : null;
  }
  if (baseEdit && targetNode?.kind === 'draft' && getRequiredReEditHandles('draft').includes('deg')) {
    return {
      ...baseEdit,
      handles: (c, v) => {
        const existing = baseEdit.handles?.(c, v) ?? [];
        if (existing.some(h => h.key === 'deg')) return existing;
        const fallback = resolveDraftEditFallbackHandle(
          { cmd: { id: 'draft', icon: 'cad-draft' }, ctx: c, values: v },
          c.bodies,
        );
        if (!fallback) return existing;
        return [...existing, { key: 'deg', at: fallback.at, dir: fallback.dir, min: -44, max: 44, step: 1, unit: '°' }];
      },
    };
  }
  if (!baseEdit && isEditingThisNode && targetNode?.kind === 'offset-face' && getCommandSpec('offset-face')) {
    const initDist = typeof targetNode.distance === 'number' && Number.isFinite(targetNode.distance) ? targetNode.distance : 0;
    return {
      id: 'edit',
      label: 'Offset Face',
      icon: 'cad-offset-face',
      group: 'modify',
      available: () => ({ ok: true }),
      fields: () => [{ key: 'd', label: 'Distance', kind: 'mm' }],
      defaults: () => ({ d: initDist }),
      build: (c, v) => {
        const nextDist = Number(v.d);
        if (!Number.isFinite(nextDist)) return c.doc;
        return {
          ...c.doc,
          nodes: c.doc.nodes.map((item, k) => (k === index && item.kind === 'offset-face' && item.target === undefined ? { ...item, distance: nextDist } : item)),
        };
      },
      handles: (c) => {
        const ownerBody = c.bodies.find(b => refOf(b).node === index)
          ?? c.bodies.find(b => refOf(b).node === targetNode.parent?.node)
          ?? c.bodies[0];
        if (!ownerBody) return [];
        const { min, max } = ownerBody.mesh.bounds;
        const cx = (min[0] + max[0]) / 2;
        const cy = (min[1] + max[1]) / 2;
        const matchedFace = targetNode.faces?.length
          ? ownerBody.mesh.faces.find(f => targetNode.faces.some(name => f.name === name || f.name.startsWith(`${name}+`) || f.name.startsWith(`${name}#`)))
          : undefined;
        const face = matchedFace ?? ownerBody.mesh.faces[0];
        const at: Vec3 = face ? [face.centroid[0], face.centroid[1], face.centroid[2]] : [cx, cy, max[2]];
        const rawN = face?.normal ?? [0, 0, 1];
        const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
        return [{ key: 'd', at, dir: [rawN[0] / nl, rawN[1] / nl, rawN[2] / nl], step: 0.5 }];
      },
    };
  }
  if (isPatternHistoryEditTarget(nodesForEdit, index)) {
    return isEditingThisNode ? createPatternHistoryEditCommand(index, doc) : null;
  }
  if (!baseEdit && targetNode?.kind === 'rib') {
    // Gate rib re-edit gizmos strictly behind active feature editing so applying/exiting
    // clears the yellow 3D height/width/offset handles immediately (#2012).
    if (!isEditingThisNode) return null;
    const RIB_ENGAGEMENT = 1;
    const min = targetNode.min.map(Number) as [number, number, number];
    const max = targetNode.max.map(Number) as [number, number, number];
    if (![...min, ...max].every(Number.isFinite)) return null;
    const sigEntry = 'sigs' in targetNode && targetNode.sigs && typeof targetNode.sigs === 'object'
      ? Object.values(targetNode.sigs as Record<string, { p?: readonly number[]; d?: readonly number[] }>)[0]
      : undefined;
    const sign: 1 | -1 = sigEntry?.d && typeof sigEntry.d[2] === 'number' && sigEntry.d[2] < 0 ? -1 : 1;
    const z = sigEntry?.p && typeof sigEntry.p[2] === 'number' && Number.isFinite(sigEntry.p[2])
      ? sigEntry.p[2]
      : (sign > 0 ? min[2] + RIB_ENGAGEMENT : max[2] - RIB_ENGAGEMENT);
    const length0 = Math.max(0.1, Math.round((max[0] - min[0]) * 1e4) / 1e4);
    const width0 = Math.max(0.1, Math.round((max[1] - min[1]) * 1e4) / 1e4);
    const height0 = Math.max(0.1, Math.round((sign > 0 ? max[2] - z : z - min[2]) * 1e4) / 1e4);
    const x0 = Math.round(((min[0] + max[0]) / 2) * 1e4) / 1e4;
    const y0 = Math.round(((min[1] + max[1]) / 2) * 1e4) / 1e4;
    const ribEditCmd: Command = {
      id: 'edit',
      label: 'Edit Rib',
      icon: 'cad-extrude',
      group: 'modify',
      available: () => ({ ok: true }),
      defaults: () => ({ length: length0, width: width0, height: height0, x: x0, y: y0 }),
      fields: () => [
        { key: 'length', label: 'Length', kind: 'mm', min: 0.1 },
        { key: 'width', label: 'Width', kind: 'mm', min: 0.1 },
        { key: 'height', label: 'Protrusion', kind: 'mm', min: 0.1 },
        { key: 'x', label: 'Centre X', kind: 'mm' },
        { key: 'y', label: 'Centre Y', kind: 'mm' },
      ],
      handles: (_c, v) => {
        const l = Math.max(0.1, Number(v.length ?? length0));
        const w = Math.max(0.1, Number(v.width ?? width0));
        const h = Math.max(0.1, Number(v.height ?? height0));
        const rx = Number(v.x ?? x0);
        const ry = Number(v.y ?? y0);
        if (![l, w, h, rx, ry].every(Number.isFinite)) return [];
        return [
          { key: 'x', at: [rx, ry, z], dir: [1, 0, 0], pair: { key: 'y', dir: [0, 1, 0] } },
          { key: 'height', at: [rx, ry, z + sign * h], dir: [0, 0, sign], min: 0.1 },
          { key: 'length', at: [rx + l / 2, ry, z + sign * (h / 2)], dir: [1, 0, 0], min: 0.5, scale: 2 },
          { key: 'width', at: [rx, ry + w / 2, z + sign * (h / 2)], dir: [0, 1, 0], min: 0.1, step: 0.25, scale: 2 },
        ];
      },
      build: (c, v) => {
        const l = Math.max(0.1, Number(v.length ?? length0));
        const w = Math.max(0.1, Number(v.width ?? width0));
        const h = Math.max(0.1, Number(v.height ?? height0));
        const rx = Number(v.x ?? x0);
        const ry = Number(v.y ?? y0);
        const nextMin: [number, number, number] = [
          Math.round((rx - l / 2) * 1e4) / 1e4,
          Math.round((ry - w / 2) * 1e4) / 1e4,
          Math.round((z - (sign > 0 ? RIB_ENGAGEMENT : h)) * 1e4) / 1e4,
        ];
        const nextMax: [number, number, number] = [
          Math.round((rx + l / 2) * 1e4) / 1e4,
          Math.round((ry + w / 2) * 1e4) / 1e4,
          Math.round((z + (sign > 0 ? h : RIB_ENGAGEMENT)) * 1e4) / 1e4,
        ];
        return {
          ...c.doc,
          nodes: c.doc.nodes.map((item, k) => (k === index && item.kind === 'rib' ? { ...item, min: nextMin, max: nextMax } : item)),
        };
      },
    };
    return ribEditCmd;
  }
  if (baseEdit && (targetNode?.kind === 'face-dome' || targetNode?.kind === 'face-thread' || targetNode?.kind === 'thicken')) {
    // Gate face-dome / face-thread / thicken re-edit handles strictly behind active feature editing
    // so confirming or undoing never leaves a lingering orange arrow gizmo in the viewport (#1604, #2065).
    if ((targetNode.kind === 'face-dome' || targetNode.kind === 'face-thread' || targetNode.kind === 'thicken') && !isEditingThisNode) return null;
    return {
      ...baseEdit,
      ...(targetNode.kind === 'thicken' ? { icon: 'cad-thicken' } : {}),
      handles: (c, v) => {
        const existing = baseEdit.handles?.(c, v) ?? [];
        if (existing.length > 0) return existing;
        const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
        if (!ownerBody) return [];
        const { min, max } = ownerBody.mesh.bounds;
        const cx = (min[0] + max[0]) / 2;
        const cy = (min[1] + max[1]) / 2;
        const cz = (min[2] + max[2]) / 2;
        if (targetNode.kind === 'face-dome') {
          const sign = v.direction === 'concave' ? -1 : 1;
          const at: Vec3 = sign > 0 ? [cx, cy, max[2]] : [cx, cy, min[2]];
          return [{ key: 'height', at, dir: [0, 0, sign], min: 0.2, step: 0.5 }];
        }
        if (targetNode.kind === 'face-thread') {
          const fromPlus = v.end !== '-';
          const dir: Vec3 = fromPlus ? [0, 0, -1] : [0, 0, 1];
          // Prefer the threaded cylindrical face's own bounds over the full parent body bounds (#1378).
          const mesh = ownerBody.mesh;
          const targetFaceName = typeof targetNode.face === 'string' ? targetNode.face : '';
          let faceIdx = targetFaceName
            ? mesh.faces.findIndex(f => f.name === targetFaceName || f.name.startsWith(`${targetFaceName}+`) || f.name.startsWith(`${targetFaceName}#`))
            : -1;
          if (faceIdx < 0) {
            faceIdx = mesh.faces.findIndex(f => f.kind === 'curved' && typeof f.radius === 'number' && f.radius > 0);
          }
          let fMinX = min[0], fMaxX = max[0], fMinY = min[1], fMaxY = max[1], fMinZ = min[2], fMaxZ = max[2];
          if (faceIdx >= 0) {
            let lx = Infinity, hx = -Infinity, ly = Infinity, hy = -Infinity, lz = Infinity, hz = -Infinity;
            let count = 0;
            for (let vi = 0; vi < mesh.faceOfVertex.length; vi++) {
              if (mesh.faceOfVertex[vi] !== faceIdx) continue;
              const px = mesh.positions[3 * vi];
              const py = mesh.positions[3 * vi + 1];
              const pz = mesh.positions[3 * vi + 2];
              if (px < lx) lx = px;
              if (px > hx) hx = px;
              if (py < ly) ly = py;
              if (py > hy) hy = py;
              if (pz < lz) lz = pz;
              if (pz > hz) hz = pz;
              count++;
            }
            if (count >= 3) {
              fMinX = lx; fMaxX = hx; fMinY = ly; fMaxY = hy; fMinZ = lz; fMaxZ = hz;
            }
          }
          const fCy = (fMinY + fMaxY) / 2;
          const span = Math.max(0.5, fMaxZ - fMinZ);
          const rawLen = Number(v.len ?? (targetNode.length !== undefined ? dimNumber(targetNode.length, c.doc.parameters) : 0));
          const zAt = Number.isFinite(rawLen) && rawLen > 0
            ? (fromPlus ? Math.max(fMinZ, fMaxZ - Math.min(rawLen, span)) : Math.min(fMaxZ, fMinZ + Math.min(rawLen, span)))
            : (fromPlus ? fMaxZ : fMinZ);
          return [{ key: 'len', at: [fMaxX, fCy, zAt], dir, min: 0, max: span, step: 0.5 }];
        }
        if (targetNode.kind === 'thicken') {
          // Prefer the parent open surface / curved cylindrical wall face so re-edit gizmo anchor,
          // radial normal, and safe max match creation instead of snapping onto a flat cap (#1772).
          const parentIdx = typeof targetNode.parent?.node === 'number' ? targetNode.parent.node : -1;
          const parentBody = parentIdx >= 0 ? c.bodies.find(b => refOf(b).node === parentIdx) : undefined;
          const sourceBody = parentBody ?? ownerBody;
          const curvedWall = sourceBody.mesh.faces.reduce<typeof sourceBody.mesh.faces[number] | undefined>(
            (best, f) => {
              if (f.kind === 'plane') return best;
              return !best || f.area > best.area ? f : best;
            },
            undefined,
          );
          const primaryFace = curvedWall ?? sourceBody.mesh.faces.reduce<typeof sourceBody.mesh.faces[number] | undefined>(
            (best, f) => (!best || f.area > best.area ? f : best),
            undefined,
          );
          const cPt: Vec3 = primaryFace ? [primaryFace.centroid[0], primaryFace.centroid[1], primaryFace.centroid[2]] : [cx, cy, cz];
          const rawN = primaryFace?.normal ?? [0, 0, 1];
          const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
          const sign = v.side === 'reverse' ? -1 : 1;
          const dir: Vec3 = [(rawN[0] / nl) * sign, (rawN[1] / nl) * sign, (rawN[2] / nl) * sign];
          const safeMax = computeThickenHistorySafeMaxMm(c.doc.nodes, index, v.side);
          return [{ key: 't', at: cPt, dir, min: 0.1, ...(safeMax !== null ? { max: safeMax } : {}), step: 0.25 }];
        }
        return [];
      },
    };
  }
  // Restore 3D re-edit handles across the direct-edit feature tools (`offset-face`, `transform-face` / `pivot-face`,
  // `direct-move-edge`, `split-line`) when actively editing them in History (#1600).
  if (
    baseEdit
    && isEditingThisNode
    && (
      targetNode?.kind === 'offset-face'
      || targetNode?.kind === 'transform-face'
      || targetNode?.kind === 'direct-move-edge'
      || targetNode?.kind === 'split-line'
    )
  ) {
    return {
      ...baseEdit,
      handles: (c, v) => {
        const existing = baseEdit.handles?.(c, v) ?? [];
        if (existing.length > 0) return existing;
        const ownerBody = c.bodies.find(b => refOf(b).node === index) ?? c.bodies[0];
        if (!ownerBody) return [];
        const { min, max } = ownerBody.mesh.bounds;
        const cx = (min[0] + max[0]) / 2;
        const cy = (min[1] + max[1]) / 2;
        const cz = (min[2] + max[2]) / 2;
        const findNamedFace = (names: readonly string[] | undefined) => {
          if (!names?.length) return undefined;
          for (const rawName of names) {
            const found = ownerBody.mesh.faces.find(f =>
              f.name === rawName || f.name.startsWith(`${rawName}+`) || f.name.startsWith(`${rawName}#`),
            );
            if (found) return found;
          }
          return undefined;
        };
        if (targetNode.kind === 'offset-face') {
          const face = findNamedFace(targetNode.faces) ?? ownerBody.mesh.faces[0];
          const at: Vec3 = face ? [face.centroid[0], face.centroid[1], face.centroid[2]] : [cx, cy, max[2]];
          const rawN = face?.normal ?? [0, 0, 1];
          const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
          return [{ key: 'd', at, dir: [rawN[0] / nl, rawN[1] / nl, rawN[2] / nl], step: 0.5 }];
        }
        if (targetNode.kind === 'transform-face') {
          const face = findNamedFace(targetNode.faces) ?? ownerBody.mesh.faces[0];
          const at: Vec3 = face ? [face.centroid[0], face.centroid[1], face.centroid[2]] : [cx, cy, max[2]];
          const rawN = face?.normal ?? [0, 0, 1];
          const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
          const n: Vec3 = [rawN[0] / nl, rawN[1] / nl, rawN[2] / nl];
          const mode = targetNode.mode;
          if (mode === 'normal-offset') {
            return [{ key: 'distance', at, dir: n, step: 0.5 }];
          }
          if (mode === 'resize-cylinder') {
            return [{ key: 'radius', at, dir: n, min: 0.1, step: 0.5 }];
          }
          if (mode === 'rotate') {
            const rawPivot = Array.isArray(targetNode.pivot) ? targetNode.pivot : null;
            const pivotAt: Vec3 = rawPivot && rawPivot.length === 3
              ? [Number(rawPivot[0]) || at[0], Number(rawPivot[1]) || at[1], Number(rawPivot[2]) || at[2]]
              : at;
            const rawAxis = Array.isArray(targetNode.axis)
              ? [Number(targetNode.axis[0]) || 0, Number(targetNode.axis[1]) || 0, Number(targetNode.axis[2]) || 0]
              : targetNode.axis === 'x' ? [1, 0, 0] : targetNode.axis === 'y' ? [0, 1, 0] : targetNode.axis === 'z' ? [0, 0, 1] : n;
            const al = Math.hypot(rawAxis[0], rawAxis[1], rawAxis[2]) || 1;
            const axisVec: Vec3 = [rawAxis[0] / al, rawAxis[1] / al, rawAxis[2] / al];
            const refVec: Vec3 = Math.abs(axisVec[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
            const fx = axisVec[1] * refVec[2] - axisVec[2] * refVec[1];
            const fy = axisVec[2] * refVec[0] - axisVec[0] * refVec[2];
            const fz = axisVec[0] * refVec[1] - axisVec[1] * refVec[0];
            const fl = Math.hypot(fx, fy, fz) || 1;
            const fromVec: Vec3 = [fx / fl, fy / fl, fz / fl];
            const radius = Math.max(8, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.25);
            return [{
              key: 'angle',
              at: [pivotAt[0] + fromVec[0] * radius, pivotAt[1] + fromVec[1] * radius, pivotAt[2] + fromVec[2] * radius],
              dir: n,
              step: 1,
              arc: { centre: pivotAt, axis: axisVec, from: fromVec },
            }];
          }
          return [
            { key: 'dx', at, dir: [1, 0, 0], step: 0.5 },
            { key: 'dy', at, dir: [0, 1, 0], step: 0.5 },
            { key: 'dz', at, dir: [0, 0, 1], step: 0.5 },
          ];
        }
        if (targetNode.kind === 'direct-move-edge') {
          const edgeNames = Array.isArray(targetNode.edges) ? targetNode.edges : [];
          let ex = cx, ey = cy, ez = max[2];
          for (const eName of edgeNames) {
            const edge = ownerBody.mesh.edges.find(e => e.names.includes(eName));
            if (edge) {
              ex = (edge.a[0] + edge.b[0]) * 0.5;
              ey = (edge.a[1] + edge.b[1]) * 0.5;
              ez = (edge.a[2] + edge.b[2]) * 0.5;
              break;
            }
          }
          const at: Vec3 = [ex, ey, ez];
          if (v.mode === 'slide') {
            return [{ key: 'distance', at, dir: [0, 0, 1], step: 0.5 }];
          }
          if (v.mode === 'tilt') {
            return [{ key: 'angle', at, dir: [0, 0, 1], step: 1 }];
          }
          return [
            { key: 'dx', at, dir: [1, 0, 0], step: 0.5 },
            { key: 'dy', at, dir: [0, 1, 0], step: 0.5 },
            { key: 'dz', at, dir: [0, 0, 1], step: 0.5 },
          ];
        }
        if (targetNode.kind === 'split-line') {
          const axis = targetNode.planeAxis ?? 'x';
          const rawAt = typeof targetNode.planeOffset === 'number'
            ? targetNode.planeOffset
            : (axis === 'x' ? cx : axis === 'y' ? cy : cz);
          const dir: Vec3 = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
          const at: Vec3 = axis === 'x' ? [rawAt, cy, max[2]] : axis === 'y' ? [cx, rawAt, max[2]] : [cx, cy, rawAt];
          return [{ key: 'planeOffset', at, dir, step: 0.5 }];
        }
        return [];
      },
    };
  }
  return baseEdit;
}

export interface BuildHistoryEditGizmoInput {
  readonly targetNode: ModelNode;
  readonly editBody: BodyResult;
  readonly idleDefaults: Values;
  readonly dragFrom: MutableRefObject<Values | null>;
  readonly startHistoryEdit: (patch: Values) => void;
  readonly doc?: StudioDoc;
  readonly bodies?: readonly BodyResult[];
  readonly locale?: StudioLocale;
}

/**
 * Attaches start & end tangent 3D arrow handles (`startMagnitude`, `endMagnitude`) to a
 * `surface-loft` timeline re-edit session so the viewport restores the loft tangent gizmos (#1509).
 */
export function withSurfaceLoftEditHandles(
  baseEdit: Command | null,
  index: number,
  doc: StudioDoc,
): Command | null {
  const targetNode = doc.nodes[index];
  if (!targetNode || (targetNode.kind !== 'surface-loft' && targetNode.kind !== 'loft') || !Array.isArray(targetNode.sections) || targetNode.sections.length < 2) {
    return baseEdit;
  }
  return {
    id: 'edit',
    label: baseEdit?.label ?? (targetNode.kind === 'loft' ? 'Loft' : 'Loft surface'),
    icon: targetNode.kind === 'loft' ? 'cad-loft' : 'cad-surface-loft',
    group: 'create',
    hint: baseEdit?.hint ?? 'Adjust start and end loft tangent weights',
    available: () => ({ ok: true }),
    fields: (c, v) => {
      const existing = baseEdit?.fields?.(c, v) ?? [];
      const locale = loadStudioLocale();
      const extra = [
        { key: 'startMagnitude', label: studioT(locale, 'viewport.gizmo.loftStartTangent'), kind: 'number' as const, min: 0, max: 5, step: 0.1 },
        { key: 'endMagnitude', label: studioT(locale, 'viewport.gizmo.loftEndTangent'), kind: 'number' as const, min: 0, max: 5, step: 0.1 },
      ];
      return [...existing, ...extra.filter(e => !existing.some(f => f.key === e.key))];
    },
    defaults: c => ({
      ...(baseEdit?.defaults?.(c) ?? {}),
      startMagnitude: 1,
      endMagnitude: 1,
    }),
    handles: (c, v) => {
      const existing = baseEdit?.handles?.(c, v) ?? [];
      const loftHandles = resolveLoftHandleSpecsFromNode(c.doc.nodes[index] ?? targetNode, c.doc, c.bodies);
      if (loftHandles.length === 0) return existing;
      const existingKeys = new Set(existing.map(h => h.key));
      return [...existing, ...loftHandles.filter(h => !existingKeys.has(h.key))];
    },
    build: (c, v) => {
      if (baseEdit?.build) return baseEdit.build(c, v);
      return c.doc;
    },
  };
}

/**
 * Builds the 3D `TransformGizmo` for history re-edit of `split`, `translate`, `rotate`, `scale`,
 * `curve-body-pattern`, `sweep-curve`, `circular-pattern`, and `linear-pattern` nodes (#1314, #1494, #1495, #1509).
 */
export function buildHistoryEditTransformGizmo({
  targetNode,
  editBody,
  idleDefaults,
  dragFrom,
  startHistoryEdit,
  doc,
  bodies,
  locale,
}: BuildHistoryEditGizmoInput): TransformGizmo | null {
  if (targetNode.kind === 'circular-pattern') {
    const activeLike = {
      cmd: { id: 'circular-pattern', icon: 'cad-pattern-circular' },
      ctx: { doc, selection: { bodies: [], faces: [], edges: [], sketches: [] } },
      values: idleDefaults,
    };
    const spec = resolveCircularPatternRingSpec(activeLike, bodies ?? [editBody]);
    if (spec) {
      const activeLocale = locale ?? loadStudioLocale();
      return {
        origin: spec.origin,
        patternGuide: {
          axis: spec.axis,
          radial: spec.radial,
          radius: spec.orbitRadius,
          spanDeg: spec.value,
          count: spec.count,
          color: '#38bdf8',
        },
        turnRings: [{
          id: 'circular-pattern-span',
          axis: spec.axis,
          radial: spec.radial,
          label: studioT(activeLocale, 'viewport.gizmo.circularSpan'),
          color: '#38bdf8',
          snapDeg: 5,
          radiusScale: 1.25,
          valueDeg: spec.value,
          rangeDeg: [spec.min, spec.max],
        }],
        onTurnRing: (_ringIndex, degrees, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const startSpan = Number.isFinite(Number(from.span)) ? Number(from.span) : spec.value;
          const nextSpan = clampGizmoAngle(startSpan + degrees, spec.min, spec.max, 1);
          startHistoryEdit({ span: nextSpan });
          if (done) dragFrom.current = null;
        },
      };
    }
  }

  if (
    targetNode.kind === 'linear-pattern'
    || (targetNode.kind === 'union' && targetNode.made?.command === 'linear-pattern')
  ) {
    const origin = bodyBoundsCenter(editBody);
    const axisRaw = String(idleDefaults.axis ?? (targetNode.kind === 'linear-pattern' ? targetNode.axis : 'x'));
    const dir: Vec3 = axisRaw === 'y' ? [0, 1, 0] : axisRaw === 'z' ? [0, 0, 1] : [1, 0, 0];
    const spacing = parseOptionalNumber(idleDefaults.step ?? idleDefaults.spacing) ?? 20;
    const rawCount = parseOptionalNumber(idleDefaults.count);
    const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 3)));
    if (Number.isFinite(spacing) && Math.abs(spacing) >= 1e-4) {
      const rawCount2 = parseOptionalNumber(idleDefaults.count2);
      const count2 = rawCount2 !== null && Number.isInteger(rawCount2) && rawCount2 >= 2 && rawCount2 <= PATTERN_MAX_SAFE_COUNT ? rawCount2 : undefined;
      const axis2Raw = String(idleDefaults.axis2 ?? (axisRaw === 'y' ? 'x' : 'y'));
      const dir2: Vec3 | undefined = count2 ? (axis2Raw === 'x' ? [1, 0, 0] : axis2Raw === 'z' ? [0, 0, 1] : [0, 1, 0]) : undefined;
      const spacing2 = count2 ? (parseOptionalNumber(idleDefaults.spacing2) ?? spacing) : undefined;
      return {
        origin,
        linearPatternGuide: {
          dir,
          spacing,
          count,
          ...(dir2 && count2 && spacing2 && Math.abs(spacing2) >= 1e-4 ? { dir2, spacing2, count2 } : {}),
          color: '#38bdf8',
        },
      };
    }
  }

  if (targetNode.kind === 'hole') {
    const angleInfo = extractCylindricalHoleAngle(targetNode, doc, bodies ?? [editBody]);
    if (angleInfo) {
      const activeLocale = locale ?? loadStudioLocale();
      return {
        origin: angleInfo.origin,
        turnRings: [{
          id: 'hole-angle',
          axis: angleInfo.axisDir,
          radial: angleInfo.normal,
          label: studioT(activeLocale, 'viewport.gizmo.holeAngle'),
          color: '#38bdf8',
          snapDeg: 5,
          radiusScale: 1.2,
          valueDeg: angleInfo.angleDeg,
          rangeDeg: [-360, 360],
        }],
        onTurnRing: (_ringIndex, degrees, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const startAngle = Number.isFinite(Number(from.angleDeg)) ? Number(from.angleDeg) : angleInfo.angleDeg;
          const nextAngle = clampGizmoAngle(startAngle + degrees, -360, 360, 1);
          startHistoryEdit({ angleDeg: nextAngle });
          if (done) dragFrom.current = null;
        },
      };
    }
  }

  if (targetNode.kind === 'curve-body-pattern' && doc) {
    const guideSpec = resolveCurvePatternGuideSpec(doc, bodies ?? [editBody], idleDefaults, targetNode);
    if (guideSpec) {
      return {
        origin: guideSpec.stationPoints[0] ?? guideSpec.pathPoints[0]!,
        curvePatternGuide: guideSpec,
      };
    }
  }

  if (targetNode.kind === 'surface-sweep' && doc) {
    const specs = resolveSurfaceSweepGizmoSpecsFromNode(targetNode, doc, bodies ?? [editBody], idleDefaults);
    if (specs) {
      const ring = specs.twistRing;
      const activeLocale = locale ?? loadStudioLocale();
      return {
        origin: ring.origin,
        turnRings: [{
          id: 'sweep-twist',
          axis: ring.axis,
          radial: ring.radial,
          label: studioT(activeLocale, 'viewport.gizmo.sweepTwist'),
          color: '#38bdf8',
          snapDeg: 5,
          radiusScale: 1.1,
          valueDeg: ring.value,
          rangeDeg: [ring.min, ring.max],
        }],
        onTurnRing: (_ringIndex, degrees, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const startTwist = Number.isFinite(Number(from.twistAngle)) ? Number(from.twistAngle) : ring.value;
          const nextTwist = clampGizmoAngle(startTwist + degrees, ring.min, ring.max, 1);
          startHistoryEdit({ twistAngle: nextTwist });
          if (done) dragFrom.current = null;
        },
      };
    }
  }

  if (targetNode.kind === 'sweep-curve') {
    const specs = resolveSweepCurveGizmoSpecsFromNode(targetNode, bodies ?? [editBody], idleDefaults);
    if (specs) {
      const ring = specs.twistRing;
      const activeLocale = locale ?? loadStudioLocale();
      return {
        origin: ring.origin,
        turnRings: [{
          id: 'sweep-twist',
          axis: ring.axis,
          radial: ring.radial,
          label: studioT(activeLocale, 'viewport.gizmo.sweepTwist'),
          color: '#38bdf8',
          snapDeg: 5,
          radiusScale: 1.1,
          valueDeg: ring.value,
          rangeDeg: [ring.min, ring.max],
        }],
        onTurnRing: (_ringIndex, degrees, done) => {
          const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
          const startTwist = Number.isFinite(Number(from.sweepTwist)) ? Number(from.sweepTwist) : ring.value;
          const nextTwist = clampGizmoAngle(startTwist + degrees, ring.min, ring.max, 1);
          startHistoryEdit({ sweepTwist: nextTwist });
          if (done) dragFrom.current = null;
        },
      };
    }
  }

  if (!editBody?.mesh?.bounds || !isFiniteVec3(editBody.mesh.bounds.min) || !isFiniteVec3(editBody.mesh.bounds.max)) {
    return null;
  }
  const { min, max } = editBody.mesh.bounds;

  if (targetNode.kind === 'split') {
    const splitValues: Values = {
      ...idleDefaults,
      axis: targetNode.normal ? 'n' : (targetNode.axis ?? 'x'),
      ...(targetNode.normal ? { nx: targetNode.normal[0], ny: targetNode.normal[1], nz: targetNode.normal[2] } : {}),
    };
    const spec = resolveSplitPlaneGizmoSpec({ min, max }, splitValues);
    if (!spec) return null;
    const planeTangents = splitPlaneTangentAxes(spec.normal);
    const bx = Math.max(1, (max[0] - min[0]) / 2);
    const by = Math.max(1, (max[1] - min[1]) / 2);
    const bz = Math.max(1, (max[2] - min[2]) / 2);
    const halfU = (Math.abs(planeTangents[0][0]) * bx + Math.abs(planeTangents[0][1]) * by + Math.abs(planeTangents[0][2]) * bz) * 1.15;
    const halfV = (Math.abs(planeTangents[1][0]) * bx + Math.abs(planeTangents[1][1]) * by + Math.abs(planeTangents[1][2]) * bz) * 1.15;
    const activeAxis: SplitGizmoAxis =
      splitValues.axis === 'y' || splitValues.axis === 'z' || splitValues.axis === 'n'
        ? splitValues.axis
        : 'x';
    return {
      origin: spec.origin,
      previewPlane: { u: planeTangents[0], v: planeTangents[1], halfU, halfV, color: '#38bdf8' },
      ...(spec.axisIndex !== null
        ? { move: [spec.axisIndex] as const }
        : { moveAlong: { direction: spec.normal, label: 'N' } }),
      axisBar: {
        activeAxis,
        onSelectAxis: (nextAxis: SplitGizmoAxis) => {
          const patch = switchSplitPlaneAxis({ min, max }, splitValues, nextAxis);
          startHistoryEdit(patch);
        },
      },
      onMove: (delta, done) => {
        const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
        const startAt = Number.isFinite(Number(from.at)) ? Number(from.at) : spec.at;
        const deltaAlong = delta[0] * spec.normal[0] + delta[1] * spec.normal[1] + delta[2] * spec.normal[2];
        const nextAt = clampSplitPlaneOffset(startAt + deltaAlong, spec.minProj, spec.maxProj);
        startHistoryEdit({ at: nextAt });
        if (done) dragFrom.current = null;
        const applied = nextAt - startAt;
        return [spec.normal[0] * applied, spec.normal[1] * applied, spec.normal[2] * applied];
      },
    };
  }

  if (targetNode.kind === 'translate') {
    const origin = bodyBoundsCenter(editBody);
    return {
      origin,
      move: ALL_GIZMO_AXES,
      onMove: (delta, done) => {
        const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
        const next: Vec3 = [
          (Number(from.x) || 0) + delta[0],
          (Number(from.y) || 0) + delta[1],
          (Number(from.z) || 0) + delta[2],
        ];
        startHistoryEdit({ x: Math.round(next[0] * 1000) / 1000, y: Math.round(next[1] * 1000) / 1000, z: Math.round(next[2] * 1000) / 1000 });
        if (done) dragFrom.current = null;
        return delta;
      },
    };
  }

  if (targetNode.kind === 'rotate') {
    const pivot = resolveBodyPivotOrigin({ min, max }, [idleDefaults.px, idleDefaults.py, idleDefaults.pz]);
    return {
      origin: pivot,
      turn: ALL_GIZMO_AXES,
      turnSnap: () => 5,
      onTurn: (axis, degrees, done) => {
        const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
        const name = 'xyz'[axis];
        const angle = from.axis === name ? (Number(from.angle) || 0) + degrees : degrees;
        startHistoryEdit({ axis: name, angle: Math.round(angle * 100) / 100 });
        if (done) dragFrom.current = null;
      },
    };
  }

  if (targetNode.kind === 'scale') {
    const pivot = resolveBodyPivotOrigin({ min, max }, [idleDefaults.px, idleDefaults.py, idleDefaults.pz]);
    const isNonUniform = targetNode.scaleX !== undefined || targetNode.scaleY !== undefined || targetNode.scaleZ !== undefined;
    return {
      origin: pivot,
      scale: true,
      scaleMode: isNonUniform ? 'non-uniform' : 'uniform',
      onScale: (factor, done, _pointerId, axis = null) => {
        const from = dragFrom.current ?? (dragFrom.current = idleDefaults);
        if (isNonUniform && axis !== null) {
          const key = axis === 0 ? 'kx' : axis === 1 ? 'ky' : 'kz';
          const baseVal = Number(from[key] ?? from.k ?? 1) || 1;
          const nextVal = Math.max(0.01, Math.round(baseVal * factor * 1000) / 1000);
          startHistoryEdit({ [key]: nextVal });
        } else {
          const baseK = Number(from.k ?? 1) || 1;
          const nextK = Math.max(0.01, Math.round(baseK * factor * 1000) / 1000);
          startHistoryEdit({ k: nextK });
        }
        if (done) dragFrom.current = null;
      },
    };
  }

  return null;
}
