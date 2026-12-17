import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { xyPlane } from '@barocss/cad-model/sketch';
import { resolveDeleteSelectionTarget } from '../src/state/useFeatureHistory';
import { humanizeFaceName } from '../src/app/humanizeEntityIds';
import { resolveChipShortcut } from '../src/ui/ContextualActionChips';
import { DEFAULT_KEYMAP_PREFERENCES, getShortcutLabel } from '../src/app/commands/keymap';

test('#721: Delete key targets selected feature step (editNode) instead of body/sketch when no sub-entity overrides it', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', min: [0, 0], max: [40, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 8 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, face: 'n2.top', center: [20, 10], diameter: 8, depth: 8 });

  // Clicking `Extrude 8` in the left tree sets editNode=1 AND selection.bodies=[0].
  const target = resolveDeleteSelectionTarget({
    doc,
    editNode: 1,
    selection: { faces: [], edges: [], bodies: [0], sketches: [] },
    skeletonSelection: [],
  });
  assert.deepEqual(target, { kind: 'node', index: 1 });

  // Clicking a body row clears editNode (null), so Delete targets the body.
  const bodyTarget = resolveDeleteSelectionTarget({
    doc,
    editNode: null,
    selection: { faces: [], edges: [], bodies: [0], sketches: [] },
    skeletonSelection: [],
  });
  assert.deepEqual(bodyTarget, { kind: 'bodies', indices: [0] });

  // Explicit sketch selection still routes to that sketch node.
  const sketchTarget = resolveDeleteSelectionTarget({
    doc,
    editNode: 1,
    selection: { faces: [], edges: [], bodies: [], sketches: [0] },
    skeletonSelection: [],
  });
  assert.deepEqual(sketchTarget, { kind: 'node', index: 0 });
});

test('#726: humanizeFaceName labels planar patch/facet faces as Planar face instead of Curved face', () => {
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', min: [0, 0], max: [40, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });

  assert.equal(humanizeFaceName('n2.patch0', doc, { isPlanar: true }), 'Extrude 1 · Planar face');
  assert.equal(humanizeFaceName('n2.facet_back', doc, { isPlanar: true }), 'Extrude 1 · Planar face');
  assert.equal(humanizeFaceName('n2.patch0+n2.patch1', doc, { isPlanar: true }), 'Extrude 1 · Planar face');
  assert.equal(humanizeFaceName('n2.patch0', doc, { isPlanar: false }), 'Extrude 1 · Curved face');
  assert.equal(humanizeFaceName('n2.bandA_0_0+n2.bandB_0_0', doc), 'Extrude 1 · Curved face');
});

test('#730: resolveChipShortcut keeps Fillet All quickbar shortcut synchronized with the active keymap', () => {
  // Default keymap binds feature.fillet to Alt+F (never stale Shift+F).
  const expectedDefault = getShortcutLabel('feature.fillet', DEFAULT_KEYMAP_PREFERENCES);
  assert.ok(expectedDefault, 'feature.fillet must have an active shortcut label');
  assert.equal(
    resolveChipShortcut({ id: 'fillet', shortcut: 'Shift+F' }, DEFAULT_KEYMAP_PREFERENCES),
    expectedDefault,
  );
  assert.notEqual(
    resolveChipShortcut({ id: 'fillet', shortcut: 'Shift+F' }, DEFAULT_KEYMAP_PREFERENCES),
    getShortcutLabel('view.fit', { ...DEFAULT_KEYMAP_PREFERENCES, overrides: { 'view.fit': ['Shift+F'] } }),
  );
  // User override on feature.fillet is reflected immediately on the chip badge.
  const customKeymap = {
    ...DEFAULT_KEYMAP_PREFERENCES,
    overrides: { 'feature.fillet': ['Shift+F'] },
  };
  assert.equal(
    resolveChipShortcut({ id: 'fillet', shortcut: 'Alt+F' }, customKeymap),
    getShortcutLabel('feature.fillet', customKeymap),
  );
});
