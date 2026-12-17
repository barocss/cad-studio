export type ParameterDisplayUnit = 'mm' | 'deg';

const ANGLE_TOKEN_RE = /(?:^|_)(angle|deg|rotation|tilt|twist|draft|bevel_angle)(?:$|_)/i;
const LENGTH_TOKEN_RE = /(?:^|_)(radius|rad|diameter|dia|length|len|width|height|depth|thickness|offset|pitch|bore|flange|wall|clearance)(?:$|_)/i;

export function inferParameterDisplayUnit(
  paramName: string,
  explicitUnit?: string | null,
): ParameterDisplayUnit {
  if (explicitUnit === 'mm' || explicitUnit === 'deg') {
    return explicitUnit;
  }
  const normalized = paramName.trim();
  if (LENGTH_TOKEN_RE.test(normalized)) return 'mm';
  if (ANGLE_TOKEN_RE.test(normalized)) return 'deg';
  return 'mm';
}
