export interface Point2D {
  x: number;
  y: number;
}

export interface PolygonGeometry {
  sides: number;
  radiusMm: number;
  vertices: Point2D[];
  closed: true;
}

export function buildRegularPolygon(
  center: Point2D,
  circumscribedPoint: Point2D,
  sides: number = 6,
): PolygonGeometry {
  const safeSides = Math.max(3, Math.floor(Number.isFinite(sides) ? sides : 6));
  const dx = circumscribedPoint.x - center.x;
  const dy = circumscribedPoint.y - center.y;
  const radiusMm = Math.hypot(dx, dy);
  const startAngle = Math.atan2(dy, dx);

  const vertices: Point2D[] = [];
  for (let i = 0; i < safeSides; i += 1) {
    const theta = startAngle + (2 * Math.PI * i) / safeSides;
    vertices.push({
      x: center.x + radiusMm * Math.cos(theta),
      y: center.y + radiusMm * Math.sin(theta),
    });
  }

  return {
    sides: safeSides,
    radiusMm,
    vertices,
    closed: true,
  };
}
