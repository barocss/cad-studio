import { convexHull } from '@barocss/cad';

export function convexHullPositions(points: Float64Array): Float64Array {
  return convexHull(points).positions;
}
