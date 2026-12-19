/// <reference lib="webworker" />
// Dedicated analysis worker lane (`sdkClash`) for asynchronous `@barocss/cad/assembly` pairwise interference
// and minimum clearance evaluation off the UI render thread (#1088).
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  buildAndSolveStudioSdkAssembly,
  EMPTY_SDK_CLEARANCE,
  EMPTY_SDK_INTERFERENCE,
  evaluateStudioSdkAssemblyClash,
  type StudioSdkAssemblyClashEvaluation,
} from './sdkAssemblyBridge';

export interface SdkClashWorkerRequest {
  readonly id: number;
  readonly doc: StudioDoc;
  readonly assemblyName?: string;
  readonly inferPressFitMaxDepthMm?: number;
  readonly computeExactVolume?: boolean;
}

export type SdkClashWorkerReply =
  | ({ readonly id: number } & StudioSdkAssemblyClashEvaluation)
  | { readonly id: number; readonly error: string };

export function computeSdkClashForDoc(req: SdkClashWorkerRequest): StudioSdkAssemblyClashEvaluation {
  const built = buildAndSolveStudioSdkAssembly(req.doc, [], req.assemblyName);
  if (!built) {
    return { interference: EMPTY_SDK_INTERFERENCE, clearance: EMPTY_SDK_CLEARANCE };
  }
  const partCount = built.solved.resolvedBodies.length;
  const computeExactVolume = req.computeExactVolume ?? (partCount <= 24);
  return evaluateStudioSdkAssemblyClash(built.solved, {
    computeExactVolume,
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
