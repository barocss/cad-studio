import { dimNumber, isConstructionPlaneNode, prefixDoc, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateNumericExpressionDetailed } from './mathExpression';
import type { BodyResult } from '@barocss/cad-model/engine';
import { evaluateConstructionPlaneNode, isRefusal } from '@barocss/cad-model/engine';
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
  const params: Record<string, number> = { ...(doc.parameters ?? {}) };
  const exprs = doc.parameterExpressions ?? {};
  const exprKeys = Object.keys(exprs).filter(k => typeof exprs[k] === 'string' && exprs[k]!.trim().length > 0);
  if (exprKeys.length > 0) {
    for (let pass = 0; pass < exprKeys.length + 1; pass++) {
      let exprChanged = false;
      for (const k of exprKeys) {
        const ev = evaluateNumericExpressionDetailed(exprs[k]!, params);
        if (ev.ok && Number.isFinite(ev.value)) {
          const rounded = Math.round(ev.value * 1e6) / 1e6;
          if (params[k] !== rounded) {
            params[k] = rounded;
            exprChanged = true;
          }
        }
      }
      if (!exprChanged) break;
    }
  }
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  let changed = false;
  const nextNodes = doc.nodes.map((node): ModelNode => {
    if (node.kind === 'extrude' && node.made?.command === 'fastener' && node.made.values) {
      const h = round6(Math.abs(dimNumber(node.height, params)));
      const curLen = Number(node.made.values.length);
      if (Number.isFinite(h) && h > 0 && Number.isFinite(curLen) && Math.abs(curLen - h) > 1e-4) {
        changed = true;
        return { ...node, made: { ...node.made, values: { ...node.made.values, length: String(h) } } };
      }
      return node;
    }
    if (node.kind === 'union' && node.made?.command === 'fastener' && node.made.values) {
      const refs = [node.left, node.right];
      let maxShaftLen: number | null = null;
      for (const p of refs) {
        const ref = doc.nodes[p?.node];
        if (ref && ref.kind === 'extrude') {
          const h = round6(Math.abs(dimNumber(ref.height, params)));
          if (Number.isFinite(h) && h > 0 && (maxShaftLen === null || h > maxShaftLen)) {
            maxShaftLen = h;
          }
        }
      }
      const curLen = Number(node.made.values.length);
      if (maxShaftLen !== null && Number.isFinite(curLen) && Math.abs(curLen - maxShaftLen) > 1e-4) {
        changed = true;
        return { ...node, made: { ...node.made, values: { ...node.made.values, length: String(maxShaftLen) } } };
      }
      return node;
    }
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
  const afterMade = changed ? { ...doc, nodes: nextNodes } : doc;
  return syncConstructionPlaneDependents(afterMade);
}

/**
 * Synchronizes downstream `loft` and `surface-loft` section Z / frame placements whenever an
 * upstream construction plane (`offset-plane`, `midplane`, `plane-at-angle`, etc.) is edited
 * and a loft section's source sketch references that plane via `planeRef` (#1843).
 */
export function syncConstructionPlaneDependents(doc: StudioDoc): StudioDoc {
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const planeCache = new Map<number, ReturnType<typeof evaluateConstructionPlaneNode>['plane'] | null>();
  const resolvePlane = (planeIdx: number) => {
    if (planeCache.has(planeIdx)) return planeCache.get(planeIdx)!;
    const planeNode = doc.nodes[planeIdx];
    if (!planeNode || !isConstructionPlaneNode(planeNode) || planeNode.suppressed) {
      planeCache.set(planeIdx, null);
      return null;
    }
    try {
      const evaluated = evaluateConstructionPlaneNode(prefixDoc(doc, planeIdx + 1), planeIdx).plane;
      planeCache.set(planeIdx, evaluated);
      return evaluated;
    } catch {
      planeCache.set(planeIdx, null);
      return null;
    }
  };
  let changed = false;
  const nextNodes = doc.nodes.map((node, nodeIdx): ModelNode => {
    if (node.kind !== 'loft') return node;
    const fromArr = 'from' in node && Array.isArray(node.from) ? node.from : null;
    let sectionsChanged = false;
    const nextSections = node.sections.map((sec, k) => {
      if (typeof sec !== 'object' || sec === null) return sec;
      const candidateIdxs = [
        ...(fromArr && typeof fromArr[k] === 'number' ? [fromArr[k]] : []),
        sec.sketch,
      ];
      let planeRef: number | undefined;
      for (const skIdx of candidateIdxs) {
        if (!Number.isInteger(skIdx) || skIdx < 0 || skIdx >= nodeIdx) continue;
        const sk = doc.nodes[skIdx];
        if (sk?.kind === 'sketch' && sk.planeRef !== undefined) {
          planeRef = sk.planeRef;
          break;
        }
      }
      if (planeRef === undefined) return sec;
      const evaluatedPlane = resolvePlane(planeRef);
      if (!evaluatedPlane) return sec;
      if ('z' in sec && typeof sec.z === 'number' && Math.abs(Math.abs(evaluatedPlane.normal[2]) - 1) < 1e-4) {
        const nextZ = round6(evaluatedPlane.origin[2]);
        if (Math.abs(sec.z - nextZ) > 1e-6) {
          sectionsChanged = true;
          return { ...sec, z: nextZ };
        }
      } else if ('frame' in sec && sec.frame) {
        const n = evaluatedPlane.normal;
        const x = evaluatedPlane.xAxis;
        const y: [number, number, number] = [
          n[1] * x[2] - n[2] * x[1],
          n[2] * x[0] - n[0] * x[2],
          n[0] * x[1] - n[1] * x[0],
        ];
        const nextOrigin = [round6(evaluatedPlane.origin[0]), round6(evaluatedPlane.origin[1]), round6(evaluatedPlane.origin[2])] as [number, number, number];
        const nextXAxis = [round6(x[0]), round6(x[1]), round6(x[2])] as [number, number, number];
        const nextYAxis = [round6(y[0]), round6(y[1]), round6(y[2])] as [number, number, number];
        const diff =
          nextOrigin.some((v, j) => Math.abs(v - sec.frame!.origin[j]) > 1e-6)
          || nextXAxis.some((v, j) => Math.abs(v - sec.frame!.xAxis[j]) > 1e-6)
          || nextYAxis.some((v, j) => Math.abs(v - sec.frame!.yAxis[j]) > 1e-6);
        if (diff) {
          sectionsChanged = true;
          return { ...sec, frame: { origin: nextOrigin, xAxis: nextXAxis, yAxis: nextYAxis } };
        }
      }
      return sec;
    });
    if (!sectionsChanged) return node;
    changed = true;
    return { ...node, sections: nextSections } as ModelNode;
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
