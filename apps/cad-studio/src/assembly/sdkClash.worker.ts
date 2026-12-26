/// <reference lib="webworker" />
// Dedicated analysis worker lane (`sdkClash`) for asynchronous `@barocss/cad/assembly` pairwise interference
// and minimum clearance evaluation off the UI render thread (#1088, #1107).
import type { Matrix4 } from '@barocss/cad/assembly';
import { dropBlobs, putKnownBlob, type BlobArray, type StudioDoc } from '@barocss/cad-model/doc';
import {
  buildAndSolveStudioSdkAssembly,
  buildStudioInstanceWorldMatrices,
  EMPTY_SDK_CLEARANCE,
  EMPTY_SDK_INTERFERENCE,
  evaluateStudioSdkAssemblyClash,
  inferMeshingGearIntentionalPairs,
  type StudioSdkAssemblyClashEvaluation,
} from './sdkAssemblyBridge';

export interface SdkClashWorkerRequest {
  readonly id: number;
  readonly doc: StudioDoc;
  readonly assemblyName?: string;
  readonly inferPressFitMaxDepthMm?: number;
  readonly computeExactVolume?: boolean;
  readonly instanceWorldMatrices?: Readonly<Record<string, Matrix4>>;
  /** Snapshot of binary blobs referenced by `doc` / placed instances so healed/direct-modeled B-Reps evaluate identically to `clearance.worker` (#1695). */
  readonly blobs?: readonly (readonly [string, BlobArray])[];
}

export type SdkClashWorkerReply =
  | ({ readonly id: number } & StudioSdkAssemblyClashEvaluation)
  | { readonly id: number; readonly error: string };

let loadedClashBlobs = new Set<string>();

function syncClashWorkerBlobs(blobs?: readonly (readonly [string, BlobArray])[]): void {
  if (!blobs) return;
  const keep = new Set<string>();
  for (const [hash, data] of blobs) {
    keep.add(hash);
    putKnownBlob(hash, data);
  }
  const stale = [...loadedClashBlobs].filter(hash => !keep.has(hash));
  if (stale.length > 0) dropBlobs(stale);
  loadedClashBlobs = keep;
}

export function computeSdkClashForDoc(req: SdkClashWorkerRequest): StudioSdkAssemblyClashEvaluation {
  syncClashWorkerBlobs(req.blobs);
  const hasExplicitWorldMatrices = req.instanceWorldMatrices !== undefined;
  const worldMatrices = req.instanceWorldMatrices ?? buildStudioInstanceWorldMatrices(req.doc);
  const built = buildAndSolveStudioSdkAssembly(req.doc, [], req.assemblyName, {
    instanceWorldMatrices: worldMatrices,
    lockToWorldMatrices: hasExplicitWorldMatrices,
  });
  if (!built) {
    return { interference: EMPTY_SDK_INTERFERENCE, clearance: EMPTY_SDK_CLEARANCE };
  }
  const partCount = built.solved.resolvedBodies.length;
  const computeExactVolume = req.computeExactVolume ?? (partCount <= 24);
  const intentional =
    req.inferPressFitMaxDepthMm !== undefined && req.inferPressFitMaxDepthMm > 0
      ? inferMeshingGearIntentionalPairs(req.doc)
      : undefined;
  return evaluateStudioSdkAssemblyClash(built.solved, {
    computeExactVolume,
    ...(intentional?.length ? { intentional } : {}),
    inferPressFitMaxDepthMm: req.inferPressFitMaxDepthMm,
  });
}

export function handleMessage(event: MessageEvent<SdkClashWorkerRequest>): void {
  const req = event.data;
  try {
    const res = computeSdkClashForDoc(req);
    (self as unknown as Worker).postMessage({
      id: req.id,
      interference: res.interference,
      clearance: res.clearance,
    } satisfies SdkClashWorkerReply);
  } catch (cause) {
    (self as unknown as Worker).postMessage({
      id: req.id,
      error: cause instanceof Error ? cause.message : String(cause),
    } satisfies SdkClashWorkerReply);
  }
}

if (typeof self !== 'undefined' && self.name !== 'sdkClash') {
  self.onmessage = handleMessage;
}
