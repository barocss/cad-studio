import { useEffect, useState, type MutableRefObject } from 'react';
import { fmt } from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';
import { mmToDisplayUnit, normalizeLengthUnit } from '../app/lengthUnitFormat';
/** The pointer's point to 0.1 mm or 0.01 in (it renders again only when that text changes). */
export function CursorReadout({ sink, units }: { sink: MutableRefObject<((p: Vec3 | null) => void) | null>; units?: 'mm' | 'inch' }) {
  const [point, setPoint] = useState<Vec3 | null>(null);
  useEffect(() => {
    sink.current = p => setPoint(p);
    return () => { sink.current = null; };
  }, [sink]);
  if (!point) return null;
  const u = normalizeLengthUnit(units);
  const scale = u === 'in' ? 100 : 10;
  const coords = point.map(v => fmt(Math.round(mmToDisplayUnit(v, u) * scale) / scale)).join(', ');
  return <> · {coords} {u}</>;
}

