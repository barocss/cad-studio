import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampCursorBarPosition,
  filterSKeyActions,
  resolveSKeyContextMode,
  SKEY_CONTEXT_PALETTES,
} from '../src/app/sKeyShortcutBar';
import {
  countSelectionSetEntities,
  createDisplayState,
  createNamedSelectionSet,
  deleteDisplayState,
  deleteNamedSelectionSet,
  renameNamedSelectionSet,
  summarizeDisplayState,
  summarizeSelectionSet,
  updateDisplayState,
  updateNamedSelectionSet,
} from '../src/app/selectionSetsAndDisplayStates';

test('resolveSKeyContextMode selects the right adaptive palette by precedence', () => {
  assert.equal(
    resolveSKeyContextMode({ sketching: true, faceCount: 2, edgeCount: 4, bodyCount: 1, instanceCount: 1 }),
    'sketch',
  );
  assert.equal(
    resolveSKeyContextMode({ sketching: false, faceCount: 1, edgeCount: 2, bodyCount: 1, instanceCount: 2 }),
    'assembly',
  );
  assert.equal(
    resolveSKeyContextMode({ sketching: false, faceCount: 0, edgeCount: 3, bodyCount: 1, instanceCount: 0 }),
    'edge',
  );
  assert.equal(
    resolveSKeyContextMode({ sketching: false, faceCount: 1, edgeCount: 1, bodyCount: 1, instanceCount: 0 }),
    'face',
  );
  assert.equal(
    resolveSKeyContextMode({ sketching: false, faceCount: 0, edgeCount: 0, bodyCount: 1, instanceCount: 0 }),
    'body',
  );
  assert.equal(
    resolveSKeyContextMode({ sketching: false, faceCount: 0, edgeCount: 0, bodyCount: 0, instanceCount: 0 }),
    'empty',
  );
});

test('filterSKeyActions ranks active palette matches first and supports cross-palette type-ahead', () => {
  const edgeDefaults = filterSKeyActions('edge', '');
  assert.equal(edgeDefaults.length, SKEY_CONTEXT_PALETTES.edge.length);
  assert.equal(edgeDefaults[0].commandId, 'fillet');

  const filletSearch = filterSKeyActions('edge', 'fil');
  assert.equal(filletSearch[0].commandId, 'fillet');

  // Cross-palette search from 'empty' mode finds sketch & assembly commands by keyword
  const clashSearch = filterSKeyActions('empty', 'clash');
  assert.ok(clashSearch.some((item) => item.commandId === 'interference'));

  const dimSearch = filterSKeyActions('sketch', 'constrain');
  assert.equal(dimSearch[0].sketchTool, 'dimension');
});

test('clampCursorBarPosition keeps floating cursor bar inside viewport bounds', () => {
  const nearBottomRight = clampCursorBarPosition(
    { x: 1400, y: 880 },
    { width: 1440, height: 900 },
    { width: 336, height: 300 },
    12,
  );
  assert.equal(nearBottomRight.left, 1440 - 336 - 12);
  assert.equal(nearBottomRight.top, 900 - 300 - 12);

  const nearTopLeft = clampCursorBarPosition(
    { x: -20, y: -10 },
    { width: 1440, height: 900 },
    { width: 336, height: 300 },
    12,
  );
  assert.equal(nearTopLeft.left, 12);
  assert.equal(nearTopLeft.top, 12);
});

test('Named Selection Sets support create, rename, update, summarize, and delete', () => {
  const edges = Array.from({ length: 24 }, (_, i) => ({ body: 0, edge: i }));
  const set = createNamedSelectionSet(
    'Top Cover 24x M3 Edges',
    { faces: [], edges, bodies: [], instances: [] },
    '2026-12-13T00:00:00.000Z',
  );
  assert.equal(set.name, 'Top Cover 24x M3 Edges');
  assert.equal(countSelectionSetEntities(set), 24);
  assert.equal(summarizeSelectionSet(set), '24 edges');

  const renamed = renameNamedSelectionSet([set], set.id, 'Top Cover M3 Fastener Edges');
  assert.equal(renamed[0].name, 'Top Cover M3 Fastener Edges');

  const updated = updateNamedSelectionSet(renamed, set.id, {
    faces: [{ body: 0, face: 1 }],
    edges: edges.slice(0, 4),
    bodies: [0],
    instances: [],
  });
  assert.equal(countSelectionSetEntities(updated[0]), 6);
  assert.equal(summarizeSelectionSet(updated[0]), '4 edges · 1 face · 1 body');

  const afterDelete = deleteNamedSelectionSet(updated, set.id);
  assert.equal(afterDelete.length, 0);
});

test('Display States support create, update, summarize, and delete', () => {
  const preset = createDisplayState(
    {
      name: 'Housing Ghost + PCB',
      renderMode: 'xray',
      isolatedBodyKeys: ['pcb-main'],
      bodyOverrides: [
        { bodyKey: 'housing-top', ghost: true },
        { bodyKey: 'screw-pack', hidden: true },
        { bodyKey: 'pcb-main', color: '#22c55e' },
      ],
    },
    '2026-12-13T00:00:00.000Z',
  );
  assert.equal(preset.renderMode, 'xray');
  assert.equal(
    summarizeDisplayState(preset),
    'X-Ray / Ghost · 1 isolated · 1 hidden · 1 ghost · 1 colored',
  );

  const updated = updateDisplayState([preset], preset.id, {
    name: 'Wireframe Inspection',
    renderMode: 'wireframe',
  });
  assert.equal(updated[0].name, 'Wireframe Inspection');
  assert.equal(updated[0].renderMode, 'wireframe');

  const remaining = deleteDisplayState(updated, preset.id);
  assert.equal(remaining.length, 0);
});
