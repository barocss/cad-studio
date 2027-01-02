import { useCallback, useEffect, useMemo, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { isAbortError, type CadOperationProgress } from '@barocss/cad';
import { carrySelection, type Selection } from '@barocss/cad-model/app';
import { resolveNames, type NameSelection } from '@barocss/cad-model/chat';
import { prefixDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluationKey } from '@barocss/cad-model/engine';
import type { BodyResult, EvalResult, ProjectedCurveResult } from '@barocss/cad-model/engine';
import { routeBundleDocumentIdentity } from '@barocss/cad-model/engine/routeBundle';
import type { StudioNotice } from '../app/studioNotice';
import type { EngineClient } from '../engine/client';
import { candidateReferenceProblem, refreshCandidateReferences } from './candidateReferences';
import type { createEvaluationEvidence } from './evaluationEvidence';
import { consumeInstantOpenBodies } from '../files/instantOpenCache';
import {
  DEFAULT_CACHE_CHUNK_BYTES,
  computeGeometryCacheKey,
  encodeMeshesForOpfsCache,
  sharedOpfsGeometryCache,
} from '../files/opfsBinaryGeometryCache';
import {
  computeIncrementalTimelineGeneration,
  type IncrementalTimelineGeneration,
} from '../app/modelHash';
import { prepareParameterHeightFinish } from './parameterHeightFinish';
import { prepareParameterPatternHoleSpacing } from './parameterPatternHoleSpacing';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { localizeKernelOrEquationError } from '../ui/parametersPanelHelpers';
import { beginWork, finishWork, settleWorkReservation, type WorkOwnership } from './workOwnership';
import { resolveAddedBodyIndex, type PendingAddedBodyPostApply } from './useStudioCommandApply';

export interface StudioParameterEdit {
  kind?: 'direct';
  failureTitle?: string;
  roundedInset?: 'create' | 'edit' | 'detach';
  request: number;
  base: StudioDoc;
  baseInput: StudioDoc;
  input: StudioDoc;
  next: StudioDoc;
  accept(next: StudioDoc): void;
}

export interface RouteEvaluationHandoff {
  doc: StudioDoc;
  identity: string;
  evaluatedIdentity: string;
  revision: number;
  result: Extract<EvalResult, { ok: true }>;
}

interface EvaluationSource {
  doc: StudioDoc;
  evaluated: StudioDoc;
  workerSession: number;
  marker: number | null;
}

interface EvaluationOwner {
  docNow: RefObject<StudioDoc>;
  workOwnership: RefObject<Pick<WorkOwnership<StudioDoc, StudioDoc>, 'generation'>>;
  workerSessionNow: RefObject<number>;
  markerNow: RefObject<number | null>;
}

/** Keep commands bound to the exact evaluated document, history position and Worker. */
export function useStudioEvaluatedSource({ doc, evaluated, workerSession, marker }: EvaluationSource,
  { docNow, workOwnership, workerSessionNow, markerNow }: EvaluationOwner) {
  const evaluatedRef = useRef(evaluated);
  evaluatedRef.current = evaluated;
  const generation = workOwnership.current.generation;
  const source = useMemo(() => ({ document: doc, input: evaluated, generation, worker: workerSession, marker }),
    [doc, evaluated, generation, workerSession, marker]);
  const ownsEvaluatedSource = useCallback(() => docNow.current === source.document &&
    evaluatedRef.current === source.input && workOwnership.current.generation === source.generation &&
    workerSessionNow.current === source.worker && markerNow.current === source.marker,
  [docNow, workOwnership, workerSessionNow, markerNow, source]);
  return { evaluatedRef, source, ownsEvaluatedSource };
}

interface ModelEvaluationOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; marker: number | null; variantShown: boolean };
  owner: { docNow: RefObject<StudioDoc>; readEvaluated(): StudioDoc; readBodies(): BodyResult[]; shownVariant: RefObject<string | null> };
  work: { workOwnership: RefObject<WorkOwnership<StudioDoc, StudioDoc>>; workCompletion: RefObject<object | null>; acceptanceScope: object; workFinished(): void };
  params: { parameterEdit: StudioParameterEdit | null; parameterEditNow: RefObject<StudioParameterEdit | null>; parameterRequest: RefObject<number>; setParameterEdit(edit: null): void };
  worker: { engine: Pick<EngineClient, 'evaluate' | 'part' | 'verifyStoredInsets'> & Partial<Pick<EngineClient, 'tryCachedEvaluate'>>; revision: RefObject<number>; importWorkerRecovery: number; abortRef?: RefObject<AbortController | null> };
  evidence: {
    evaluationEvidence: ReturnType<typeof createEvaluationEvidence>;
    routeAcceptedHandoff: RefObject<RouteEvaluationHandoff | null>;
    claimBodies: RefObject<boolean>;
  };
  install: {
    setBusy(value: boolean): void;
    onProgress?(progress: CadOperationProgress | null): void;
    reportDuration(ms: number): void;
    rebuildStore: { set(value: { doc: StudioDoc; result: EvalResult }): void };
    setBodies(bodies: BodyResult[]): void;
    setProjectedCurves?(curves: ProjectedCurveResult[]): void;
    setBodiesFor(doc: StudioDoc): void;
    chatSelection: RefObject<NameSelection | null>;
    pendingAddedBodyRef?: RefObject<PendingAddedBodyPostApply | null>;
    onFitAddedBody?(): void;
    onFitAddedBodyIfOffscreen?(box?: { min: [number, number, number]; max: [number, number, number] }): void;
    setSelection: Dispatch<SetStateAction<Selection>>;
    repeatCommand(): void;
    clearFailedInspection(): void;
    setToast(notice: StudioNotice): void;
  };
}

/** Evaluate the current Model or one owned edit, then install the result in the same run. */
export function useStudioModelEvaluation({ model, owner, work, params, worker, evidence, install }: ModelEvaluationOptions) {
  const { doc, evaluated, marker, variantShown } = model;
  const { docNow, readEvaluated, readBodies, shownVariant } = owner;
  const { workOwnership, workCompletion, acceptanceScope, workFinished } = work;
  const { parameterEdit, parameterEditNow, parameterRequest, setParameterEdit } = params;
  const { engine, revision, importWorkerRecovery, abortRef } = worker;
  const { evaluationEvidence, routeAcceptedHandoff, claimBodies } = evidence;
  const { setBusy, onProgress, reportDuration, rebuildStore, setBodies, setProjectedCurves, setBodiesFor, chatSelection, pendingAddedBodyRef, onFitAddedBody, onFitAddedBodyIfOffscreen, setSelection, repeatCommand, clearFailedInspection, setToast } = install;
  const timelineGenRef = useRef<IncrementalTimelineGeneration | null>(null);

  // A display-only commit does not rerun the main effect: release its reservation on the same exact input.
  useEffect(() => { workOwnership.current = settleWorkReservation(workOwnership.current, doc, evaluated); }, [doc, evaluated, acceptanceScope]);
  // A parameter candidate and its BRep stay together. A refusal keeps the last accepted document and bodies.
  const parameterCurrent = !parameterEdit || (parameterEdit.base === doc && parameterEdit.baseInput === evaluated && !shownVariant.current);
  useEffect(() => {
    let live = true;
    if (parameterEdit && !parameterCurrent) {
      // A display-only edit cancels the candidate without evaluating the unchanged accepted model again.
      if (parameterEdit.baseInput === evaluated) evaluationEvidence.restoreAccepted(docNow.current, readBodies());
      evaluationEvidence.discardUninstalled(parameterEdit.request);
      if (parameterEdit.kind === 'direct') parameterEditNow.current = null;
      setParameterEdit(null); return;
    }
    const edit = parameterEdit;
    const input = edit?.input ?? evaluated;
    const started = beginWork(workOwnership.current, doc, input, !!edit || variantShown || marker !== null);
    workOwnership.current = started;
    const work = started.run!;
    const evalAbort = new AbortController();
    if (abortRef) abortRef.current = evalAbort;
    const current = () => live && workOwnership.current.run?.token === work.token && (!edit || (parameterRequest.current === edit.request && docNow.current === edit.base && readEvaluated() === evaluated && !shownVariant.current));
    const refuse = (detail: string, hint?: string) => {
      if (!edit || !current()) return;
      const locale = loadStudioLocale();
      const resolvedHint = hint ?? studioT(locale, 'paramsNotChanged.unchangedHint');
      const resolvedDetail = localizeKernelOrEquationError(detail, locale);
      evaluationEvidence.restoreAccepted(edit.base, readBodies());
      evaluationEvidence.discardUninstalled(edit.request);
      if (edit.kind === 'direct') parameterEditNow.current = null;
      setParameterEdit(null); setBusy(false); onProgress?.(null);
      const defaultTitle = edit.kind === 'direct'
        ? studioT(locale, 'paramsNotChanged.directTitle')
        : studioT(locale, 'paramsNotChanged.title');
      setToast({ title: edit.failureTitle ?? defaultTitle, hint: resolvedHint, detail: resolvedDetail,
        ...(!edit.kind && !edit.roundedInset ? { documentSource: { doc: edit.base } } : {}) });
    };
    // Issue #157 & Wave 50B: When an exact pre-evaluated handoff or bounded LRU cache hit is already
    // available for this committed document (e.g. Undo/Redo), install it synchronously without
    // flashing `busy = true` or running a redundant worker evaluation.
    if (!edit && variantShown === false && marker === null) {
      const readyKey = evaluationKey(input);
      const readyHandoff = evaluationEvidence.peekHandoff();
      const matchedHandoff = readyHandoff && readyHandoff.target === docNow.current && readyHandoff.key === readyKey
        ? readyHandoff
        : null;
      const cachedResult = matchedHandoff
        ? matchedHandoff.result
        : (engine.tryCachedEvaluate?.(input, revision.current++) ?? null);
      if (cachedResult) {
        if (matchedHandoff) evaluationEvidence.takeHandoff();
        const result = cachedResult;
        const prev = readBodies();
        setBusy(false); onProgress?.(null); reportDuration(result.wallTime * 1000);
        rebuildStore.set({ doc: evaluated, result });
        evaluationEvidence.remember(readyKey, result);
        setBodies(result.bodies); setProjectedCurves?.(result.projectedCurves ?? []); setBodiesFor(evaluated); claimBodies.current = false;
        if (matchedHandoff) evaluationEvidence.markInstalled(result, docNow.current, evaluated);
        if (chatSelection.current) {
          setSelection(resolveNames(result.bodies, chatSelection.current).selection);
          chatSelection.current = null;
        } else {
          const pendingAdded = pendingAddedBodyRef?.current;
          const addedIdx = pendingAdded && pendingAdded.doc === docNow.current
            ? resolveAddedBodyIndex(pendingAdded.prevKeys, result.bodies)
            : null;
          if (pendingAdded && pendingAdded.doc === docNow.current && pendingAddedBodyRef) {
            pendingAddedBodyRef.current = null;
          }
          if (pendingAdded && addedIdx !== null) {
            if (pendingAdded.selectAdded) {
              setSelection({ faces: [], edges: [], bodies: [addedIdx] });
            }
            if (pendingAdded.fitAdded && onFitAddedBody) {
              requestAnimationFrame(() => requestAnimationFrame(() => onFitAddedBody()));
            } else if (pendingAdded.fitIfOffscreen && onFitAddedBodyIfOffscreen) {
              const addedBounds = result.bodies[addedIdx]?.mesh.bounds;
              requestAnimationFrame(() => requestAnimationFrame(() => onFitAddedBodyIfOffscreen(addedBounds)));
            }
          } else if (prev !== result.bodies) {
            setSelection(sel => {
              const carried = carrySelection(sel, prev, result.bodies);
              return sel.sketchEdges && !carried.sketchEdges ? { ...carried, sketchEdges: sel.sketchEdges } : carried;
            });
          }
        }
        repeatCommand();
        workOwnership.current = finishWork(workOwnership.current, work.token);
        workFinished();
        return;
      }
    }
    setBusy(true); onProgress?.(null);
    if (!edit && variantShown === false && marker === null) {
      const instantBodies = consumeInstantOpenBodies(evaluated);
      if (instantBodies?.length) {
        setBodies(instantBodies);
        setBodiesFor(evaluated);
        claimBodies.current = false;
      }
    }
    const run = async () => {
      const evalStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (edit?.roundedInset) {
        // Detach stores the exact profile used to build the linked base.
        const verified = await engine.verifyStoredInsets(edit.roundedInset === 'detach' ? edit.base : edit.next);
        if (!current()) return;
        if (!('ok' in verified)) {
          const recipe = edit.next.nodes[1];
          const hint = edit.roundedInset === 'edit' && verified.roundedInsetOpeningClosed && recipe?.kind === 'rounded-rectangle-inset'
            ? `A ${recipe.insetMM} mm inset closes the opening. Increase Source width or reduce Inset distance.` : undefined;
          refuse(verified.error, hint);
          return;
        }
      }
      // Only bounded parameter adapters may adjust dependent geometry/evidence before evaluation.
      const heightCandidate = edit && !edit.kind && !edit.roundedInset
        ? await prepareParameterHeightFinish({ before: edit.base, next: edit.next,
          evaluateParent: (part, request) => engine.part(part, request, 'refs'),
          nextRevision: () => revision.current++, isCurrent: current }) : edit?.next;
      if (!current()) return;
      const candidate = edit && !edit.kind && !edit.roundedInset
        ? prepareParameterPatternHoleSpacing(edit.base, heightCandidate!) : heightCandidate;
      const preparedParameter = !!edit && candidate !== edit.next;
      const candidateInput = preparedParameter ? prefixDoc(candidate!, candidate!.nodes.length) : input;
      const key = evaluationKey(candidateInput), handoff = !edit ? evaluationEvidence.takeHandoff() : null;
      const timelineGen = computeIncrementalTimelineGeneration(candidateInput, timelineGenRef.current);
      timelineGenRef.current = timelineGen;
      const docCacheId = resolveEvaluationDocCacheId(candidateInput);
      const chunkFingerprint = `${timelineGen.hash}-${key}`;
      const opfsCacheKey = computeGeometryCacheKey(docCacheId, chunkFingerprint, 'mesh-bin');
      void sharedOpfsGeometryCache.getChunkedDocument(docCacheId, chunkFingerprint, 'mesh-bin').then(hit => (
        hit ?? sharedOpfsGeometryCache.get(opfsCacheKey)
      ));
      const routeHandoff = !edit ? routeAcceptedHandoff.current : null;
      if (!edit) routeAcceptedHandoff.current = null;
      // Only the exact accepted route document can consume its final result, once.
      const routeResult = routeHandoff && routeHandoff.doc === doc && marker === null && !variantShown
        && routeHandoff.identity === routeBundleDocumentIdentity(doc) && routeHandoff.evaluatedIdentity === routeBundleDocumentIdentity(evaluated)
        && routeHandoff.result.revision === routeHandoff.revision ? routeHandoff.result : null;
      // A configuration-only parameter edit can keep the already fresh accepted result too.
      const accepted = evaluationEvidence.accepted();
      let evaluationRevision: number | undefined;
      const result = edit && !preparedParameter && accepted?.key === key ? accepted.result
        : handoff?.target === docNow.current && handoff.key === key ? handoff.result : routeResult ?? await engine.evaluate(candidateInput, evaluationRevision = revision.current++, undefined, {
          signal: evalAbort.signal,
          onProgress: progress => { if (current()) onProgress?.(progress); },
        });
      if (!current()) return;
      if (preparedParameter && (evaluationRevision === undefined || result?.revision !== evaluationRevision)) {
        refuse('The dependent parameter evaluation could not be verified.'); return;
      }
      if (!result) { onProgress?.(null); if (edit) refuse('The evaluation was superseded.'); else setBusy(false); return; }
      if (edit) {
        if (!result.ok) { refuse(result.error.detail || result.error.hint); return; }
        evaluationEvidence.stage(edit.request, result);
        const referenceProblem = candidateReferenceProblem(candidate!, readBodies(), result.bodies);
        if (referenceProblem) { refuse(referenceProblem); return; }
        const next = await refreshCandidateReferences({ candidate: candidate!, key, result,
          accepted: evaluationEvidence.accepted,
          evaluateParent: part => engine.part(part, revision.current++, 'refs'), isCurrent: current });
        if (!current()) return;
        // Compute the handoff key before accepting: a failed key cannot partially commit the candidate.
        const nextKey = evaluationKey(prefixDoc(next, next.nodes.length));
        // Reuse this exact result when installing the accepted document; do not evaluate it twice.
        workCompletion.current = work.token;
        try { edit.accept(next); } finally { workCompletion.current = null; }
        if (docNow.current === edit.base) { refuse('The parameter change was not accepted.'); return; }
        const installed = docNow.current;
        evaluationEvidence.accept(edit.request, installed, nextKey, result);
        if (edit.kind === 'direct') parameterEditNow.current = null;
        setParameterEdit(null);
        return;
      }
      setBusy(false); onProgress?.(null);
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - evalStartMs;
      const reportedMs = Number.isFinite(result.wallTime) && result.wallTime > 0
        ? result.wallTime * 1000
        : Math.max(0.5, elapsedMs);
      reportDuration(reportedMs);
      rebuildStore.set({ doc: evaluated, result });
      if (result.ok) {
        evaluationEvidence.remember(key, result);
        if (result.bodies.length > 0) {
          void sharedOpfsGeometryCache.putChunkedDocument(
            docCacheId,
            chunkFingerprint,
            encodeMeshesForOpfsCache(result.bodies),
            { format: 'mesh-bin', chunkBytes: DEFAULT_CACHE_CHUNK_BYTES },
          );
        } else {
          void sharedOpfsGeometryCache.evictDocumentCache(docCacheId);
        }
        const prev = readBodies();
        setBodies(result.bodies); setProjectedCurves?.(result.projectedCurves ?? []); setBodiesFor(evaluated); claimBodies.current = false;
        if (handoff) evaluationEvidence.markInstalled(result, docNow.current, evaluated);
        if (chatSelection.current) setSelection(resolveNames(result.bodies, chatSelection.current).selection);
        else {
          const pendingAdded = pendingAddedBodyRef?.current;
          const addedIdx = pendingAdded && pendingAdded.doc === docNow.current
            ? resolveAddedBodyIndex(pendingAdded.prevKeys, result.bodies)
            : null;
          if (pendingAdded && pendingAdded.doc === docNow.current && pendingAddedBodyRef) {
            pendingAddedBodyRef.current = null;
          }
          if (pendingAdded && addedIdx !== null) {
            if (pendingAdded.selectAdded) {
              setSelection({ faces: [], edges: [], bodies: [addedIdx] });
            }
            if (pendingAdded.fitAdded && onFitAddedBody) {
              requestAnimationFrame(() => requestAnimationFrame(() => onFitAddedBody()));
            } else if (pendingAdded.fitIfOffscreen && onFitAddedBodyIfOffscreen) {
              const addedBounds = result.bodies[addedIdx]?.mesh.bounds;
              requestAnimationFrame(() => requestAnimationFrame(() => onFitAddedBodyIfOffscreen(addedBounds)));
            }
          } else {
            setSelection(sel => {
              const carried = carrySelection(sel, prev, result.bodies);
              return sel.sketchEdges && !carried.sketchEdges ? { ...carried, sketchEdges: sel.sketchEdges } : carried;
            });
          }
        }
        repeatCommand();
        chatSelection.current = null;
      }
      else {
        clearFailedInspection();
        setToast({ ...result.error, documentSource: { doc: docNow.current, evaluated } });
      }
    };
    void run().catch(cause => {
      if (isAbortError(cause)) {
        if (current()) { setBusy(false); onProgress?.(null); }
        return;
      }
      if (edit) refuse(cause instanceof Error ? cause.message : String(cause));
      else if (current()) { setBusy(false); onProgress?.(null); setToast({ title: 'Could not evaluate the part', hint: 'The previous part remains shown.', detail: String(cause), documentSource: { doc: docNow.current, evaluated } }); }
    }).finally(() => {
      if (abortRef?.current === evalAbort) abortRef.current = null;
      const previous = workOwnership.current;
      workOwnership.current = finishWork(previous, work.token);
      // Cached accepted-result handoffs can settle without changing any React state.
      // Refresh handlers to the finished scope; never revive a superseded/unmounted run.
      if (live && previous !== workOwnership.current) workFinished();
    });
    return () => { live = false; evalAbort.abort(); workOwnership.current = finishWork(workOwnership.current, work.token); };
  }, [engine, evaluated, parameterEdit, parameterCurrent, importWorkerRecovery]);
  // (A command's preview is what the part becomes: its bodies belong to the document it commits.)
  useEffect(() => { if (claimBodies.current) { claimBodies.current = false; setBodiesFor(evaluated); } }, [evaluated]);
}

function resolveEvaluationDocCacheId(doc: StudioDoc): string {
  const firstNode = doc.nodes[0] as { id?: string } | undefined;
  return typeof firstNode?.id === 'string' && firstNode.id.length > 0 ? `doc-${firstNode.id}` : 'studio-doc';
}
