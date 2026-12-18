import { featureLabel, parentsOf, remapRegisteredNodeRefs, type ModelNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { refOf } from '@barocss/cad-model/app';
import { unwrapBaseFeatureName } from './bodyToPartConversion';

/** Collect the transitive ancestor feature indices needed to evaluate `startIndex`. */
export function collectBodyAncestorIndices(nodes: StudioDoc['nodes'], startIndex: number): Set<number> {
  const seen = new Set<number>();
  const stack: number[] = [];
  if (Number.isInteger(startIndex) && startIndex >= 0 && startIndex < nodes.length) {
    seen.add(startIndex);
    stack.push(startIndex);
  }
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const node = nodes[idx];
    if (!node) continue;
    for (const parentIdx of parentsOf(node)) {
      if (parentIdx >= 0 && parentIdx < nodes.length && !seen.has(parentIdx)) {
        seen.add(parentIdx);
        stack.push(parentIdx);
      }
    }
  }
  return seen;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function remapBodyRef(v: unknown, map: (old: number) => number): unknown {
  if (!isRecord(v) || typeof v.node !== 'number') return v;
  return { ...v, node: map(v.node) };
}

function remapBoundary(v: unknown, map: (old: number) => number): unknown {
  if (!isRecord(v)) return v;
  const out: Record<string, unknown> = { ...v };
  if (typeof out.planeRef === 'number') out.planeRef = map(out.planeRef);
  if (typeof out.constructPoint === 'number') out.constructPoint = map(out.constructPoint);
  else if (isRecord(out.constructPoint) && typeof out.constructPoint.node === 'number') {
    out.constructPoint = { ...out.constructPoint, node: map(out.constructPoint.node) };
  }
  if (isRecord(out.target) && typeof out.target.node === 'number') {
    out.target = remapBodyRef(out.target, map);
  }
  return out;
}

/**
 * Rewrites node-index references inside `node` through `map` using only public `@barocss/cad-model/doc`
 * APIs so extracted single-body documents stay compact and dependency-isolated.
 */
function remapNodeIndices(node: ModelNode, map: (old: number) => number): ModelNode {
  const registered = remapRegisteredNodeRefs(node, map);
  if (registered) return registered;
  const out: Record<string, unknown> = { ...(node as unknown as Record<string, unknown>) };

  for (const key of ['sketch', 'sourceSketch', 'cellSketch', 'boundarySketch', 'planeRef', 'profile', 'rail', 'curveNode', 'pathNode', 'sketchA', 'sketchB', 'shaft', 'housing', 'hub', 'gland', 'opening', 'frame'] as const) {
    if (typeof out[key] === 'number') out[key] = map(out[key] as number);
  }
  if (out.kind === 'surface-sweep' && typeof out.path === 'number') {
    out.path = map(out.path);
  }
  for (const key of ['parent', 'left', 'right', 'tool', 'target', 'addTo', 'plateA', 'plateB', 'on'] as const) {
    if (isRecord(out[key]) && typeof (out[key] as Record<string, unknown>).node === 'number') {
      out[key] = remapBodyRef(out[key], map);
    }
  }
  if (isRecord(out.source)) {
    const src = out.source as Record<string, unknown>;
    if (typeof src.node === 'number') out.source = remapBodyRef(src, map);
    else if (typeof src.sketch === 'number') out.source = { ...src, sketch: map(src.sketch) };
    else if (typeof src.skeleton === 'number') out.source = { ...src, skeleton: map(src.skeleton) };
    else if (typeof src.planeRef === 'number') out.source = { ...src, planeRef: map(src.planeRef) };
    else if (isRecord(src.parent) && typeof src.parent.node === 'number') out.source = { ...src, parent: remapBodyRef(src.parent, map) };
  }
  if (out.fromObject !== undefined) out.fromObject = remapBoundary(out.fromObject, map);
  if (out.to !== undefined) out.to = remapBoundary(out.to, map);
  if (isRecord(out.toObject)) {
    const toObj = out.toObject as Record<string, unknown>;
    if (isRecord(toObj.target) && typeof toObj.target.node === 'number') {
      out.toObject = { ...toObj, target: remapBodyRef(toObj.target, map) };
    } else if (typeof toObj.planeRef === 'number') {
      out.toObject = { ...toObj, planeRef: map(toObj.planeRef) };
    }
  }
  if (Array.isArray(out.sections)) {
    out.sections = out.sections.map((s) =>
      typeof s === 'number'
        ? map(s)
        : isRecord(s) && typeof s.sketch === 'number'
          ? { ...s, sketch: map(s.sketch) }
          : s,
    );
  }
  for (const listKey of ['sketches', 'views', 'from', 'wheels'] as const) {
    if (Array.isArray(out[listKey]) && (out[listKey] as unknown[]).every((v) => typeof v === 'number')) {
      out[listKey] = (out[listKey] as number[]).map(map);
    }
  }
  if (Array.isArray(out.targets)) {
    out.targets = out.targets.map((t) => remapBodyRef(t, map));
  }
  if (isRecord(out.target) && isRecord((out.target as Record<string, unknown>).body)) {
    const tgt = out.target as Record<string, unknown>;
    out.target = { ...tgt, body: remapBodyRef(tgt.body, map) };
  }
  return out as unknown as ModelNode;
}

/**
 * Extracts a standalone single-part `StudioDoc` containing only the feature dependency closure of
 * `nodeIdx` (instead of `doc.nodes.slice(0, nodeIdx + 1)` which duplicated earlier unrelated solids
 * into every subsequent instance and caused overlapping raycast picks in Step 2 of Add mate, #722).
 */
export function extractBodyDoc(doc: StudioDoc, nodeIdx: number): StudioDoc {
  const baseDoc: StudioDoc = {
    format: doc.format,
    schema: doc.schema,
    units: doc.units,
    parameters: { ...doc.parameters },
    nodes: doc.nodes,
    outputs: {},
  };
  const ancestors = collectBodyAncestorIndices(doc.nodes, nodeIdx);
  if (ancestors.size === 0) {
    return { ...baseDoc, nodes: doc.nodes.slice(0, nodeIdx + 1) };
  }
  if (ancestors.size === 1) {
    const only = doc.nodes[nodeIdx];
    return { ...baseDoc, nodes: only ? [only] : [] };
  }
  const kept = [...ancestors].sort((a, b) => a - b);
  if (kept.length === doc.nodes.length) return baseDoc;

  const oldToNew = new Map<number, number>();
  kept.forEach((oldIdx, newIdx) => oldToNew.set(oldIdx, newIdx));
  const mapIdx = (oldIdx: number) => oldToNew.get(oldIdx) ?? oldIdx;

  const remapped: ModelNode[] = [];
  let exactRemap = true;
  for (const oldIdx of kept) {
    const original = doc.nodes[oldIdx]!;
    const nextNode = remapNodeIndices(original, mapIdx);
    const expectedParents = parentsOf(original).map(mapIdx).sort((a, b) => a - b);
    const actualParents = parentsOf(nextNode).slice().sort((a, b) => a - b);
    if (
      expectedParents.length !== actualParents.length ||
      expectedParents.some((p, i) => p !== actualParents[i])
    ) {
      exactRemap = false;
      break;
    }
    remapped.push(nextNode);
  }
  if (exactRemap && remapped.length > 0) {
    return { ...baseDoc, nodes: remapped };
  }

  // Fallback for exotic node kinds with custom index fields: preserve original indices while
  // suppressing unrelated solids so they never create duplicate overlapping bodies.
  const prefix = doc.nodes.slice(0, nodeIdx + 1).map((n, i) =>
    ancestors.has(i) ? n : ({ ...n, suppressed: true } as ModelNode),
  );
  return { ...baseDoc, nodes: prefix };
}

/**
 * Converts root multi-body solids into individual assembly `PartInstance` occurrences without
 * overlapping geometry across instances (#541, #722).
 */
export function convertBodiesToInstances(doc: StudioDoc, bodies: readonly BodyResult[]): PartInstance[] {
  return bodies.map((body, idx) => {
    const nodeIdx = refOf(body).node;
    const node = doc.nodes[nodeIdx];
    const explicitName = node && 'name' in node && typeof node.name === 'string' && node.name.trim()
      ? node.name.trim()
      : null;
    const rawLabel = explicitName || (node ? featureLabel(node, nodeIdx, doc.nodes) : '') || `Part ${idx + 1}`;
    const label = unwrapBaseFeatureName(rawLabel) || `Part ${idx + 1}`;
    return {
      id: `inst${idx + 1}`,
      name: label,
      doc: extractBodyDoc(doc, nodeIdx),
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      ...(idx === 0 ? { grounded: true as const } : {}),
    };
  });
}
