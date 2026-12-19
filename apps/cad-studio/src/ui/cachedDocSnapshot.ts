/**
 * WeakMap-backed per-`StudioDoc` B-Rep snapshot, face-table, and evaluation memoization (#1088, #1089).
 * Prevents inspector sections (such as 6-process DFM quoting, CAM, Mold, Hex FEA, and Assembly BOM/Explode)
 * from redundantly re-evaluating an unchanged `StudioDoc` feature graph on UI parameter ticks.
 */
import { faceTableOf, type FaceTable } from '@barocss/cad-model/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, snapshotOf, type EvalResult } from '@barocss/cad-model/engine';

type DocSnapshot = ReturnType<typeof snapshotOf>;

const SNAPSHOT_CACHE = new WeakMap<StudioDoc, DocSnapshot>();
const FACE_TABLE_CACHE = new WeakMap<StudioDoc, FaceTable | null>();
const EVAL_DOC_CACHE = new WeakMap<StudioDoc, EvalResult>();

export function cachedSnapshotOf(doc: StudioDoc): DocSnapshot {
  const hit = SNAPSHOT_CACHE.get(doc);
  if (hit !== undefined) return hit;
  const computed = snapshotOf(doc);
  SNAPSHOT_CACHE.set(doc, computed);
  return computed;
}

export function cachedFaceTableOf(doc: StudioDoc): FaceTable | undefined {
  if (FACE_TABLE_CACHE.has(doc)) {
    return FACE_TABLE_CACHE.get(doc) ?? undefined;
  }
  try {
    const table = faceTableOf(doc);
    FACE_TABLE_CACHE.set(doc, table);
    return table;
  } catch {
    FACE_TABLE_CACHE.set(doc, null);
    return undefined;
  }
}

export function cachedEvaluateDoc(doc: StudioDoc, rev = 0): EvalResult {
  const hit = EVAL_DOC_CACHE.get(doc);
  if (hit !== undefined) return hit;
  const computed = evaluateDoc(doc, rev);
  EVAL_DOC_CACHE.set(doc, computed);
  return computed;
}
