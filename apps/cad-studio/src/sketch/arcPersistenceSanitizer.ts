export interface SketchPoint2D {
  x: number;
  y: number;
}

export interface PersistedArcPrimitive {
  id: string;
  kind: 'arc-3pt' | 'arc-center';
  start: SketchPoint2D;
  mid?: SketchPoint2D;
  end: SketchPoint2D;
  center?: SketchPoint2D;
  radius?: number;
}

function isFinitePoint(pt: SketchPoint2D | undefined): pt is SketchPoint2D {
  return Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

function dist(a: SketchPoint2D, b: SketchPoint2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalizeArcsForPersistence(
  arcs: readonly PersistedArcPrimitive[],
): PersistedArcPrimitive[] {
  const result: PersistedArcPrimitive[] = [];

  for (const arc of arcs) {
    if (!arc || !arc.id.trim()) continue;
    if (!isFinitePoint(arc.start) || !isFinitePoint(arc.end)) continue;

    if (arc.kind === 'arc-3pt') {
      if (!isFinitePoint(arc.mid)) continue;
      if (dist(arc.start, arc.mid) <= 1e-6 || dist(arc.mid, arc.end) <= 1e-6) continue;
      result.push({
        id: arc.id.trim(),
        kind: 'arc-3pt',
        start: { ...arc.start },
        mid: { ...arc.mid },
        end: { ...arc.end },
        ...(isFinitePoint(arc.center) ? { center: { ...arc.center } } : {}),
        ...(typeof arc.radius === 'number' && Number.isFinite(arc.radius) && arc.radius > 0
          ? { radius: arc.radius }
          : {}),
      });
      continue;
    }

    if (
      isFinitePoint(arc.center) &&
      typeof arc.radius === 'number' &&
      Number.isFinite(arc.radius) &&
      arc.radius > 0
    ) {
      result.push({
        id: arc.id.trim(),
        kind: 'arc-center',
        start: { ...arc.start },
        end: { ...arc.end },
        center: { ...arc.center },
        radius: arc.radius,
      });
    }
  }

  return result;
}
