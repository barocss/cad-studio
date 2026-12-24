import { prefixDoc, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateConstructionPlaneNode, partBreps } from '@barocss/cad-model/engine';
import { currentPocketSketch, resolveAssociativeSketch, resolveFitMeshSectionSketch } from '@barocss/cad-model/engine';
import { profileRings } from '@barocss/cad-model/app/profiles';
import { isRefusal } from '@barocss/cad-model/engine';
import { resolveSketchNodeWithProjectedRefs } from '../sketch/associativeProjection';

type Profile = {
  rings: ReturnType<typeof profileRings>;
  outerCount: number;
  canPickRegion: boolean;
  /** Parallel to `rings`: true for closed profile loops, false for open paths (#445). */
  ringClosed: readonly boolean[];
};

const OPEN_SKETCH_PROFILE_KINDS: ReadonlySet<string> = Object.freeze(
  new Set(['arc', 'spline', 'bezier', 'equation']),
);

function isSketchEntryOpen(entry: { profile?: string; closed?: boolean } | undefined): boolean {
  if (!entry) return false;
  if (entry.profile === 'polygon' && entry.closed === false) return true;
  if (typeof entry.profile === 'string' && OPEN_SKETCH_PROFILE_KINDS.has(entry.profile)) return true;
  return false;
}

function buildRingClosedFlags(
  node: SketchNode | Extract<StudioDoc['nodes'][number], { kind: 'driven-sketch' }> | undefined,
  ringCount: number,
): readonly boolean[] {
  if (ringCount === 0) return [];
  if (!node || node.kind !== 'sketch') return Array.from({ length: ringCount }, () => true);
  const flags: boolean[] = [!isSketchEntryOpen(node)];
  if (Array.isArray(node.regions)) {
    for (const region of node.regions) {
      flags.push(!isSketchEntryOpen(region as { profile?: string; closed?: boolean }));
    }
  }
  while (flags.length < ringCount) flags.push(true);
  return flags.slice(0, ringCount);
}
const resolved = new WeakMap<StudioDoc, Map<number, SketchNode | null>>();
const profiles = new WeakMap<StudioDoc, WeakMap<StudioDoc['parameters'], Map<number, Profile>>>();

/** Display and hit-testing share current canonical geometry; failed links never use saved coordinates. */
export function freeSketchProfile(doc: StudioDoc, index: number, parameters = doc.parameters): Profile {
  let byParameters = profiles.get(doc);
  if (!byParameters) profiles.set(doc, byParameters = new WeakMap());
  let byIndex = byParameters.get(parameters);
  if (!byIndex) byParameters.set(parameters, byIndex = new Map());
  const cached = byIndex.get(index);
  if (cached) return cached;
  const stored = doc.nodes[index];
  if (stored?.kind !== 'sketch' && stored?.kind !== 'driven-sketch' && stored?.kind !== 'fit-mesh-section') return { rings: [], outerCount: 1, canPickRegion: false, ringClosed: [] };
  let node: SketchNode | Extract<StudioDoc['nodes'][number], { kind: 'driven-sketch' }> | undefined = stored.kind === 'fit-mesh-section' ? undefined : stored;
  const linked = stored.kind === 'fit-mesh-section'
    || (stored.kind === 'sketch' && (stored.association !== undefined || !!stored.pocketFloor || !!stored.projectedRefs?.length));
  if (linked) {
    let sources = resolved.get(doc);
    if (!sources) resolved.set(doc, sources = new Map());
    if (!sources.has(index)) {
      try {
        let nextResolved: SketchNode;
        if (stored.kind === 'fit-mesh-section') {
          nextResolved = resolveFitMeshSectionSketch(doc, index);
        } else {
          const base = stored.association !== undefined
            ? resolveAssociativeSketch(doc, index)
            : stored.pocketFloor
              ? currentPocketSketch(doc, index)
              : stored;
          nextResolved = base.projectedRefs?.length
            ? resolveSketchNodeWithProjectedRefs(doc, index, base)
            : base;
        }
        sources.set(index, nextResolved);
      } catch { sources.set(index, null); }
    }
    const source = sources.get(index);
    if (!source) { const empty = { rings: [], outerCount: 1, canPickRegion: false, ringClosed: [] }; byIndex.set(index, empty); return empty; }
    node = source;
  }
  if (node?.kind === 'sketch' && node.planeRef !== undefined && !node.plane) {
    try {
      const planeNode = doc.nodes[node.planeRef];
      const brepMap = new Map<string, ReturnType<typeof partBreps>[number]['brep']>();
      if (planeNode && (planeNode.kind === 'tangent-plane' || planeNode.kind === 'midplane' || planeNode.kind === 'offset-plane' || planeNode.kind === 'plane-at-angle' || planeNode.kind === 'three-point-plane' || planeNode.kind === 'plane-along-path')) {
        for (const item of partBreps(prefixDoc(doc, node.planeRef))) brepMap.set(item.key, item.brep);
      }
      const resolvedPlane = evaluateConstructionPlaneNode(doc, node.planeRef, undefined, brepMap).plane;
      node = {
        ...node,
        plane: {
          origin: [...resolvedPlane.origin],
          normal: [...resolvedPlane.normal],
          xAxis: [...resolvedPlane.xAxis],
        },
      };
    } catch {
      // Keep unresolved plane fallback if construction plane cannot be evaluated.
    }
  }
  let rings: Profile['rings'];
  try { rings = profileRings(node!, parameters); }
  catch (error) {
    if (!linked && !isRefusal(error, 'PARAMETER_UNKNOWN') && !(node?.kind === 'sketch' && node.profile === 'band' && isRefusal(error, 'VALUE'))) throw error;
    rings = [];
  }
  const sketch = node as SketchNode;
  const outerCount = (sketch.regions?.length ?? 0) + 1;
  const ringClosed = buildRingClosedFlags(node, rings.length);
  const result = { rings, outerCount, canPickRegion: outerCount > 1 && !sketch.holes?.length, ringClosed };
  byIndex.set(index, result);
  return result;
}
