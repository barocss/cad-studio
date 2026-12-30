import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { commands, type Ctx } from '@barocss/cad-model/app';
import {
  classifyCommandPrereq,
  cleanPrereqReason,
  formatSelectionContext,
  localizePrereqReason,
  summarizeCommandHint,
} from '../src/app/commandPrereq.ts';
import { shouldRouteBrowserStepClickToSketchPick } from '../src/app/useBrowserActions.tsx';
import { ribbonShortLabel } from '../src/app/designRibbonDomains.ts';
import {
  launchStudioCommand,
  preferredPickFilterForPrereq,
  shouldClearIncompatibleSelectionForPrereq,
} from '../src/app/studioCommandLaunch.ts';
import { MULTI_TARGET_PICK_COMMANDS } from '../src/app/commandFirstProfile.ts';
import type { StudioNotice } from '../src/app/studioNotice.ts';
import { ModelTools } from '../src/ui/ModelTools.tsx';
import { replaceInternalBodyIds } from '../src/ui/FeatureFailureNotice.tsx';
import { humanizeFaceName } from '../src/app/humanizeEntityIds.ts';
import { translateNoticeText } from '../src/i18n/fieldsRibbonI18n.ts';

function makeStarterCtx() {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };
  return { doc, ev, ctx };
}

test('#1941 classifyCommandPrereq covers all unavailable commands with clean reason, badge, and pill', () => {
  const { ctx } = makeStarterCtx();
  let checkedUnavailable = 0;
  for (const cmd of commands) {
    const avail = cmd.available(ctx);
    if (avail.ok) continue;
    checkedUnavailable++;
    const prereq = classifyCommandPrereq(avail.reason);
    assert.ok(prereq.badge.length >= 2 && prereq.badge.length <= 5, `${cmd.id}: bad badge "${prereq.badge}"`);
    assert.match(prereq.pill, /^Requires: /, `${cmd.id}: pill should start with "Requires: "`);
    assert.ok(!/^\[[A-Z0-9_]+\]/.test(prereq.reason), `${cmd.id}: raw tag leaked in "${prereq.reason}"`);
    assert.ok(['sketch', 'library', 'pick'].includes(prereq.action), `${cmd.id}: invalid action ${prereq.action}`);
  }
  assert.ok(checkedUnavailable >= 50, `expected >= 50 unavailable commands on empty selection, got ${checkedUnavailable}`);

  // Specific high-signal classifications
  assert.equal(cleanPrereqReason('[VALUE] Thicken: pick a surface first.'), 'Pick a surface first.');
  assert.equal(classifyCommandPrereq('Pick a flat face or a finished sketch first.').badge, 'Sk/F');
  assert.equal(classifyCommandPrereq('Pick a flat face or a finished sketch first.').action, 'sketch');
  assert.equal(classifyCommandPrereq('Load a bearing table in the Library panel first.').badge, 'Lib');
  assert.equal(classifyCommandPrereq('Load a bearing table in the Library panel first.').action, 'library');
  assert.equal(classifyCommandPrereq('Add another body so there are two bodies to combine.').badge, '2+B');
  assert.equal(classifyCommandPrereq('Pick an edge to chamfer.').badge, 'Edge');
  assert.equal(classifyCommandPrereq('Select a closed loop of 2 or more edges (or a face loop) to patch.').badge, 'Loop');
  assert.equal(classifyCommandPrereq('Select a sheet body to trim (optionally plus a cutting body).').badge, 'Surf');
  assert.equal(classifyCommandPrereq('Select an open sheet body or its boundary edges.').badge, 'Surf');
  assert.equal(classifyCommandPrereq('Select edges on a solid body: open surfaces cannot be chamfered (use Thicken first).').badge, 'Solid');
  assert.equal(classifyCommandPrereq('Select edges on a solid body: open surfaces cannot be chamfered (use Thicken first).').pill, 'Requires: Solid body');
  assert.equal(classifyCommandPrereq('Select a solid or mesh body to split: use Trim for open surfaces.').badge, 'Solid');
  assert.equal(classifyCommandPrereq('Select the flat face where the hole goes in.').badge, 'Flat');
  assert.equal(classifyCommandPrereq('Select one planar face to place the snap groove on.').badge, 'Flat');
  assert.equal(classifyCommandPrereq('Select one planar face to place the snap groove on.').pill, 'Requires: Flat face');
  const connectorCmd = commands.find(c => c.id === 'connector');
  assert.ok(connectorCmd);
  assert.equal(ribbonShortLabel(connectorCmd), 'Connector');
  assert.equal(summarizeCommandHint('Rounds edges. Not validated for manufacturing.'), 'Rounds edges.');
});

test('#1941 formatSelectionContext summarizes empty and active selections accurately', () => {
  const empty = formatSelectionContext({ faces: [], edges: [], bodies: [] }, 6, 16);
  assert.equal(empty.active, false);
  assert.equal(empty.label, 'No selection · 6/16 ready');

  const faceSel = formatSelectionContext(
    { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] },
    11,
    16,
  );
  assert.equal(faceSel.active, true);
  assert.equal(faceSel.label, '1 face · 11/16 ready');

  const multiSel = formatSelectionContext(
    { faces: [{ body: 0, face: 0 }], edges: [{ body: 0, edge: 1 }, { body: 0, edge: 2 }], bodies: [] },
    13,
    16,
  );
  assert.equal(multiSel.active, true);
  assert.equal(multiSel.label, '1 face, 2 edges · 13/16 ready');
});

test('#1941 ModelTools renders selection context chip, micro-badges on dimmed tiles, and unlocks badges on face selection', () => {
  const { ctx } = makeStarterCtx();

  const renderRibbon = (c: Ctx) => renderToStaticMarkup(
    createElement(ModelTools, {
      workspace: 'Design',
      sketch: null,
      setSketch: () => {},
      clearSketchProfile: () => {},
      sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
      command: {
        ctx: c,
        current: true,
        activeId: null,
        startTool: () => {},
        toolDragStart: () => {},
        toolDragEnd: () => {},
      },
      panels: {
        bomOpen: false,
        setBomOpen: () => {},
        rebuildOpen: false,
        setRebuildOpen: () => {},
        variantsOpen: false,
        setVariantsOpen: () => {},
      },
    }),
  );

  const emptyHtml = renderRibbon(ctx);
  assert.doesNotMatch(emptyHtml, /ribbon-selection-chip/);
  assert.match(emptyHtml, /ribbon-prereq-badge/);
  assert.match(emptyHtml, /data-tip-prereq="Requires: /);
  assert.match(emptyHtml, /data-tip-cta="/);

  const emptyBadgeCount = (emptyHtml.match(/ribbon-prereq-badge/g) ?? []).length;
  assert.ok(emptyBadgeCount >= 6, `expected >= 6 prerequisite badges on empty Solid selection, got ${emptyBadgeCount}`);

  // Select face 0 of starter box -> face-requiring tools unlock without passive ribbon status pill clutter
  const faceCtx: Ctx = { ...ctx, selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] } };
  const faceHtml = renderRibbon(faceCtx);
  assert.doesNotMatch(faceHtml, /ribbon-selection-chip/);
  const faceBadgeCount = (faceHtml.match(/ribbon-prereq-badge/g) ?? []).length;
  assert.ok(
    faceBadgeCount < emptyBadgeCount,
    `expected fewer prerequisite badges after selecting a face (${faceBadgeCount} < ${emptyBadgeCount})`,
  );
});

test('#1941 launchStudioCommand attaches 1-click Start Sketch / Open Library actions and Pick-to-Start inputPick', () => {
  const { doc, ev, ctx } = makeStarterCtx();
  const notices: StudioNotice[] = [];
  let sketchClicked = 0;
  let libraryClicked = 0;

  const runUnavailable = (cmdId: string) => {
    const cmd = commands.find(c => c.id === cmdId);
    assert.ok(cmd, `command ${cmdId} must exist`);
    const ok = launchStudioCommand(cmd, undefined, {
      model: {
        doc,
        evaluated: doc,
        ctx,
        selection: ctx.selection,
        bodies: ev.bodies,
        unavailable: false,
        fresh: true,
        busy: false,
        nativeVertexReady: true,
        hasPlacedSelection: false,
      },
      owner: {
        begin: () => 1,
        canChangeDocument: () => true,
        canUseEarlierCut: () => true,
        cutIntent: () => null,
        canStartLinkedInset: () => true,
      },
      view: {
        closePalette: () => {},
        closeWorkspaceDrafts: () => {},
        notice: m => notices.push(m),
        clearInputNotice: () => {},
        onStartSketch: () => { sketchClicked++; },
        onOpenLibrary: () => { libraryClicked++; },
      },
      entry: {
        derived: () => { throw new Error('unused'); },
        switchHeldCage: () => false,
        sketch: () => {},
        sketch3D: () => {},
        steps: () => {},
        cut: () => {},
        interference: () => {},
        cage: () => {},
        measureReady: () => false,
        measure: () => {},
        immediate: () => {},
        feature: () => { throw new Error('unused'); },
        select: () => {},
        activate: () => {},
      },
    });
    assert.equal(ok, false);
    return notices[notices.length - 1];
  };

  // 1. Sketch-requiring command -> 1-click Start Sketch
  const plateNotice = runUnavailable('sheet-plate');
  assert.match(plateNotice.title, /Requires: Sketch/);
  assert.equal(plateNotice.action?.label, 'Start Sketch');
  assert.equal(plateNotice.inputPick?.id, 'sheet-plate');
  plateNotice.action?.run();
  assert.equal(sketchClicked, 1);

  // 2. Library-requiring command -> 1-click Open Library
  const bearingNotice = runUnavailable('bearing');
  assert.match(bearingNotice.title, /Requires: Library table/);
  assert.equal(bearingNotice.action?.label, 'Open Library');
  bearingNotice.action?.run();
  assert.equal(libraryClicked, 1);

  // 3. Pick-requiring command -> Pick-to-Start notice with inputPick & auto-start copy
  const shellNotice = runUnavailable('shell');
  assert.match(shellNotice.title, /Requires: Face/);
  assert.match(shellNotice.hint, /Select it in the viewport to start automatically\./);
  assert.equal(shellNotice.inputPick?.id, 'shell');
  assert.equal(shellNotice.action, undefined);
});

test('#1390 Project (project-curve) accepts browser-tree sketch clicks (including consumed sketches) and localizes prereq reason', () => {
  const sketchNode = { kind: 'sketch' as const, profile: 'rectangle' as const, min: [0, 0] as [number, number], max: [10, 10] as [number, number] };
  const suppressedSketch = { ...sketchNode, suppressed: true };
  const extrudeNode = { kind: 'extrude' as const, sketch: 0, height: 10 };

  assert.equal(shouldRouteBrowserStepClickToSketchPick('project-curve', sketchNode), true);
  assert.equal(shouldRouteBrowserStepClickToSketchPick('project-curve', suppressedSketch), false);
  assert.equal(shouldRouteBrowserStepClickToSketchPick('project-curve', extrudeNode), false);
  assert.equal(shouldRouteBrowserStepClickToSketchPick(null, sketchNode), false);
  assert.equal(shouldRouteBrowserStepClickToSketchPick('shell', sketchNode), false);

  const koReason = localizePrereqReason('Pick one finished sketch (or one curve) to project onto faces.', 'ko');
  assert.match(koReason, /브라우저 트리|스케치/);
});

test('#1404 & #1406: Delete Face classifies as single Face (not 2+ Targets) and sheet/direct-edit KO i18n is complete', () => {
  const deleteFaceReason =
    'Select the cylindrical wall of a supported through hole, both distinct bore walls of a flat two-hole plate, a supported cylindrical boss top, one full-span box chamfer or fillet, or one full-height chamfer or fillet of a straight L-bracket.';
  const prereqEn = classifyCommandPrereq(deleteFaceReason, 'en');
  assert.equal(prereqEn.kind, 'face');
  assert.equal(prereqEn.pill, 'Requires: Face');
  const prereqKo = classifyCommandPrereq(deleteFaceReason, 'ko');
  assert.equal(prereqKo.kind, 'face');
  assert.equal(prereqKo.pill, '필수: 면');
  assert.match(prereqKo.reason, /관통 구멍/);

  // #1406 sheet-plate and sheet-flange prerequisite KO localization
  const plateKo = localizePrereqReason('Finish a sketch first, or pick one sketch (in the viewport or the History).', 'ko');
  assert.match(plateKo, /스케치/);
  const flangeKo = localizePrereqReason('Pick one straight edge on the skin of a sheet-metal body.', 'ko');
  assert.match(flangeKo, /판금 바디/);
});

test('#1415: Pivot/Rotate Face preserves pre-selected face, avoids edge-lock deadlock, and is multi-target', () => {
  const pivotReason =
    'Select a face and Shift-select its straight edge on rectangular stock, or select an original convex polygon wall and its original cap edge.';
  const prereqEn = classifyCommandPrereq(pivotReason, 'en');
  assert.equal(prereqEn.badge, 'F+E');
  assert.equal(prereqEn.pill, 'Requires: Face + Edge');
  const prereqKo = classifyCommandPrereq(pivotReason, 'ko');
  assert.equal(prereqKo.pill, '필수: 면 + 모서리');
  assert.match(prereqKo.reason, /회전할 평면 면/);

  const withFace = { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] };
  const filterWithFace = preferredPickFilterForPrereq(prereqKo, pivotReason, withFace);
  assert.equal(filterWithFace, 'edge');
  assert.equal(shouldClearIncompatibleSelectionForPrereq(withFace, filterWithFace, pivotReason), false);

  const emptySel = { faces: [], edges: [], bodies: [] };
  assert.equal(preferredPickFilterForPrereq(prereqKo, pivotReason, emptySel), 'all');
  assert.equal(MULTI_TARGET_PICK_COMMANDS.has('pivot-face'), true);
});

test('#1495: Replace Face prereq tag & entry banner are localized (not Shaft/Bore) and Curve Pattern strips raw b3 & localizes multi-piece notice', () => {
  const replaceFaceRaw =
    'Select a supported extrusion face, through-bore cap, original Exact semicylinder upper cap, or original five-span paired sweep inlet or outlet. One prior replacement of the opposite cap is supported.';
  const prereqKo = classifyCommandPrereq(replaceFaceRaw, 'ko');
  assert.equal(prereqKo.kind, 'face');
  assert.equal(prereqKo.pill, '필수: 교체할 면 · 참조 면/곡면');
  assert.doesNotMatch(prereqKo.pill, /축|구멍/);
  assert.match(prereqKo.reason, /교체할 대상 면/);
  assert.doesNotMatch(prereqKo.reason, /semicylinder|through-bore/i);

  const prereqEn = classifyCommandPrereq(replaceFaceRaw, 'en');
  assert.equal(prereqEn.kind, 'face');
  assert.equal(prereqEn.pill, 'Requires: Target face · Reference face/surface');
  assert.match(prereqEn.reason, /Select the target face to replace/);

  // Curve Pattern raw body ID (b3) stripping & entity chip humanization
  assert.doesNotMatch(replaceInternalBodyIds('Curve pattern failed on b3', 'ko'), /\bb3\b/);
  assert.match(replaceInternalBodyIds('Curve pattern failed on b3', 'ko'), /바디 4/);
  assert.doesNotMatch(humanizeFaceName('b3'), /^b3$/);

  // Curve Pattern multi-piece notice KO localization
  const multiPieceKo = translateNoticeText(
    'ko',
    'Contains 5 separate solid pieces grouped as one body — switch Result to "Separate bodies" to keep independent solids.',
  );
  assert.match(multiPieceKo, /5개/);
  assert.match(multiPieceKo, /개별 바디/);
  assert.doesNotMatch(multiPieceKo, /Separate bodies/);

  // #1697: Newer Replace Face prerequisite phrasing must match replaceFace (not surface).
  const replaceFaceNewKo = classifyCommandPrereq(
    'Select a planar face on a solid to replace with a tilted plane or an independent open surface sheet.',
    'ko',
  );
  assert.equal(replaceFaceNewKo.kind, 'face');
  assert.equal(replaceFaceNewKo.pill, '필수: 교체할 면 · 참조 면/곡면');
  assert.notEqual(replaceFaceNewKo.pill, '필수: 곡면');
  assert.match(replaceFaceNewKo.reason, /교체할 대상 면/);
});

test('Structured PrereqCode architecture: exhaustive PREREQ_META_BY_CODE, O(1) studioCommandAvailability codes, external fallback, and browserActionAvailabilityCodes', async () => {
  const {
    PREREQ_META_BY_CODE,
    parseFallbackPrereqString,
    resolveCommandPrereq,
    resolveStructuredPrereq,
  } = await import('../src/app/commandPrereq.ts');
  const { studioCommandAvailability } = await import('../src/app/starterCatalogs.ts');
  const {
    BROWSER_ACTION_REASON_KEY_BY_CODE,
    browserActionAvailability,
    browserActionAvailabilityCodes,
  } = await import('../src/app/browserActionAvailability.ts');

  // 1. Every PrereqCode in PREREQ_META_BY_CODE resolves cleanly in both EN and KO with non-empty strings
  const allCodes = Object.keys(PREREQ_META_BY_CODE) as Array<keyof typeof PREREQ_META_BY_CODE>;
  assert.ok(allCodes.length >= 100, `Expected >= 100 structured PrereqCodes, got ${allCodes.length}`);
  for (const code of allCodes) {
    const params = code === 'UNEXPLODED_TEXT_SKETCH_INDEXED'
      ? { index: 2 }
      : code === 'LIBRARY_CATALOG'
        ? { noun: 'bearing', section: 'BEARINGS' }
        : undefined;
    const en = resolveStructuredPrereq({ code, params }, 'en');
    const ko = resolveStructuredPrereq({ code, params }, 'ko');
    assert.equal(en.code, code);
    assert.equal(ko.code, code);
    assert.ok(en.reason.length > 0 && !en.reason.includes('{'), `EN reason invalid for ${code}: ${en.reason}`);
    assert.ok(ko.reason.length > 0 && !ko.reason.includes('{'), `KO reason invalid for ${code}: ${ko.reason}`);
    assert.ok(/[가-힣]/.test(ko.reason), `KO reason missing Korean text for ${code}: ${ko.reason}`);
    assert.ok(/[가-힣]/.test(ko.pill), `KO pill missing Korean text for ${code}: ${ko.pill}`);
  }

  // 2. Built-in Studio & SDK commands emit structured `avail.prereq.code` directly from studioCommandAvailability
  const { ctx } = makeStarterCtx();
  const sampleExpectedCodes: ReadonlyArray<readonly [string, string]> = [
    ['mounting-boss', 'PLASTIC_MOUNTING_BOSS_FACE'],
    ['snap-fit', 'PLASTIC_SNAP_FIT_FACE'],
    ['lip-groove', 'PLASTIC_LIP_GROOVE_FACE'],
    ['vent', 'PLASTIC_VENT_FACE'],
    ['frame-base-plate', 'FRAME_BASE_PLATE_FACE'],
    ['frame-lug', 'FRAME_LUG_FACE'],
    ['frame-clamp', 'FRAME_CLAMP_FACE'],
    ['frame-splice', 'FRAME_SPLICE_FACE'],
    ['end-cap', 'FRAME_END_CAP_MEMBER'],
    ['gusset', 'FRAME_GUSSET_TWO_MEMBERS'],
    ['weld-bead', 'FRAME_WELD_BEAD_TARGET'],
    ['sheet-flange', 'SHEET_STRAIGHT_EDGE'],
    ['sheet-bend', 'SHEET_BEND_LINE_EDGE'],
    ['sheet-convert', 'SHEET_CONVERT_FACE'],
    ['thicken', 'SURFACE_THICKEN'],
    ['trim-surface', 'SURFACE_TRIM'],
    ['extend-surface', 'SURFACE_EXTEND'],
    ['subd-from-body', 'SUBD_SELECT_BREP'],
    ['bearing', 'LIBRARY_BEARING'],
    ['mount', 'LIBRARY_MOUNT'],
    ['fastener', 'LIBRARY_FASTENER'],
    ['delete-face', 'DELETE_FACE'],
    ['replace-face', 'REPLACE_FACE'],
    ['pivot-face', 'PIVOT_FACE'],
    ['ruled-surface', 'SURFACE_RULED_EDGES'],
    ['revolve', 'REVOLVE_FACE_OR_SKETCH'],
    ['direct-move-edge', 'DIRECT_MOVE_EDGE'],
    ['sheet-path-flange', 'SHEET_PATH_FLANGE'],
  ];
  for (const [cmdId, expectedCode] of sampleExpectedCodes) {
    const cmd = commands.find(c => c.id === cmdId);
    assert.ok(cmd, `Missing command ${cmdId}`);
    const avail = studioCommandAvailability(cmd, ctx);
    assert.equal(avail.ok, false, `Expected ${cmdId} unavailable on empty selection`);
    if (!avail.ok) {
      assert.equal(avail.prereq?.code, expectedCode, `${cmdId} should emit structured code ${expectedCode}`);
      const resolvedKo = resolveCommandPrereq(avail.prereq!, 'ko');
      assert.equal(resolvedKo.code, expectedCode);
      assert.ok(/[가-힣]/.test(resolvedKo.reason));
    }
  }

  // 2b. R2 regressions: ruled-surface Edge badge, revolve/direct-move-edge KO localization, sheet-path-flange Ed/Sk badge
  assert.equal(classifyCommandPrereq('Select 1 or more edges on a single body for the ruled surface.', 'en').badge, 'Edge');
  assert.equal(classifyCommandPrereq('Select 1 or more edges on a single body for the ruled surface.', 'ko').badge, '모서리');
  assert.ok(/[가-힣]/.test(classifyCommandPrereq('Pick a flat face or a finished sketch to revolve.', 'ko').reason));
  assert.ok(/[가-힣]/.test(classifyCommandPrereq('Select one or more edges on a solid body to move, slide, or tilt.', 'ko').reason));
  const pathFlangeEn = classifyCommandPrereq('Pick connected edges on a sheet body, or pick a finished sketch path.', 'en');
  assert.equal(pathFlangeEn.badge, 'Ed/Sk');
  assert.equal(pathFlangeEn.pill, 'Requires: Edge or Sketch');

  // 2c. Prototype-key safety: __proto__, constructor, toString, valueOf safely fall back to GENERIC_SELECTION
  for (const protoKey of ['__proto__', 'constructor', 'toString', 'valueOf']) {
    const res = resolveStructuredPrereq({ code: protoKey as never, fallback: 'Custom fallback' }, 'en');
    assert.equal(res.code, 'GENERIC_SELECTION');
    assert.equal(res.kind, 'selection');
    assert.equal(res.badge, 'Sel');
    assert.equal(res.reason, 'Custom fallback');
    assert.equal(res.action, 'pick');
  }

  // 3. Unknown / third-party plugin strings fall back cleanly without throwing
  assert.equal(parseFallbackPrereqString('Custom third-party plugin needs a spline loop.'), null);
  const customFallback = resolveCommandPrereq('Custom third-party plugin needs an edge selection.', 'en');
  assert.equal(customFallback.kind, 'edge');
  assert.equal(customFallback.badge, 'Edge');
  assert.equal(customFallback.reason, 'Custom third-party plugin needs an edge selection.');

  const genericFallback = resolveCommandPrereq({ code: 'GENERIC_SELECTION', fallback: '[EXT] Plugin: select custom datum.' }, 'en');
  assert.equal(genericFallback.kind, 'selection');
  assert.equal(genericFallback.reason, 'Select custom datum.');

  // 4. browserActionAvailabilityCodes returns typed codes aligned with browserActionAvailability
  const blockedCodes = browserActionAvailabilityCodes({
    currentModel: false,
    editing: false,
    editingRevealOnly: false,
    limitedModelView: false,
    limitedRevealView: false,
    limitedIsolationView: false,
    showingVariant: false,
    dragging: false,
    dialogPending: () => false,
  });
  assert.equal(blockedCodes.reveal, 'WAIT_MODEL_REVEAL');
  assert.equal(blockedCodes.isolation, 'WAIT_MODEL_ISOLATION');
  assert.ok(BROWSER_ACTION_REASON_KEY_BY_CODE[blockedCodes.reveal!]);
  const localizedBlocked = browserActionAvailability({
    currentModel: false,
    editing: false,
    editingRevealOnly: false,
    limitedModelView: false,
    limitedRevealView: false,
    limitedIsolationView: false,
    showingVariant: false,
    dragging: false,
    dialogPending: () => false,
  }, 'ko');
  assert.ok(localizedBlocked.reveal && /[가-힣]/.test(localizedBlocked.reveal));
  assert.ok(localizedBlocked.isolation && /[가-힣]/.test(localizedBlocked.isolation));
});
