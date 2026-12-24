import type { LinkInertia } from '@barocss/cad-model/robot';
import type { OverlayDrawing } from './overlayDrawing';

export interface RobotComOverlayLabel {
  readonly text: string;
  readonly at: readonly [number, number, number];
}

const CROSSHAIR_HALF_MM = 8;
const RING_RADIUS_MM = 3.5;

/**
 * Builds 3D Center-of-Mass (CoM) crosshair + diamond ring markers for each robot link
 * in world coordinates (mm) for WebGPU, WebGL2, and CPU viewports (#1526).
 */
export function buildRobotComOverlayDrawings(
  links: readonly LinkInertia[] | undefined | null,
  enabled: boolean,
): OverlayDrawing[] {
  if (!enabled || !links?.length) return [];
  const axisSegs: number[] = [];
  const ringSegs: number[] = [];

  for (const link of links) {
    if (!Number.isFinite(link.massKg) || !(link.massKg > 0)) continue;
    if (link.comM.some(v => !Number.isFinite(v))) continue;
    const cx = link.comM[0]! * 1000;
    const cy = link.comM[1]! * 1000;
    const cz = link.comM[2]! * 1000;
    const h = CROSSHAIR_HALF_MM;
    const r = RING_RADIUS_MM;

    // 3D XYZ crosshair through CoM
    axisSegs.push(
      cx - h, cy, cz, cx + h, cy, cz,
      cx, cy - h, cz, cx, cy + h, cz,
      cx, cy, cz - h, cx, cy, cz + h,
    );

    // Octahedral diamond rings around CoM in XY, XZ, YZ planes
    ringSegs.push(
      // XY diamond
      cx + r, cy, cz, cx, cy + r, cz,
      cx, cy + r, cz, cx - r, cy, cz,
      cx - r, cy, cz, cx, cy - r, cz,
      cx, cy - r, cz, cx + r, cy, cz,
      // XZ diamond
      cx + r, cy, cz, cx, cy, cz + r,
      cx, cy, cz + r, cx - r, cy, cz,
      cx - r, cy, cz, cx, cy, cz - r,
      cx, cy, cz - r, cx + r, cy, cz,
      // YZ diamond
      cx, cy + r, cz, cx, cy, cz + r,
      cx, cy, cz + r, cx, cy - r, cz,
      cx, cy - r, cz, cx, cy, cz - r,
      cx, cy, cz - r, cx, cy + r, cz,
    );
  }

  if (axisSegs.length === 0) return [];
  return [
    {
      name: 'robot-com-crosshairs',
      topology: 'lines',
      positions: new Float32Array(axisSegs),
      color: [0.98, 0.72, 0.16],
      opacity: 0.98,
      width: 2.2,
    },
    {
      name: 'robot-com-rings',
      topology: 'lines',
      positions: new Float32Array(ringSegs),
      color: [0.22, 0.85, 0.96],
      opacity: 0.92,
      width: 1.6,
    },
  ];
}

/**
 * Builds 3D projected labels for each robot link's Center of Mass (CoM) in world mm (#1526).
 */
export function buildRobotComOverlayLabels(
  links: readonly LinkInertia[] | undefined | null,
  enabled: boolean,
  nameOf: (linkId: string) => string,
): RobotComOverlayLabel[] {
  if (!enabled || !links?.length) return [];
  const out: RobotComOverlayLabel[] = [];
  for (const link of links) {
    if (!Number.isFinite(link.massKg) || !(link.massKg > 0)) continue;
    if (link.comM.some(v => !Number.isFinite(v))) continue;
    const cx = link.comM[0]! * 1000;
    const cy = link.comM[1]! * 1000;
    const cz = link.comM[2]! * 1000;
    const massG = Math.round(link.massKg * 10000) / 10;
    out.push({
      text: `CoM · ${nameOf(link.link)} (${massG} g)`,
      at: [cx, cy, cz + CROSSHAIR_HALF_MM + 1.5],
    });
  }
  return out;
}
