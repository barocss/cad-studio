import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { CageChecks } from '../src/ui/CagePanel';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  applyCageBoxSelection,
  canBridgeTwoSelectedFaces,
  countCageWeldNearPairs,
  formatCageOpErrorMessage,
  pickCageInBox,
  runCageOpWithInitialOffset,
  selectCageBoundaryEdges,
} from '../src/subd/useCageEditor';
import { cageBoundaryReadiness, insetCageSelection, startSession, validationOf, type StudioCage } from '@barocss/cad-model/subd/cageEdit';
const render = (patch: Partial<ReturnType<typeof validationOf>>, locale: 'en' | 'ko' = 'en') => renderToStaticMarkup(
  createElement(
    StudioLocaleProvider,
    { initialLocale: locale },
    createElement(CageChecks, {
      validation: { valid: true, unused: [], poles: [], ngons: [], boundaryEdges: [], darts: [], nonManifoldEdges: [], nonManifoldVertices: [], ...patch }, faces: 96, previewMs: 12.34,
    }),
  ),
);
test('closed cage puts legends, face count and timing only inside collapsed details', () => {
  const html = render({}); const [visible, details] = html.split('<details>');
  assert.doesNotMatch(visible, /open edges|n-gons|G1|96 faces|Preview/);
  assert.match(details, /Cage details/); assert.match(details, /0 open edges/); assert.match(details, /96 faces/); assert.match(details, /Preview 12.3 ms/);
  assert.doesNotMatch(html, /<details open/);
});
test('actionable open/non-manifold/ngon/dart counts remain outside details', () => {
  // Presentation fixtures only: these lists represent validator output, not topology qualification.
  const [visible] = render({ valid: false, ngons: [0], boundaryEdges: [[0, 1]], darts: [0], nonManifoldEdges: [[0, 1]], nonManifoldVertices: [0] }).split('<details>');
  for (const text of ['Not a manifold: 1 edges, 1 vertices (red)', '1 n-gons (tinted)', '1 open edges', '1 darts']) assert.ok(visible.includes(text));
  assert.match(visible, /role="status"/);

  const [koVisible] = render({ valid: false, ngons: [0], boundaryEdges: [[0, 1]], darts: [0], nonManifoldEdges: [[0, 1]], nonManifoldVertices: [0] }, 'ko').split('<details>');
  assert.ok(koVisible.includes('개방 모서리 1개'), `expected localized open edges in KO, got: ${koVisible}`);
  assert.doesNotMatch(koVisible, /open edges|Not a manifold/);
});

test('#2003: boundary edge selection, box multi-select, and 2-face atomic Bridge in SubD cage editor', () => {
  // Build a simple open box (top and bottom faces removed => 2 disjoint 4-edge open boundary loops).
  const openBoxCage: StudioCage = {
    positions: [
      0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0,
      0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10,
    ],
    faces: [
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
  const sOpen = startSession(0, openBoxCage);
  const selectedBounds = selectCageBoundaryEdges(sOpen);
  assert.equal(selectedBounds.mode, 'edge');
  assert.equal(selectedBounds.sel.edges.length, 8, 'Shift+B must select both 4-edge open loops (8 edges)');

  // Box multi-select in vertex mode collects vertices inside rectangle and supports additive merge.
  const hitsLeft = pickCageInBox(openBoxCage, ([x, y]) => [x * 10, y * 10, 0], -1, -1, 10, 101, 'vertex', false);
  const hitsRight = pickCageInBox(openBoxCage, ([x, y]) => [x * 10, y * 10, 0], 90, -1, 110, 101, 'vertex', false);
  const sBox = applyCageBoxSelection(applyCageBoxSelection(sOpen, hitsLeft, false), hitsRight, true);
  assert.equal(sBox.sel.vertices.length, 8);

  // Selecting 2 disjoint opposing faces on a closed box enables atomic Bridge (1 Undo step!).
  const closedBoxCage: StudioCage = {
    positions: openBoxCage.positions,
    faces: [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
  const sTwoFaces = { ...startSession(0, closedBoxCage), mode: 'face' as const, sel: { vertices: [], edges: [], faces: [0, 1] } };
  assert.equal(canBridgeTwoSelectedFaces(sTwoFaces), true);
  const bridged = runCageOpWithInitialOffset(sTwoFaces, 'bridge');
  assert.equal(bridged.undo.length, 1, 'atomic 2-face Bridge must push exactly 1 Undo entry');
  assert.equal(validationOf(bridged).boundaryEdges.length, 0, 'bridged cage must remain closed');
});

test('#1877: open hole select-loop selects full 4-edge rim for Fill, weld-near pair count, and KO error localization', () => {
  const boxCage: StudioCage = {
    positions: [
      0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0,
      0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10,
    ],
    faces: [
      [0, 3, 2, 1],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
      [4, 5, 6, 7],
    ],
  };
  const base = startSession(0, boxCage);
  const inset = insetCageSelection({ ...base, mode: 'face', sel: { vertices: [], edges: [], faces: [5] } }, 2);
  const holed = runCageOpWithInitialOffset(inset, 'delete');
  const openEdges = validationOf(holed).boundaryEdges;
  assert.equal(openEdges.length, 4);

  const singleEdgePicked = {
    ...holed,
    mode: 'edge' as const,
    sel: { vertices: [], edges: [openEdges[0]!], faces: [] },
  };
  const looped = runCageOpWithInitialOffset(singleEdgePicked, 'select-loop');
  assert.equal(looped.sel.edges.length, 4, 'select-loop on one open hole edge must select all 4 hole edges');
  assert.equal(cageBoundaryReadiness(looped, 'fill').ok, true, 'Fill must be ready immediately after open boundary Loop');

  // Weld-near live pair counter respects user-configured tolerance.
  const closeCage: StudioCage = {
    positions: [0, 0, 0, 0.25, 0, 0, 10, 0, 0, 0, 10, 0],
    faces: [[0, 1, 2, 3]],
  };
  const sClose = { ...startSession(0, closeCage), mode: 'vertex' as const, sel: { vertices: [0, 1, 2, 3], edges: [], faces: [] } };
  assert.equal(countCageWeldNearPairs(sClose, 0.01), 0);
  assert.equal(countCageWeldNearPairs(sClose, 0.5), 1);

  const weldErr = formatCageOpErrorMessage('SubD: weld: no two of the vertices are within 0.01 mm');
  assert.ok(weldErr.hint.includes('0.01'));
  const mirrorErr = formatCageOpErrorMessage('SubD: mirror: a face crosses the X plane (insert an edge loop on it first)');
  assert.ok(mirrorErr.hint.includes('X'));
});
