export interface SixDofAxisState {
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  ry: number;
  rz: number;
}

export type HidTransport = 'webhid' | 'tauri-native-hid' | 'none';

export interface SpaceMouseConfig {
  deadzone: number;
  translationSensitivity: number;
  rotationSensitivity: number;
}

export const DEFAULT_SPACE_MOUSE_CONFIG: SpaceMouseConfig = {
  deadzone: 0.05,
  translationSensitivity: 1.0,
  rotationSensitivity: 1.0,
};

function applyDeadzone(value: number, deadzone: number): number {
  if (!Number.isFinite(value) || Math.abs(value) <= deadzone) {
    return 0;
  }
  const sign = Math.sign(value);
  const clamped = Math.min(1, Math.abs(value));
  const scaled = (clamped - deadzone) / (1 - deadzone);
  return sign * scaled;
}

export function normalizeSixDofInput(
  raw: SixDofAxisState,
  config: SpaceMouseConfig = DEFAULT_SPACE_MOUSE_CONFIG,
): SixDofAxisState {
  return {
    tx: Number((applyDeadzone(raw.tx, config.deadzone) * config.translationSensitivity).toFixed(6)),
    ty: Number((applyDeadzone(raw.ty, config.deadzone) * config.translationSensitivity).toFixed(6)),
    tz: Number((applyDeadzone(raw.tz, config.deadzone) * config.translationSensitivity).toFixed(6)),
    rx: Number((applyDeadzone(raw.rx, config.deadzone) * config.rotationSensitivity).toFixed(6)),
    ry: Number((applyDeadzone(raw.ry, config.deadzone) * config.rotationSensitivity).toFixed(6)),
    rz: Number((applyDeadzone(raw.rz, config.deadzone) * config.rotationSensitivity).toFixed(6)),
  };
}

export function resolveHidTransport(env: { hasTauriNativeHid: boolean; hasWebHid: boolean }): HidTransport {
  if (env.hasTauriNativeHid) {
    return 'tauri-native-hid';
  }
  if (env.hasWebHid) {
    return 'webhid';
  }
  return 'none';
}

export function computeDynamicRotationPivot(
  hitPoint: [number, number, number] | null,
  fallbackTarget: [number, number, number],
): [number, number, number] {
  if (!hitPoint) {
    return [...fallbackTarget] as [number, number, number];
  }
  return [...hitPoint] as [number, number, number];
}

export function computeStylusSnapAperturePx(
  pressure: number,
  minAperturePx = 6,
  maxAperturePx = 22,
): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(pressure) ? pressure : 0.5));
  return Number((maxAperturePx - clamped * (maxAperturePx - minAperturePx)).toFixed(3));
}
