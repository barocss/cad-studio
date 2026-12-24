import { curveDomain, evaluateCurve, type Brep, type Curve } from '@barocss/cad';
import { bodyNodeOf, featureId, isConstructionPlaneNode, parentsOf, prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { partBreps, type Vec3 } from '@barocss/cad-model/engine';

const brepCache = new WeakMap<StudioDoc, Map<string, Brep>>();

function addPartBreps(doc: StudioDoc, targetDoc: StudioDoc, map: Map<string, Brep>) {
  for (const item of partBreps(targetDoc)) {
    const ref = bodyNodeOf(doc.nodes, item.key);
    const feature = ref ? featureId(doc.nodes, ref.node) : item.key;
    const outId = ref?.side === 'negative' ? `${feature}/0`
      : ref?.side === 'positive' ? `${feature}/1`
        : ref?.side.startsWith('part') ? `${feature}/${ref.side.slice(4)}`
          : feature;
    if (!map.has(outId)) map.set(outId, item.brep);
    if (!map.has(feature)) map.set(feature, item.brep);
    if (!map.has(item.key)) map.set(item.key, item.brep);
  }
}

export function brepsForDoc(doc: StudioDoc): Map<string, Brep> {
  const cached = brepCache.get(doc);
  if (cached) return cached;
  const map = new Map<string, Brep>();
  try {
    addPartBreps(doc, doc, map);
    // Recover earlier solids consumed by downstream holes, fillets, or booleans.
    for (let i = 0; i < doc.nodes.length; i++) {
      const node = doc.nodes[i];
      if (!node || !isConstructionPlaneNode(node) || node.suppressed) continue;
      if (parentsOf(node).some(dep => !map.has(featureId(doc.nodes, dep)))) {
        try { addPartBreps(doc, prefixDoc(doc, i), map); } catch { /* skip broken prefix */ }
      }
    }
  } catch {
    // Ignore evaluation errors during transient edits.
  }
  brepCache.set(doc, map);
  return map;
}

export function sampleCurvePolyline(curve: Curve, samples = 72): Vec3[] {
  try {
    const [u0, u1] = curveDomain(curve);
    const pts: Vec3[] = [];
    for (let i = 0; i <= samples; i++) {
      const u = u0 + ((u1 - u0) * i) / samples;
      const p = evaluateCurve(curve, u);
      pts.push([p[0], p[1], p[2]]);
    }
    return pts;
  } catch {
    return [];
  }
}
