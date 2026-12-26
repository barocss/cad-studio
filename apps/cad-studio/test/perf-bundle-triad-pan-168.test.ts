import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { holeDiameterRequirementMm, modelHash } from '../src/app/modelHash';
import { Hud } from '../src/ui/Hud';
import { ModelTools } from '../src/ui/ModelTools';
import { SketchPanel } from '../src/ui/SketchPanel';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { CanvasVectorNetworkOverlay } from '../src/ui/CanvasVectorNetworkOverlay';

test('#168 Scope 1: Heavy Studio UI containers are wrapped in React.memo', () => {
  const REACT_MEMO_TYPE = Symbol.for('react.memo');
  for (const [name, comp] of [
    ['Hud', Hud],
    ['ModelTools', ModelTools],
    ['SketchPanel', SketchPanel],
    ['SelectionInspector', SelectionInspector],
    ['CanvasVectorNetworkOverlay', CanvasVectorNetworkOverlay],
  ] as const) {
    assert.equal(
      (comp as unknown as { $$typeof?: symbol }).$$typeof,
      REACT_MEMO_TYPE,
      `${name} must be wrapped in React.memo`,
    );
  }
});

test('#168 Scope 2: local modelHash & holeDiameterRequirementMm match deterministic spec behavior without pulling chat tools barrel', () => {
  const docA = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [20, 10],
  });
  const docB = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [30, 10],
  });
  const h1 = modelHash(docA);
  const h2 = modelHash(docA);
  const h3 = modelHash(docB);
  assert.equal(h1.length, 8);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  assert.deepEqual(
    holeDiameterRequirementMm({ query: { fn: 'hole_diameter' }, op: '==', unit: 'mm', value: 10, tol: 0.2 }),
    { diameterMm: 10, toleranceMm: 0.2 },
  );
  assert.deepEqual(
    holeDiameterRequirementMm({ query: { fn: 'hole_diameter' }, op: '==', unit: 'in', value: 1, tol: 0 }),
    { diameterMm: 25.4, toleranceMm: 0 },
  );
  assert.equal(holeDiameterRequirementMm({ query: { fn: 'volume' }, op: '==', unit: 'mm', value: 10 }), undefined);
});

test('#168 Scope 3 & 4: Stable keys, XYZ triad clearance, 2D middle-drag pan passthrough, and clamped Fillet readout', () => {
  const skelMarks = readFileSync(resolve(process.cwd(), 'src/skeleton/SkeletonMarks.tsx'), 'utf8');
  assert.equal(/key=\{`c\$\{k\}\.\$\{m\.at/.test(skelMarks), false, 'SkeletonMarks must use stable constraint index key');

  const sketchPanel = readFileSync(resolve(process.cwd(), 'src/ui/SketchPanel.tsx'), 'utf8');
  assert.equal(/:\$\{sketch\.tool\}`\}/.test(sketchPanel), false, 'EquationCurveSection key must not include volatile sketch.tool');

  const viewport = readFileSync(resolve(process.cwd(), 'src/viewport/view/viewportModelOverlays.tsx'), 'utf8')
    + '\n' + readFileSync(resolve(process.cwd(), 'src/viewport/view/useViewportOverlays.tsx'), 'utf8');
  assert.match(viewport, /ty\s*=\s*h\s*-\s*148/, 'Bottom-left XYZ triad must be offset cleanly above bottom status bar');
  assert.match(viewport, /onPointerPassthrough=/, 'Viewport must pass pointer passthrough to CanvasVectorNetworkOverlay for middle-drag pan');
  assert.match(viewport, /hd\.editing\s*&&\s*Number\.isFinite\(hd\.value\)/, 'Fillet drag readout must use clamped handle value');

  const overlay = readFileSync(resolve(process.cwd(), 'src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlay, /event\.button\s*===\s*1\s*&&\s*onPointerPassthrough/, 'CanvasVectorNetworkOverlay must forward middle mouse drag to canvas pan');
});
