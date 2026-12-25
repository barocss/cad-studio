import assert from 'node:assert/strict';
import test from 'node:test';

import {
  evaluateHudDomainGuards,
  resolveHudFieldDomainMeta,
  resolveHudStepPlasticLabel,
} from '../src/ui/hudDomainGuards';
import { resolvePlasticSplitSectionTitle } from '../src/ui/modelToolsRibbonPortal';
import {
  computeErrorBoxMaxHeightPx,
  getSheetPopoverZIndex,
  isPopoverAboveToolPanel,
  resolveSheetFloatingRect,
  TOOL_PANEL_Z_INDEX,
} from '../src/sheet/sheetOverlayLayering';
import {
  reducePartsDropdownState,
  resolvePartsDropdownKeyboardAction,
  resolvePartsErrorCardLayout,
  resolvePartsFloatingClearOfViewCube,
} from '../src/features/parts/partsOverlayAndDropdownGuards';
import type { Active } from '../src/app/commandState';

function makeMockActive(cmdId: string, values: Record<string, number | string>): Active {
  return {
    cmd: { id: cmdId, label: cmdId, icon: 'box' } as Active['cmd'],
    ctx: {
      doc: { format: 'barocss-studio', version: 1, nodes: [], parameters: {} } as unknown as Active['ctx']['doc'],
      bodies: [
        {
          id: 'b1',
          name: 'Housing',
          mesh: {
            positions: new Float32Array([0, 0, 0, 80, 60, 40]),
            faces: [],
          },
        } as unknown as Active['ctx']['bodies'][number],
      ],
      selection: { faces: [], edges: [], bodies: [0] },
    } as unknown as Active['ctx'],
    values,
    preview: 'ok',
  } as unknown as Active;
}

test('Hud domain guards validate rib dimensions, boss auto-start, and mesh planar/hollow bounds', () => {
  const oversizeRib = makeMockActive('rib', { length: 500, width: 2, protrusion: 4 });
  const ribSnap = evaluateHudDomainGuards(oversizeRib, 'en');
  assert.equal(ribSnap.ribMaxAllowedMm, 320);
  assert.equal(ribSnap.domainBlocked, true);
  assert.ok(ribSnap.domainErrorSummary && ribSnap.domainErrorSummary.includes('320'));

  const validRib = makeMockActive('rib', { length: 24, width: 2, protrusion: 6 });
  assert.equal(evaluateHudDomainGuards(validRib, 'ko').domainBlocked, false);

  const bossAwaiting = makeMockActive('mounting-boss', {});
  const bossSnap = evaluateHudDomainGuards(bossAwaiting, 'en');
  assert.equal(bossSnap.bossAutoStart?.phase, 'awaitingFace');
  assert.ok(bossSnap.boreOverlayClearRect && bossSnap.boreOverlayClearRect.x <= 884);

  const badPlanar = makeMockActive('convert-mesh-to-cad', { planarAngle: 25 });
  assert.equal(evaluateHudDomainGuards(badPlanar, 'en').domainBlocked, true);
  const planarMeta = resolveHudFieldDomainMeta('convert-mesh-to-cad', 'planarAngle', 'en', null);
  assert.equal(planarMeta.minOverride, 0.5);
  assert.equal(planarMeta.maxOverride, 15);

  const badHollow = makeMockActive('hollow', { wallThickness: 0 });
  assert.equal(evaluateHudDomainGuards(badHollow, 'ko').domainBlocked, true);

  assert.equal(
    resolveHudStepPlasticLabel('rib', 'Top face (b1)', 'en'),
    'Top face',
  );
});

test('Ribbon portal and sheet/parts layout guards enforce ViewCube clearance, Escape close, and z-index order', () => {
  assert.ok(resolvePlasticSplitSectionTitle('plastic-ribs-split', 'en'));
  const escAction = resolvePartsDropdownKeyboardAction({ code: 'Escape', isComposing: false }, 'gears');
  assert.deepEqual(escAction, { type: 'ESCAPE' });
  assert.equal(reducePartsDropdownState('gears', escAction!), null);

  const clearParts = resolvePartsFloatingClearOfViewCube(
    { x: 1080, y: 70, width: 200, height: 120 },
    { x: 1140, y: 56, width: 120, height: 120 },
  );
  assert.equal(clearParts.adjusted, true);
  assert.ok(clearParts.box.x <= 924);

  const errLayout = resolvePartsErrorCardLayout(760, 52, 168);
  assert.equal(errLayout.clearOfBottomToolbar, true);

  const popZ = getSheetPopoverZIndex();
  assert.equal(isPopoverAboveToolPanel(popZ, TOOL_PANEL_Z_INDEX), true);
  assert.ok(computeErrorBoxMaxHeightPx(540, 48) > 400);
  const clamped = resolveSheetFloatingRect(
    { top: 4, left: 1200, width: 240, height: 160 },
    {
      viewportWidth: 1280,
      viewportHeight: 800,
      recoveryBadgeRightPx: 140,
      recoveryBadgeBottomPx: 44,
      viewCubeReservePx: 140,
      footerReservePx: 64,
    },
  );
  assert.ok(clamped.left <= 900);
});

test('#1888 & #1898: Hole/LinearPattern invalid input guards block immediately and CircularPattern re-edit exposes Axis with 360/count angle', async () => {
  const { createPatternHistoryEditCommand } = await import('../src/app/mcadCommands/patternHistoryEditCommand');
  const { syncParametricMadeValues } = await import('../src/app/studioParameterActions');

  const makeCmdActive = (id: string, values: Record<string, string | number>) => ({
    cmd: { id, label: id, icon: id, hint: '', group: 'create', keywords: '', fields: () => [], defaults: () => ({}), build: () => ({}) },
    values,
    preview: 'ok',
    ctx: { doc: { nodes: [], outputs: {}, parameters: {} }, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
  }) as unknown as Parameters<typeof evaluateHudDomainGuards>[0];

  // #1888: Hole d <= 0 and Linear Pattern spacing <= 0 immediately trigger domainBlocked (no stuck 'evaluating...')
  const zeroHole = evaluateHudDomainGuards(makeCmdActive('hole', { d: 0, type: 'simple' }), 'ko');
  assert.equal(zeroHole.domainBlocked, true);
  assert.ok(zeroHole.domainErrorSummary?.includes('0 mm'));

  const badCsk = evaluateHudDomainGuards(makeCmdActive('hole', { d: 10, type: 'countersink', csd: 8 }), 'ko');
  assert.equal(badCsk.domainBlocked, true);
  assert.ok(badCsk.domainErrorSummary?.includes('카운터싱크'));

  const negSpacing = evaluateHudDomainGuards(makeCmdActive('linear-pattern', { spacing: -10, count: 3 }), 'ko');
  assert.equal(negSpacing.domainBlocked, true);
  assert.ok(negSpacing.domainErrorSummary?.includes('0 mm'));

  // #1898: Circular pattern re-edit exposes Axis and computes 360 / count (never 360 / (count - 1))
  const patternDoc = {
    format: 'barocss-cad-model',
    schema: 4,
    units: 'mm',
    parameters: {},
    outputs: { b0: { node: 2, side: 'solid' } },
    nodes: [
      { id: 'n1', kind: 'sketch', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'circle', center: [15, 0], radius: 5 },
      { id: 'n2', kind: 'extrude', sketch: 0, height: 10, made: { command: 'cylinder', values: { r: 5, h: 10 } } },
      { id: 'n3', kind: 'circular-pattern', parent: { node: 1, side: 'solid' }, axis: 'z', angle: 90, count: 4, span: 360 },
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;

  const cmd = createPatternHistoryEditCommand(2, patternDoc);
  assert.ok(cmd, 'circular-pattern history edit command should exist');
  const fakeCtx = { doc: patternDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Parameters<NonNullable<typeof cmd.fields>>[0];
  const fields = cmd.fields ? cmd.fields(fakeCtx, { count: 4, span: 360, axis: 'z' }) : [];
  assert.ok(fields.some(f => f.key === 'axis' || f.key === 'patternAxis'), 'circular-pattern re-edit must expose Axis field');
  const built = cmd.build!(fakeCtx, { count: 4, span: 360, axis: 'x' });
  const rebuiltNode = built.nodes[2];
  assert.equal(rebuiltNode?.kind, 'circular-pattern');
  if (rebuiltNode?.kind === 'circular-pattern') {
    assert.equal(rebuiltNode.axis, 'x');
    assert.equal(rebuiltNode.angle, 90);
  }

  // #1888: syncParametricMadeValues refreshes Cylinder made.values.r after radius edit
  const editedCylDoc = {
    ...patternDoc,
    nodes: [
      { ...patternDoc.nodes[0], radius: 10 },
      patternDoc.nodes[1],
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const synced = syncParametricMadeValues(editedCylDoc);
  const extNode = synced.nodes[1];
  assert.equal(extNode?.kind === 'extrude' && extNode.made?.values?.r, 10);
});
