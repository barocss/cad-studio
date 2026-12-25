import { featureId, featureLabel, parentsOf, prefixDoc, remapRegisteredNodeRefs, usesOf, type ModelNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { freshPartId, revisionOf } from '@barocss/cad-model/assembly';
import { nextInstanceId } from '@barocss/cad-model/assembly/takenIds';
import { partSnapshot, type BodyResult } from '@barocss/cad-model/engine';
import { refOf } from '@barocss/cad-model/app';
import { computeNonOverlappingInsertPosition } from '../app/studioPartInsertion';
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

/**
 * Collect the full transitive feature dependency closure of `startIndex`, including cross-body
 * `usesOf` references (e.g. `worm.mesh.gear`, `gear.mesh.gear`, `rack.mesh.gear`, `bearing.shaft`,
 * `oring.gland`, `belt.wheels`, `gusset.frame`).
 */
export function collectBodyUsesIndices(nodes: StudioDoc['nodes'], startIndex: number): Set<number> {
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
    for (const depIdx of usesOf(node, nodes)) {
      if (depIdx >= 0 && depIdx < nodes.length && !seen.has(depIdx)) {
        seen.add(depIdx);
        stack.push(depIdx);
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
  if (isRecord(out.mesh) && typeof (out.mesh as Record<string, unknown>).gear === 'number') {
    out.mesh = { ...(out.mesh as Record<string, unknown>), gear: map((out.mesh as Record<string, unknown>).gear as number) };
  }
  if (isRecord(out.on)) {
    const onObj = out.on as Record<string, unknown>;
    if (typeof onObj.gusset === 'number') {
      out.on = { ...onObj, gusset: map(onObj.gusset) };
    } else if (typeof onObj.cap === 'number') {
      out.on = { ...onObj, cap: map(onObj.cap) };
    }
  }
  if (Array.isArray(out.trims)) {
    out.trims = out.trims.map((tr) =>
      isRecord(tr) && isRecord(tr.body) && typeof (tr.body as Record<string, unknown>).node === 'number'
        ? { ...tr, body: remapBodyRef(tr.body, map) }
        : tr,
    );
  }
  if (isRecord(out.target) && isRecord((out.target as Record<string, unknown>).body)) {
    const tgt = out.target as Record<string, unknown>;
    out.target = { ...tgt, body: remapBodyRef(tgt.body, map) };
  }
  return out as unknown as ModelNode;
}

function buildClosureSubdoc(
  baseDoc: StudioDoc,
  nodes: StudioDoc['nodes'],
  included: ReadonlySet<number>,
  nodeIdx: number,
  useFullUses: boolean,
): { readonly doc: StudioDoc; readonly targetIdx: number } {
  const kept = [...included].sort((a, b) => a - b);
  if (kept.length === nodes.length) {
    return { doc: baseDoc, targetIdx: nodeIdx };
  }

  const oldToNew = new Map<number, number>();
  kept.forEach((oldIdx, newIdx) => oldToNew.set(oldIdx, newIdx));
  const mapIdx = (oldIdx: number) => oldToNew.get(oldIdx) ?? oldIdx;

  const remapped: ModelNode[] = [];
  let exactRemap = true;
  for (const oldIdx of kept) {
    const original = nodes[oldIdx]!;
    const nextNode = remapNodeIndices(original, mapIdx);
    const expectedDeps = (useFullUses ? usesOf(original, nodes) : parentsOf(original)).map(mapIdx).sort((a, b) => a - b);
    const actualDeps = (useFullUses ? usesOf(nextNode, remapped) : parentsOf(nextNode)).slice().sort((a, b) => a - b);
    if (
      expectedDeps.length !== actualDeps.length ||
      expectedDeps.some((p, i) => p !== actualDeps[i])
    ) {
      exactRemap = false;
      break;
    }
    remapped.push(nextNode);
  }
  if (exactRemap && remapped.length > 0) {
    return {
      doc: { ...baseDoc, nodes: remapped },
      targetIdx: oldToNew.get(nodeIdx) ?? remapped.length - 1,
    };
  }

  // Fallback for exotic node kinds with custom index fields: preserve original indices while
  // suppressing unrelated solids so they never create duplicate overlapping bodies.
  const prefix = nodes.slice(0, nodeIdx + 1).map((n, i) =>
    included.has(i) ? n : ({ ...n, suppressed: true } as ModelNode),
  );
  return { doc: { ...baseDoc, nodes: prefix }, targetIdx: nodeIdx };
}

/**
 * Extracts a standalone single-part `StudioDoc` containing only the feature dependency closure of
 * `nodeIdx` (instead of `doc.nodes.slice(0, nodeIdx + 1)` which duplicated earlier unrelated solids
 * into every subsequent instance and caused overlapping raycast picks in Step 2 of Add mate, #722).
 *
 * When the target body depends on another solid body via `usesOf` (e.g., `worm.mesh.gear`,
 * `rack.mesh.gear`, `gear.mesh.gear`, `bearing.shaft`, `oring.gland`), slicing to `parentsOf` alone
 * drops the required upstream feature (`mesh.gear: no earlier feature`), while keeping both nodes
 * would duplicate the sibling solid inside the single-body instance. In that case, we evaluate the
 * minimal `usesOf` closure and isolate ONLY the target body's exact lossless B-Rep into a
 * single-node `base-feature` document (#1822).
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
  const usesAncestors = collectBodyUsesIndices(doc.nodes, nodeIdx);
  let hasExternalUses = false;
  for (const idx of usesAncestors) {
    if (!ancestors.has(idx)) {
      hasExternalUses = true;
      break;
    }
  }

  if (hasExternalUses) {
    const { doc: closureDoc, targetIdx } = buildClosureSubdoc(baseDoc, doc.nodes, usesAncestors, nodeIdx, true);
    try {
      const snapshot = partSnapshot(closureDoc);
      const targetFid = featureId(closureDoc.nodes, targetIdx);
      const targetOutput =
        snapshot.outputs.find(o => o.id === targetFid)
        ?? snapshot.outputs.find(o => o.feature === targetFid);
      if (targetOutput?.brep) {
        const targetNode = doc.nodes[nodeIdx];
        const explicitName = targetNode && 'name' in targetNode && typeof targetNode.name === 'string' && targetNode.name.trim()
          ? targetNode.name.trim()
          : '';
        let rawLabel = explicitName;
        if (!rawLabel && targetNode) {
          try {
            rawLabel = unwrapBaseFeatureName(featureLabel(targetNode, nodeIdx, doc.nodes));
          } catch {
            rawLabel = '';
          }
        }
        const baseNode: ModelNode = {
          id: 'n0',
          kind: 'base-feature',
          name: rawLabel || 'Body',
          brep: targetOutput.brep,
          units: 'mm',
        };
        return {
          ...baseDoc,
          nodes: [baseNode],
          outputs: { b0: { node: 0, side: 'solid' } },
          nextId: 1,
        };
      }
    } catch {
      // Preserve the dependency-closed subdoc so downstream validation reports the real kernel error
      // instead of a spurious "no earlier feature" error.
    }
    return closureDoc;
  }

  if (ancestors.size === 1) {
    const only = doc.nodes[nodeIdx];
    return { ...baseDoc, nodes: only ? [only] : [] };
  }
  return buildClosureSubdoc(baseDoc, doc.nodes, ancestors, nodeIdx, false).doc;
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

export interface PartStudioBodyChoice {
  readonly bodyKey: string;
  readonly nodeIndex: number;
  readonly label: string;
}

/**
 * Lists the distinct output bodies of a Part Studio document so multi-body Part Studios can be
 * inserted body-by-body or split into independent assembly instances (#1624).
 */
export function listPartStudioBodies(partDoc: StudioDoc, partTitle = ''): readonly PartStudioBodyChoice[] {
  if (!partDoc.nodes || partDoc.nodes.length === 0) return [];
  const rawOutputs = Object.keys(partDoc.outputs ?? {}).length > 0
    ? partDoc.outputs
    : prefixDoc(partDoc, partDoc.nodes.length).outputs;
  const seenNodes = new Set<number>();
  const choices: PartStudioBodyChoice[] = [];
  const fallbackBase = partTitle.trim() || 'Body';
  let idx = 0;
  for (const [bodyKey, ref] of Object.entries(rawOutputs)) {
    if (!ref || !Number.isInteger(ref.node) || ref.node < 0 || ref.node >= partDoc.nodes.length) continue;
    const node = partDoc.nodes[ref.node];
    if (!node || node.suppressed || seenNodes.has(ref.node)) continue;
    seenNodes.add(ref.node);
    idx += 1;
    const customName = partDoc.bodies?.[bodyKey]?.name?.trim();
    const explicitNodeName = 'name' in node && typeof node.name === 'string' ? node.name.trim() : '';
    let featureName = '';
    try {
      featureName = unwrapBaseFeatureName(featureLabel(node, ref.node, partDoc.nodes));
    } catch {
      featureName = '';
    }
    const label = customName || explicitNodeName || featureName || `${fallbackBase} #${idx}`;
    choices.push({ bodyKey, nodeIndex: ref.node, label });
  }
  return choices;
}

/**
 * Builds an independent `PartInstance` containing ONLY the single body's dependency closure from
 * a multi-body Part Studio document (#1624).
 */
export function buildSingleBodyPartInstance(
  partDoc: StudioDoc,
  partTitle: string,
  body: PartStudioBodyChoice,
  targetAssemblyDoc: StudioDoc,
  options?: { readonly position?: [number, number, number] },
): PartInstance | null {
  if (!partDoc.nodes || body.nodeIndex < 0 || body.nodeIndex >= partDoc.nodes.length) return null;
  const singleDoc = extractBodyDoc(partDoc, body.nodeIndex);
  if (singleDoc.nodes.length === 0) return null;
  const baseName = partTitle.trim() || 'Part 1';
  const position = options?.position ?? computeNonOverlappingInsertPosition({
    rootBodies: [],
    instanceBodies: new Map(),
    existingInstances: targetAssemblyDoc.instances ?? [],
  });
  return {
    id: nextInstanceId(targetAssemblyDoc, 'inst'),
    name: `${baseName} · ${body.label}`,
    doc: singleDoc,
    position,
    rotation: [0, 0, 0],
    part: {
      id: freshPartId(targetAssemblyDoc),
      rev: revisionOf(singleDoc),
      source: `workspace:${baseName}#${body.bodyKey}`,
    },
  };
}

/**
 * Splits a multi-body Part Studio into independent `PartInstance` entries (one per body),
 * preserving their relative design coordinates while offsetting the group when the target
 * assembly already contains instances (#1624).
 */
export function buildSplitBodyPartInstances(
  partDoc: StudioDoc,
  partTitle: string,
  bodies: readonly PartStudioBodyChoice[],
  targetAssemblyDoc: StudioDoc,
): PartInstance[] {
  if (bodies.length === 0) return [];
  const hasExisting = (targetAssemblyDoc.instances?.length ?? 0) > 0;
  const groupOffset: [number, number, number] = hasExisting
    ? computeNonOverlappingInsertPosition({
        rootBodies: [],
        instanceBodies: new Map(),
        existingInstances: targetAssemblyDoc.instances ?? [],
      })
    : [0, 0, 0];
  let workingDoc = targetAssemblyDoc;
  const created: PartInstance[] = [];
  for (const body of bodies) {
    const inst = buildSingleBodyPartInstance(partDoc, partTitle, body, workingDoc, {
      position: [...groupOffset] as [number, number, number],
    });
    if (!inst) continue;
    created.push(inst);
    workingDoc = { ...workingDoc, instances: [...(workingDoc.instances ?? []), inst] };
  }
  return created;
}
