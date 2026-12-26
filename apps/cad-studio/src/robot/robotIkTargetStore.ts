import type { Vec3 } from '@barocss/cad-model/engine';
import type { TransformGizmo } from '../viewport/gizmo';
import { createValueStore } from '../state/valueStore';

export interface RobotIkGizmoTargetState {
  readonly active: boolean;
  readonly origin: Vec3;
  readonly targetLabel: string;
  readonly onMove: ((nextOrigin: Vec3, done: boolean) => void) | null;
  readonly onCancel: (() => void) | null;
}

const INACTIVE_STATE: RobotIkGizmoTargetState = Object.freeze({
  active: false,
  origin: [0, 0, 0] as Vec3,
  targetLabel: '',
  onMove: null,
  onCancel: null,
});

/**
 * Lightweight store bridging the Robotics TCP IK panel (`RobotTcpIkEditor`) with the
 * viewport's native 3D `TransformGizmo` pipeline (#1719).
 */
export const robotIkTargetStore = createValueStore<RobotIkGizmoTargetState>(INACTIVE_STATE);

export function publishRobotIkTarget(next: RobotIkGizmoTargetState): void {
  robotIkTargetStore.set(next);
}

export function clearRobotIkTarget(): void {
  robotIkTargetStore.set(INACTIVE_STATE);
}

/**
 * Builds a Studio-native 3D XYZ translation gizmo at the live IK target `[x, y, z]`.
 * Delta-based tracking + `TransformGizmo`'s built-in 3–4px CSS deadzone guarantee
 * zero drift on clicks and clean Escape rollback (`AGENTS.md` Rule 4).
 */
export function buildRobotIkTransformGizmo(
  state: RobotIkGizmoTargetState,
): TransformGizmo | null {
  if (!state.active || !state.onMove) return null;
  const [ox, oy, oz] = state.origin;
  if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return null;

  let startOrigin: Vec3 | null = null;
  const onMove = state.onMove;
  const onCancel = state.onCancel;

  return {
    origin: [ox, oy, oz],
    move: [0, 1, 2],
    cancelOnEscape: true,
    onCancel: () => {
      startOrigin = null;
      onCancel?.();
    },
    onMove: (delta, done) => {
      if (!startOrigin) startOrigin = [ox, oy, oz];
      const nextOrigin: Vec3 = [
        Number((startOrigin[0] + delta[0]).toFixed(2)),
        Number((startOrigin[1] + delta[1]).toFixed(2)),
        Number((startOrigin[2] + delta[2]).toFixed(2)),
      ];
      onMove(nextOrigin, done);
      if (done) startOrigin = null;
      return [
        nextOrigin[0] - (startOrigin ? startOrigin[0] : ox),
        nextOrigin[1] - (startOrigin ? startOrigin[1] : oy),
        nextOrigin[2] - (startOrigin ? startOrigin[2] : oz),
      ];
    },
  };
}
