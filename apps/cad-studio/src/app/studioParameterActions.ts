import { dimNumber, prefixDoc, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { isRefusal } from '@barocss/cad-model/engine';
import { resolveSkeletons } from '@barocss/cad-model/engine';
import { SKELETON_CODES } from '@barocss/cad-model/frames/skeleton';
import type { createEvaluationEvidence } from '../state/evaluationEvidence';
import type { StudioParameterEdit } from '../state/useStudioModelEvaluation';
import type { WorkOwnership } from '../state/workOwnership';
import type { StudioNotice } from './studioNotice';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { translateNoticeText } from '../i18n/fieldsRibbonI18n';

/**
 * Synchronizes snapshot `made.values` on parametric primitive features (e.g. `box`, `cylinder`)
 * with their latest evaluated parameter dimensions so timeline chips and headers stay in sync (#1471).
 */
export function syncParametricMadeValues(doc: StudioDoc): StudioDoc {
  const params = doc.parameters ?? {};
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  let changed = false;
  const nextNodes = doc.nodes.map((node): ModelNode => {
    if (node.kind !== 'extrude' || !node.made?.values) return node;
    const sketchNode = doc.nodes[node.sketch];
    if (!sketchNode || sketchNode.kind !== 'sketch') return node;
    if (node.made.command === 'box' && sketchNode.profile === 'rectangle') {
      const w = round6(Math.abs(dimNumber(sketchNode.max[0], params) - dimNumber(sketchNode.min[0], params)));
      const d = round6(Math.abs(dimNumber(sketchNode.max[1], params) - dimNumber(sketchNode.min[1], params)));
      const h = round6(Math.abs(dimNumber(node.height, params)));
      if (
        Number.isFinite(w) && Number.isFinite(d) && Number.isFinite(h)
        && (Number(node.made.values.w) !== w || Number(node.made.values.d) !== d || Number(node.made.values.h) !== h)
      ) {
        changed = true;
        return { ...node, made: { ...node.made, values: { ...node.made.values, w, d, h } } };
      }
    } else if (node.made.command === 'cylinder' && sketchNode.profile === 'circle') {
      const r = round6(Math.abs(dimNumber(sketchNode.radius, params)));
      const h = round6(Math.abs(dimNumber(node.height, params)));
      if (
        Number.isFinite(r) && Number.isFinite(h)
        && (Number(node.made.values.r) !== r || Number(node.made.values.h) !== h)
      ) {
        changed = true;
        return { ...node, made: { ...node.made, values: { ...node.made.values, r, h } } };
      }
    }
    return node;
  });
  return changed ? { ...doc, nodes: nextNodes } : doc;
}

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

function parametersEqual(
  a: Readonly<Record<string, number>> | undefined,
  b: Readonly<Record<string, number>> | undefined,
): boolean {
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if ((a as Record<string, number>)[k] !== (b as Record<string, number> | undefined)?.[k]) return false;
  }
  return true;
}

function isConfigMetadataOnlyPatch(doc: StudioDoc, patch: ParameterPatch): boolean {
  if (patch.nodes !== doc.nodes) return false;
  if (!parametersEqual(doc.parameters, patch.parameters)) return false;
  if (Object.hasOwn(patch, 'parameterExpressions')) return false;
  if (Object.hasOwn(patch, 'instances')) return false;
  if (Object.hasOwn(patch, 'mates')) return false;
  if (Object.hasOwn(patch, 'assemblyCuts')) return false;
  if (Object.hasOwn(patch, 'instancePatterns')) return false;
  if (Object.hasOwn(patch, 'robot')) return false;
  return Object.hasOwn(patch, 'configurations') || Object.hasOwn(patch, 'designTable');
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
      // Saving/updating/deleting configuration rows in Parameters > Configurations only mutates
      // configuration metadata (`configurations` / `designTable`) without altering active geometry
      // or parameters, so commit directly without staging a redundant B-Rep re-evaluation (#1675).
      if (isConfigMetadataOnlyPatch(doc, patch)) {
        const nextBase: StudioDoc = { ...doc, ...patch, configurations: patch.configurations || undefined };
        commit(nextBase);
        return;
      }
      const request = edit.nextRequest();
      let resolved: StudioDoc;
      try {
        const nextBase: StudioDoc = { ...doc, ...patch, configurations: patch.configurations || undefined };
        if (Object.hasOwn(patch, 'parameterExpressions') && (!patch.parameterExpressions || !Object.keys(patch.parameterExpressions).length)) {
          delete nextBase.parameterExpressions;
        }
        ({ doc: resolved } = resolveSkeletons(nextBase));
        resolved = syncParametricMadeValues(resolved);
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
      notice({ title: studioT(locale, 'paramsNotChanged.invalidTitle'), hint: translateNoticeText(locale, hint), detail: '', documentSource: { doc } });
    },
  };
}
