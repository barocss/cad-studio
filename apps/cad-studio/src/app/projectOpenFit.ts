import type { OpenScope } from '../state/openOwnership';

export interface DocumentAutoFitState {
  readonly pendingGeneration: number | null;
  readonly currentGeneration: number;
  readonly fresh: boolean;
  readonly busy: boolean;
  readonly placedBusy: boolean;
  readonly hasGeometry: boolean;
  readonly cameraClaimedByInspection: boolean;
  readonly suppressedByMode: boolean;
}

/**
 * True strictly when a newly loaded document/template/file (`pendingGeneration === currentGeneration`)
 * has finished evaluating its part bodies and placed instances (`fresh && !busy && !placedBusy`) and
 * has visible geometry to frame — preventing timer races that fit stale bounds (#475).
 */
export function shouldAutoFitLoadedDocument(state: DocumentAutoFitState): boolean {
  if (state.pendingGeneration === null || state.pendingGeneration !== state.currentGeneration) return false;
  if (!state.fresh || state.busy || state.placedBusy) return false;
  if (state.cameraClaimedByInspection || state.suppressedByMode) return false;
  return state.hasGeometry;
}

/** One delayed fit for a completed project Open; subsequent document/Open ownership still cancels it. */
export function scheduleProjectOpenFit(scope: OpenScope, isCurrent: (scope: OpenScope) => boolean, fit: () => void,
  schedule: (run: () => void, delay: number) => unknown = setTimeout): void {
  schedule(() => { if (isCurrent(scope)) fit(); }, 300);
}
