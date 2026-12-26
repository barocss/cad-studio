import { nextMateId } from '@barocss/cad-model/assembly/mateIds';
// The studio's mate workflow: reads the parts' faces, re-solves the assembly whenever an instance, a mate
// or a part changes, and runs "Add mate" (two face picks) and mate edits, refusing what cannot be met.
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { validateBallOptions, validateFastenedOptions, validateUniversalOptions, validateCylindricalOptions, validatePathOptions, validateSlotOptions, validateGearOptions, validateRackPinionOptions, validateScrewOptions } from '@barocss/cad-model/assembly/connectors';
import { activeMatesOnly, isMateSuppressed, type MateWithSuppression } from './mateSuppression';
import { groundSelection } from './groundSelection';
import { FaceClient } from './faceClient';
import { flattenAssembly } from '@barocss/cad-model/engine';
import { faceOriginOf, occurrenceProblem, pathTable } from '@barocss/cad-model/engine/occurrences';
import { flatFaceOf, hostOf, splitPart } from '@barocss/cad-model/engine';
import { bodyDocOf } from '@barocss/cad-model/assembly';
import { isFlexibleChildPart } from '@barocss/cad-model/assembly';
import { drivenRefusal, seedMateRefusal, unsettledRefusal } from '@barocss/cad-model/assembly';
import { resolved } from '@barocss/cad-model/assembly';
import { BASE, captureLinkHome, mateKindsOf, mateLabel, lockRel, mateRefusal, prepareCouplingEdit, solveAssembly, type FaceTable, type Freedom, type FreedomAxes, type Mate, type MateKind, type MateRef, type PathOrientation, type Problem, type ScrewHand } from '@barocss/cad-model/assembly';
import { buildJointPresetCompanionMate, type MateDraftKind } from './mateUx';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';

/** A face clicked while adding a mate: on the base part (a body and face to highlight) or on an instance. */
export interface MatePick { ref: MateRef; body?: number; face?: number }
export interface MateDraftPreview {
  readonly resolvedKind: MateKind;
  readonly mate: Mate;
  readonly extraMates?: readonly Mate[];
  readonly instances: PartInstance[];
  /** Non-empty when adding this mate over-constrains a previously movable part down to 0 DOF (fixed) (#1815). */
  readonly overconstrainedWarning?: string;
}
export interface MateDraft {
  kind: MateDraftKind;
  distance: number;
  angle: number;
  flip: boolean;
  /** Axis alignment for concentric / slot / screw mates during creation (#1625). */
  axisAlign?: 'either' | 'same' | 'reversed';
  orientation?: PathOrientation;
  ratio?: number;
  teethA?: number;
  teethB?: number;
  reverse?: boolean;
  pitchRadius?: number;
  pitchMmPerRev?: number;
  hand?: ScrewHand;
  picks: MatePick[];
  /** Second pick preserved when a mate fails so one-click relaxation (e.g. Concentric loop closure) can retry it (#1545). */
  failedSecondPick?: MatePick;
  preview?: MateDraftPreview;
  error?: string;
}

/** Validates scalar mate bounds synchronously for draft preview and edit flows (#1967). */
export function validateMateDraftScalar(
  kind: MateDraftKind,
  distance: number,
  angle: number,
  locale = loadStudioLocale(),
): string | null {
  if (kind === 'angle') {
    if (!Number.isFinite(angle) || angle < 0 || angle > 180) {
      return studioT(locale, 'mate.error.angleRange');
    }
  } else if (kind === 'distance') {
    if (!Number.isFinite(distance)) {
      return studioT(locale, 'mate.error.distanceFinite');
    }
    if (distance < 0) {
      return studioT(locale, 'mate.error.distanceNonNegative');
    }
    if (distance > 10000) {
      return studioT(locale, 'mate.error.distanceRange');
    }
  }
  return null;
}
const EMPTY_TABLES = new Map<string, FaceTable>();
const EMPTY_PROBLEMS: Problem[] = [];
const EMPTY_FREEDOM: Record<string, Freedom> = {};
const EMPTY_FREEDOM_AXES: Record<string, FreedomAxes> = {};
const EMPTY_HIGHLIGHT: Assembly['highlight'] = { faces: [], instanceFaces: [], instances: [] };
const FACES_PENDING = 'The current parts’ faces are unavailable. Wait for their evaluation or fix the current part error.';
type Hit = { face: { body: number; face: number } | null; instance?: string; instanceFace?: { body: number; face: number } };

export interface Assembly {
  mates: Mate[]; problems: Problem[]; tables: Map<string, FaceTable>;
  /** A part's mateable faces: an instance's own (a sub-assembly's too), or a part inside one by its path (`sub1/p2`). */
  tableFor(part: string): FaceTable | undefined;
  /** What each mated instance can still do (see Solved.freedom). */
  freedom: Record<string, Freedom>;
  /** Free slide basis vectors and hinge rotation axis per mated instance (see Solved.freedomAxes). */
  freedomAxes: Record<string, FreedomAxes>;
  draft: MateDraft | null; selected: string | null;
  currentDraft(): MateDraft | null;
  /** Clears document-scoped assembly draft, selection, solve seed, and diagnostics on tab/document switch (#1366). */
  resetSession(): { readonly discardedDraft: boolean };
  start(): void; cancel(): void; setDraft(patch: Partial<MateDraft>): void; select(id: string | null): void;
  /** Commits a two-pick previewed mate draft (#1028). Returns true if committed. */
  applyDraft(): boolean;
  /** Clears the second pick so the user can re-pick without restarting (#1028). */
  clearSecondPick(): void;
  /** A viewport click while adding a mate (true: it was taken). */
  pick(hit: Hit): boolean;
  /** Locks a part to another (or the base part) where it stands now; the reason when it cannot be. */
  lock(part: string, to: string): string | null;
  /** Picks a face by name while adding a mate (an origin plane: `origin:xy`, `origin:xz`, `origin:yz`). */
  pickFace(ref: MateRef, options?: { preview?: boolean }): void;
  /** Stages a face pick into the live preview workflow without auto-committing on the second pick (#1028). */
  stagePick(ref: MateRef): void;
  /** Changes a mate, re-solving; the reason when it cannot be met (nothing changes then). */
  edit(id: string, patch: Partial<Mate>): string | null;
  toggleSuppress(id: string): void;
  remove(id: string): void;
  /** Fixes an instance in place or frees it; the reason when a mate still moves it. */
  ground(id: string, on: boolean): string | null;
  groundMany(ids: readonly string[], on: boolean): string | null;
  /** The mates without those on a part (when it is removed). */
  without(part: string): Mate[];
  /**
   * What to show picked: the faces clicked while adding a mate, else the selected mate's two faces —
   * base part faces (`faces`), instance faces, and the instances to outline while adding.
   */
  highlight: { faces: { body: number; face: number }[]; instanceFaces: { id: string; body: number; face: number }[]; instances: string[] };
}

/** Match the model's precommit pattern refusal using the Studio's current face tables. */
function patternMateRefusal(doc: StudioDoc, mate: Mate, mates: Mate[], instances: PartInstance[], tableFor: (part: string) => FaceTable | undefined): string | null {
  if (!doc.instancePatterns?.length) return null;
  const out = resolved({ ...doc, instances, mates: activeMatesOnly(mates) }, next => solveAssembly(next.instances!, next.mates!, tableFor, doc.instances));
  if (out.last?.pending) return FACES_PENDING;
  return unsettledRefusal(out.problems, mate.id, doc, hostOf(mate.a.part), hostOf(mate.b.part))?.message ?? null;
}

export function useAssembly({ doc, evaluated, bodies, instanceBodies, setDoc, commit, readFaces, variantPreview = false, documentKey }: {
  doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[];
  instanceBodies: Map<string, { bodies: BodyResult[] }>;
  variantPreview?: boolean;
  /** Document/tab identity token; changing it resets draft, selection, diagnostics, and solve seed (#1366). */
  documentKey?: unknown;
  setDoc: Dispatch<SetStateAction<StudioDoc>>;
  /** Current-root linked evaluations, with exact immediate owner and local input; no flattening here. */
  readFaces?(owner: string, input: StudioDoc): Promise<FaceTable | null>;
  /** One undoable change of the instances and the mates together. */
  commit(instances: PartInstance[], mates: Mate[]): void;
}): Assembly {
  const client = useMemo(() => new FaceClient(), []);
  const instances = useMemo(() => doc.instances ?? [], [doc.instances]);
  const mates = useMemo(() => doc.mates ?? [], [doc.mates]);
  const sourceKey = useMemo(() => ({}), [readFaces, evaluated, instances, documentKey]);
  const currentSource = useRef(sourceKey); currentSource.current = sourceKey;
  const currentDocumentKey = useRef(documentKey);
  const [faceResult, setFaceResult] = useState<{ key: object; linked: boolean; tables: Map<string, FaceTable> | null } | null>(null);
  const linkedScope = !!readFaces || !!faceResult?.linked;
  const currentTables = faceResult?.key === sourceKey && faceResult.tables !== null;
  const facesUnavailable = linkedScope && !currentTables;
  // A linked result can never bleed into another root/setup or back into the legacy reader.
  const tables = !instances.length || facesUnavailable ? EMPTY_TABLES : faceResult?.tables ?? EMPTY_TABLES;
  const facesPending = useCallback(() => facesUnavailable || currentSource.current !== sourceKey, [facesUnavailable, sourceKey]);
  const [solvedState, setSolvedState] = useState<{ key: unknown; problems: Problem[]; freedom: Record<string, Freedom>; freedomAxes: Record<string, FreedomAxes> }>({
    key: documentKey,
    problems: EMPTY_PROBLEMS,
    freedom: EMPTY_FREEDOM,
    freedomAxes: EMPTY_FREEDOM_AXES,
  });
  const [draftState, setDraftStateView] = useState<{ key: unknown; draft: MateDraft | null }>({ key: documentKey, draft: null });
  // The draft as of the last pick, ahead of React's re-render (two picks can come before it).
  const draftRef = useRef<{ key: unknown; draft: MateDraft | null }>({ key: documentKey, draft: null });
  const setDraftState = useCallback((next: MateDraft | null) => {
    const entry = { key: currentDocumentKey.current, draft: next };
    draftRef.current = entry;
    setDraftStateView(entry);
  }, []);
  const [selectedState, setSelectedState] = useState<{ key: unknown; id: string | null }>({ key: documentKey, id: null });
  const setSelected = useCallback((id: string | null) => {
    setSelectedState({ key: currentDocumentKey.current, id });
  }, []);
  const lastSolved = useRef<readonly PartInstance[] | undefined>(undefined);
  // Synchronously clear mutable refs on document identity switch so neither first-render UI nor
  // the incoming document's first assembly solve ever sees the outgoing document's state (#1366).
  if (!Object.is(currentDocumentKey.current, documentKey)) {
    currentDocumentKey.current = documentKey;
    draftRef.current = { key: documentKey, draft: null };
    lastSolved.current = undefined;
  }
  const activeDraft = Object.is(draftState.key, documentKey) ? draftState.draft : null;
  const activeSelected = Object.is(selectedState.key, documentKey) ? selectedState.id : null;
  const activeProblems = Object.is(solvedState.key, documentKey) ? solvedState.problems : EMPTY_PROBLEMS;
  const activeFreedom = Object.is(solvedState.key, documentKey) ? solvedState.freedom : EMPTY_FREEDOM;
  const activeFreedomAxes = Object.is(solvedState.key, documentKey) ? solvedState.freedomAxes : EMPTY_FREEDOM_AXES;
  const currentDraftValue = () => (Object.is(draftRef.current.key, currentDocumentKey.current) ? draftRef.current.draft : null);
  const resetSession = useCallback((): { readonly discardedDraft: boolean } => {
    const hadDraft = draftRef.current.draft !== null;
    draftRef.current = { key: currentDocumentKey.current, draft: null };
    lastSolved.current = undefined;
    setDraftStateView({ key: currentDocumentKey.current, draft: null });
    setSelectedState({ key: currentDocumentKey.current, id: null });
    setSolvedState({
      key: currentDocumentKey.current,
      problems: EMPTY_PROBLEMS,
      freedom: EMPTY_FREEDOM,
      freedomAxes: EMPTY_FREEDOM_AXES,
    });
    return { discardedDraft: hadDraft };
  }, []);
  useEffect(() => {
    draftRef.current = { key: documentKey, draft: null };
    lastSolved.current = undefined;
    setDraftStateView({ key: documentKey, draft: null });
    setSelectedState({ key: documentKey, id: null });
    setSolvedState({
      key: documentKey,
      problems: EMPTY_PROBLEMS,
      freedom: EMPTY_FREEDOM,
      freedomAxes: EMPTY_FREEDOM_AXES,
    });
  }, [documentKey]);

  // Linked inputs stay local and keep their explicit occurrence context in the host callback.
  useEffect(() => {
    if (!instances.length) { setFaceResult({ key: sourceKey, linked: false, tables: EMPTY_TABLES }); return; }
    let live = true;
    const current = () => live && currentSource.current === sourceKey;
    const unavailable = () => {
      if (current()) setFaceResult(previous => ({ key: sourceKey, linked: !!readFaces || !!previous?.linked, tables: null }));
    };
    // Wrap each call before starting the group: even mixed sync throws/rejections stay handled.
    const take = (owner: string, input: StudioDoc) => Promise.resolve().then(() => {
      if (!current()) return null;
      return readFaces ? readFaces(owner, input) : client.table(owner === BASE ? input : flattenAssembly(input));
    });
    void Promise.all([take(BASE, evaluated), ...instances.map(i => take(i.id, bodyDocOf(i)))]).then(ts => {
      if (!current()) return;
      if (ts.some(table => !table || typeof table !== 'object' || Array.isArray(table))) { unavailable(); return; }
      setFaceResult({ key: sourceKey, linked: !!readFaces, tables: new Map([[BASE, ts[0]!], ...instances.map((i, k) => [i.id, ts[k + 1]!] as [string, FaceTable])]) });
    }, unavailable);
    return () => { live = false; };
  }, [client, evaluated, instances, readFaces, sourceKey]);

  // A part's faces: an instance's by its id; a part inside a sub-assembly by its path (`sub1/p2`), from the folded
  // sub-assembly's table, by its own names (undefined where the path leads nowhere).
  const tableFor = useCallback((part: string): FaceTable | undefined => {
    if (!part.includes('/')) {
      // (A sub-assembly's own faces: a part inside is mated by its path, not by a folded name that moves with its siblings.)
      const whole = tables.get(part), sub = instances.find(i => i.id === part)?.doc;
      return whole && sub?.instances?.length ? pathTable(whole, sub, []) : whole;
    }
    const host = tables.get(hostOf(part)), inst = instances.find(i => i.id === hostOf(part)), path = splitPart(part).path;
    return host && inst && !occurrenceProblem(inst.doc, inst.id, path) ? pathTable(host, inst.doc, path) : undefined;
  }, [tables, instances]);

  const solve = useCallback((list: readonly PartInstance[], ms: readonly Mate[]) => facesPending()
    ? { instances: [...list], problems: EMPTY_PROBLEMS, pending: true, freedom: EMPTY_FREEDOM }
    : solveAssembly(list, activeMatesOnly(ms), tableFor), [tableFor, facesPending]);

  // Re-solve after every change (a typed placement, a mate, an edited part): a mated instance follows, and
  // one whose part moved is carried along with it. The result replaces the document in place (it is the
  // same state, solved), so undo skips it.
  useEffect(() => {
    // Variant geometry has its own solved placements. Use only current master faces for authored writeback.
    if (variantPreview || !currentTables || facesPending()) {
      setSolvedState({ key: documentKey, problems: EMPTY_PROBLEMS, freedom: EMPTY_FREEDOM, freedomAxes: EMPTY_FREEDOM_AXES });
      return;
    }
    const activeMates = activeMatesOnly(mates);
    if (!activeMates.length) {
      setSolvedState({ key: documentKey, problems: EMPTY_PROBLEMS, freedom: EMPTY_FREEDOM, freedomAxes: EMPTY_FREEDOM_AXES });
      lastSolved.current = instances;
      return;
    }
    // (One settled solve through the patterns: written back only when it differs, never when a pattern does not settle —
    // that is shown as a problem — so the placements it writes are its own fixed point and the effect stops.)
    const out = resolved({ ...doc, instances, mates: activeMates }, d => solveAssembly(d.instances!, d.mates!, tableFor, lastSolved.current));
    if (!out.last || out.last.pending) return;
    lastSolved.current = out.instances ?? instances;
    setSolvedState({ key: documentKey, problems: out.problems, freedom: out.last.freedom, freedomAxes: out.last.freedomAxes ?? EMPTY_FREEDOM_AXES });
    if (out.instances) setDoc(d => d.instances === doc.instances ? { ...d, instances: out.instances! } : d);
  }, [solve, instances, mates, facesPending, variantPreview, currentTables, documentKey]);

  const isFixed = useCallback((part: string) => {
    if (part === BASE) return true;
    const inst = instances.find(i => i.id === hostOf(part));
    return !!inst?.grounded && !isFlexibleChildPart(inst, part);
  }, [instances]);
  const faceOf = (ref: MateRef) => tableFor(ref.part)?.[ref.face];

  /** Evaluates a two-pick mate draft without committing, returning either the solved preview or a refused draft. */
  const evaluateDraft = (d: MateDraft): { ok: true; preview: MateDraftPreview } | { ok: false; draft: MateDraft } => {
    const fail = (error: string): { ok: false; draft: MateDraft } => ({
      ok: false,
      draft: { ...d, picks: [d.picks[0]], failedSecondPick: d.picks[1], preview: undefined, error },
    });
    const scalarError = validateMateDraftScalar(d.kind, d.distance, d.angle);
    if (scalarError) return fail(scalarError);
    if (facesPending()) return fail(FACES_PENDING);
    let [first, second] = d.picks;
    if (hostOf(first.ref.part) === hostOf(second.ref.part)) return fail('Both faces are on the same part. Pick the second face on another part.');
    const chase = seedMateRefusal(doc, first.ref.part, second.ref.part);
    if (chase) return fail(chase.message);
    // The second pick moves, unless its part is fixed: then the first one does (except gear / rack-pinion which keep pinion/rack order).
    if (isFixed(second.ref.part)) {
      if (isFixed(first.ref.part)) return fail('Both parts are fixed. Pick a face on a part that can move (an instance not fixed in place).');
      if (d.kind !== 'gear' && d.kind !== 'rack-pinion') [first, second] = [second, first];
    }
    const fa = faceOf(first.ref), fb = faceOf(second.ref);
    if (!fa || !fb) return fail('This part’s faces are still being read. Click the face again in a moment.');
    let kinds: MateKind[];
    try { kinds = mateKindsOf({ a: first.ref, b: second.ref }, { a: fa, b: fb }); } catch (e) { return fail(String(e instanceof Error ? e.message : e)); }
    if (d.kind === 'slider' && !kinds.includes('concentric') && !kinds.includes('path')) {
      return fail(studioT(loadStudioLocale(), 'mate.refusal.sliderNeedsAxis'));
    }
    const kind: MateKind =
      d.kind === 'auto'
        ? (kinds[0] ?? 'coincident')
        : d.kind === 'revolute'
          ? 'concentric'
          : d.kind === 'slider'
            ? (kinds.includes('concentric') ? 'concentric' : 'path')
            : d.kind === 'parallel' || d.kind === 'perpendicular'
              ? 'angle'
              : d.kind;
    const resolvedAngle = d.kind === 'parallel' ? 0 : d.kind === 'perpendicular' ? 90 : d.angle;
    const axisFlipPatch = (kind === 'concentric' || kind === 'slot' || kind === 'screw')
      ? (d.axisAlign === 'reversed' ? { flip: true } : d.axisAlign === 'same' ? { flip: false } : {})
      : {};
    const gearRatio = kind === 'gear'
      ? (d.teethA !== undefined && d.teethB !== undefined ? d.teethA / d.teethB : (d.ratio ?? 1))
      : undefined;
    const rawMate: Mate = {
      id: nextMateId(doc, mates.length + 1), kind, a: first.ref, b: second.ref,
      ...(kind === 'distance' ? { distance: d.distance } : {}),
      ...(kind === 'angle' ? { angle: resolvedAngle } : {}),
      ...(kind === 'path' ? { orientation: d.orientation ?? 'tangent', pathRatio: 0.5 } : {}),
      ...(kind === 'slot' ? { pathRatio: 0.5, ...axisFlipPatch } : {}),
      ...(kind === 'concentric' ? axisFlipPatch : {}),
      ...(kind === 'gear' ? { ratio: gearRatio, ...(d.teethA !== undefined && d.teethB !== undefined ? { teethA: d.teethA, teethB: d.teethB } : {}), ...(d.reverse ? { reverse: true } : {}) } : {}),
      ...(kind === 'rack-pinion' ? { pitchRadius: d.pitchRadius ?? 20, ...(d.reverse ? { reverse: true } : {}) } : {}),
      ...(kind === 'screw' ? { pitchMmPerRev: d.pitchMmPerRev ?? 2, ...(d.hand ? { hand: d.hand } : {}), ...(d.axisAlign ? axisFlipPatch : d.flip ? { flip: true } : {}) } : {}),
      ...(kind !== 'concentric' && kind !== 'slot' && kind !== 'screw' && kind !== 'gear' && kind !== 'rack-pinion' && d.flip ? { flip: true } : {}),
    };
    try {
      validateGearOptions(rawMate.kind, rawMate, true);
      validateRackPinionOptions(rawMate.kind, rawMate, true);
      validateScrewOptions(rawMate.kind, rawMate, true);
    } catch (e) { return fail(String(e instanceof Error ? e.message : e)); }
    const home = captureLinkHome(instances, mates, rawMate, tableFor);
    const mate: Mate = home !== undefined ? { ...rawMate, home } : rawMate;
    const why = mateRefusal(mate, fa, fb);
    if (why) return fail(why);
    const beforeSolved = solve(instances, mates);
    const beforeProblems = new Set(beforeSolved.problems.map(p => p.mate));
    const movingHostId = hostOf(mate.b.part);
    const beforeFreedom = movingHostId !== BASE ? beforeSolved.freedom[movingHostId] : undefined;
    const beforeDof = beforeFreedom ? beforeFreedom.slides + beforeFreedom.turns : null;
    const movingPartName = instances.find(i => i.id === movingHostId)?.name ?? movingHostId;
    const overconstrainedWarningFor = (solvedFreedom: Record<string, Freedom>): string | undefined => {
      if (beforeDof === null || beforeDof <= 0) return undefined;
      const afterFreedom = solvedFreedom[movingHostId];
      const afterDof = afterFreedom ? afterFreedom.slides + afterFreedom.turns : 0;
      if (afterDof === 0 && (d.kind === 'revolute' || d.kind === 'slider')) {
        return studioT(loadStudioLocale(), 'mate.overconstrainedWarning', { part: movingPartName });
      }
      return undefined;
    };
    const r = solve(instances, [...mates, mate]);
    const problem = r.problems.find(p => p.mate === mate.id) ?? r.problems.find(p => !beforeProblems.has(p.mate));
    if (r.pending) return fail('The parts’ faces are still being read. Click the face again in a moment.');
    if (problem) return fail(problem.reason);
    const patternWhy = patternMateRefusal(doc, mate, [...mates, mate], r.instances, tableFor);
    if (patternWhy) return fail(patternWhy);
    if ((d.kind === 'revolute' || d.kind === 'slider') && mate.kind === 'concentric') {
      const companionId = nextMateId({ ...doc, mates: [...mates, mate] }, mates.length + 2);
      const companion = buildJointPresetCompanionMate({
        preset: d.kind,
        companionId,
        primary: mate,
        solvedInstances: r.instances,
        tableFor,
      });
      if (companion) {
        const solvedWithCompanion = solve(r.instances, [...mates, mate, companion]);
        const companionProblem = solvedWithCompanion.problems.find(
          p => p.mate === companion.id || !beforeProblems.has(p.mate),
        );
        if (!solvedWithCompanion.pending && !companionProblem) {
          const companionPatternWhy = patternMateRefusal(
            doc,
            companion,
            [...mates, mate, companion],
            solvedWithCompanion.instances,
            tableFor,
          );
          if (!companionPatternWhy) {
            const overconstrainedWarning = overconstrainedWarningFor(solvedWithCompanion.freedom);
            return {
              ok: true,
              preview: {
                resolvedKind: kind,
                mate,
                extraMates: [companion],
                instances: solvedWithCompanion.instances,
                ...(overconstrainedWarning ? { overconstrainedWarning } : {}),
              },
            };
          }
        }
      }
    }
    const overconstrainedWarning = overconstrainedWarningFor(r.freedom);
    return {
      ok: true,
      preview: {
        resolvedKind: kind,
        mate,
        instances: r.instances,
        ...(overconstrainedWarning ? { overconstrainedWarning } : {}),
      },
    };
  };

  /** Stages a two-pick draft into live preview state so the user can inspect/flip before committing (#1028). */
  const previewDraft = (d: MateDraft): MateDraft => {
    if (d.picks.length < 2) return { ...d, preview: undefined };
    const evaluatedDraft = evaluateDraft(d);
    if (!evaluatedDraft.ok) return evaluatedDraft.draft;
    return { ...d, failedSecondPick: undefined, error: undefined, preview: evaluatedDraft.preview };
  };

  /** Adds the mate the two picks make, or says why not (and keeps the first pick). */
  const finish = (d: MateDraft): MateDraft | null => {
    const evaluatedDraft = evaluateDraft(d);
    if (!evaluatedDraft.ok) return evaluatedDraft.draft;
    const appended = [evaluatedDraft.preview.mate, ...(evaluatedDraft.preview.extraMates ?? [])];
    commit(evaluatedDraft.preview.instances, [...mates, ...appended]);
    setSelected(evaluatedDraft.preview.mate.id);
    return null;
  };

  const applyDraft = (): boolean => {
    if (!Object.is(currentDocumentKey.current, documentKey)) return false;
    const current = currentDraftValue();
    if (!current || current.picks.length < 2) return false;
    const next = finish(current);
    setDraftState(next);
    return next === null;
  };

  const clearSecondPick = () => {
    if (!Object.is(currentDocumentKey.current, documentKey)) return;
    const current = currentDraftValue();
    if (!current || current.picks.length < 1) return;
    setDraftState({ ...current, picks: [current.picks[0]], preview: undefined, error: undefined });
  };

  const pick = (hit: Hit): boolean => {
    if (!Object.is(currentDocumentKey.current, documentKey)) return false;
    const draft = currentDraftValue();
    if (!draft) return false;
    let p: MatePick | null = null;
    // A display face may join coplanar faces ("a+b"): the first that is a mateable face names it.
    const named = (part: string, name: string | undefined) => name?.split('+').find(x => tables.get(part)?.[x]) ?? name?.split('+')[0];
    if (hit.instance && hit.instanceFace) {
      const face = instanceBodies.get(hit.instance)?.bodies[hit.instanceFace.body]?.mesh.faces[hit.instanceFace.face];
      const name = named(hit.instance, face?.name), sub = instances.find(i => i.id === hit.instance)?.doc;
      // (A face of a part inside a sub-assembly is kept by that part's path and its own name, not the folded one's, which
      // moves with its siblings.)
      const at = name && sub?.instances?.length ? faceOriginOf(sub, name) : null;
      if (name) p = { ref: at?.path.length ? { part: `${hit.instance}/${at.path.join('/')}`, face: at.face } : { part: hit.instance, face: at?.face ?? name } };
    } else if (hit.face) {
      const name = named(BASE, bodies[hit.face.body]?.mesh.faces[hit.face.face]?.name);
      if (name) p = { ref: { part: BASE, face: name }, body: hit.face.body, face: hit.face.face };
    }
    if (p) addPick(p, true);
    return true;
  };
  const addPick = (p: MatePick, previewOnly = false) => {
    if (!Object.is(currentDocumentKey.current, documentKey)) return;
    const draft = currentDraftValue();
    if (!draft) return;
    if (facesPending()) { setDraftState({ ...draft, error: FACES_PENDING }); return; }
    if (!tableFor(p.ref.part)?.[p.ref.face] && tables.has(hostOf(p.ref.part))) { setDraftState({ ...draft, error: 'This face cannot be mated: pick a flat face or a round (cylindrical) one.' }); return; }
    const next: MateDraft = { ...draft, error: undefined, preview: undefined, picks: draft.picks.length >= 2 ? [p] : [...draft.picks, p] };
    if (next.picks.length === 2) {
      setDraftState(previewOnly ? previewDraft(next) : finish(next));
    } else {
      const scalarError = validateMateDraftScalar(next.kind, next.distance, next.angle);
      setDraftState(scalarError ? { ...next, error: scalarError } : next);
    }
  };
  const pickRef = useRef(pick); pickRef.current = pick;

  // Dev/test hook: a click on an instance's face by its persistent name (canvas picks are not reproducible).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __studioPickInstanceFace: (id: string, name: string) => boolean }).__studioPickInstanceFace = (id, name) => {
      const list = instanceBodies.get(id)?.bodies ?? [];
      for (const [b, body] of list.entries()) {
        const f = body.mesh.faces.findIndex(x => x.name.split('+').includes(name));
        if (f >= 0) return pickRef.current({ face: null, instance: id, instanceFace: { body: b, face: f } });
      }
      return false;
    };
  }, [instanceBodies]);

  const edit = (id: string, patch: Partial<Mate>): string | null => {
    if (!Object.is(currentDocumentKey.current, documentKey) || facesPending()) return FACES_PENDING;
    const old = mates.find(m => m.id === id);
    if (!old) return 'This mate is no longer in the assembly.';
    let mate: Mate = { ...old, ...patch };
    if ('pathDistance' in patch) {
      if (patch.pathDistance === undefined) delete mate.pathDistance;
      else delete mate.pathRatio;
    }
    if ('pathRatio' in patch) {
      if (patch.pathRatio === undefined) delete mate.pathRatio;
      else delete mate.pathDistance;
    }
    if ('upVector' in patch && patch.upVector === undefined) delete mate.upVector;
    if ('driveAngle' in patch) {
      if (patch.driveAngle === undefined) delete mate.driveAngle;
      else delete mate.driveDistance;
    }
    if ('driveDistance' in patch) {
      if (patch.driveDistance === undefined) delete mate.driveDistance;
      else delete mate.driveAngle;
    }
    if (mate.kind === 'gear') {
      if (patch.teethA !== undefined || patch.teethB !== undefined) {
        if (mate.teethA && mate.teethB && patch.ratio === undefined) mate.ratio = mate.teethA / mate.teethB;
      } else if (patch.ratio !== undefined && mate.teethA !== undefined && mate.teethB !== undefined && Math.abs(patch.ratio - mate.teethA / mate.teethB) > 1e-6) {
        delete mate.teethA;
        delete mate.teethB;
      }
      if (patch.teethA === undefined && 'teethA' in patch) delete mate.teethA;
      if (patch.teethB === undefined && 'teethB' in patch) delete mate.teethB;
    }
    try {
      validateFastenedOptions(mate.kind, patch);
      validateBallOptions(mate.kind, patch);
      validateUniversalOptions(mate.kind, patch);
      validateCylindricalOptions(mate.kind, patch);
      validatePathOptions(mate.kind, patch);
      validateSlotOptions(mate.kind, patch);
      validateGearOptions(mate.kind, patch, false);
      validateRackPinionOptions(mate.kind, patch, false);
      validateScrewOptions(mate.kind, patch, false);
      // Switching mate kind drops old kind-only scalar fields.
      if (mate.kind !== old.kind) {
        if (mate.kind !== 'distance') delete mate.distance;
        if (mate.kind !== 'angle') delete mate.angle;
        if (mate.kind === 'ball' || mate.kind === 'universal' || mate.kind === 'cylindrical' || mate.kind === 'gear' || mate.kind === 'rack-pinion') delete mate.flip;
        if (mate.kind !== 'path' && mate.kind !== 'slot') { delete mate.pathDistance; delete mate.pathRatio; }
        if (mate.kind !== 'path') { delete mate.orientation; delete mate.upVector; }
        if (mate.kind !== 'gear') { delete mate.ratio; delete mate.teethA; delete mate.teethB; }
        if (mate.kind !== 'gear' && mate.kind !== 'rack-pinion') delete mate.reverse;
        if (mate.kind !== 'rack-pinion') delete mate.pitchRadius;
        if (mate.kind !== 'screw') { delete mate.pitchMmPerRev; delete mate.hand; }
        if (mate.kind !== 'gear' && mate.kind !== 'rack-pinion' && mate.kind !== 'screw') { delete mate.driveAngle; delete mate.driveDistance; delete mate.home; }
        if (mate.kind === 'rack-pinion' && mate.pitchRadius === undefined) mate.pitchRadius = 20;
        if (mate.kind === 'gear' && mate.ratio === undefined && (mate.teethA === undefined || mate.teethB === undefined)) mate.ratio = 1;
        if (mate.kind === 'screw' && mate.pitchMmPerRev === undefined) mate.pitchMmPerRev = 2;
      }
      if ((mate.kind === 'gear' || mate.kind === 'rack-pinion' || mate.kind === 'screw') && (!mate.home || mate.kind !== old.kind)) {
        const home = captureLinkHome(instances, mates, mate, tableFor);
        if (home) mate = { ...mate, home };
      }
      validateFastenedOptions(mate.kind, mate);
      validateBallOptions(mate.kind, mate);
      validateUniversalOptions(mate.kind, mate);
      validateCylindricalOptions(mate.kind, mate);
      validatePathOptions(mate.kind, mate);
      validateSlotOptions(mate.kind, mate);
      validateGearOptions(mate.kind, mate, true);
      validateRackPinionOptions(mate.kind, mate, true);
      validateScrewOptions(mate.kind, mate, true);
    } catch (e) { return String(e instanceof Error ? e.message : e); }
    const next = prepareCouplingEdit(mates, mate, {
      ...('driveAngle' in patch ? { driveAngle: patch.driveAngle ?? null } : {}),
      ...('driveDistance' in patch ? { driveDistance: patch.driveDistance ?? null } : {}),
    });
    const why = mateRefusal(mate, faceOf(mate.a), faceOf(mate.b));
    if (why) return why;
    const beforeProblems = new Set(solve(instances, mates).problems.map(p => p.mate));
    const r = solve(instances, next), problem = r.problems.find(p => p.mate === id) ?? r.problems.find(p => !beforeProblems.has(p.mate));
    if (r.pending) return FACES_PENDING;
    if (problem) {
      if (problem.mate !== id) {
        const idx = next.findIndex(m => m.id === problem.mate);
        const target = idx >= 0 ? mateLabel(next[idx], idx) : problem.mate;
        return `${target}: ${problem.reason}`;
      }
      return problem.reason;
    }
    const patternWhy = patternMateRefusal(doc, mate, next, r.instances, tableFor);
    if (patternWhy) return patternWhy;
    commit(r.instances, next); return null;
  };

  return {
    mates,
    problems: facesUnavailable ? EMPTY_PROBLEMS : activeProblems,
    tables,
    tableFor,
    freedom: facesUnavailable ? EMPTY_FREEDOM : activeFreedom,
    freedomAxes: facesUnavailable ? EMPTY_FREEDOM_AXES : activeFreedomAxes,
    draft: activeDraft,
    selected: activeSelected,
    currentDraft: currentDraftValue,
    resetSession,
    start: () => { setDraftState({ kind: 'auto', distance: 10, angle: 90, flip: false, orientation: 'tangent', ratio: 1, reverse: false, pitchRadius: 20, pitchMmPerRev: 2, hand: 'right', picks: [] }); setSelected(null); },
    cancel: () => setDraftState(null),
    setDraft: patch => {
      if (!Object.is(currentDocumentKey.current, documentKey)) return;
      const cur = currentDraftValue();
      if (!cur) return;
      const kindChanged = patch.kind !== undefined && patch.kind !== cur.kind;
      const retryConcentric = patch.kind === 'concentric'
        && cur.picks.length === 1
        && cur.failedSecondPick !== undefined
        && patch.picks === undefined;
      const merged: MateDraft = {
        ...cur,
        ...patch,
        ...(kindChanged && !('error' in patch) ? { error: undefined, preview: undefined } : {}),
        ...(retryConcentric ? { picks: [cur.picks[0], cur.failedSecondPick!], failedSecondPick: undefined, error: undefined } : {}),
      };
      if (merged.picks.length === 2) {
        setDraftState(previewDraft(merged));
        return;
      }
      const touchedScalar = kindChanged || 'distance' in patch || 'angle' in patch;
      if (touchedScalar) {
        const scalarError = validateMateDraftScalar(merged.kind, merged.distance, merged.angle);
        setDraftState({ ...merged, error: scalarError ?? undefined });
        return;
      }
      setDraftState(merged);
    },
    select: setSelected,
    applyDraft,
    clearSecondPick,
    pick, edit,
    pickFace: (ref, options) => addPick({ ref }, options?.preview === true),
    stagePick: ref => addPick({ ref }, true),
    lock: (part, to) => {
      if (!Object.is(currentDocumentKey.current, documentKey) || facesPending()) return FACES_PENDING;
      const b = instances.find(i => i.id === part), a = to === BASE ? null : instances.find(i => i.id === to);
      if (!b || (to !== BASE && !a)) return 'Pick the part to lock it to.';
      const driven = drivenRefusal(doc, part, 'it never moves for a lock; lock another part to it.') ?? seedMateRefusal(doc, part, to);
      if (driven) return driven.message;
      const mate: Mate = { id: nextMateId(doc, mates.length + 1), kind: 'lock', a: { part: to, face: '' }, b: { part, face: '' }, rel: lockRel(a ?? null, b) };
      const beforeProblems = new Set(solve(instances, mates).problems.map(p => p.mate));
      const r = solve(instances, [...mates, mate]), problem = r.problems.find(p => p.mate === mate.id) ?? r.problems.find(p => !beforeProblems.has(p.mate));
      if (r.pending) return FACES_PENDING;
      if (problem) return problem.reason;
      const patternWhy = patternMateRefusal(doc, mate, [...mates, mate], r.instances, tableFor);
      if (patternWhy) return patternWhy;
      commit(r.instances, [...mates, mate]); setSelected(mate.id); return null;
    },
    toggleSuppress: id => {
      if (!Object.is(currentDocumentKey.current, documentKey)) return;
      const target = mates.find(m => m.id === id);
      if (!target) return;
      const nextSuppressed = !isMateSuppressed(target);
      const next = mates.map(m => {
        if (m.id !== id) return m;
        if (nextSuppressed) return { ...m, suppressed: true } as MateWithSuppression;
        const copy = { ...m } as MateWithSuppression;
        delete copy.suppressed;
        return copy;
      });
      const r = activeMatesOnly(next).length && !facesPending() ? solve(instances, next) : null;
      commit(r && !r.pending ? r.instances : instances, next);
    },
    remove: id => {
      if (!Object.is(currentDocumentKey.current, documentKey)) return;
      const next = mates.filter(m => m.id !== id);
      const r = next.length && !facesPending() ? solve(instances, next) : null;
      commit(r && !r.pending ? r.instances : instances, next);
      if (activeSelected === id) setSelected(null);
    },
    ground: (id, on) => {
      if (!Object.is(currentDocumentKey.current, documentKey) || facesPending()) return FACES_PENDING;
      const by = activeMatesOnly(mates).filter(m => hostOf(m.b.part) === id);
      if (on && by.length) return `${by.length} mate${by.length > 1 ? 's' : ''} move${by.length > 1 ? '' : 's'} this part. Delete ${by.length > 1 ? 'them' : 'it'} first, or fix the other part instead.`;
      commit(instances.map(i => i.id === id ? { ...i, grounded: on || undefined } : i), mates); return null;
    },
    groundMany: (ids, on) => {
      if (!Object.is(currentDocumentKey.current, documentKey) || facesPending()) return FACES_PENDING;
      const next = groundSelection(doc, ids, on);
      if (next.error !== undefined) return next.error;
      if (next.instances.some((i, index) => i !== instances[index])) commit(next.instances, mates);
      return null;
    },
    without: part => mates.filter(m => hostOf(m.a.part) !== part && hostOf(m.b.part) !== part),
    highlight: (() => {
      if (!activeDraft && !activeSelected) return EMPTY_HIGHLIGHT;
      const sel = mates.find(m => m.id === activeSelected), refs = activeDraft ? activeDraft.picks.map(p => p.ref) : sel ? [sel.a, sel.b] : [];
      // A face by name on the part's evaluated bodies (display faces may join coplanar faces: "a+b").
      const locate = (ref: MateRef) => {
        // (The display's names are the folded sub-assembly's: a path ref is read back through them.)
        const host = hostOf(ref.part), sub = instances.find(i => i.id === host)?.doc, name = ref.part === host || !sub ? ref.face : flatFaceOf(sub, splitPart(ref.part).path, ref.face);
        if (name === null) return null;
        for (const [body, b] of (ref.part === BASE ? bodies : instanceBodies.get(host)?.bodies ?? []).entries()) {
          const face = b.mesh.faces.findIndex(f => f.name.split('+').includes(name));
          if (face >= 0) return { body, face };
        }
        return null;
      };
      return {
        faces: refs.filter(r => r.part === BASE).flatMap(r => { const at = locate(r); return at ? [at] : []; }),
        instanceFaces: refs.filter(r => r.part !== BASE).flatMap(r => { const at = locate(r); return at ? [{ id: hostOf(r.part), ...at }] : []; }),
        instances: (activeDraft?.picks ?? []).filter(p => p.ref.part !== BASE).map(p => hostOf(p.ref.part)),
      };
    })(),
  };
}
