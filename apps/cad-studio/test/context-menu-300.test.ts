import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import type { Ctx } from '@barocss/cad-model/app';
import {
  MAX_CONTEXT_MENU_TOP_ITEMS,
  contextMenuCommands,
  detectContextEntity,
  localizeContextCommandLabel,
  partitionContextMenu,
  type MenuAction,
} from '../src/ui/ContextMenu';
import { findMissingI18nKeys, t } from '../src/i18n/studioI18n';

function makeCylinderDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'circle', center: [0, 0], radius: 15 },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 30 },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  };
}

function makeTwoBodyDoc(): StudioDoc {
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 30] },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 20 },
      { id: 'n2', kind: 'sketch', profile: 'rectangle', min: [20, 0], max: [50, 30] },
      { id: 'n3', kind: 'extrude', sketch: 2, height: 20 },
    ],
    outputs: {
      b1: { node: 1, side: 'solid' },
      b2: { node: 3, side: 'solid' },
    },
    nextId: 4,
  };
}

const dummyActions = (primaryCount = 1): MenuAction[] => [
  ...Array.from({ length: primaryCount }, (_, i) => ({
    label: `Primary ${i}`,
    icon: 'cad-measure',
    tier: 'primary' as const,
    run() {},
  })),
  { label: 'Secondary A', icon: 'chat', tier: 'secondary' as const, run() {} },
  { label: 'Secondary B', icon: 'download', tier: 'secondary' as const, run() {} },
];

test('#300 planar face context menu caps top-level items to <=8, excludes Tangent plane & edge tools, and moves advanced macros to More submenu', () => {
  const plate = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);
  const topIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  assert.ok(topIdx >= 0);

  const ctx: Ctx = {
    doc: plate,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] },
  };
  assert.equal(detectContextEntity(ctx), 'planar-face');

  const allCmds = contextMenuCommands(ctx);
  const allIds = allCmds.map(c => c.id);

  // Tangent plane and edge-only fillet/chamfer must NEVER appear on a planar face
  for (const forbidden of ['tangent-plane', 'fillet', 'chamfer', 'full-round']) {
    assert.equal(allIds.includes(forbidden), false, `"${forbidden}" must not appear on a planar face`);
  }

  const part = partitionContextMenu(ctx, dummyActions(1), true);
  const topCount = part.primaryCommands.length + part.primaryActions.length;
  assert.ok(topCount <= MAX_CONTEXT_MENU_TOP_ITEMS, `expected <=${MAX_CONTEXT_MENU_TOP_ITEMS} top-level items on planar face, got ${topCount}`);
  assert.ok(topCount >= 5, `expected core face actions at top level, got ${topCount}`);

  const topCmdIds = part.primaryCommands.map(c => c.id);
  for (const core of ['extrude', 'hole', 'offset-face', 'shell']) {
    assert.ok(topCmdIds.includes(core), `expected core planar face command "${core}" at top level`);
  }

  // Advanced/specialty/macro items are accessible inside More submenu, NOT cluttering top-level
  const moreCmdIds = part.moreCommands.map(c => c.id);
  for (const advanced of ['defeature', 'split-line', 'replace-face', 'sheet-convert', 'dogbone', 'frame-base-plate', 'frame-lug', 'frame-clamp', 'frame-splice', 'text-relief']) {
    assert.equal(topCmdIds.includes(advanced), false, `advanced macro "${advanced}" must not appear at top level`);
    assert.ok(moreCmdIds.includes(advanced), `advanced macro "${advanced}" must remain accessible in More submenu`);
  }
  assert.equal(part.moreActions.length, 2, 'secondary actions must sit in More submenu');
});

test('#300 curved cylindrical face context allows Tangent plane and caps top-level items to <=8', () => {
  const cylDoc = makeCylinderDoc();
  const ev = evaluateDoc(cylDoc, 2);
  assert.ok(ev.ok);
  const cylFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind !== 'plane');
  assert.ok(cylFaceIdx >= 0, 'expected curved cylindrical face on extruded circle');

  const ctx: Ctx = {
    doc: cylDoc,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: cylFaceIdx }], edges: [], bodies: [] },
  };
  assert.equal(detectContextEntity(ctx), 'curved-face');

  const allIds = contextMenuCommands(ctx).map(c => c.id);
  assert.equal(allIds.includes('tangent-plane'), true, 'Tangent plane must be offered on curved cylindrical face');
  assert.equal(allIds.includes('sketch'), false, 'planar-only Sketch must not appear on cylindrical face');
  assert.equal(allIds.includes('offset-plane'), false, 'planar-only Offset plane must not appear on cylindrical face');

  const part = partitionContextMenu(ctx, dummyActions(1), true);
  assert.ok(part.primaryCommands.length + part.primaryActions.length <= MAX_CONTEXT_MENU_TOP_ITEMS);
  assert.ok(
    part.primaryCommands.some(c => c.id === 'tangent-plane'),
    'Tangent plane must be a top-level core command on curved cylindrical face',
  );
});

test('#300 edge, body, multi-body, and empty-canvas contexts stay <=8 top-level items and filter appropriately', () => {
  const plate = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plate, 1);
  assert.ok(ev.ok);

  // 1. Edge context: Fillet & Chamfer at top level, <=8 total
  const edgeCtx: Ctx = {
    doc: plate,
    bodies: ev.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
  };
  assert.equal(detectContextEntity(edgeCtx), 'edge');
  const edgePart = partitionContextMenu(edgeCtx, dummyActions(2), true);
  assert.ok(edgePart.primaryCommands.length + edgePart.primaryActions.length <= MAX_CONTEXT_MENU_TOP_ITEMS);
  const edgeTopIds = edgePart.primaryCommands.map(c => c.id);
  assert.ok(edgeTopIds.includes('fillet'), 'Fillet must be top-level on edge');
  assert.ok(edgeTopIds.includes('chamfer'), 'Chamfer must be top-level on edge');

  // 2. Single body context: Move/Rotate/Mirror/Shell at top level, <=8 total
  const bodyCtx: Ctx = {
    doc: plate,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [0] },
  };
  assert.equal(detectContextEntity(bodyCtx), 'one-body');
  const bodyPart = partitionContextMenu(bodyCtx, dummyActions(3), true);
  assert.ok(bodyPart.primaryCommands.length + bodyPart.primaryActions.length <= MAX_CONTEXT_MENU_TOP_ITEMS);
  assert.ok(bodyPart.primaryCommands.some(c => c.id === 'move'));
  assert.ok(bodyPart.moreCommands.length > 0);

  // 3. Multi-body context: Union/Subtract/Intersect at top level, <=8 total
  const twoDoc = makeTwoBodyDoc();
  const twoEv = evaluateDoc(twoDoc, 4);
  assert.ok(twoEv.ok);
  const multiCtx: Ctx = {
    doc: twoDoc,
    bodies: twoEv.bodies,
    selection: { faces: [], edges: [], bodies: [0, 1] },
  };
  assert.equal(detectContextEntity(multiCtx), 'multi-body');
  const multiPart = partitionContextMenu(multiCtx, dummyActions(3), true);
  assert.ok(multiPart.primaryCommands.length + multiPart.primaryActions.length <= MAX_CONTEXT_MENU_TOP_ITEMS);

  // 4. Empty canvas: excludes hardware generators and stays <=8 top-level items
  const emptyCtx: Ctx = {
    doc: plate,
    bodies: ev.bodies,
    selection: { faces: [], edges: [], bodies: [] },
  };
  assert.equal(detectContextEntity(emptyCtx), 'empty');
  const emptyCmdIds = contextMenuCommands(emptyCtx).map(c => c.id);
  for (const hardware of ['worm-pair', 'spring', 'cam', 'bellcrank', 'turnbuckle', 'rod-end', 'clevis-fork']) {
    assert.equal(emptyCmdIds.includes(hardware), false, `hardware generator "${hardware}" must not appear on empty viewport right-click`);
  }
  const emptyPart = partitionContextMenu(emptyCtx, dummyActions(4), true);
  assert.ok(emptyPart.primaryCommands.length + emptyPart.primaryActions.length <= MAX_CONTEXT_MENU_TOP_ITEMS);

  // 5. Non-command menus (e.g., FeatureHistoryMenu with commands=false) keep all actions directly at top level
  const historyPart = partitionContextMenu(bodyCtx, dummyActions(9), false);
  assert.equal(historyPart.primaryCommands.length, 0);
  assert.equal(historyPart.moreCommands.length, 0);
  assert.equal(historyPart.moreActions.length, 0);
  assert.equal(historyPart.primaryActions.length, 11);
});

test('#300 100% EN/KO i18n parity and localized Korean context menu labels', () => {
  const enToKo = findMissingI18nKeys('en', 'ko');
  const koToEn = findMissingI18nKeys('ko', 'en');
  assert.equal(enToKo.ok, true, `missing/empty KO keys: ${JSON.stringify(enToKo)}`);
  assert.equal(koToEn.ok, true, `extra KO keys: ${JSON.stringify(koToEn)}`);

  const tKo = (k: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t('ko', k, vars);
  const tEn = (k: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t('en', k, vars);

  assert.equal(tEn('ctxMenu.moreActions'), 'More actions');
  assert.equal(tKo('ctxMenu.moreActions'), '추가 도구');
  assert.equal(tKo('ctxMenu.title.face'), '면');
  assert.equal(tEn('ctxMenu.title.face'), 'FACE');
  assert.equal(tKo('ctxMenu.action.measureFromHere'), '여기부터 측정');

  assert.equal(localizeContextCommandLabel(tKo, { id: 'sketch', label: 'Sketch' }), '스케치');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'extrude', label: 'Extrude' }), '돌출');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'hole', label: 'Hole' }), '구멍');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'offset-face', label: 'Offset face' }), '면 오프셋');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'shell', label: 'Shell' }), '셸');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'tangent-plane', label: 'Tangent plane' }), '접평면');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'fillet', label: 'Fillet' }), '필렛');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'chamfer', label: 'Chamfer' }), '모따기');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'sheet-convert', label: 'Convert to sheet' }), '판금으로 변환');
  assert.equal(localizeContextCommandLabel(tKo, { id: 'future-plugin-cmd', label: 'Custom Plugin Op' }), 'Custom Plugin Op');
});
