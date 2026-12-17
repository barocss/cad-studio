import { applySelectCommand, lookOf } from '@barocss/cad-model/app';
import { subdNodeOf, type Command, type Ctx, type Selection, type Values } from '@barocss/cad-model/app/commands';
import type { MeasurePick } from '@barocss/cad-model/app/measure';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import { prepareSketchLaunch, resolveSketchLaunchVertices, shouldOfferSketchPlanePicker } from '../sketch/sketchLaunch';
import { SKETCH3D_COMMAND } from '../skeleton/useSkeletonEditor';
import { STEPS_COMMAND } from './assemblySteps';
import { prepareCutPatternLaunch } from './commandLaunchContext';
import { classifyCommandPrereq, type CommandPrereq } from './commandPrereq';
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
  ISOLATE_SELECTION_COMMAND,
  MESH_REPAIR_COMMAND,
  PEEK_HIDDEN_UNDER_CURSOR_COMMAND,
  SHEET_FLAT_PATTERN_COMMAND,
  SHOW_HIDDEN_UNDER_CURSOR_COMMAND,
  SOLID_TO_MESH_COMMAND,
} from './studioConstants';
import type { StudioNotice } from './studioNotice';
import { prepareStudioFeatureCommand } from './useStudioCommandEntry';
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
    onStartSketch?(): void;
    onOpenLibrary?(): void;
    onLoadStarterCatalog?(kind: StarterCatalogKind, retryCommand: Command): void;
    onStartCommandId?(commandId: string): void;
    onSelectPickFilter?(filter: 'all' | 'face' | 'edge' | 'body'): void;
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
    convertSolidToMesh?(): void;
    repairMesh?(): void;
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
export function preferredPickFilterForPrereq(
  prereq: Pick<CommandPrereq, 'kind' | 'action' | 'pill'>,
  rawReason: string,
): 'all' | 'face' | 'edge' | null {
  const needsSketchProfile = prereq.kind === 'sketch'
    || prereq.kind === 'sketch-or-face'
    || /\bsketch(?:es)?\b|\bprofile(?:s)?\b|스케치|프로파일/i.test(rawReason);
  if (needsSketchProfile) return 'all';
  if (prereq.action !== 'pick') return null;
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
    || /\bfaces?\b/i.test(prereq.pill)
    || /\bfaces?\b/i.test(rawReason)
  ) {
    return 'face';
  }
  if (
    prereq.kind === 'surface'
    || prereq.kind === 'body'
    || prereq.kind === 'bodies'
    || /\bsurfaces?\b|\bsheets?\b|\bbod(?:y|ies)\b|곡면|시트|바디/i.test(rawReason)
  ) {
    return 'all';
  }
  return null;
}

/** Hide a stale active command HUD when a prerequisite notice is shown for a different command (#695). */
export function shouldHideActiveHudForNotice(
  activeCmdId: string | null | undefined,
  inputPickCmdId: string | null | undefined,
): boolean {
  return Boolean(activeCmdId && inputPickCmdId && activeCmdId !== inputPickCmdId);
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
    launchDerivedSketch(cmd.id === SKETCH_AT_MIDPOINT.id ? 'midpoint' : 'projection', { ctx, doc, evaluated }, entry.derived(request));
    return true;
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
  const avail = family ? filletLaunchAvailability(ctx, family) : studioCommandAvailability(cmd, ctx);
  if (!avail.ok) {
    view.clearActiveCommand?.();
    const prereq = classifyCommandPrereq(avail.reason, locale);
    const catalogKind = prereq.action === 'library' ? catalogKindForCommand(cmd.id) : null;
    const starter = starterCommandForPrereq(cmd.id, avail.reason, doc, locale);
    const action = prereq.action === 'library' && catalogKind && view.onLoadStarterCatalog
      ? { label: studioT(locale, 'prereq.action.loadStarter', { name: localizedStarterCatalogLabel(catalogKind, locale) }), run: () => view.onLoadStarterCatalog!(catalogKind, cmd) }
      : prereq.action === 'library' && view.onOpenLibrary
        ? { label: studioT(locale, 'prereq.action.openLibrary'), run: view.onOpenLibrary }
        : starter && view.onStartCommandId
          ? { label: starter.label, run: () => view.onStartCommandId!(starter.commandId) }
          : prereq.action === 'sketch' && view.onStartSketch
            ? { label: studioT(locale, 'prereq.action.startSketch'), run: view.onStartSketch }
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
    if (view.onSelectPickFilter) {
      const nextFilter = preferredPickFilterForPrereq(prereq, avail.reason);
      if (nextFilter) {
        view.onSelectPickFilter(nextFilter);
      }
    }
    view.notice({
      title: `${cmdDisplayLabel} — ${prereq.pill}`,
      hint,
      detail: '',
      inputPick: cmd,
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
  if (cmd.id === SOLID_TO_MESH_COMMAND.id) { entry.convertSolidToMesh?.(); return true; }
  if (cmd.id === MESH_REPAIR_COMMAND.id) { entry.repairMesh?.(); return true; }
  if (cmd.action === 'sketch') {
    if (
      entry.pickSketchPlane
      && shouldOfferSketchPlanePicker({
        command: cmd.id,
        ctx,
        hasPlacedSelection: model.hasPlacedSelection,
        vertexPlane: vertices?.plane,
        constructionPlaneRef: model.activeConstructionPlane,
      })
    ) {
      entry.pickSketchPlane();
      return true;
    }
    const sketch = prepareSketchLaunch({ command: cmd.id, doc, ctx, hasPlacedSelection: model.hasPlacedSelection, vertexPlane: vertices?.plane, constructionPlaneRef: model.activeConstructionPlane });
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
    const next = applySelectCommand(cmd.id, visibleSelectCtx, { sharpEdgeAngleDeg });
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
  if (!cmd.fields) {
    if (cmd.id === 'remove-history' && !owner.canStartLinkedInset()) {
      view.notice({ title: 'Remove History can’t run here', hint: 'Roll forward to the end of history and wait for evaluation to finish first.', detail: '' });
      return false;
    }
    try {
      entry.immediate(cmd.build!(ctx, {}));
    } catch (error) {
      view.notice({ title: `${cmd.label} refused`, hint: error instanceof Error ? error.message : String(error), detail: '' });
      return false;
    }
    return true;
  }
  const next = prepareStudioFeatureCommand({ ...entry.feature({ command: cmd, cutSource: cut.source }), initial, family });
  if (family || cmd.id === 'chamfer') entry.select(next.ctx.selection);
  entry.activate(next);
  return true;
}
