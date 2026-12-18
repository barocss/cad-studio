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
