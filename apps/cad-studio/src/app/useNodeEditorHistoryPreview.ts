import { useCallback, useRef, useState } from 'react';
import { dropStaleMade, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, EvalResult } from '@barocss/cad-model/engine';
import { failedFeatureText, type FeatureFailure } from './failedFeature';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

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
  return { ...doc, nodes: dropStaleMade(doc.nodes, draftNodes) };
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
  if (!state.nodeKind || state.nodeKind === 'align') return false;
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
  evaluate: (candidate: StudioDoc) => Promise<EvalResult>,
) {
  const scope = useRef({ doc, index, enabled, workerSession });
  if (
    scope.current.doc !== doc ||
    scope.current.index !== index ||
    scope.current.enabled !== enabled ||
    scope.current.workerSession !== workerSession
  ) {
    scope.current = { doc, index, enabled, workerSession };
  }
  const [state, setState] = useState<{ scope: Scope; result: NodeEditorHistoryPreviewResult } | null>(null);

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
      setState({ scope: owner, result: { kind: 'pending' } });
      const timer = window.setTimeout(() => {
        const candidate = buildNodeEditorPreviewDoc(doc, nodes);
        const refuse = (error: FeatureFailure) => {
          if (current && scope.current === owner) {
            setState({ scope: owner, result: { kind: 'error', error } });
          }
        };
        void evaluate(candidate).then(
          reply => {
            if (!current || scope.current !== owner) return;
            if (reply.ok) {
              setState({ scope: owner, result: { kind: 'ready', bodies: reply.bodies } });
            } else {
              const failedFeature = failedFeatureText(reply.error.feature, candidate.nodes, doc.nodes);
              refuse({ ...reply.error, failedFeature });
            }
          },
          () => {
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
        setState(previous => (previous?.scope === owner ? null : previous));
      };
    },
    [doc, index, enabled, evaluate, workerSession],
  );

  return { read, result: state?.scope === scope.current ? state.result : null };
}
