// 3D viewport overlay for all construction planes (`plane-along-path`, `tangent-plane`, `plane-at-angle`, `three-point-plane`, `midplane`, `offset-plane`) and live command previews.
import { brepsForDoc, sampleCurvePolyline } from './constructionPlaneGeometry';
import { isConstructionPlaneNode, type ConstructionPlaneNode, type StudioDoc } from '@barocss/cad-model/doc';
type ConstructionPlaneKind = ConstructionPlaneNode['kind'];
import {
  evaluateConstructionPlaneNode,
  type EvaluatedConstructionPlane,
  type Vec3,
} from '@barocss/cad-model/engine';
import { insideRing } from '@barocss/cad-model/engine/geom2';
import type { Values } from '@barocss/cad-model/app';
import type { Active } from '../app/commandState';
import type { OrbitCamera } from './camera';
import { projectOverlaySegment } from './curvatureCombSegments';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import { constructionPlaneEditTargetIndex } from './gizmos/historyEditGizmo';

/** Localizes construction plane viewport labels (including `Preview · ` prefix and `Offset plane`, #1913). */
export function formatConstructionPlaneLabel(rawLabel: string, locale: StudioLocale = loadStudioLocale()): string {
  if (!rawLabel) return rawLabel;
  const hasPreview = rawLabel.startsWith('Preview · ');
  const body = hasPreview ? rawLabel.slice('Preview · '.length) : rawLabel;
  const localizedBody = body.startsWith('Offset plane')
    ? `${studioT(locale, 'viewport.constructionPlane.offsetPlane')}${body.slice('Offset plane'.length)}`
    : formatTreeFeatureLabel(body, locale);
  return hasPreview
    ? `${studioT(locale, 'viewport.constructionPlane.previewPrefix')}${localizedBody}`
    : localizedBody;
}

const CONSTRUCTION_PLANE_COMMAND_IDS = new Set<string>([
  'plane-along-path',
  'tangent-plane',
  'plane-at-angle',
  'three-point-plane',
  'midplane',
  'offset-plane',
]);

const KIND_COLORS: Record<ConstructionPlaneKind, string> = {
  'plane-along-path': '#38bdf8',
  'tangent-plane': '#2dd4bf',
  'plane-at-angle': '#a78bfa',
  'three-point-plane': '#f472b6',
  midplane: '#34d399',
  'offset-plane': '#fbbf24',
};

export interface ConstructionPlaneVisual {
  readonly id: string;
  readonly kind: ConstructionPlaneKind;
  readonly index: number;
  readonly label: string;
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly xAxis: Vec3;
  readonly yAxis: Vec3;
  readonly halfSize: number;
  readonly pathPoints?: readonly Vec3[];
  readonly contactPoint?: Vec3;
  readonly axisLine?: { readonly origin: Vec3; readonly direction: Vec3 };
  readonly referencePoints?: readonly Vec3[];
  readonly preview?: boolean;
  readonly selected?: boolean;
}


function planeHalfSize(evaluated: EvaluatedConstructionPlane): number {
  if (evaluated.kind === 'plane-along-path') {
    const L = evaluated.totalLength;
    return Math.max(8, Math.min(28, L * 0.14));
  }
  if (evaluated.kind === 'three-point-plane' && evaluated.referencePoints?.length === 3) {
    const [p0, p1, p2] = evaluated.referencePoints;
    const span = Math.max(
      Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]),
      Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]),
      Math.hypot(p0[0] - p2[0], p0[1] - p2[1], p0[2] - p2[2]),
    );
    return Math.max(10, Math.min(28, span * 0.48));
  }
  return 18;
}

function toVisual(
  res: EvaluatedConstructionPlane,
  drawnCurves: Set<string>,
  options?: { preview?: boolean; selected?: boolean; showPathForDirect?: boolean; idOverride?: string; labelPrefix?: string },
): ConstructionPlaneVisual {
  let pathPoints: readonly Vec3[] | undefined;
  if (res.kind === 'plane-along-path') {
    const curveKey = JSON.stringify(res.curve.controlPoints);
    if (!drawnCurves.has(curveKey) || options?.showPathForDirect) {
      drawnCurves.add(curveKey);
      pathPoints = sampleCurvePolyline(res.curve);
    }
  }
  return {
    id: options?.idOverride ?? res.id,
    kind: res.kind,
    index: res.index,
    label: options?.labelPrefix ? `${options.labelPrefix}${res.label}` : res.label,
    origin: res.plane.origin,
    normal: res.plane.normal,
    xAxis: res.plane.xAxis,
    yAxis: res.yAxis,
    halfSize: planeHalfSize(res),
    ...(pathPoints ? { pathPoints } : {}),
    ...(res.kind !== 'plane-along-path' && res.contactPoint ? { contactPoint: res.contactPoint } : {}),
    ...(res.kind !== 'plane-along-path' && res.axisLine ? { axisLine: res.axisLine } : {}),
    ...(res.kind !== 'plane-along-path' && res.referencePoints ? { referencePoints: res.referencePoints } : {}),
    ...(options?.preview ? { preview: true } : {}),
    ...(options?.selected ? { selected: true } : {}),
  };
}

/** Resolve active construction planes in the document plus any live command preview. */
export function buildConstructionPlaneVisuals(
  doc: StudioDoc,
  active: Active | null,
  editNode: number | null,
  hiddenIndices?: ReadonlySet<number>,
): ConstructionPlaneVisual[] {
  const visuals: ConstructionPlaneVisual[] = [];
  const editTargetIdx = active ? constructionPlaneEditTargetIndex(active.cmd) : null;
  const isEditingConstructionPlane = active !== null && active.cmd.id === 'edit' && active.cmd.build !== undefined
    && (editTargetIdx !== null || Boolean(active.values && ('offset' in active.values || (editNode !== null && isConstructionPlaneNode(doc.nodes[editNode])))));
  const needsBrep = doc.nodes.some(n => !n.suppressed && isConstructionPlaneNode(n) && (n.kind !== 'plane-along-path' || n.source.kind === 'edge'))
    || (active !== null && (CONSTRUCTION_PLANE_COMMAND_IDS.has(active.cmd.id) || isEditingConstructionPlane));
  const brepMap = needsBrep ? brepsForDoc(doc) : undefined;
  const drawnCurves = new Set<string>();

  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i];
    if (!node || !isConstructionPlaneNode(node) || node.suppressed) continue;
    if (hiddenIndices?.has(i)) continue;
    try {
      const res = evaluateConstructionPlaneNode(doc, i, undefined, brepMap);
      visuals.push(toVisual(res, drawnCurves, {
        selected: editNode === i,
        showPathForDirect: node.kind === 'plane-along-path' ? node.source.kind !== 'direct' : false,
      }));
    } catch {
      // Skip invalid or unresolved plane nodes.
    }
  }

  // Live preview when creating or re-editing any construction plane command in Studio (#1393).
  if (active && (CONSTRUCTION_PLANE_COMMAND_IDS.has(active.cmd.id) || isEditingConstructionPlane) && active.cmd.build) {
    try {
      const previewDoc = active.cmd.build(active.ctx, active.values);
      let idx = previewDoc.nodes.length - 1;
      let replacedIdx = -1;
      if (isEditingConstructionPlane) {
        if (editTargetIdx !== null && isConstructionPlaneNode(previewDoc.nodes[editTargetIdx])) {
          idx = editTargetIdx;
          replacedIdx = editTargetIdx;
        } else {
          const changedIdx = previewDoc.nodes.findIndex((n, k) => isConstructionPlaneNode(n) && n !== doc.nodes[k]);
          if (changedIdx >= 0) {
            idx = changedIdx;
            replacedIdx = changedIdx;
          } else if (editNode !== null && isConstructionPlaneNode(doc.nodes[editNode])) {
            idx = editNode;
            replacedIdx = editNode;
          }
        }
      }
      const target = previewDoc.nodes[idx];
      if (target && isConstructionPlaneNode(target)) {
        const res = evaluateConstructionPlaneNode(previewDoc, idx, undefined, brepMap);
        const previewVisual = toVisual(res, drawnCurves, {
          idOverride: `__preview_${active.cmd.id}__`,
          labelPrefix: 'Preview · ',
          preview: true,
          showPathForDirect: true,
        });
        if (replacedIdx >= 0) {
          const origIdx = visuals.findIndex(v => !v.preview && v.index === replacedIdx);
          if (origIdx >= 0) visuals.splice(origIdx, 1);
        } else {
          // Avoid overlapping `Preview · Offset plane · X mm` directly over an identical committed plane (#1874).
          const dupIdx = visuals.findIndex(v => !v.preview
            && Math.hypot(v.origin[0] - previewVisual.origin[0], v.origin[1] - previewVisual.origin[1], v.origin[2] - previewVisual.origin[2]) < 1e-3
            && Math.abs(v.normal[0] * previewVisual.normal[0] + v.normal[1] * previewVisual.normal[1] + v.normal[2] * previewVisual.normal[2]) > 0.9999);
          if (dupIdx >= 0) visuals.splice(dupIdx, 1);
        }
        visuals.push(previewVisual);
      }
    } catch {
      // Preview unavailable until valid inputs are entered.
    }
  }

  return visuals;
}

const addScaled = (o: Vec3, u: Vec3, a: number, v?: Vec3, b = 0): Vec3 => [
  o[0] + u[0] * a + (v ? v[0] * b : 0),
  o[1] + u[1] * a + (v ? v[1] * b : 0),
  o[2] + u[2] * a + (v ? v[2] * b : 0),
];

/**
 * Hit-tests visible (non-preview) construction planes in screen space (#1172).
 * Checks both the projected 3D plane quad and its label box, returning the plane closest
 * to the camera so clicking a construction plane never punches through to a solid behind it.
 */
export function hitTestConstructionPlanes(
  planes: readonly ConstructionPlaneVisual[],
  cam: OrbitCamera,
  w: number,
  h: number,
  x: number,
  y: number,
): ConstructionPlaneVisual | null {
  if (!planes.length || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const proj = (p: Vec3): [number, number] | null =>
    projectOverlaySegment(cam, p, p, w, h)?.[0] ?? null;
  const eye = cam.eye();
  let best: { plane: ConstructionPlaneVisual; distSq: number } | null = null;

  for (const plane of planes) {
    if (plane.preview) continue;
    const s = plane.halfSize;
    const c0 = addScaled(plane.origin, plane.xAxis, -s, plane.yAxis, -s);
    const c1 = addScaled(plane.origin, plane.xAxis, s, plane.yAxis, -s);
    const c2 = addScaled(plane.origin, plane.xAxis, s, plane.yAxis, s);
    const c3 = addScaled(plane.origin, plane.xAxis, -s, plane.yAxis, s);
    const quad = [c0, c1, c2, c3].map(proj);
    const validCorners = quad.filter((pt): pt is [number, number] => pt !== null);

    let hit = false;
    if (quad.every((pt): pt is [number, number] => pt !== null)) {
      hit = insideRing([x, y], quad);
    }
    if (!hit) {
      const o2 = proj(plane.origin);
      const labelAnchor = validCorners.length
        ? validCorners.reduce((top, pt) => (pt[1] < top[1] ? pt : top))
        : o2;
      if (labelAnchor) {
        const alignRight = labelAnchor[0] > w - 180;
        const labelW = Math.max(44, plane.label.length * 6.8 + 10);
        const lx = alignRight ? labelAnchor[0] - 6 - labelW : labelAnchor[0] + 6;
        const ly = Math.max(16, labelAnchor[1] - 4);
        if (x >= lx - 4 && x <= lx + labelW + 4 && y >= ly - 14 && y <= ly + 5) {
          hit = true;
        }
      }
    }
    if (!hit) continue;

    const dx = plane.origin[0] - eye[0];
    const dy = plane.origin[1] - eye[1];
    const dz = plane.origin[2] - eye[2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (!best || distSq < best.distSq) {
      best = { plane, distSq };
    }
  }
  return best?.plane ?? null;
}

/**
 * Converts a clicked Construction Plane into command reference values for `split` or `mirror` (#1172).
 * Returns `null` when the command does not accept a construction plane or (for `mirror`) when oblique.
 */
export function patchCommandFromConstructionPlane(
  cmdId: string,
  values: Values,
  plane: Pick<ConstructionPlaneVisual, 'origin' | 'normal' | 'label'>,
): Values | null {
  const [nx, ny, nz] = plane.normal;
  const len = Math.hypot(nx, ny, nz);
  if (!Number.isFinite(len) || len <= 1e-6) return null;
  const ux = nx / len;
  const uy = ny / len;
  const uz = nz / len;
  const round3 = (v: number) => Math.round(v * 1000) / 1000 || 0;
  const axisMatch: 'x' | 'y' | 'z' | null =
    Math.abs(ux) > 0.999 ? 'x' : Math.abs(uy) > 0.999 ? 'y' : Math.abs(uz) > 0.999 ? 'z' : null;

  if (cmdId === 'split') {
    if (axisMatch) {
      const k = axisMatch === 'x' ? 0 : axisMatch === 'y' ? 1 : 2;
      return { ...values, axis: axisMatch, at: round3(plane.origin[k]), planeFace: plane.label };
    }
    const at = round3(ux * plane.origin[0] + uy * plane.origin[1] + uz * plane.origin[2]);
    return {
      ...values,
      axis: 'n',
      nx: Math.round(ux * 1e6) / 1e6 || 0,
      ny: Math.round(uy * 1e6) / 1e6 || 0,
      nz: Math.round(uz * 1e6) / 1e6 || 0,
      at,
      planeFace: plane.label,
    };
  }
  if (cmdId === 'mirror') {
    if (!axisMatch) return null;
    const k = axisMatch === 'x' ? 0 : axisMatch === 'y' ? 1 : 2;
    const mirrorPlane = axisMatch === 'x' ? 'yz' : axisMatch === 'y' ? 'xz' : 'xy';
    return {
      ...values,
      plane: mirrorPlane,
      at: round3(plane.origin[k]),
      planeFace: plane.label,
      pickPlane: '',
    };
  }
  return null;
}

/** Render construction planes, RMF triads, and inline path curves in the SVG viewport overlay. */
export function ConstructionPlanesOverlay({
  planes,
  cam,
  w,
  h,
  hoveredId,
}: {
  planes: readonly ConstructionPlaneVisual[];
  cam: OrbitCamera;
  w: number;
  h: number;
  hoveredId?: string | null;
}) {
  const locale = useStudioLocale();
  if (!planes.length) return null;
  const proj = (p: Vec3): [number, number] | null =>
    projectOverlaySegment(cam, p, p, w, h)?.[0] ?? null;

  return (
    <g className="construction-planes" aria-label="Construction planes" pointerEvents="none">
      {planes.map(plane => {
        const s = plane.halfSize;
        const c0 = addScaled(plane.origin, plane.xAxis, -s, plane.yAxis, -s);
        const c1 = addScaled(plane.origin, plane.xAxis, s, plane.yAxis, -s);
        const c2 = addScaled(plane.origin, plane.xAxis, s, plane.yAxis, s);
        const c3 = addScaled(plane.origin, plane.xAxis, -s, plane.yAxis, s);
        const quad = [c0, c1, c2, c3].map(proj);
        const o2 = proj(plane.origin);
        const axisLen = s * 0.72;
        const normalLen = s * 0.9;
        const xEnd = proj(addScaled(plane.origin, plane.xAxis, axisLen));
        const yEnd = proj(addScaled(plane.origin, plane.yAxis, axisLen));
        const nEnd = proj(addScaled(plane.origin, plane.normal, normalLen));
        const xNeg = proj(addScaled(plane.origin, plane.xAxis, -s));
        const xPos = proj(addScaled(plane.origin, plane.xAxis, s));
        const yNeg = proj(addScaled(plane.origin, plane.yAxis, -s));
        const yPos = proj(addScaled(plane.origin, plane.yAxis, s));

        const baseColor = KIND_COLORS[plane.kind] ?? '#38bdf8';
        const isHovered = !plane.preview && hoveredId === plane.id;
        const stroke = plane.preview ? '#f59e0b' : plane.selected ? '#fbbf24' : isHovered ? '#fde68a' : baseColor;
        const fillOpacity = plane.preview ? 0.24 : plane.selected ? 0.22 : isHovered ? 0.24 : 0.14;
        const axisNeg = plane.axisLine ? proj(addScaled(plane.axisLine.origin, plane.axisLine.direction, -Math.max(30, s * 1.6))) : null;
        const axisPos = plane.axisLine ? proj(addScaled(plane.axisLine.origin, plane.axisLine.direction, Math.max(30, s * 1.6))) : null;
        const contact2 = plane.contactPoint ? proj(plane.contactPoint) : null;
        const refPts2 = plane.referencePoints?.map(pt => proj(pt)).filter((p): p is [number, number] => p !== null);

        // Build path curve polyline segments if present.
        const pathParts: string[] = [];
        if (plane.pathPoints && plane.pathPoints.length >= 2) {
          let open = false;
          for (const pt of plane.pathPoints) {
            const p2 = proj(pt);
            if (!p2) {
              open = false;
              continue;
            }
            pathParts.push(`${open ? 'L' : 'M'}${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`);
            open = true;
          }
        }

        const validCorners = quad.filter((pt): pt is [number, number] => pt !== null);
        const labelAnchor = validCorners.length
          ? validCorners.reduce((best, pt) => (pt[1] < best[1] ? pt : best))
          : o2;
        return (
          <g
            key={plane.id}
            data-construction-plane={plane.id}
            data-construction-kind={plane.kind}
            data-preview={plane.preview ? 'true' : undefined}
            data-interactive={!plane.preview ? 'true' : undefined}
            data-hovered={isHovered ? 'true' : undefined}
          >
            {axisNeg && axisPos && (
              <line
                x1={axisNeg[0]} y1={axisNeg[1]} x2={axisPos[0]} y2={axisPos[1]}
                stroke={stroke}
                strokeWidth={2}
                strokeDasharray="5 4"
                opacity={0.85}
              />
            )}
            {refPts2 && refPts2.length === 3 && (
              <>
                <polygon
                  points={refPts2.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                  opacity={0.75}
                />
                {refPts2.map((p, idx) => (
                  <circle key={idx} cx={p[0]} cy={p[1]} r={4} fill="#ffffff" stroke={stroke} strokeWidth={1.8} />
                ))}
              </>
            )}
            {pathParts.length > 1 && (
              <path
                d={pathParts.join(' ')}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.9}
              />
            )}
            {contact2 && (
              <circle cx={contact2[0]} cy={contact2[1]} r={5} fill="none" stroke="#f59e0b" strokeWidth={2} />
            )}
            {quad.every((pt): pt is [number, number] => pt !== null) && (
              <polygon
                points={quad.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}
                fill={stroke}
                fillOpacity={fillOpacity}
                stroke={stroke}
                strokeWidth={plane.selected || plane.preview ? 2.1 : 1.5}
                strokeDasharray={plane.preview ? '6 4' : undefined}
                strokeLinejoin="round"
              />
            )}
            {xNeg && xPos && (
              <line
                x1={xNeg[0]} y1={xNeg[1]} x2={xPos[0]} y2={xPos[1]}
                stroke={stroke} strokeOpacity={0.35} strokeWidth={0.9} strokeDasharray="3 3"
              />
            )}
            {yNeg && yPos && (
              <line
                x1={yNeg[0]} y1={yNeg[1]} x2={yPos[0]} y2={yPos[1]}
                stroke={stroke} strokeOpacity={0.35} strokeWidth={0.9} strokeDasharray="3 3"
              />
            )}
            {o2 && xEnd && (
              <line x1={o2[0]} y1={o2[1]} x2={xEnd[0]} y2={xEnd[1]} stroke="#ef4444" strokeWidth={2.2} strokeLinecap="round" />
            )}
            {o2 && yEnd && (
              <line x1={o2[0]} y1={o2[1]} x2={yEnd[0]} y2={yEnd[1]} stroke="#22c55e" strokeWidth={2.2} strokeLinecap="round" />
            )}
            {o2 && nEnd && (
              <>
                <line x1={o2[0]} y1={o2[1]} x2={nEnd[0]} y2={nEnd[1]} stroke="#3b82f6" strokeWidth={2.4} strokeLinecap="round" />
                <circle cx={nEnd[0]} cy={nEnd[1]} r={3} fill="#3b82f6" />
              </>
            )}
            {o2 && <circle cx={o2[0]} cy={o2[1]} r={3.5} fill="#ffffff" stroke={stroke} strokeWidth={1.6} />}
            {labelAnchor && (
              <text
                x={labelAnchor[0] + (labelAnchor[0] > w - 180 ? -6 : 6)}
                y={Math.max(16, labelAnchor[1] - 4)}
                textAnchor={labelAnchor[0] > w - 180 ? 'end' : 'start'}
                fill="#ffffff"
                stroke="#0f172a"
                strokeWidth={3}
                paintOrder="stroke"
                fontSize={11}
                fontWeight={600}
              >
                {formatConstructionPlaneLabel(plane.label, locale)}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
