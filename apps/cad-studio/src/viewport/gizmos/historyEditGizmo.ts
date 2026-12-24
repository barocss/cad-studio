import type { MutableRefObject } from 'react';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { editCommand, featureOfPick, refOf, selectedBodies, type Command, type HandleSpec, type Selection, type Values } from '@barocss/cad-model/app';
import { coilHistoryEditCommand, isParametricCoilNode } from '../../app/coilHistoryEdit';
import type { SplitGizmoAxis, TransformGizmo } from '../gizmo';
import {
  ALL_GIZMO_AXES,
  bodyBoundsCenter,
  isFiniteVec3,
  resolveBodyPivotOrigin,
} from './shared';
import {
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
  splitPlaneTangentAxes,
  switchSplitPlaneAxis,
} from './splitGizmo';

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
  return {
    ...baseEdit,
    handles: (c, v) => {
      const existing = baseEdit.handles?.(c, v) ?? [];
      if (existing.length > 0) return existing;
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
      if (!face && targetNode.text?.plane?.normal) {
        const pn = targetNode.text.plane.normal;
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
      const centroid: Vec3 = face
        ? [face.centroid[0], face.centroid[1], face.centroid[2]]
        : targetNode.text?.plane?.origin
          ? [targetNode.text.plane.origin[0], targetNode.text.plane.origin[1], targetNode.text.plane.origin[2]]
          : fallbackCentroid;
      const baseNormal: Vec3 = face
        ? [face.normal[0], face.normal[1], face.normal[2]]
        : targetNode.text?.plane?.normal
          ? [targetNode.text.plane.normal[0], targetNode.text.plane.normal[1], targetNode.text.plane.normal[2]]
          : [0, 0, 1];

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

/**
 * Resolves the idle-mode feature edit command for the currently selected body/feature,
 * including custom 3D handle builders for `coil`, `surface-emboss`, `rib`, `face-dome`, `face-thread`, and `thicken`.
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
  if (baseEdit && targetNode?.kind === 'surface-emboss') {
    return withSurfaceEmbossEditHandles(baseEdit, index, nodesForEdit);
  }
  if (!baseEdit && targetNode?.kind === 'rib') {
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
          const rawLen = Number(v.len ?? 0);
          const zAt = Number.isFinite(rawLen) && rawLen > 0
            ? (fromPlus ? Math.max(fMinZ, fMaxZ - Math.min(rawLen, span)) : Math.min(fMaxZ, fMinZ + Math.min(rawLen, span)))
            : (fromPlus ? fMaxZ : fMinZ);
          return [{ key: 'len', at: [fMaxX, fCy, zAt], dir, min: 0, max: span, step: 0.5 }];
        }
        if (targetNode.kind === 'thicken') {
          const primaryFace = ownerBody.mesh.faces.reduce<typeof ownerBody.mesh.faces[number] | undefined>(
            (best, f) => (!best || f.area > best.area ? f : best),
            undefined,
          );
          const cPt: Vec3 = primaryFace ? [primaryFace.centroid[0], primaryFace.centroid[1], primaryFace.centroid[2]] : [cx, cy, cz];
          const rawN = primaryFace?.normal ?? [0, 0, 1];
          const nl = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
          const sign = v.side === 'reverse' ? -1 : 1;
          const dir: Vec3 = [(rawN[0] / nl) * sign, (rawN[1] / nl) * sign, (rawN[2] / nl) * sign];
          return [{ key: 't', at: cPt, dir, min: 0.1, step: 0.25 }];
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
}

/**
 * Builds the 3D `TransformGizmo` for history re-edit of `split`, `translate`, `rotate`, and `scale` nodes (#1314).
 */
export function buildHistoryEditTransformGizmo({
  targetNode,
  editBody,
  idleDefaults,
  dragFrom,
  startHistoryEdit,
}: BuildHistoryEditGizmoInput): TransformGizmo | null {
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
