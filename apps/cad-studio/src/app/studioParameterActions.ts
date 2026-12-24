import { prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { isRefusal } from '@barocss/cad-model/engine';
import { resolveSkeletons } from '@barocss/cad-model/engine';
import { SKELETON_CODES } from '@barocss/cad-model/frames/skeleton';
import type { createEvaluationEvidence } from '../state/evaluationEvidence';
import type { StudioParameterEdit } from '../state/useStudioModelEvaluation';
import type { WorkOwnership } from '../state/workOwnership';
import type { StudioNotice } from './studioNotice';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

type ParameterPatch = Pick<StudioDoc, 'parameters' | 'nodes' | 'configurations'> &
  Partial<Pick<StudioDoc, 'parameterExpressions' | 'designTable' | 'instances' | 'mates' | 'assemblyCuts' | 'instancePatterns' | 'robot'>>;

interface StudioParameterOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; fresh: boolean; massReady: boolean; hasReferenceProblems: boolean };
  owner: { scope: object; document(): StudioDoc; work(): WorkOwnership<StudioDoc, StudioDoc>; showingVariant(): boolean };
  edit: { current: StudioParameterEdit | null; nextRequest(): number; stage(edit: StudioParameterEdit | null): void };
  evidence: Pick<ReturnType<typeof createEvaluationEvidence>, 'restoreAccepted' | 'retainAcceptedBodies' | 'discardUninstalled'>;
  canChangeDocument(): boolean;
  commit(next: StudioDoc): void;
  notice(next: StudioNotice): void;
}

export function createStudioParameterActions({ model, owner, edit, evidence, canChangeDocument, commit, notice }: StudioParameterOptions) {
  const { doc, evaluated, bodies, fresh, massReady, hasReferenceProblems } = model;
  const cancelCandidate = () => {
    if (edit.current?.base === doc) evidence.restoreAccepted(doc, bodies);
    evidence.discardUninstalled();
    edit.stage(null);
  };
  return {
    submit(patch: ParameterPatch) {
      const work = owner.work();
      const ownCandidate = work.run?.candidate && edit.current?.base === doc && edit.current.baseInput === evaluated
        && owner.document() === doc && owner.scope === work.scope;
      if (!ownCandidate && !canChangeDocument()) return;
      const request = edit.nextRequest();
      let resolved: StudioDoc;
      try {
        const nextBase: StudioDoc = { ...doc, ...patch, configurations: patch.configurations || undefined };
        if (Object.hasOwn(patch, 'parameterExpressions') && (!patch.parameterExpressions || !Object.keys(patch.parameterExpressions).length)) {
          delete nextBase.parameterExpressions;
        }
        ({ doc: resolved } = resolveSkeletons(nextBase));
      } catch (error) {
        cancelCandidate();
        if (!isRefusal(error, ...SKELETON_CODES)) throw error;
        const locale = loadStudioLocale();
        notice({
          title: studioT(locale, 'paramsNotChanged.skeletonRefusedTitle'),
          hint: error.message.replace(/^\[\w+\] /, ''),
          detail: studioT(locale, 'paramsNotChanged.skeletonRefusedDetail'),
          documentSource: { doc },
        });
        return;
      }
      if (!fresh || !massReady || owner.showingVariant() || hasReferenceProblems) {
        cancelCandidate();
        const locale = loadStudioLocale();
        const hint = hasReferenceProblems
          ? studioT(locale, 'paramsNotChanged.unresolvedRefs')
          : !massReady
            ? studioT(locale, 'paramsNotChanged.waitMass')
            : studioT(locale, 'paramsNotChanged.waitEval');
        notice({ title: studioT(locale, 'paramsNotChanged.title'), hint, detail: '', documentSource: { doc } });
        return;
      }
      // The accepted result still owns deferred mass updates if the candidate is refused.
      evidence.retainAcceptedBodies(bodies);
      evidence.discardUninstalled();
      edit.stage({ request, base: doc, baseInput: evaluated, input: prefixDoc(resolved, resolved.nodes.length), next: resolved, accept: commit });
    },
    invalidInput(hint: string) {
      const locale = loadStudioLocale();
      notice({ title: studioT(locale, 'paramsNotChanged.invalidTitle'), hint, detail: '', documentSource: { doc } });
    },
  };
}
