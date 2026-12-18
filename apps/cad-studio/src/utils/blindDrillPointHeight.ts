export function blindDrillPointHeight(radius: number, pointAngle = 118): number {
  if (!Number.isFinite(radius) || radius <= 0) {
    throw new RangeError(`blindDrillPointHeight: radius must be positive finite, got ${radius}`);
  }
  if (!Number.isFinite(pointAngle) || pointAngle <= 0 || pointAngle >= 180) {
    throw new RangeError(`blindDrillPointHeight: pointAngle must be in (0, 180), got ${pointAngle}`);
  }
  return radius / Math.tan(((pointAngle / 2) * Math.PI) / 180);
}
