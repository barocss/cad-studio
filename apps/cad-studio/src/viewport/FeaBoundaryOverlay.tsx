import type { SimulationStudyDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { getSimulatePanelSession } from '../app/workspacePanelSession';
import {
  loadDirectionVector,
  resolveSimulationTargetAcrossBodies,
  type SimulationFaceTargetWithConstraint,
} from './simulationFea';

export interface FeaBoundaryOverlayProps {
  readonly bodies: readonly BodyResult[];
  readonly study: SimulationStudyDoc;
  readonly cameraDistance: number;
  readonly projectSegment: (a: Vec3, b: Vec3) => readonly [readonly [number, number], readonly [number, number]] | null;
  /** Optional set of load IDs whose inline draft is currently invalid (hides stale 3D arrows, #1734). */
  readonly invalidLoadIds?: ReadonlySet<string>;
}

export interface ProjectedFeaArrow {
  readonly id: string;
  readonly start: readonly [number, number];
  readonly tip: readonly [number, number];
  readonly headLeft: readonly [number, number];
  readonly headRight: readonly [number, number];
  readonly label: string;
}

export interface ProjectedFeaSupport {
  readonly key: string;
  readonly center: readonly [number, number];
  readonly kind: string;
}

/**
 * Pure projection helper for 3D FEA load arrows & fixed support markers (#1570).
 * Works identically across CPU (`?renderer=cpu`) and WebGPU viewports.
 */
export function buildFeaBoundaryOverlayPrimitives({
  bodies,
  study,
  cameraDistance,
  projectSegment,
  invalidLoadIds,
}: FeaBoundaryOverlayProps): {
  readonly arrows: readonly ProjectedFeaArrow[];
  readonly supports: readonly ProjectedFeaSupport[];
} {
  const effectiveInvalidIds = invalidLoadIds ?? new Set(getSimulatePanelSession().invalidLoadIds);
  const arrowWorldLen = Math.max(8, Math.min(48, cameraDistance * 0.14));
  const arrows: ProjectedFeaArrow[] = [];
  const supports: ProjectedFeaSupport[] = [];

  for (let i = 0; i < study.fixedFaces.length; i++) {
    const target = study.fixedFaces[i] as SimulationFaceTargetWithConstraint;
    const resolved = resolveSimulationTargetAcrossBodies(bodies, target);
    const pt: Vec3 | null = resolved
      ? resolved.face.centroid
      : target.centroid
        ? [target.centroid[0], target.centroid[1], target.centroid[2]]
        : null;
    if (!pt) continue;
    const seg = projectSegment(pt, pt);
    if (!seg) continue;
    supports.push({
      key: `fixed-${i}-${target.bodyKey}-${target.face}`,
      center: seg[0],
      kind: target.constraintKind ?? 'fixed',
    });
  }

  for (const load of study.loads) {
    if (effectiveInvalidIds.has(load.id) || !Number.isFinite(load.magnitudeN) || load.magnitudeN <= 0) {
      continue;
    }
    const resolved = resolveSimulationTargetAcrossBodies(bodies, load.target);
    const faceNormal: Vec3 = resolved?.face.normal ?? load.target.normal ?? [0, 0, 1];
    const anchor: Vec3 | null = resolved
      ? resolved.face.centroid
      : load.target.centroid
        ? [load.target.centroid[0], load.target.centroid[1], load.target.centroid[2]]
        : null;
    if (!anchor) continue;
    const dir = loadDirectionVector(load.direction, faceNormal);
    // Arrow points INTO the loaded face along `dir`: tail starts upstream at `anchor - dir * len`, tip lands on `anchor`.
    const tail: Vec3 = [
      anchor[0] - dir[0] * arrowWorldLen,
      anchor[1] - dir[1] * arrowWorldLen,
      anchor[2] - dir[2] * arrowWorldLen,
    ];
    const seg = projectSegment(tail, anchor);
    if (!seg) continue;
    const [p0, p1] = seg;
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    if (len < 2) continue;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const headLen = Math.min(11, Math.max(6, len * 0.32));
    const headHalfW = headLen * 0.48;
    const headLeft: [number, number] = [p1[0] - ux * headLen + px * headHalfW, p1[1] - uy * headLen + py * headHalfW];
    const headRight: [number, number] = [p1[0] - ux * headLen - px * headHalfW, p1[1] - uy * headLen - py * headHalfW];
    arrows.push({
      id: load.id,
      start: p0,
      tip: p1,
      headLeft,
      headRight,
      label: `${Math.round(load.magnitudeN * 10) / 10} N`,
    });
  }

  return { arrows, supports };
}

export function FeaBoundaryOverlay(props: FeaBoundaryOverlayProps) {
  const { arrows, supports } = buildFeaBoundaryOverlayPrimitives(props);
  if (!arrows.length && !supports.length) return null;

  return (
    <g key="fea-boundary-overlay" data-fea-boundary-overlay="true" aria-label="FEA boundary conditions" pointerEvents="none">
      {supports.map(sup => {
        const [cx, cy] = sup.center;
        return (
          <g key={sup.key} data-fea-fixed-marker="true">
            <polygon
              points={`${cx},${cy - 7} ${cx - 7},${cy + 6} ${cx + 7},${cy + 6}`}
              fill="#10b981"
              fillOpacity={0.9}
              stroke="#0f172a"
              strokeWidth={1.6}
              strokeLinejoin="round"
            />
            <line x1={cx - 8} y1={cy + 8.5} x2={cx + 8} y2={cy + 8.5} stroke="#10b981" strokeWidth={2} strokeLinecap="round" />
          </g>
        );
      })}
      {arrows.map(arr => {
        const [x0, y0] = arr.start;
        const [x1, y1] = arr.tip;
        const [lx, ly] = arr.headLeft;
        const [rx, ry] = arr.headRight;
        return (
          <g key={arr.id} data-fea-load-arrow={arr.id}>
            <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#0f172a" strokeWidth={5} strokeLinecap="round" />
            <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#f97316" strokeWidth={2.8} strokeLinecap="round" />
            <polygon
              points={`${x1},${y1} ${lx},${ly} ${rx},${ry}`}
              fill="#f97316"
              stroke="#0f172a"
              strokeWidth={1.4}
              strokeLinejoin="round"
            />
            <text
              x={x0 + 6}
              y={y0 - 6}
              fill="#fed7aa"
              stroke="#0f172a"
              strokeWidth={3}
              paintOrder="stroke"
              fontSize={12}
              fontWeight={600}
            >
              {arr.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}
