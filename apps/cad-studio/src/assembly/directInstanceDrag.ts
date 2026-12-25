import { gizmoAxes, type Freedom, type FreedomAxes, type InstanceDrag } from '@barocss/cad-model/assembly';
import type { PartInstance } from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';

export type Axis3 = 0 | 1 | 2;

export interface DirectInstanceDragBasis {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly mmPerPx: number;
}

export interface DirectInstanceDragTarget {
  readonly instanceId: string;
  readonly origin: Vec3;
  readonly moveAxes: readonly Vec3[];
  readonly turnAxes: readonly Axis3[];
}

/** Minimum CSS pixel drag distance before direct body drag engages (prevents drift on clicks, Rule 4). */
export const DIRECT_INSTANCE_DRAG_DEADZONE_PX = 4;

function axis3ToVec3(axis: Axis3): Vec3 {
  if (axis === 0) return [1, 0, 0];
  if (axis === 1) return [0, 1, 0];
  return [0, 0, 1];
}

/**
 * Returns whether an assembly instance can be directly dragged in the 3D viewport
 * (not grounded, not pattern-generated, and has at least 1 translational or rotational DOF).
 */
export function resolveDirectInstanceDragTarget(
  instance: PartInstance | undefined,
  origin: Vec3,
  freedom: Freedom | undefined,
  freedomAxes: FreedomAxes | undefined,
): DirectInstanceDragTarget | null {
  if (!instance || instance.grounded || instance.pattern) return null;
  const axes = gizmoAxes(instance, freedom, freedomAxes);
  if (!axes || (axes.move.length === 0 && axes.turn.length === 0)) return null;
  const moveVecs: Vec3[] = axes.move.map(axis3ToVec3);
  return {
    instanceId: instance.id,
    origin,
    moveAxes: moveVecs,
    turnAxes: axes.turn,
  };
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function norm3(v: Vec3): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!(len > 1e-9)) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Projects a screen-space pointer delta `(dxPx, dyPx)` onto an assembly instance's allowed
 * solver DOF subspace (3D camera-plane translation for unconstrained parts, orthonormalized
 * nullspace projection for 1- or 2-DOF sliding mates, or rotational drag around the primary
 * hinge axis when only rotational DOF remains).
 */
export function projectDirectInstanceDrag(
  target: DirectInstanceDragTarget,
  dxPx: number,
  dyPx: number,
  basis: DirectInstanceDragBasis,
): InstanceDrag | null {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx) || !Number.isFinite(basis.mmPerPx)) return null;
  if (Math.hypot(dxPx, dyPx) < DIRECT_INSTANCE_DRAG_DEADZONE_PX) return null;

  const scale = Math.max(1e-6, basis.mmPerPx);
  const rawWorld: Vec3 = [
    basis.right[0] * (dxPx * scale) - basis.up[0] * (dyPx * scale),
    basis.right[1] * (dxPx * scale) - basis.up[1] * (dyPx * scale),
    basis.right[2] * (dxPx * scale) - basis.up[2] * (dyPx * scale),
  ];

  if (target.moveAxes.length >= 3) {
    return { kind: 'move', delta: rawWorld };
  }

  if (target.moveAxes.length > 0) {
    // Orthonormalize the allowed move axes (Gram-Schmidt) and project rawWorld onto the subspace.
    const ortho: Vec3[] = [];
    for (const rawAxis of target.moveAxes) {
      let ax: Vec3 = [...rawAxis];
      for (const prev of ortho) {
        const d = dot3(ax, prev);
        ax = [ax[0] - d * prev[0], ax[1] - d * prev[1], ax[2] - d * prev[2]];
      }
      const unit = norm3(ax);
      if (unit) ortho.push(unit);
    }
    if (ortho.length > 0) {
      let tx = 0, ty = 0, tz = 0;
      for (const u of ortho) {
        const proj = dot3(rawWorld, u);
        tx += proj * u[0];
        ty += proj * u[1];
        tz += proj * u[2];
      }
      return { kind: 'move', delta: [tx, ty, tz] };
    }
  }

  if (target.turnAxes.length > 0) {
    const axis = target.turnAxes[0]!;
    // Map horizontal/vertical drag cleanly to degrees (0.4° per CSS pixel).
    const degrees = (dxPx - dyPx * 0.5) * 0.4;
    return { kind: 'turn', axis, degrees, centre: target.origin };
  }

  return null;
}
