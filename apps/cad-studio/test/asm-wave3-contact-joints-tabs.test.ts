import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { JointTree } from '@barocss/cad-model/robot';
import {
  addDocumentContactPair,
  setDocumentContactAllComponents,
  toggleDocumentContactSets,
} from '../src/app/v0524DocumentStates';
import {
  resolveInstanceDragContactScope,
  resolveInstanceMoveWithContactSets,
} from '../src/assembly/contactSetsDrag';
import { formatContactStopBadge } from '../src/viewport/gizmoContactStop';
import { contactStopMarks } from '../src/viewport/ContactStopMarks';
import {
  applyJointLimitToDoc,
  clampJointPoseToSettings,
  defaultJointLimitDraftFor,
  jointLimitDraftFromJoint,
  jointLimitEditorInitialDraft,
  validateJointLimitDraft,
} from '../src/assembly/jointLimitEditor';
import { buildJointPresetCompanionMate } from '../src/assembly/mateUx';
import { formatJointPoseDraft } from '../src/ui/JointsPanel';
import { formatJointDisplayLabel, localizeWorkspaceError } from '../src/robot/RobotWorkspacePanel';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';
import { preflightDraftMotionLimits } from '../src/robotics/motionPreflight';
import { JointsPanel } from '../src/ui/JointsPanel';
import { MatePanel } from '../src/ui/MatePanel';
import {
  addDocumentTab,
  createDefaultDocumentTabs,
  deleteDocumentTab,
  duplicateDocumentTab,
} from '../src/app/documentTabs';
import {
  createDocumentTabDocStore,
  ROOT_DOC_SLOT_ID,
} from '../src/app/documentTabDocs';

function makeBoxBody(minX: number, minY: number, w: number, d: number, h: number, keySuffix: string): BodyResult {
  let doc = emptyDoc();
  const s = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [minX, minY], max: [minX + w, minY + d] });
  doc = withNode(s, { kind: 'extrude', sketch: s.nodes.length - 1, height: h });
  const evaluated = evaluateDoc(doc, 1);
  if (!evaluated.ok || !evaluated.bodies.length) {
    throw new Error('Failed to evaluate synthetic box body');
  }
  return { ...evaluated.bodies[0], key: `body:${keySuffix}` };
}

function makeInstance(id: string, name: string, x: number): PartInstance {
  return {
    id,
    name,
    part: emptyDoc(),
    position: [x, 0, 0],
    rotation: [0, 0, 0],
  };
}

test('#748 Contact Sets selected-pairs stops designated pair and passes cleanly through non-designated instances', () => {
  // Layout along +X: Block A [0..20], Block C [35..45] (unpaired, closer!), Block B [50..60] (paired!)
  const bodyA = makeBoxBody(0, 0, 20, 20, 20, 'instA');
  const bodyC = makeBoxBody(35, -5, 10, 30, 30, 'instC');
  const bodyB = makeBoxBody(50, -5, 10, 30, 30, 'instB');

  const instanceBodies = new Map<string, { key: string; bodies: readonly BodyResult[] }>([
    ['instA', { key: 'kA', bodies: [bodyA] }],
    ['instB', { key: 'kB', bodies: [bodyB] }],
    ['instC', { key: 'kC', bodies: [bodyC] }],
  ]);

  let doc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      makeInstance('instA', 'Block A', 0),
      makeInstance('instB', 'Block B', 50),
      makeInstance('instC', 'Block C', 35),
    ],
  };

  // Enable document Contact Sets in Selected Pairs mode and pair ONLY (instA, instB)
  doc = toggleDocumentContactSets(doc, true, { allComponents: false, clearanceMm: 0 }).doc;
  const paired = addDocumentContactPair(doc, 'instA', 'instB');
  assert.equal(paired.ok, true);
  doc = paired.doc;

  // Dragging Block A by +40 mm passes right through unpaired Block C (x=35) and stops at Block B (x=50 -> delta=30)
  const pairMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instA',
    movingBodies: [bodyA],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [40, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(pairMove.scope.active, true);
  assert.equal(pairMove.scope.source, 'contact-sets');
  assert.equal(pairMove.scope.mode, 'selected-pairs');
  assert.deepEqual([...pairMove.scope.allowedInstanceIds], ['instB']);
  assert.ok(Math.abs(pairMove.result.move[0] - 30) < 1e-3, `expected stop at x=30 against Block B, got ${pairMove.result.move[0]}`);
  assert.ok(pairMove.result.feedback !== null);
  assert.equal(pairMove.result.feedback.movingInstanceName, 'Block A');
  assert.equal(pairMove.result.feedback.hitInstanceName, 'Block B');
  assert.equal(pairMove.result.feedback.contactSetMode, 'selected-pairs');
  assert.equal(formatContactStopBadge(pairMove.result.feedback), '0.00 mm Contact · Block A ↔ Block B');

  // Verify ContactStopMarks carries pair & mode metadata in SVG overlay
  const marksHtml = renderToStaticMarkup(
    React.createElement(
      'svg',
      null,
      contactStopMarks(
        pairMove.result.feedback,
        { size: 20, project: ([x, y]) => [x + 100, y + 100] } as Parameters<typeof contactStopMarks>[1],
        800,
        600,
      ),
    ),
  );
  assert.match(marksHtml, /data-contact-pair="Block A:Block B"/);
  assert.match(marksHtml, /data-contact-set-mode="selected-pairs"/);

  // Dragging unpaired Block C passes freely (no obstacle in scope)
  const unpairedMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instC',
    movingBodies: [bodyC],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [20, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(unpairedMove.scope.active, false);
  assert.deepEqual(unpairedMove.result.move, [20, 0, 0]);
  assert.equal(unpairedMove.result.feedback, null);

  // Switching to All Components mode with 2 mm clearance stops Block A at Block C (gap 15 - 2 = 13 mm)
  doc = setDocumentContactAllComponents(doc, true).doc;
  doc = toggleDocumentContactSets(doc, true, { allComponents: true, clearanceMm: 2 }).doc;
  const allMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instA',
    movingBodies: [bodyA],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [40, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(allMove.scope.mode, 'all');
  assert.ok(Math.abs(allMove.result.move[0] - 13) < 1e-2, `expected stop at x=13 against Block C, got ${allMove.result.move[0]}`);
  assert.ok(allMove.result.feedback !== null);
  assert.equal(formatContactStopBadge(allMove.result.feedback), '2.00 mm Contact · Block A ↔ Block C');

  // Disabling doc.contactSets falls back to toolbar Contact Stop settings
  doc = toggleDocumentContactSets(doc, false).doc;
  const toolbarFallback = resolveInstanceDragContactScope({
    doc,
    movingInstanceId: 'instA',
    baseBodies: [],
    instanceBodies,
    toolbarSettings: { enabled: true, clearanceMm: 1 },
  });
  assert.equal(toolbarFallback.active, true);
  assert.equal(toolbarFallback.source, 'toolbar');
  assert.equal(toolbarFallback.clearanceMm, 1);
});

test('#747 jointLimitEditor validates user units, mutates doc.robot.joints cleanly, and clamps active poses', () => {
  const DEG = 180 / Math.PI;
  const revoluteJoint = {
    key: 'base~link1',
    type: 'revolute' as const,
    limit: { lower: -90 / DEG, upper: 90 / DEG, velocity: 120 / DEG, effort: 5 }, // solver: rad, rad/s, N·m
  };

  // Draft converts solver limits cleanly to user units (deg, deg/s, N·mm)
  const draft = jointLimitDraftFromJoint(revoluteJoint);
  assert.deepEqual(draft, { lower: '-90', upper: '90', velocity: '120', effort: '5000' });

  // Validation rejects malformed / inverted / non-positive values
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '-45', upper: '', velocity: '', effort: '' }),
    { ok: false, code: 'pair_required', field: 'upper' },
  );
  // #1758: zero-range joint lock (min === max) is allowed; inverted limits (min > max) are rejected.
  assert.equal(
    validateJointLimitDraft('revolute', { lower: '45', upper: '45', velocity: '', effort: '' }).ok,
    true,
  );
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '45', upper: '30', velocity: '', effort: '' }),
    { ok: false, code: 'lower_gte_upper', field: 'upper' },
  );
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '-45', upper: '45', velocity: '0', effort: '' }),
    { ok: false, code: 'velocity_non_positive', field: 'velocity' },
  );
  assert.deepEqual(
    validateJointLimitDraft('prismatic', { lower: '-10', upper: '10', velocity: '50', effort: '-5' }),
    { ok: false, code: 'effort_non_positive', field: 'effort' },
  );

  // Valid revolute draft produces canonical user-unit settings and applies immutably to doc.robot.joints
  const valid = validateJointLimitDraft('revolute', { lower: '-45', upper: '45', velocity: '60', effort: '2500' });
  assert.equal(valid.ok, true);
  if (!valid.ok) assert.fail('Expected valid draft');
  assert.deepEqual(valid.settings, { lower: -45, upper: 45, velocity: 60, effort: 2500 });

  const baseDoc = emptyDoc();
  const updatedDoc = applyJointLimitToDoc(baseDoc, 'base~link1', valid.settings);
  assert.equal(baseDoc.robot, undefined);
  assert.deepEqual(updatedDoc.robot?.joints?.['base~link1'], { lower: -45, upper: 45, velocity: 60, effort: 2500 });

  // Immediate pose clamping pulls 75 deg down to 45 deg (in radians) and leaves 30 deg unchanged
  const clampedHigh = clampJointPoseToSettings('revolute', 75 / DEG, valid.settings);
  assert.ok(Math.abs(clampedHigh * DEG - 45) < 1e-9);
  const clampedLow = clampJointPoseToSettings('revolute', -80 / DEG, valid.settings);
  assert.ok(Math.abs(clampedLow * DEG - (-45)) < 1e-9);
  const untouched = clampJointPoseToSettings('revolute', 30 / DEG, valid.settings);
  assert.ok(Math.abs(untouched * DEG - 30) < 1e-9);

  // Clearing limits removes the joint entry cleanly
  const emptyValid = validateJointLimitDraft('revolute', { lower: '', upper: '', velocity: '', effort: '' });
  assert.deepEqual(emptyValid, { ok: true, settings: null });
  const clearedDoc = applyJointLimitToDoc(updatedDoc, 'base~link1', null);
  assert.equal(clearedDoc.robot?.joints, undefined);

  // JointsPanel renders Limits toggle for movable joints and omits it for fixed joints
  const tree: JointTree = {
    version: 1,
    base: 'base',
    links: [
      { id: 'base', part: 'base', name: 'Base' },
      { id: 'link1', part: 'link1', name: 'Link 1' },
      { id: 'link2', part: 'link2', name: 'Link 2' },
    ],
    joints: [
      {
        key: 'base~link1',
        type: 'revolute',
        parent: 'base',
        child: 'link1',
        origin: [0, 0, 0],
        axis: [0, 0, 1],
        limit: { lower: -45 / DEG, upper: 45 / DEG, velocity: 60 / DEG, effort: 2.5 },
        mates: ['m1'],
      },
      {
        key: 'link1~link2',
        type: 'fixed',
        parent: 'link1',
        child: 'link2',
        origin: [0, 0, 20],
        axis: [0, 0, 1],
        mates: ['m2'],
      },
    ],
    loops: [],
    couplings: [],
    problems: [],
    notes: [],
  };
  const html = renderToStaticMarkup(
    React.createElement(JointsPanel, {
      tree,
      instances: [makeInstance('link1', 'Link 1', 0), makeInstance('link2', 'Link 2', 20)],
      onBase: () => {},
      values: { 'base~link1': 0 },
      onValue: () => {},
      onHome: () => {},
      playing: null,
      onPlay: () => {},
      gears: [],
      onEditLimit: () => true,
    }),
  );
  assert.match(html, /data-joint-limit-toggle="base~link1"/);
  assert.doesNotMatch(html, /data-joint-limit-toggle="link1~link2"/);
});

test('#747 documentTabDocs keeps independent StudioDocs for Assembly 1 vs Assembly 2 and clones duplicates cleanly', () => {
  let tabs = createDefaultDocumentTabs('2026-12-16T00:00:00.000Z');
  const store = createDocumentTabDocStore(tabs);

  const part1 = tabs.tabs.find(t => t.id === 'tab-part-1')!;
  const asm1 = tabs.tabs.find(t => t.id === 'tab-assembly-1')!;
  const asm1Doc: StudioDoc = {
    ...emptyDoc(),
    instances: [makeInstance('arm-link-1', 'Arm Link 1', 10)],
  };

  // #1408: Part Studio 1 (root) and Assembly 1 (tab-assembly-1) own isolated StudioDoc slots
  // so clicking Part 1 from Assembly 1 atomically switches viewport, tree, timeline, and ribbon.
  const rootSwitch = store.switchToTab(asm1, asm1Doc);
  assert.equal(rootSwitch.changed, true);
  assert.equal(store.activeSlotId, 'tab-assembly-1');

  // Adding Assembly 2 creates an isolated empty StudioDoc and preserves Assembly 1 in its own slot
  tabs = addDocumentTab(tabs, 'assembly', 'Assembly 2', '2026-12-16T00:01:00.000Z');
  const asm2 = tabs.tabs.find(t => t.id === tabs.activeTabId)!;
  const addRes = store.addTab(asm2, asm1Doc, emptyDoc());
  assert.equal(addRes.changed, true);
  assert.equal(addRes.activeSlotId, asm2.id);
  assert.equal(addRes.nextDoc?.instances?.length ?? 0, 0);

  // Mutating Assembly 2 does not contaminate Assembly 1
  const asm2Edited: StudioDoc = {
    ...addRes.nextDoc!,
    instances: [makeInstance('bracket-1', 'Bracket 1', 42), makeInstance('pin-1', 'Pin 1', 84)],
  };

  // Switching back to Assembly 1 restores arm-link-1 intact
  const backToAsm1 = store.switchToTab(asm1, asm2Edited);
  assert.equal(backToAsm1.changed, true);
  assert.equal(backToAsm1.activeSlotId, 'tab-assembly-1');
  assert.deepEqual(backToAsm1.nextDoc?.instances?.map(i => i.id), ['arm-link-1']);

  // Switching back to Assembly 2 restores bracket-1 & pin-1 intact
  const backToAsm2 = store.switchToTab(asm2, backToAsm1.nextDoc!);
  assert.equal(backToAsm2.changed, true);
  assert.deepEqual(backToAsm2.nextDoc?.instances?.map(i => i.id), ['bracket-1', 'pin-1']);

  // Duplicating Assembly 2 creates an independent deep clone
  tabs = duplicateDocumentTab(tabs, asm2.id, '2026-12-16T00:02:00.000Z');
  const asm2Copy = tabs.tabs.find(t => t.id === tabs.activeTabId)!;
  const dupRes = store.duplicateTab(asm2, asm2Copy, backToAsm2.nextDoc!);
  assert.equal(dupRes.changed, true);
  assert.notEqual(dupRes.nextDoc, backToAsm2.nextDoc);
  assert.deepEqual(dupRes.nextDoc?.instances?.map(i => i.id), ['bracket-1', 'pin-1']);
  dupRes.nextDoc!.instances![0].name = 'Mutated Copy Bracket';
  assert.equal(store.getDocForTab(asm2, dupRes.nextDoc!).instances?.[0].name, 'Bracket 1');

  // Deleting the active duplicate falls back cleanly to Assembly 2
  const nextAfterDelete = deleteDocumentTab(tabs, asm2Copy.id);
  const delRes = store.deleteTab(asm2Copy, nextAfterDelete, dupRes.nextDoc!);
  assert.equal(delRes.changed, true);
  assert.equal(delRes.activeSlotId, asm2.id);
  assert.equal(delRes.nextDoc?.instances?.[0].name, 'Bracket 1');

  // Deleting tab-part-1 while tab-assembly-1 still exists preserves Assembly 1's isolated slot
  const nextWithoutPart1 = deleteDocumentTab(nextAfterDelete, part1.id);
  const delPart1 = store.deleteTab(part1, nextWithoutPart1, delRes.nextDoc!);
  assert.equal(delPart1.changed, false);
  assert.deepEqual(store.getDocForTab(asm1, delRes.nextDoc!).instances?.map(i => i.id), ['arm-link-1']);
});

test('Wave 11A regressions: #1408/#1410/#1411/#1412/#1414 mate presets, clearance guide, step/tab/drawing localization', async () => {
  const { mateKindAcceptsOriginPlane, filterCompatibleFaceEntries } = await import('../src/assembly/mateUx.ts');
  const { computeClearancePairGuideLine } = await import('../src/viewport/clearanceDisplay.ts');
  const { formatClearancePairPartName } = await import('../src/viewport/ClearancePanel.tsx');
  const { formatDocumentTabTitle } = await import('../src/ui/DocumentTabStrip.tsx');
  const { formatStepFaceLabel, formatStepMateKindLabel } = await import('../src/ui/AssemblyStepsPanel.tsx');
  const { localizeMateConflictReason } = await import('../src/ui/MatePanel.tsx');
  const { localizeDrawingIssueMessage } = await import('../src/ui/drawing/IssuesList.tsx');
  const { arbitrateStudioKeyEvent } = await import('../src/app/commands/inputArbitrator.ts');
  const { t: studioT } = await import('../src/i18n/studioI18n.ts');

  // #1411: Slider preset rejects origin planes & planar-only face picks (no silent 3-DOF downgrade)
  assert.equal(mateKindAcceptsOriginPlane('slider'), false);
  assert.equal(mateKindAcceptsOriginPlane('revolute'), false);
  const sliderFiltered = filterCompatibleFaceEntries(
    ['origin:xy', 'face.top', 'hole.cyl1'],
    {
      'origin:xy': { kind: 'plane' } as never,
      'face.top': { kind: 'plane' } as never,
      'hole.cyl1': { kind: 'cylinder' } as never,
    },
    'slider',
  );
  assert.deepEqual(sliderFiltered.entries, ['hole.cyl1']);

  // #1408: Delete key in model-tree scope during sketch mode dispatches to viewport/sketch handler
  const fakeButton = {
    tagName: 'BUTTON',
    isContentEditable: false,
    getAttribute: (attr: string) => (attr === 'data-focus-scope' ? 'model-tree' : null),
    closest: (sel: string) => (sel === '[data-focus-scope]' ? { getAttribute: () => 'model-tree' } : null),
  } as unknown as HTMLElement;
  const arb = arbitrateStudioKeyEvent(
    { key: 'Delete', code: 'Delete', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: fakeButton } as unknown as KeyboardEvent,
    { mode: 'sketch', hasSelection: true, hasActiveCommand: false } as never,
  );
  assert.equal(arb.action, 'dispatch-viewport');

  // #1412: Clearance 3D shortest-distance guide line computes world endpoints from near bands
  const identity = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const guide = computeClearancePairGuideLine({
    version: 1 as never,
    request: 1,
    revision: 'r1',
    near: 10,
    stage: 'ready',
    pairs: [{ a: 'p1/b0', b: 'p2/b0', state: 'near', minGap: 5 } as never],
    overlays: [
      { id: 'p1/b0|p2/b0|band-a', bodyKey: 'p1/b0', positions: new Float32Array([0, 0, 0]), normals: new Float32Array([0, 0, 1]), indices: new Uint32Array([0]), colors: new Float32Array([1, 0, 0]), field: new Float32Array([5]), model: identity, state: 'near', hatched: false, opacity: 0.65 },
      { id: 'p1/b0|p2/b0|band-b', bodyKey: 'p2/b0', positions: new Float32Array([0, 0, 5]), normals: new Float32Array([0, 0, -1]), indices: new Uint32Array([0]), colors: new Float32Array([1, 0, 0]), field: new Float32Array([5]), model: identity, state: 'near', hatched: false, opacity: 0.65 },
    ],
  });
  assert.ok(guide);
  assert.deepEqual(guide.a, [0, 0, 0]);
  assert.deepEqual(guide.b, [0, 0, 5]);
  assert.equal(guide.label, '5 mm');

  // #1414: Raw b0 body suffix stripped in ClearancePanel, dynamic Variables & BOM N localized, step/mate/drawing KO localized
  const labels = new Map([['p1/', 'T-slot profile 20 20×20'], ['p2/', 'End cap 20×20']]);
  assert.equal(formatClearancePairPartName('p1/b0', labels), 'T-slot profile 20 20×20');
  assert.equal(formatClearancePairPartName('p2/b0', labels), 'End cap 20×20');
  assert.equal(formatDocumentTabTitle({ id: 'tab-bom-2', kind: 'bom', title: 'Variables & BOM 2', workspaceTarget: 'Assemble', createdAt: '' }, 'ko'), '변수·BOM 2');
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as never;
  assert.equal(formatStepFaceLabel('origin:xy', koT), '기준 XY 평면');
  assert.equal(formatStepFaceLabel('lib1_bx1.side0', koT), '측면 1');
  assert.equal(formatStepMateKindLabel('Concentric', koT), '동심');
  assert.match(localizeMateConflictReason('Conflicts with Coincident 1: they hold End cap 20×20 999 mm from where this mate puts it.', koT), /Coincident 1.*999 mm/);
  assert.match(localizeDrawingIssueMessage('The text of dimension Ø8 THRU lies over lines of the drawing.', koT), /Ø8 THRU/);
  assert.equal(studioT('ko', 'measure.pickHintChangeFilter').includes('필터: 필터'), false);
});

test('Wave 3 EN/KO i18n keys exist and remain synchronized', () => {
  const en = enMessages as Record<string, string>;
  const ko = koMessages as Record<string, string>;
  const requiredKeys = [
    'v0524.contactSets.selectedPairsHint',
    'jointsPanel.editLimits',
    'jointsPanel.closeLimits',
    'jointsPanel.limitMin',
    'jointsPanel.limitMax',
    'jointsPanel.limitVelocity',
    'jointsPanel.limitEffort',
    'jointsPanel.saveLimits',
    'jointsPanel.clearLimits',
    'jointsPanel.limitError.notFinite',
    'jointsPanel.limitError.pairRequired',
    'jointsPanel.limitError.lowerGteUpper',
    'jointsPanel.limitError.velocityPositive',
    'jointsPanel.limitError.effortPositive',
    'mate.preset.revolute',
    'mate.preset.slider',
  ];
  for (const key of requiredKeys) {
    assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
  }
});

test('#1377 JointLimitEditor pre-fills defaults for unset joints so Save limits clears LIMITS_MISSING for revolute & prismatic joints, and MatePanel exposes 1-DOF Revolute & Slider presets', () => {
  // 1. Unset continuous (+Z) & prismatic (+Y) joints pre-fill finite default drafts matching UI placeholders
  const unsetRotDraft = jointLimitEditorInitialDraft({ key: 'p1~p2#2', type: 'continuous' });
  assert.deepEqual(unsetRotDraft, defaultJointLimitDraftFor('continuous'));
  assert.deepEqual(unsetRotDraft, { lower: '-90', upper: '90', velocity: '90', effort: '5000' });

  const unsetSlideDraft = jointLimitEditorInitialDraft({ key: 'p1~p2#0', type: 'prismatic' });
  assert.deepEqual(unsetSlideDraft, defaultJointLimitDraftFor('prismatic'));
  assert.deepEqual(unsetSlideDraft, { lower: '-50', upper: '50', velocity: '100', effort: '50' });

  // 2. Saving default drafts produces valid JointSettings (never null) and clears LIMITS_MISSING incrementally
  const rotValidated = validateJointLimitDraft('continuous', unsetRotDraft);
  assert.equal(rotValidated.ok, true);
  if (!rotValidated.ok || !rotValidated.settings) assert.fail('Expected finite default revolute settings');
  const slideValidated = validateJointLimitDraft('prismatic', unsetSlideDraft);
  assert.equal(slideValidated.ok, true);
  if (!slideValidated.ok || !slideValidated.settings) assert.fail('Expected finite default prismatic settings');

  const doc0 = emptyDoc();
  const doc1 = applyJointLimitToDoc(doc0, 'p1~p2#2', rotValidated.settings);
  const doc2 = applyJointLimitToDoc(doc1, 'p1~p2#0', slideValidated.settings);
  assert.deepEqual(doc2.robot?.joints?.['p1~p2#2'], { lower: -90, upper: 90, velocity: 90, effort: 5000 });
  assert.deepEqual(doc2.robot?.joints?.['p1~p2#0'], { lower: -50, upper: 50, velocity: 100, effort: 50 });

  // Before saving p1~p2#2, all 3 DOFs are missing; after saving p1~p2#2, p1~p2#2 is removed immediately
  const pre0 = preflightDraftMotionLimits([
    { jointId: 'p1~p2#0' },
    { jointId: 'p1~p2#1' },
    { jointId: 'p1~p2#2' },
  ]);
  assert.equal(pre0.ok, false);
  assert.deepEqual(pre0.missingJointIds, ['p1~p2#0', 'p1~p2#1', 'p1~p2#2']);

  const pre1 = preflightDraftMotionLimits([
    { jointId: 'p1~p2#0' },
    { jointId: 'p1~p2#1' },
    { jointId: 'p1~p2#2', min: doc1.robot?.joints?.['p1~p2#2']?.lower, max: doc1.robot?.joints?.['p1~p2#2']?.upper },
  ]);
  assert.equal(pre1.ok, false);
  assert.deepEqual(pre1.missingJointIds, ['p1~p2#0', 'p1~p2#1']);

  // Prismatic pose clamping stays finite and safe
  assert.equal(clampJointPoseToSettings('prismatic', 75, slideValidated.settings), 50);
  assert.equal(clampJointPoseToSettings('prismatic', -80, slideValidated.settings), -50);
  assert.equal(clampJointPoseToSettings('prismatic', 12, slideValidated.settings), 12);

  // 3. 1-DOF Revolute & Slider preset companion mate builders
  const instA: PartInstance = { id: 'p1', name: 'Bracket 1', doc: emptyDoc(), position: [0, 0, 0], rotation: [0, 0, 0], grounded: true };
  const instB: PartInstance = { id: 'p2', name: 'Bracket 2', doc: emptyDoc(), position: [0, 10, 0], rotation: [0, 0, 0] };
  const tables = new Map([
    ['p1', {
      hole: { kind: 'cylinder' as const, point: [0, 0, 0] as [number, number, number], axis: [0, 1, 0] as [number, number, number], radius: 2.75, outer: false },
      end: { kind: 'plane' as const, point: [0, 0, 0] as [number, number, number], normal: [0, 1, 0] as [number, number, number] },
      side: { kind: 'plane' as const, point: [0, 0, 0] as [number, number, number], normal: [1, 0, 0] as [number, number, number] },
    }],
    ['p2', {
      hole: { kind: 'cylinder' as const, point: [0, 0, 0] as [number, number, number], axis: [0, 1, 0] as [number, number, number], radius: 2.75, outer: false },
      end: { kind: 'plane' as const, point: [0, 0, 0] as [number, number, number], normal: [0, 1, 0] as [number, number, number] },
      side: { kind: 'plane' as const, point: [0, 0, 0] as [number, number, number], normal: [1, 0, 0] as [number, number, number] },
    }],
  ]);
  const primary = { id: 'm1', kind: 'concentric' as const, a: { part: 'p1', face: 'hole' }, b: { part: 'p2', face: 'hole' } };

  const revCompanion = buildJointPresetCompanionMate({
    preset: 'revolute',
    companionId: 'm2',
    primary,
    solvedInstances: [instA, instB],
    tableFor: part => tables.get(part),
  });
  assert.ok(revCompanion, 'Revolute preset must generate an axial-lock companion mate');
  assert.equal(revCompanion?.kind, 'distance');
  assert.equal(revCompanion?.distance, 10);

  const sliderCompanion = buildJointPresetCompanionMate({
    preset: 'slider',
    companionId: 'm2',
    primary,
    solvedInstances: [instA, instB],
    tableFor: part => tables.get(part),
  });
  assert.ok(sliderCompanion, 'Slider preset must generate an anti-rotation angle companion mate');
  assert.equal(sliderCompanion?.kind, 'angle');
  assert.equal(sliderCompanion?.angle, 0);

  // 4. MatePanel dropdown renders both 1-DOF Revolute and Slider presets
  const mateHtml = renderToStaticMarkup(
    React.createElement(MatePanel, {
      assembly: {
        mates: [],
        problems: [],
        tables: new Map(),
        tableFor: () => undefined,
        freedom: {},
        freedomAxes: {},
        draft: { kind: 'auto', distance: 0, angle: 0, flip: false, picks: [] },
        selected: null,
        currentDraft: () => null,
        resetSession: () => ({ discardedDraft: false }),
        start: () => {},
        cancel: () => {},
        setDraft: () => {},
        select: () => {},
        applyDraft: () => false,
        clearSecondPick: () => {},
        pick: () => false,
        lock: () => null,
        pickFace: () => {},
        stagePick: () => {},
        edit: () => null,
        remove: () => {},
        ground: () => null,
        groundMany: () => null,
        without: () => [],
        highlight: { faces: [], instanceFaces: [], instances: [] },
      },
      instances: [instA, instB],
      onRefused: () => {},
    }),
  );
  assert.match(mateHtml, /value="revolute"/);
  assert.match(mateHtml, /value="slider"/);
});

test('#1815 & #1807: fixed 0-DOF hides contradictory Angle 1 direct drive, near-zero IK residuals snap to 0, workspace errors localize without internal IDs, and EN/KO i18n parity holds', () => {
  // 1) Near-zero IK residuals (e.g. 2.499687e-7) must format as "0" instead of clipped scientific notation
  assert.equal(formatJointPoseDraft(2.499687e-7), '0');
  assert.equal(formatJointPoseDraft(-5e-8), '0');
  assert.equal(formatJointPoseDraft(12.123456789), '12.123456789');

  // 2) Fixed 0-DOF assembly with an angle mate must NOT expose contradictory Multi-DOF direct drive sliders
  const fixedTree: JointTree = {
    version: 1,
    base: 'inst1',
    links: [
      { id: 'inst1', part: 'inst1', name: 'Block Base' },
      { id: 'inst2', part: 'inst2', name: 'Cylinder Shaft' },
      { id: 'dummy1', part: null, name: 'dummy' },
    ],
    joints: [
      {
        key: 'inst1~inst2',
        type: 'fixed',
        parent: 'inst1',
        child: 'inst2',
        origin: [0, 0, 0],
        axis: [0, 0, 1],
        mates: ['m1', 'm2', 'm3'],
      },
    ],
    loops: [],
    couplings: [],
    problems: [],
    notes: [],
  };
  const fixedDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [makeInstance('inst1', 'Block Base', 0), makeInstance('inst2', 'Cylinder Shaft', 0)],
    mates: [
      { id: 'm3', kind: 'angle', angle: 150, a: { part: 'inst1', face: 'side0' }, b: { part: 'inst2', face: 'side0' } },
    ],
  };
  const fixedHtml = renderToStaticMarkup(
    React.createElement(JointsPanel, {
      tree: fixedTree,
      instances: fixedDoc.instances!,
      doc: fixedDoc,
      solverDof: 0,
      onBase: () => {},
      values: {},
      onValue: () => {},
      onHome: () => {},
      playing: null,
      onPlay: () => {},
      gears: [],
      onEditMate: () => null,
    }),
  );
  assert.doesNotMatch(fixedHtml, /data-joints-multidof-controls/);

  // 3) Workspace no-limits error localizes to KO/EN with human-readable joint label instead of raw p1~p2#1
  const slideTree: JointTree = {
    version: 1,
    base: 'p1',
    links: [
      { id: 'p1', part: 'p1', name: 'T-slot profile 20' },
      { id: 'p2', part: 'p2', name: 'End cap 20×20' },
    ],
    joints: [
      {
        key: 'p1~p2#1',
        type: 'prismatic',
        parent: 'p1',
        child: 'p2',
        origin: [0, 0, 0],
        axis: [0, 1, 0],
        mates: ['m1'],
      },
    ],
    loops: [],
    couplings: [],
    problems: [],
    notes: [],
  };
  const displayLabel = formatJointDisplayLabel(slideTree.joints[0]!, slideTree, [], 'ko');
  assert.ok(displayLabel.includes('T-slot profile 20'));
  assert.ok(displayLabel.includes('End cap 20×20'));
  assert.ok(!displayLabel.includes('p1~p2#1'));

  const koErr = localizeWorkspaceError('slide p1~p2#1 has no limits: its range is not known', slideTree, [], 'ko');
  assert.ok(!koErr.includes('p1~p2#1'), `Expected internal ID stripped, got: ${koErr}`);
  assert.ok(koErr.includes('한계'), `Expected Korean message, got: ${koErr}`);

  // 4) 100% EN/KO i18n parity
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity mismatch: ${JSON.stringify(parity)}`);
});

test('#1797 assembly regressions: clearance overlap-centroid guide fallback & mates folder in ModelTree', async () => {
  const { computeClearancePairGuideLine } = await import('../src/viewport/clearanceDisplay.ts');
  const { flattenModelTree } = await import('../src/ui/modelTree/modelTreeModel.ts');

  const identity = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // Overlap pair with overlap-a overlay but without band-a/band-b still produces a 0 mm guide badge.
  const overlapGuide = computeClearancePairGuideLine({
    version: 1 as never,
    request: 2,
    revision: 'r2',
    near: 5,
    stage: 'overlaps',
    pairs: [{ a: 'p1/b0', b: 'p2/b0', state: 'overlap', minGap: 0, overlap: { volume: 807.69 } } as never],
    overlays: [
      {
        id: 'p1/b0|p2/b0|overlap-a',
        bodyKey: 'p1/b0',
        positions: new Float32Array([10, 0, 0, 20, 0, 0, 15, 10, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        colors: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
        model: identity,
        state: 'overlap',
        hatched: false,
        opacity: 0.65,
      },
    ],
  });
  assert.ok(overlapGuide, 'Overlap pair without band overlays must still produce a 0 mm guide badge');
  assert.equal(overlapGuide.label, '0 mm');

  // flattenModelTree emits a 'mates' folder and mate rows when mates are present.
  const rows = flattenModelTree({
    bodies: [],
    fresh: true,
    expandedBodies: new Set(),
    bodySteps: () => [],
    planes: [],
    sketches: [],
    skeletons: [],
    instances: [],
    openPaths: new Set(),
    singleSelectedInstance: null,
    mates: [
      { id: 'm1', kind: 'coincident', a: { part: 'inst1', face: 'n0.top' }, b: { part: 'inst2', face: 'n0.bottom' } } as never,
    ],
    cuts: [],
    direct: [],
  });
  assert.ok(rows.some(r => r.data.kind === 'head' && r.data.section === 'mates' && r.data.count === 1));
  assert.ok(rows.some(r => r.data.kind === 'mate' && r.data.id === 'm1'));
});
