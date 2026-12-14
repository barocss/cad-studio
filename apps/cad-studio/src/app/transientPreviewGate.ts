/**
 * Monotonic async sequence gate for transient 3D WebGPU previews (`barocss/cad-studio#240`).
 *
 * Guarantees two strict invariants:
 * 1. Out-of-order replies: a slower older `engine.preview` request can NEVER overwrite a newer one.
 * 2. Post-close/clear/apply cancellation: calling `invalidate()` (on panel close, apply, or sketch
 *    exit) bumps the sequence so any in-flight preview reply is dropped instead of resurrecting
 *    a ghost 3D preview body.
 */
export interface TransientPreviewGate {
  readonly nextSeq: () => number;
  readonly invalidate: () => number;
  readonly isCurrent: (seq: number) => boolean;
  readonly currentSeq: () => number;
}

export function createTransientPreviewGate(): TransientPreviewGate {
  let seq = 0;
  return Object.freeze({
    nextSeq: () => ++seq,
    invalidate: () => ++seq,
    isCurrent: (candidate: number) => candidate === seq,
    currentSeq: () => seq,
  });
}
