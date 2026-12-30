import { applySelectCommand, edgeLoop, lookOf } from '@barocss/cad-model/app';
import { subdNodeOf, type Command, type Ctx, type Selection, type Values } from '@barocss/cad-model/app';
import type { MeasurePick } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh } from '@barocss/cad-model/engine';
import type { PlaneKind } from '@barocss/cad-model/sketch';
import { prepareSketchLaunch, resolveSketchLaunchVertices, shouldOfferSketchPlanePicker } from '../sketch/sketchLaunch';
import { SKETCH3D_COMMAND } from '../skeleton/useSkeletonEditor';
import { STEPS_COMMAND } from './assemblySteps';
import { prepareCutPatternLaunch } from './commandLaunchContext';
import { classifyCommandPrereq, type CommandPrereq } from './commandPrereq';
import { isMultiTargetPickCommand } from './commandFirstProfile';
import {
  catalogKindForCommand,
  localizedStarterCatalogLabel,
  starterCommandForPrereq,
  studioCommandAvailability,
  type StarterCatalogKind,
} from './starterCatalogs';
import type { Active } from './commandState';
import { filletLaunchAvailability, filletType } from './filletFamily';
import { resolveStudioCommand } from './directFaceRevolve';
import { launchDerivedSketch } from './launchDerivedSketch';
import { PROJECT_TO_SKETCH } from './materialFootprint';
import { captureMeasureTarget, type MeasureTarget } from './measureTargets';
import { currentNativePlanePick, SKETCH_AT_MIDPOINT } from './midpointSketch';
import { LINKED_INSET_EXTRUDE } from './roundedInsetCommand';
import {
  CONVERGENT_MESH_COMMAND,
  MOLD_SPLIT_COMMAND,
  ISOLATE_SELECTION_COMMAND,
  MESH_REPAIR_COMMAND,
  PEEK_HIDDEN_UNDER_CURSOR_COMMAND,
  FRAME_CUT_LIST_COMMAND,
  SHEET_FLAT_PATTERN_COMMAND,
  SHEET_UNFOLD_3D_COMMAND,
  SHOW_HIDDEN_UNDER_CURSOR_COMMAND,
  SOLID_TO_MESH_COMMAND,
  SUBD_TO_NURBS_COMMAND,
} from './studioConstants';
import type { StudioNotice } from './studioNotice';
import { prepareStudioFeatureCommand } from './useStudioCommandEntry';
import { sanitizeRemovedHistoryBaseFeatureName } from '../state/useFeatureHistory';
import { loadStudioLocale, t as studioT, type StudioMessageKey } from '../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../ui/commandI18n';

type SketchEntry = Extract<ReturnType<typeof prepareSketchLaunch>, { ok: true }>;
type FeatureEntry = Parameters<typeof prepareStudioFeatureCommand>[0];

interface StudioCommandLaunch {
  model: {
    doc: StudioDoc;
    evaluated: StudioDoc;
    ctx: Ctx;
    selection: Selection;
    bodies: readonly BodyResult[];
    unavailable: boolean;
    fresh: boolean;
    busy: boolean;
    nativeVertexReady: boolean;
    hasPlacedSelection: boolean;
    activeConstructionPlane?: number | null;
    activeDatumPlane?: PlaneKind | null;
    variant?: string | null;
  };
  owner: {
    begin(): number;
    canChangeDocument(): boolean;
    canUseEarlierCut(): boolean;
    cutIntent(): Parameters<typeof prepareCutPatternLaunch>[0]['intent'];
    canStartLinkedInset(): boolean;
  };
  view: {
    closePalette(): void;
    closeWorkspaceDrafts(cmd: Command): void;
    notice(message: StudioNotice): void;
    clearInputNotice(cmd: Command): void;
    clearActiveCommand?(): void;
    onStartSketch?(resumeCommand?: Command): void;
    onOpenLibrary?(): void;
    onLoadStarterCatalog?(kind: StarterCatalogKind, retryCommand: Command): void;
    onStartCommandId?(commandId: string): void;
    onSelectPickFilter?(filter: 'all' | 'face' | 'edge' | 'vertex' | 'body'): void;
    sharpEdgeAngle?: number;
  };
  entry: {
    derived(request: number): Parameters<typeof launchDerivedSketch>[2];
    switchHeldCage(): boolean;
    sketch(launch: SketchEntry): void;
    pickSketchPlane?(): void;
    sketch3D(): void;
    steps(): void;
    showHiddenUnderCursor?(): void;
    peekHiddenUnderCursor?(): void;
    isolateSelection?(): void;
    openFlatPattern?(): void;
    toggleSheetUnfold3D?(): void;
    openCutList?(): void;
    convertSolidToMesh?(): void;
    repairMesh?(): void;
    openConvergentMesh?(): void;
    openMoldSplit?(): void;
    convertSubdToNurbs?(): void;
    cut(): void;
    interference(): void;
    cage(index: number): void;
    measureReady(): boolean;
    measure(targets: MeasureTarget[]): void;
    immediate(candidate: StudioDoc): void;
    feature(launch: Pick<FeatureEntry['launch'], 'command' | 'cutSource'>): Omit<FeatureEntry, 'family' | 'initial'>;
    select(selection: Selection, instanceSelection?: string[]): void;
    activate(active: Active): void;
  };
}

/**
 * Determine the viewport pick filter that lets the user satisfy a command's prerequisite
 * across both EN and KO locales — including plural `edges` and `loop` prerequisites like
 * Surface Patch (#702) so the pick filter never stays stuck on `'face'`.
 */
export function isDualFaceAndEdgePrereq(rawReason: string): boolean {
  return /\bselect a face\b.*\bedge\b|\bface\b.*\bstraight edge\b|\bstraight edge\b.*\b(?:planar )?(?:mating )?face\b|\bedge\b.*\bmating face\b|\bwall\b.*\bcap edge\b|면.*모서리|모서리.*면/i.test(rawReason);
}

export function preferredPickFilterForPrereq(
  prereq: Pick<CommandPrereq, 'kind' | 'action' | 'pill'>,
  rawReason: string,
  selection?: Pick<Selection, 'faces' | 'edges' | 'bodies'>,
): 'all' | 'face' | 'edge' | 'body' | null {
  const needsSketchProfile = prereq.kind === 'sketch'
    || prereq.kind === 'sketch-or-face'
    || /\bsketch(?:es)?\b|\bprofile(?:s)?\b|스케치|프로파일/i.test(rawReason);
  if (needsSketchProfile) return 'all';
  if (prereq.action !== 'pick') return null;
  // Dual face+edge prerequisites (e.g. Pivot/Rotate Face #1415, Tab & Slot #1428):
  // - If the user already picked a face, guide them to pick the edge without clearing the face.
  // - If the user already picked an edge, guide them to pick the mating face without clearing the edge.
  // - Otherwise keep the filter open ('all') so either the edge or the face can be picked first.
  if (isDualFaceAndEdgePrereq(rawReason)) {
    if (selection && selection.faces.length > 0 && selection.edges.length === 0) {
      return 'edge';
    }
    if (selection && selection.edges.length > 0 && selection.faces.length === 0) {
      return 'face';
    }
    return 'all';
  }
  if (
    prereq.kind === 'edge'
    || prereq.kind === 'loop'
    || /\bedges?\b|모서리/i.test(prereq.pill)
    || /\bedges?\b|모서리/i.test(rawReason)
  ) {
    return 'edge';
  }
  if (
    prereq.kind === 'face'
    || prereq.kind === 'flat-face'
    || prereq.kind === 'shaft'
    || /\bfaces?\b/i.test(prereq.pill)
    || /\bfaces?\b|원통\s*면|구멍.*축/i.test(rawReason)
  ) {
    return 'face';
  }
  if (
    prereq.kind === 'surface'
    || /\bsurfaces?\b|\bsheets?\b|곡면|시트/i.test(rawReason)
  ) {
    return 'all';
  }
  if (
    prereq.kind === 'body'
    || prereq.kind === 'bodies'
    || prereq.kind === 'frame'
    || /\bbod(?:y|ies)\b|\btwo members\b|\bframe members?\b|바디|프레임\s*부재/i.test(rawReason)
  ) {
    return 'body';
  }
  return null;
}

/**
 * Returns true when an unavailable command's required pick filter conflicts with stale selection
 * (e.g. clicking Draft or Shell while an edge is selected), so stale edges/faces are auto-cleared
 * instead of letting Smart Edge Fillet hijack the next viewport click (#1343).
 */
export function shouldClearIncompatibleSelectionForPrereq(
  selection: Pick<Selection, 'faces' | 'edges' | 'bodies'>,
  nextFilter: 'all' | 'face' | 'edge' | 'body' | null,
  rawReason = '',
): boolean {
  if (rawReason && isDualFaceAndEdgePrereq(rawReason)) {
    return false;
  }
  if (nextFilter === 'face') {
    return (selection.edges.length > 0 || selection.bodies.length > 0) && selection.faces.length === 0;
  }
  if (nextFilter === 'edge') {
    return (selection.faces.length > 0 || selection.bodies.length > 0) && selection.edges.length === 0;
  }
  return false;
}

/** Hide a stale active command HUD when a prerequisite notice is shown for a different command (#695). */
export function shouldHideActiveHudForNotice(
  activeCmdId: string | null | undefined,
  inputPickCmdId: string | null | undefined,
): boolean {
  return Boolean(activeCmdId && inputPickCmdId && activeCmdId !== inputPickCmdId);
}

let lastEdgeLoopCycle: {
  readonly body: number;
  readonly seedEdge: number;
} | null = null;

export function resetEdgeLoopCycleState(): void {
  lastEdgeLoopCycle = null;
}

function edgesShareEndpoint(
  a: DisplayMesh['edges'][number],
  b: DisplayMesh['edges'][number],
): boolean {
  const tol = 1e-4;
  const near = (p: readonly [number, number, number], q: readonly [number, number, number]) =>
    Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= tol;
  return near(a.a, b.a) || near(a.a, b.b) || near(a.b, b.a) || near(a.b, b.b);
}

function connectedFaceLoopContainingEdge(mesh: DisplayMesh, seedEdge: number, faceIdx: number): number[] {
  const faceEdges = mesh.edges
    .map((e, idx) => (e && e.faces.includes(faceIdx) ? idx : -1))
    .filter(idx => idx >= 0);
  if (!faceEdges.includes(seedEdge)) return [];
  const visited = new Set<number>([seedEdge]);
  const queue: number[] = [seedEdge];
  while (queue.length > 0) {
    const curIdx = queue.shift()!;
    const curEdge = mesh.edges[curIdx];
    if (!curEdge) continue;
    for (const candIdx of faceEdges) {
      if (visited.has(candIdx)) continue;
      const candEdge = mesh.edges[candIdx];
      if (candEdge && edgesShareEndpoint(curEdge, candEdge)) {
        visited.add(candIdx);
        queue.push(candIdx);
      }
    }
  }
  return [...visited].sort((a, b) => a - b);
}

function distinctCandidateLoopsForSeed(mesh: DisplayMesh, seedEdge: number): number[][] {
  const seed = mesh.edges[seedEdge];
  if (!seed) return [];
  const seen = new Set<string>();
  const out: number[][] = [];
  const pushUnique = (edges: readonly number[]) => {
    const sorted = [...new Set(edges)].sort((a, b) => a - b);
    if (sorted.length === 0) return;
    const key = sorted.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(sorted);
  };
  const primary = edgeLoop(mesh, seedEdge);
  if (primary.length > 1) pushUnique(primary);
  for (const faceIdx of seed.faces) {
    if (faceIdx < 0) continue;
    const faceLoop = connectedFaceLoopContainingEdge(mesh, seedEdge, faceIdx);
    if (faceLoop.length > 1) pushUnique(faceLoop);
  }
  if (out.length === 0) pushUnique([seedEdge]);
  return out;
}

/**
 * Multi-directional `select-edge-loop` resolver:
 * - Click 1 on a single edge selects the primary loop (`edgeLoop`, preserving 100% baseline parity).
 * - Clicking `Select Loop` (`L`) again cycles through the alternate adjacent face perimeter loop
 *   (e.g. switching between the vertical side-wall loop and the horizontal top-face perimeter loop).
 * - Selecting 2+ edges that share a unique face selects that shared face's perimeter loop on the 1st click.
 */
export function resolveCycledEdgeLoopSelection(ctx: Ctx): Selection | null {
  const picked = ctx.selection.edges;
  if (!picked.length) return null;
  const bodyIdx = picked[0].body;
  const sameBody = picked.every(e => e.body === bodyIdx);
  const mesh = sameBody ? ctx.bodies[bodyIdx]?.mesh : undefined;
  if (sameBody && mesh) {
    if (picked.length === 1) {
      const seedEdge = picked[0].edge;
      if (!mesh.edges[seedEdge]) return null;
      const candidates = distinctCandidateLoopsForSeed(mesh, seedEdge);
      lastEdgeLoopCycle = { body: bodyIdx, seedEdge };
      return {
        faces: [],
        edges: candidates[0].map(edge => ({ body: bodyIdx, edge })),
        bodies: [],
      };
    }

    const curSorted = [...new Set(picked.map(e => e.edge))].sort((a, b) => a - b);
    const curKey = curSorted.join(',');

    // 1. Continue cycling from the remembered seed edge when current selection matches one of its candidate loops.
    if (lastEdgeLoopCycle && lastEdgeLoopCycle.body === bodyIdx && mesh.edges[lastEdgeLoopCycle.seedEdge]) {
      const candidates = distinctCandidateLoopsForSeed(mesh, lastEdgeLoopCycle.seedEdge);
      const matchIdx = candidates.findIndex(c => c.join(',') === curKey);
      if (matchIdx >= 0 && candidates.length > 1) {
        const nextEdges = candidates[(matchIdx + 1) % candidates.length];
        return {
          faces: [],
          edges: nextEdges.map(edge => ({ body: bodyIdx, edge })),
          bodies: [],
        };
      }
    }

    // 2. Stateless cycle detection if current selection already matches a candidate loop of one of its edges.
    for (const edgeIdx of curSorted) {
      const candidates = distinctCandidateLoopsForSeed(mesh, edgeIdx);
      const matchIdx = candidates.findIndex(c => c.join(',') === curKey);
      if (matchIdx >= 0 && candidates.length > 1) {
        lastEdgeLoopCycle = { body: bodyIdx, seedEdge: edgeIdx };
        const nextEdges = candidates[(matchIdx + 1) % candidates.length];
        return {
          faces: [],
          edges: nextEdges.map(edge => ({ body: bodyIdx, edge })),
          bodies: [],
        };
      }
    }

    // 3. Disambiguate direction when 2+ picked edges uniquely determine one shared face.
    const firstFaces = mesh.edges[curSorted[0]]?.faces.filter(fi => fi >= 0) ?? [];
    const sharedFaces = firstFaces.filter(fi => curSorted.every(ei => mesh.edges[ei]?.faces.includes(fi)));
    if (sharedFaces.length === 1) {
      const loop = connectedFaceLoopContainingEdge(mesh, curSorted[0], sharedFaces[0]);
      if (loop.length > 1) {
        lastEdgeLoopCycle = { body: bodyIdx, seedEdge: curSorted[0] };
        return {
          faces: [],
          edges: loop.map(edge => ({ body: bodyIdx, edge })),
          bodies: [],
        };
      }
    }
  }
  return applySelectCommand('select-edge-loop', ctx)?.selection ?? null;
}

/** Admit and route a command while App retains the current document and editor ownership. Returns true if launched cleanly. */
export function launchStudioCommand(rawCmd: Command, initial: Values | undefined, { model, owner, view, entry }: StudioCommandLaunch): boolean {
  const cmd = resolveStudioCommand(rawCmd);
  const { doc, evaluated, ctx, selection, bodies, fresh, busy } = model;
  const request = owner.begin();
  if (model.unavailable && (cmd.build || cmd.action === 'sketch' || cmd.action === 'measure' || cmd.action === 'cage')) {
    view.closePalette();
    view.notice({ title: `${cmd.label} not started`, hint: 'Fix the model evaluation or undo the last change first.', detail: '', documentSource: { doc, evaluated } });
    return false;
  }
  if (cmd.id === SKETCH_AT_MIDPOINT.id || cmd.id === PROJECT_TO_SKETCH.id) {
    view.closePalette();
    return launchDerivedSketch(cmd.id === SKETCH_AT_MIDPOINT.id ? 'midpoint' : 'projection', { ctx, doc, evaluated }, entry.derived(request));
  }
  if ((cmd.build || cmd.action === 'sketch' || cmd.action === 'cage' || cmd.action === 'assembly-cut' || cmd.id === SKETCH3D_COMMAND.id)
    && !owner.canChangeDocument()) return false;
  if (cmd.action === 'cage' && entry.switchHeldCage()) return true;

  const vertices = cmd.id === 'sketch' ? resolveSketchLaunchVertices(doc, ctx, model.nativeVertexReady) : null;
  if (vertices?.ok === false) { view.notice(vertices.notice); return false; }
  const locale = loadStudioLocale();
  const translate = (key: StudioMessageKey, vars?: Record<string, string | number>) => studioT(locale, key, vars);
  const cmdDisplayLabel = localizedCommandTooltipLabel(cmd, translate);
  view.closeWorkspaceDrafts(cmd);
  const family = filletType(cmd.id);
  if (family && (!fresh || busy)) {
    view.notice({
      title: studioT(locale, 'fillet.notStartedTitle'),
      hint: studioT(locale, 'fillet.notStartedHint'),
      detail: '',
    });
    return false;
  }
  const cut = prepareCutPatternLaunch({ command: cmd, ctx, doc, selection, intent: owner.cutIntent(), canUseEarlier: owner.canUseEarlierCut() });
  if ('notice' in cut) { view.notice(cut.notice); return false; }
  const availCtx = 'source' in cut && cut.source ? { ...ctx, rectangularCutSource: cut.source } : ctx;
  const avail = family ? filletLaunchAvailability(availCtx, family) : studioCommandAvailability(cmd, availCtx);
  if (!avail.ok) {
    view.clearActiveCommand?.();
    const prereq = classifyCommandPrereq(avail.prereq ?? avail.reason, locale);
    const catalogKind = prereq.action === 'library' ? catalogKindForCommand(cmd.id) : null;
    // Auto-preload starter DRIVES catalog on first Sprocket / Pulley launch so users never hit an
    // empty-library wall before configuring teeth/profile (#1814).
    if (
      prereq.action === 'library'
      && catalogKind === 'drives'
      && (cmd.id === 'sprocket' || cmd.id === 'pulley')
      && view.onLoadStarterCatalog
    ) {
      view.onLoadStarterCatalog('drives', cmd);
      return true;
    }
    const starter = starterCommandForPrereq(cmd.id, avail.reason, doc, locale, avail.prereq);
    const action = prereq.action === 'library' && catalogKind && view.onLoadStarterCatalog
      ? { label: studioT(locale, 'prereq.action.loadStarter', { name: localizedStarterCatalogLabel(catalogKind, locale) }), run: () => view.onLoadStarterCatalog!(catalogKind, cmd) }
      : prereq.action === 'library' && view.onOpenLibrary
        ? { label: studioT(locale, 'prereq.action.openLibrary'), run: view.onOpenLibrary }
        : starter && view.onStartCommandId
          ? { label: starter.label, run: () => view.onStartCommandId!(starter.commandId) }
          : prereq.action === 'sketch' && view.onStartSketch
            ? { label: studioT(locale, 'prereq.action.startSketch'), run: () => view.onStartSketch!(cmd) }
            : undefined;
    const hint = prereq.action === 'library' && catalogKind && view.onLoadStarterCatalog
      ? `${prereq.reason} ${studioT(locale, 'prereq.hint.library')}`
      : starter && view.onStartCommandId
        ? `${prereq.reason} ${studioT(locale, 'prereq.hint.starter', { label: starter.label })}`
        : prereq.action === 'pick'
          ? `${prereq.reason} ${studioT(locale, 'prereq.hint.pick')}`
          : prereq.action === 'sketch'
            ? `${prereq.reason} ${studioT(locale, 'prereq.hint.sketch')}`
            : prereq.reason;
    const nextFilter = preferredPickFilterForPrereq(prereq, avail.reason, selection);
    if (view.onSelectPickFilter && nextFilter) {
      view.onSelectPickFilter(nextFilter);
    }
    if (shouldClearIncompatibleSelectionForPrereq(selection, nextFilter, avail.reason)) {
      entry.select({ faces: [], edges: [], bodies: [] });
    }
    view.notice({
      title: `${cmdDisplayLabel} — ${prereq.pill}`,
      hint,
      detail: '',
      inputPick: cmd,
      inputPickMulti: isMultiTargetPickCommand(cmd.id, prereq.kind),
      action,
    });
    return false;
  }
  if (model.variant) { view.notice({ title: `${cmd.label} can’t run here`, hint: `Showing ${model.variant}: show the master to edit.`, detail: '' }); return false; }
  if (cmd === LINKED_INSET_EXTRUDE && !owner.canStartLinkedInset()) {
    view.notice({ title: 'Linked inset not started', hint: 'Show the latest History of a standalone part.', detail: '' });
    return false;
  }

  view.clearInputNotice(cmd);
  if (cmd.id === SKETCH3D_COMMAND.id) { entry.sketch3D(); return true; }
  if (cmd.id === STEPS_COMMAND.id) { entry.steps(); return true; }
  if (cmd.id === SHOW_HIDDEN_UNDER_CURSOR_COMMAND.id) { entry.showHiddenUnderCursor?.(); return true; }
  if (cmd.id === PEEK_HIDDEN_UNDER_CURSOR_COMMAND.id) { entry.peekHiddenUnderCursor?.(); return true; }
  if (cmd.id === ISOLATE_SELECTION_COMMAND.id) { entry.isolateSelection?.(); return true; }
  if (cmd.id === SHEET_FLAT_PATTERN_COMMAND.id) { entry.openFlatPattern?.(); return true; }
  if (cmd.id === SHEET_UNFOLD_3D_COMMAND.id) { entry.toggleSheetUnfold3D?.(); return true; }
  if (cmd.id === FRAME_CUT_LIST_COMMAND.id) { entry.openCutList?.(); return true; }
  if (cmd.id === SOLID_TO_MESH_COMMAND.id) { entry.convertSolidToMesh?.(); return true; }
  if (cmd.id === MESH_REPAIR_COMMAND.id) { entry.repairMesh?.(); return true; }
  if (cmd.id === CONVERGENT_MESH_COMMAND.id) { entry.openConvergentMesh?.(); return true; }
  if (cmd.id === MOLD_SPLIT_COMMAND.id) { entry.openMoldSplit?.(); return true; }
  if (cmd.id === SUBD_TO_NURBS_COMMAND.id) { entry.convertSubdToNurbs?.(); return true; }
  if (cmd.action === 'sketch') {
    if (
      entry.pickSketchPlane
      && shouldOfferSketchPlanePicker({
        command: cmd.id,
        ctx,
        hasPlacedSelection: model.hasPlacedSelection,
        vertexPlane: vertices?.plane,
        constructionPlaneRef: model.activeConstructionPlane,
        datumPlane: model.activeDatumPlane,
      })
    ) {
      entry.pickSketchPlane();
      return true;
    }
    const sketch = prepareSketchLaunch({
      command: cmd.id,
      doc,
      ctx,
      hasPlacedSelection: model.hasPlacedSelection,
      vertexPlane: vertices?.plane,
      constructionPlaneRef: model.activeConstructionPlane,
      datumPlane: model.activeDatumPlane,
    });
    if (sketch.ok) { entry.sketch(sketch); return true; }
    view.notice(sketch.notice);
    return false;
  }
  if (cmd.action === 'assembly-cut') { entry.cut(); return true; }
  if (cmd.action === 'interference') { entry.interference(); return true; }
  if (cmd.action === 'cage') {
    const index = subdNodeOf(ctx);
    if (index !== null) { entry.cage(index); return true; }
    return false;
  }
  if (cmd.action === 'measure') {
    const face = selection.faces[0], edge = selection.edges[0], vertex = selection.vertices?.[0];
    const first: MeasurePick | undefined = face ?? edge ?? (vertex ? { body: vertex.body, vertex: vertex.at } : undefined);
    const target = first && captureMeasureTarget(first, doc, bodies[first.body],
      !!face && entry.measureReady() && !!currentNativePlanePick(ctx, face, doc));
    entry.measure(target ? [target] : []);
    return true;
  }
  if (cmd.action === 'select') {
    const sharpEdgeAngleDeg = initial && typeof initial.thresholdDeg === 'number'
      ? initial.thresholdDeg
      : view.sharpEdgeAngle;
    const isHiddenBodyIdx = (idx: number) => {
      const b = bodies[idx];
      return !b || Boolean(lookOf(doc, b).hidden);
    };
    // Ensure hidden bodies (including alias-keyed body looks) are excluded from selection commands (#497).
    const hiddenDocBodies: Record<string, typeof doc.bodies extends Record<string, infer T> | undefined ? T : never> = { ...(doc.bodies ?? {}) };
    for (const b of bodies) {
      if (lookOf(doc, b).hidden) {
        hiddenDocBodies[b.key] = { ...(hiddenDocBodies[b.key] ?? {}), hidden: true };
      }
    }
    const visibleSelectCtx: Ctx = {
      ...ctx,
      doc: { ...doc, bodies: hiddenDocBodies },
      selection: {
        ...ctx.selection,
        bodies: (ctx.selection.bodies ?? []).filter(i => !isHiddenBodyIdx(i)),
        faces: (ctx.selection.faces ?? []).filter(f => !isHiddenBodyIdx(f.body)),
        edges: (ctx.selection.edges ?? []).filter(e => !isHiddenBodyIdx(e.body)),
      },
    };
    const next: ReturnType<typeof applySelectCommand> = cmd.id === 'select-edge-loop'
      ? (() => {
          const cycled = resolveCycledEdgeLoopSelection(visibleSelectCtx);
          return cycled ? { selection: cycled } : null;
        })()
      : applySelectCommand(cmd.id, visibleSelectCtx, { sharpEdgeAngleDeg });
    if (next) {
      const filteredSelection: Selection = {
        ...next.selection,
        bodies: (next.selection.bodies ?? []).filter(i => !isHiddenBodyIdx(i)),
        faces: (next.selection.faces ?? []).filter(f => !isHiddenBodyIdx(f.body)),
        edges: (next.selection.edges ?? []).filter(e => !isHiddenBodyIdx(e.body)),
      };
      entry.select(filteredSelection, next.instanceSelection);
    }
    view.closePalette();
    return true;
  }
  if (!cmd.fields || (cmd.id === 'delete-face' && selection.faces.length > 0)) {
    if (cmd.id === 'remove-history' && !owner.canStartLinkedInset()) {
      view.notice({ title: 'Remove History can’t run here', hint: 'Roll forward to the end of history and wait for evaluation to finish first.', detail: '' });
      return false;
    }
    try {
      const built = cmd.build!(ctx, {});
      const targetBodyIdx = selection.bodies[0] ?? selection.faces[0]?.body ?? selection.edges[0]?.body ?? 0;
      const sanitized = cmd.id === 'remove-history'
        ? sanitizeRemovedHistoryBaseFeatureName(doc, built, bodies[targetBodyIdx])
        : built;
      entry.immediate(sanitized);
    } catch (error) {
      view.notice({ title: `${cmd.label} refused`, hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
    return true;
  }
  let next: Active;
  try {
    next = prepareStudioFeatureCommand({ ...entry.feature({ command: cmd, cutSource: cut.source }), initial, family });
  } catch (error) {
    view.clearActiveCommand?.();
    view.notice({
      title: studioT(locale, 'hud.commandLaunchFailedTitle'),
      hint: error instanceof Error ? error.message : String(error),
      detail: '',
    });
    return false;
  }
  if (family || cmd.id === 'chamfer') entry.select(next.ctx.selection);
  entry.activate(next);
  return true;
}
