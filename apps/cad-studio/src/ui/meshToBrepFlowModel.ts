import { convertMeshToCad, diagnoseMesh, type MeshToCadReport } from '@barocss/cad';
import { refOf, withLook } from '@barocss/cad-model/app';
import { getBlob, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { StudioMessageKey } from '../i18n/studioI18n';

export type MeshBrepFailureCode =
  | 'empty'
  | 'non-manifold'
  | 'open-sheet'
  | 'self-intersecting'
  | 'segmentation-failed';

export interface MeshBrepConversionAssessment {
  readonly feasible: boolean;
  readonly watertight: boolean;
  readonly triangleCount: number;
  readonly holeCount: number;
  readonly nonManifoldEdges: number;
  readonly selfIntersections: number;
  readonly analyticFaces: number;
  readonly facetFaces: number;
  readonly maxFittingErrorMm: number;
  readonly rmsFittingErrorMm: number;
  readonly primitives?: MeshToCadReport['primitives'];
  readonly estimatedOnly?: boolean;
  readonly failureCode?: MeshBrepFailureCode;
  readonly failureReasonKey?: StudioMessageKey;
  readonly failureVars?: Readonly<Record<string, string | number>>;
  readonly rawDetail?: string;
}

export type MeshBrepConversionOutcome =
  | {
      readonly ok: true;
      readonly doc: StudioDoc;
      readonly convertedNodeIndex: number;
      readonly convertedBodyIndex: number;
      readonly assessment: MeshBrepConversionAssessment;
    }
  | {
      readonly ok: false;
      readonly failureReasonKey: StudioMessageKey;
      readonly failureVars?: Readonly<Record<string, string | number>>;
      readonly detail?: string;
      readonly assessment: MeshBrepConversionAssessment;
    };

const MAX_SYNC_PREVIEW_TRIANGLES = 8000;
const assessmentCache = new WeakMap<object, MeshBrepConversionAssessment>();

/** Returns true when a document body is an unconverted faceted mesh solid/sheet eligible for Mesh->B-Rep inspection (#1062). */
export function isMeshFacetedBody(doc: StudioDoc, body: BodyResult | undefined): boolean {
  if (!body) return false;
  if (body.family === 'faceted') return true;
  const srcNode = doc.nodes[refOf(body).node];
  return srcNode?.kind === 'mesh';
}

function extractBodyMeshArrays(
  doc: StudioDoc,
  body: BodyResult,
): { readonly cacheKey: object; readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> } | null {
  const srcNode = doc.nodes[refOf(body).node];
  if (srcNode?.kind === 'mesh') {
    if (srcNode.repair?.result) {
      const p = getBlob(srcNode.repair.result.positions);
      const idx = getBlob(srcNode.repair.result.indices);
      if (p && idx && idx.length >= 3) {
        return { cacheKey: p as unknown as object, positions: p, indices: idx };
      }
    }
    const p = srcNode.blob ? getBlob(srcNode.blob.positions) : srcNode.positions;
    const idx = srcNode.blob ? getBlob(srcNode.blob.indices) : srcNode.indices;
    if (p && idx && idx.length >= 3) {
      return { cacheKey: p as unknown as object, positions: p, indices: idx };
    }
  }
  if (body.mesh.positions.length >= 9 && body.mesh.indices.length >= 3) {
    return {
      cacheKey: body.mesh.positions as unknown as object,
      positions: body.mesh.positions,
      indices: body.mesh.indices,
    };
  }
  return null;
}

/**
 * Evaluates mesh watertightness, manifoldness, analytic surface recognition count, and max fitting error (mm)
 * so imported mesh bodies expose an immediate conversion proposal in the main Design workspace without Labs (#1062).
 */
export function assessMeshBodyBrepConversion(
  doc: StudioDoc,
  body: BodyResult,
): MeshBrepConversionAssessment {
  const extracted = extractBodyMeshArrays(doc, body);
  if (!extracted) {
    return {
      feasible: false,
      watertight: false,
      triangleCount: 0,
      holeCount: 0,
      nonManifoldEdges: 0,
      selfIntersections: 0,
      analyticFaces: 0,
      facetFaces: 0,
      maxFittingErrorMm: 0,
      rmsFittingErrorMm: 0,
      failureCode: 'empty',
      failureReasonKey: 'meshFlow.error.empty',
    };
  }

  const hit = assessmentCache.get(extracted.cacheKey);
  if (hit) return hit;

  let result: MeshBrepConversionAssessment;
  try {
    const diag = diagnoseMesh(extracted.positions, extracted.indices);
    const watertight = diag.closed && diag.nonManifoldEdges === 0;
    if (diag.triangles <= 0) {
      result = {
        feasible: false,
        watertight: false,
        triangleCount: 0,
        holeCount: 0,
        nonManifoldEdges: 0,
        selfIntersections: 0,
        analyticFaces: 0,
        facetFaces: 0,
        maxFittingErrorMm: 0,
        rmsFittingErrorMm: 0,
        failureCode: 'empty',
        failureReasonKey: 'meshFlow.error.empty',
      };
    } else if (diag.nonManifoldEdges > 0) {
      result = {
        feasible: false,
        watertight: false,
        triangleCount: diag.triangles,
        holeCount: diag.holes.length,
        nonManifoldEdges: diag.nonManifoldEdges,
        selfIntersections: diag.selfIntersections,
        analyticFaces: 0,
        facetFaces: 0,
        maxFittingErrorMm: 0,
        rmsFittingErrorMm: 0,
        failureCode: 'non-manifold',
        failureReasonKey: 'meshFlow.error.nonManifold',
        failureVars: { count: diag.nonManifoldEdges },
      };
    } else if (!diag.closed) {
      result = {
        feasible: false,
        watertight: false,
        triangleCount: diag.triangles,
        holeCount: Math.max(1, diag.holes.length),
        nonManifoldEdges: 0,
        selfIntersections: diag.selfIntersections,
        analyticFaces: 0,
        facetFaces: 0,
        maxFittingErrorMm: 0,
        rmsFittingErrorMm: 0,
        failureCode: 'open-sheet',
        failureReasonKey: 'meshFlow.error.openSheet',
        failureVars: { holes: Math.max(1, diag.holes.length) },
      };
    } else if (diag.selfIntersections > 0) {
      result = {
        feasible: false,
        watertight,
        triangleCount: diag.triangles,
        holeCount: 0,
        nonManifoldEdges: 0,
        selfIntersections: diag.selfIntersections,
        analyticFaces: 0,
        facetFaces: 0,
        maxFittingErrorMm: 0,
        rmsFittingErrorMm: 0,
        failureCode: 'self-intersecting',
        failureReasonKey: 'meshFlow.error.selfIntersecting',
        failureVars: { count: diag.selfIntersections },
      };
    } else if (diag.triangles > MAX_SYNC_PREVIEW_TRIANGLES) {
      result = {
        feasible: true,
        watertight: true,
        triangleCount: diag.triangles,
        holeCount: 0,
        nonManifoldEdges: 0,
        selfIntersections: 0,
        analyticFaces: Math.max(1, body.mesh.faces.length),
        facetFaces: 0,
        maxFittingErrorMm: 0.05,
        rmsFittingErrorMm: 0.02,
        estimatedOnly: true,
      };
    } else {
      const converted = convertMeshToCad(
        { positions: extracted.positions, indices: extracted.indices },
        { id: 'mesh_assess_preview', keepUnrecognizedFacets: true },
      );
      const rep = converted.report;
      result = {
        feasible: true,
        watertight: true,
        triangleCount: diag.triangles,
        holeCount: 0,
        nonManifoldEdges: 0,
        selfIntersections: 0,
        analyticFaces: rep.analyticFaces,
        facetFaces: rep.facetFaces,
        maxFittingErrorMm: Number(Math.max(rep.maxVertexErrorMM, rep.maxFitResidualMm).toFixed(4)),
        rmsFittingErrorMm: Number(rep.rmsFitResidualMm.toFixed(4)),
        primitives: rep.primitives,
      };
    }
  } catch (err) {
    result = {
      feasible: false,
      watertight: false,
      triangleCount: Math.floor(extracted.indices.length / 3),
      holeCount: 0,
      nonManifoldEdges: 0,
      selfIntersections: 0,
      analyticFaces: 0,
      facetFaces: 0,
      maxFittingErrorMm: 0,
      rmsFittingErrorMm: 0,
      failureCode: 'segmentation-failed',
      failureReasonKey: 'meshFlow.error.segmentationFailed',
      rawDetail: err instanceof Error ? err.message : String(err),
    };
  }

  assessmentCache.set(extracted.cacheKey, result);
  return result;
}

/**
 * Converts a mesh body into a first-class editable `convert-mesh-to-cad` B-Rep solid node in `StudioDoc`
 * so downstream parametric features (Hole, Fillet, Extrude, Boolean) work immediately without Labs (#1062).
 */
/**
 * Generates a unique, human-readable name for a mesh converted from a solid body (#1400):
 * avoids redundant `Mesh ... Mesh` prefixes/suffixes and assigns sequential numbering (`1`, `2`, ...)
 * whenever a mesh with the same base name already exists in the document.
 */
export function nextUniqueMeshBodyName(doc: StudioDoc, rawSourceName: string): string {
  const cleaned = rawSourceName
    .trim()
    .replace(/^Mesh\s+/i, '')
    .replace(/\s+Mesh(?:\s+\d+)?$/i, '')
    .trim() || 'Body';
  const base = `${cleaned} Mesh`;
  const existing = new Set(
    doc.nodes
      .filter((n): n is Extract<StudioDoc['nodes'][number], { kind: 'mesh' }> => n.kind === 'mesh')
      .map(n => n.name.trim().toLowerCase()),
  );
  if (!existing.has(base.toLowerCase()) && !existing.has(`${base} 1`.toLowerCase())) {
    return `${base} 1`;
  }
  let idx = 1;
  while (existing.has(`${base} ${idx}`.toLowerCase())) idx++;
  return `${base} ${idx}`;
}

export function convertMeshBodyToEditableBrepDoc(
  doc: StudioDoc,
  body: BodyResult,
  options?: { readonly keepUnrecognizedFacets?: boolean },
): MeshBrepConversionOutcome {
  const assessment = assessMeshBodyBrepConversion(doc, body);
  if (!assessment.feasible) {
    return {
      ok: false,
      failureReasonKey: assessment.failureReasonKey ?? 'meshFlow.error.segmentationFailed',
      failureVars: assessment.failureVars,
      detail: assessment.rawDetail,
      assessment,
    };
  }

  const nextDoc = withNode(doc, {
    kind: 'convert-mesh-to-cad',
    parent: refOf(body),
    keepUnrecognizedFacets: options?.keepUnrecognizedFacets ?? true,
  });
  const convertedNodeIndex = nextDoc.nodes.length - 1;
  const ev = evaluateDoc(nextDoc, 1);
  if (!ev.ok) {
    const detail = `${ev.error.title}: ${ev.error.detail || ev.error.hint}`;
    return {
      ok: false,
      failureReasonKey: 'meshFlow.error.segmentationFailed',
      detail,
      assessment,
    };
  }
  const convertedBodyIndex = Math.max(
    0,
    ev.bodies.findIndex(b => refOf(b).node === convertedNodeIndex),
  );
  const convertedBody = ev.bodies[convertedBodyIndex];
  // Ensure the newly converted B-Rep solid is immediately visible even if the source mesh was hidden,
  // and hide the source mesh if it remains as a separate body key to prevent Z-fighting (#1400).
  let finalDoc = nextDoc;
  if (convertedBody) {
    if (convertedBody.key !== body.key) {
      finalDoc = withLook(finalDoc, body, { hidden: true });
    }
    finalDoc = withLook(finalDoc, convertedBody, { hidden: false });
  }
  return {
    ok: true,
    doc: finalDoc,
    convertedNodeIndex,
    convertedBodyIndex,
    assessment,
  };
}
