import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type EvalResult } from '@barocss/cad-model/engine';

/** Maximum total byte budget (4 MB) for fallback curved `smoothDetail` packets per evaluation. */
const MAX_FALLBACK_SMOOTH_BYTES = 4 * 1024 * 1024;
/** Maximum body count eligible for secondary curved display refinement. */
const MAX_FALLBACK_BODY_COUNT = 24;
/** Secondary display tessellation quality for curved sweeps/helices that exceeded the 1 MB primary cap. */
const FALLBACK_CURVED_DISPLAY_QUALITY = 20;

function bodyNeedsCurvedSmoothFallback(body: BodyResult): boolean {
  const mesh = body.mesh;
  if (mesh.smoothDetail || mesh.loftDetail || mesh.cylinderDetail) return false;
  return mesh.faces.some(face => face.kind === 'curved');
}

/**
 * Attaches high-resolution `smoothDetail` (`q = 20`) to curved B-Rep bodies (such as multi-turn
 * helical springs) whose primary `q = 16` smooth pass exceeded `@barocss/cad-model`'s 1 MB cap,
 * preserving 100% face and edge table index parity for viewport picking.
 */
export function refineCurvedDisplayResult(
  doc: StudioDoc,
  revision: number,
  result: EvalResult,
  screwWinding?: number,
): EvalResult {
  if (
    !result.ok
    || result.bodies.length === 0
    || result.bodies.length > MAX_FALLBACK_BODY_COUNT
    || !result.bodies.some(bodyNeedsCurvedSmoothFallback)
  ) {
    return result;
  }

  let refined: EvalResult;
  try {
    refined = evaluateDoc(doc, revision, FALLBACK_CURVED_DISPLAY_QUALITY, false, screwWinding);
  } catch {
    return result;
  }
  if (!refined.ok || refined.bodies.length !== result.bodies.length) {
    return result;
  }

  let totalBytes = 0;
  const patches = new Map<number, NonNullable<BodyResult['mesh']['smoothDetail']>>();

  for (let i = 0; i < result.bodies.length; i++) {
    const baseBody = result.bodies[i];
    if (!bodyNeedsCurvedSmoothFallback(baseBody)) continue;
    const nextMesh = refined.bodies[i]?.mesh;
    if (!nextMesh) continue;
    if (
      nextMesh.faces.length !== baseBody.mesh.faces.length
      || nextMesh.edges.length !== baseBody.mesh.edges.length
      || nextMesh.positions.length <= baseBody.mesh.positions.length
    ) {
      continue;
    }

    const packetBytes =
      nextMesh.positions.byteLength
      + nextMesh.normals.byteLength
      + nextMesh.faceOfVertex.byteLength
      + nextMesh.indices.byteLength
      + nextMesh.edgeLines.byteLength
      + nextMesh.edgeOfSegment.byteLength;
    if (totalBytes + packetBytes > MAX_FALLBACK_SMOOTH_BYTES) continue;

    totalBytes += packetBytes;
    patches.set(i, {
      positions: nextMesh.positions,
      normals: nextMesh.normals,
      faceOfVertex: nextMesh.faceOfVertex,
      indices: nextMesh.indices,
      edgeLines: nextMesh.edgeLines,
      edgeOfSegment: nextMesh.edgeOfSegment,
    });
  }

  if (patches.size === 0) return result;

  return {
    ...result,
    bodies: result.bodies.map((body, idx) => {
      const smoothDetail = patches.get(idx);
      return smoothDetail ? { ...body, mesh: { ...body.mesh, smoothDetail } } : body;
    }),
  };
}
