import { useCallback, useEffect, useRef, useState } from 'react';
import { dropStaleMade, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, EvalResult } from '@barocss/cad-model/engine';
import type { WorkerOperationOptions } from '../engine/client';
import { failedFeatureText, type FeatureFailure } from './failedFeature';
import { rebindFaceHostedSketches } from '../state/faceHostedSketchRebind';
import { syncLoftSectionsFromSourceSketches } from '../state/loftSectionSync';
import { syncSplitPlanesFromConstructionPlanes } from './mcadCommands/splitPlaneCommandWrapper';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

function isPreviewAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'CadOperationAbortError' || error.name === 'AbortError');
}

export const NODE_EDITOR_PREVIEW_DEBOUNCE_MS = 80;

type Scope = { doc: StudioDoc; index: number | null; enabled: boolean; workerSession: number };
export type NodeEditorHistoryPreviewResult =
  | { kind: 'pending' }
  | { kind: 'ready'; bodies: BodyResult[] }
  | { kind: 'error'; error: FeatureFailure };

/**
 * Builds the transient preview document for a History `NodeEditor` draft (#1171),
 * pruning stale `made` caches on modified nodes without mutating the committed `doc`.
 */
export function buildNodeEditorPreviewDoc(doc: StudioDoc, draftNodes: ModelNode[]): StudioDoc {
  const loftSynced = syncLoftSectionsFromSourceSketches(doc, doc.nodes, draftNodes);
  const synced = syncSplitPlanesFromConstructionPlanes(doc, doc.nodes, loftSynced);
  return { ...doc, nodes: dropStaleMade(doc.nodes, synced) };
}

/**
 * Determines whether a `NodeEditor` draft is eligible for debounced live 3D viewport preview (#1171).
 * Excludes `align` (handled by `useAlignHistoryPreview`), suppressed nodes, invalid drafts, and locked states.
 */
export function shouldEvaluateNodeEditorPreview(state: {
  readonly sameDraftScope: boolean;
  readonly nodeKind: string | undefined;
  readonly suppressed: boolean;
  readonly changed: boolean;
  readonly ordinaryLocked: boolean;
  readonly hasInvalidNumber: boolean;
  readonly hasLengthProblem: boolean;
  readonly hasExprDraft: boolean;
}): boolean {
  if (!state.sameDraftScope) return false;
  if (!state.nodeKind || state.nodeKind === 'align' || state.nodeKind === 'frame') return false;
  if (state.suppressed) return false;
  if (!state.changed) return false;
  if (state.ordinaryLocked || state.hasInvalidNumber || state.hasLengthProblem || state.hasExprDraft) return false;
  return true;
}

/**
 * Evaluates debounced live 3D viewport previews while editing any parametric feature in `NodeEditor` (#1171).
 * Cancelling or closing `NodeEditor` invokes the returned cleanup, immediately clearing preview bodies
 * and restoring the original committed document in the viewport.
 */
export function useNodeEditorHistoryPreview(
  { doc, index, enabled, workerSession }: Scope,
  evaluate: (candidate: StudioDoc, options?: WorkerOperationOptions) => Promise<EvalResult>,
) {
  const scope = useRef({ doc, index, enabled, workerSession });
  const abortRef = useRef<AbortController | null>(null);
  if (
    scope.current.doc !== doc ||
    scope.current.index !== index ||
    scope.current.enabled !== enabled ||
    scope.current.workerSession !== workerSession
  ) {
    scope.current = { doc, index, enabled, workerSession };
  }
  const [state, setState] = useState<{ scope: Scope; result: NodeEditorHistoryPreviewResult } | null>(null);

  useEffect(() => () => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const read = useCallback(
    (nodes: ModelNode[]) => {
      const owner = scope.current;
      if (
        !enabled ||
        index === null ||
        !nodes[index] ||
        nodes[index].kind === 'align' ||
        owner.doc !== doc ||
        owner.index !== index ||
        owner.workerSession !== workerSession
      ) {
        return;
      }
      let current = true;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      setState({ scope: owner, result: { kind: 'pending' } });
      const timer = window.setTimeout(() => {
        const candidate = rebindFaceHostedSketches(doc, buildNodeEditorPreviewDoc(doc, nodes), index);
        const controller = new AbortController();
        abortRef.current?.abort();
        abortRef.current = controller;
        const refuse = (error: FeatureFailure) => {
          if (current && !controller.signal.aborted && scope.current === owner) {
            setState({ scope: owner, result: { kind: 'error', error } });
          }
        };
        void evaluate(candidate, { signal: controller.signal }).then(
          reply => {
            if (abortRef.current === controller) abortRef.current = null;
            if (!current || controller.signal.aborted || scope.current !== owner) return;
            if (reply.ok) {
              setState({ scope: owner, result: { kind: 'ready', bodies: reply.bodies } });
            } else {
              const failedFeature = failedFeatureText(reply.error.feature, candidate.nodes, doc.nodes);
              refuse({ ...reply.error, failedFeature });
            }
          },
          error => {
            if (abortRef.current === controller) abortRef.current = null;
            if (!current || controller.signal.aborted || isPreviewAbortError(error) || scope.current !== owner) return;
            const locale = loadStudioLocale();
            refuse({
              title: studioT(locale, 'alignPreview.failedTitle'),
              hint: studioT(locale, 'alignPreview.failedHint'),
              detail: '',
            });
          },
        );
      }, NODE_EDITOR_PREVIEW_DEBOUNCE_MS);

      return () => {
        current = false;
        window.clearTimeout(timer);
        if (abortRef.current) {
          abortRef.current.abort();
          abortRef.current = null;
        }
        setState(previous => (previous?.scope === owner ? null : previous));
      };
    },
    [doc, index, enabled, evaluate, workerSession],
  );

  return { read, result: state?.scope === scope.current ? state.result : null };
}
