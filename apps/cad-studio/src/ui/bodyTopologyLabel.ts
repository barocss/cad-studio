import type { BodyResult } from '@barocss/cad-model/engine';

type TopologyTranslate = (key: 'topology.solid' | 'topology.mesh' | 'topology.surface' | 'topology.openSurface' | 'topology.mixed' | 'topology.pointCloud' | 'topology.unknown') => string;
type Body = Pick<BodyResult, 'topology'> & { family?: BodyResult['family'] };
export function bodyTopologyLabel(body: Body, t?: TopologyTranslate): string {
  if (body.family === 'point-cloud') return t ? t('topology.pointCloud') : 'Point cloud';
  if (body.family === 'faceted') return t ? t('topology.mesh') : 'Mesh';
  const topo = body.topology;
  if (!topo || topo.kind === 'unknown') return t ? t('topology.unknown') : 'Body · topology unknown';
  if (topo.kind === 'solid') return t ? t('topology.solid') : 'Solid';
  if (topo.kind === 'mixed') return t ? t('topology.mixed') : 'Mixed solid/surface body';
  return topo.openShells ? (t ? t('topology.openSurface') : 'Open surface') : (t ? t('topology.surface') : 'Surface');
}
export function bodyTopologyCounts(bodies: readonly Body[]): string {
  const counts = new Map<string, number>();
  for (const body of bodies) { const label = bodyTopologyLabel(body).toLowerCase(); counts.set(label, (counts.get(label) ?? 0) + 1); }
  return counts.size ? [...counts].map(([label, count]) => `${count} ${count === 1 ? label : label === 'mesh' ? 'meshes' : label === 'body · topology unknown' ? 'bodies · topology unknown' : label === 'mixed solid/surface body' ? 'mixed solid/surface bodies' : label + 's'}`).join(' · ') : '0 bodies';
}
export function nativeBoundaryLabel(
  body: Body,
  t?: (key: 'inspector.body.nativeBoundaries' | 'inspector.body.nativeBoundariesUnknown', vars?: Record<string, string | number>) => string,
): string {
  if (body.topology?.boundaryEdges == null) {
    return t ? t('inspector.body.nativeBoundariesUnknown') : 'Native boundary count unknown';
  }
  return t
    ? t('inspector.body.nativeBoundaries', { count: body.topology.boundaryEdges })
    : `${body.topology.boundaryEdges} native boundary edges`;
}
