import { useMemo } from 'react';
import { lookOf } from '@barocss/cad-model/app';
import type { Selection } from '@barocss/cad-model/app';
import type { MeasurePick } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import type { BodyResult } from '@barocss/cad-model/engine';
import { cutAfter } from '@barocss/cad-model/doc';
import type { EdgeRef, FaceRef } from './renderer';
import { isSectionCapFace, resolveSectionSourceEdge, retainedSectionEdges, retainedSectionVertexIds, type SectionCornerMesh } from './sectionEdgePick';
import { nativeVertexWitness } from './vertexPick';
import type { Section } from './sectionView';

export type SectionVertexPick = (hit: { body: number; at: Vec3 }) => Vec3 | 'ambiguous' | null;

function nativeCornersAt(mesh: DisplayMesh, at: Vec3) {
  const matches = new Map<string, Vec3>();
  for (const edge of mesh.edges) {
    edge.nativeVertices?.forEach((id, i) => {
      const point = i === 0 ? edge.a : edge.b;
      if (point.every((value, k) => value === at[k])) matches.set(id, point);
    });
  }
  return matches;
}

export type SectionPick = (hit: { face: FaceRef | null; edge: EdgeRef | null }) =>
  { face: FaceRef | null; edge: EdgeRef | null; cap: boolean };

interface Inputs {
  doc: StudioDoc;
  section: Section | null;
  cutFrom: number;
  sourceBodies: readonly BodyResult[];
  shownBodies: readonly BodyResult[];
  sourceKeys: ReadonlyMap<string, string> | undefined;
  exactView: boolean;
  canPick: boolean;
  showSelection: boolean;
  sourceEdges: readonly Pick<MeasurePick, 'body' | 'edge'>[];
}

/** The section draws its own cap but edits and measures only retained original geometry. */
export function useSectionSelection({
  doc, section, cutFrom, sourceBodies, shownBodies, sourceKeys, exactView, canPick, showSelection, sourceEdges,
}: Inputs) {
  const edgesBySectionBody = useMemo(() => {
    if (!exactView || section?.mode !== 'plane' || section.planes.length !== 1) return [];
    return shownBodies.map(shown => {
      const key = sourceKeys?.get(shown.key);
      const body = sourceBodies.findIndex(source => source.key === key);
      if (body < 0) return null;
      const original = sourceBodies[body].mesh, plane = section.planes[0];
      return { body, edges: retainedSectionEdges(original, shown.mesh, plane, cutFrom),
        corner: { mesh: shown.mesh, vertices: retainedSectionVertexIds(original, shown.mesh, plane, cutFrom) } satisfies SectionCornerMesh };
    });
  }, [exactView, section, shownBodies, sourceKeys, sourceBodies, cutFrom]);

  const selection: Selection | null = showSelection ? {
    faces: shownBodies.flatMap((body, index) => body.mesh.faces.filter(face => cutAfter(face.name, cutFrom))
      .map(face => ({ body: index, face: face.index }))),
    edges: sourceEdges.flatMap(pick => edgesBySectionBody.flatMap((source, body) => {
      if (!source || source.body !== pick.body || pick.edge === undefined) return [];
      return [...source.edges].flatMap(([shown, original]) => original === pick.edge ? [{ body, edge: shown }] : []);
    })),
    bodies: [],
  } : null;

  const pick: SectionPick = hit => {
    const none = { face: null, edge: null, cap: false };
    if (!canPick || !section) return none;
    const resolveSourceBodyIndex = (shownIndex: number): number => {
      const shown = shownBodies[shownIndex];
      if (!shown) return -1;
      if (exactView) {
        const key = sourceKeys?.get(shown.key);
        if (key !== undefined) {
          const byKey = sourceBodies.findIndex(source => source.key === key);
          if (byKey >= 0) return byKey;
        }
      }
      const directByKey = sourceBodies.findIndex(source => source.key === shown.key);
      if (directByKey >= 0) return directByKey;
      if (shown.ref) {
        const byRef = sourceBodies.findIndex(source => source.ref?.node === shown.ref?.node && source.ref?.side === shown.ref?.side);
        if (byRef >= 0) return byRef;
      }
      return -1;
    };
    if (hit.edge) {
      const shown = shownBodies[hit.edge.body]?.mesh, edge = shown?.edges[hit.edge.edge];
      if (edge?.faces.some(index => isSectionCapFace(shown?.faces[index], cutFrom))) return { ...none, cap: true };
      const exactSource = exactView ? edgesBySectionBody[hit.edge.body] : null;
      const exactOriginal = exactSource?.edges.get(hit.edge.edge);
      if (exactSource && exactOriginal !== undefined && !lookOf(doc, sourceBodies[exactSource.body]).hidden) {
        return { ...none, edge: { body: exactSource.body, edge: exactOriginal } };
      }
      const sourceBodyIdx = exactSource?.body ?? resolveSourceBodyIndex(hit.edge.body);
      if (sourceBodyIdx < 0 || !shown || lookOf(doc, sourceBodies[sourceBodyIdx]).hidden) return none;
      const resolved = resolveSectionSourceEdge(sourceBodies[sourceBodyIdx].mesh, shown, hit.edge.edge, cutFrom);
      if (resolved.cap) return { ...none, cap: true };
      return resolved.edge !== null ? { ...none, edge: { body: sourceBodyIdx, edge: resolved.edge } } : none;
    }
    if (!hit.face) return none;
    const shown = shownBodies[hit.face.body], face = shown?.mesh.faces[hit.face.face];
    if (!face) return none;
    if (isSectionCapFace(face, cutFrom)) return { ...none, cap: true };
    const body = resolveSourceBodyIndex(hit.face.body);
    if (body < 0 || lookOf(doc, sourceBodies[body]).hidden) return none;
    const matches = sourceBodies[body].mesh.faces.filter(candidate => candidate.name === face.name);
    return matches.length === 1 ? { ...none, face: { body, face: matches[0].index } } : none;
  };
  const pickVertex: SectionVertexPick = hit => {
    if (!canPick || !exactView) return null;
    const shown = shownBodies[hit.body]?.mesh, source = edgesBySectionBody[hit.body];
    const original = source && sourceBodies[source.body];
    if (!shown || !source || !original || lookOf(doc, original).hidden
      || sourceBodies.filter(body => body.key === original.key).length !== 1) return null;
    const witness = nativeVertexWitness(hit, shown);
    if (!witness || witness.source.sectionVertices !== source.corner.vertices) return null;
    if ('face' in witness.source && cutAfter(shown.faces[witness.source.face]?.name ?? '', cutFrom)) return null;
    const matches = nativeCornersAt(original.mesh, hit.at);
    if (matches.size > 1) return 'ambiguous';
    const point = matches.get(witness.id);
    if (!point) return null;
    if (edgesBySectionBody.some(entry => entry && entry.body !== source.body
      && !lookOf(doc, sourceBodies[entry.body]).hidden && nativeCornersAt(sourceBodies[entry.body].mesh, point).size)) return 'ambiguous';
    return [...point];
  };
  return { selection, pick, pickVertex, cornerMeshes: edgesBySectionBody.map(source => source?.corner ?? null) };
}
