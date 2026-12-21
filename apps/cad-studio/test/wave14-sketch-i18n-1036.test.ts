import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type Polygon, type SketchState } from '@barocss/cad-model/sketch';
import { findMissingI18nKeys, loadStudioLocale, saveStudioLocale } from '../src/i18n/studioI18n';
import { createEmptyCanvasVectorNetwork } from '../src/sketch/canvasVectorNetwork';
import { applyConstraintConflictAlternative } from '../src/sketch/constraintContextBar';
import { assessSweepLawCompatibility, sketchNodeToSweepPath3D } from '../src/sketch/openPathSweepBridge';
import { evaluateInteractiveCornerFillet, localizeCornerFilletError } from '../src/sketch/sketchCornerFillet';
import { dragRectangleEdge } from '../src/sketch/sketchEdgeDrag';
import { extractSelectedSketchEdges } from '../src/sketch/sketchEdgeExtrude';
import { smartDeleteSelectedVertices } from '../src/sketch/sketchNodeTopology';
import { applyPolygonAllCornerRadius } from '../src/sketch/sketchUxV2';
import { deleteNetworkVerticesRaw, weldOpenEndpoints } from '../src/sketch/sketchVectorWaveA';
import { fitFreehandStrokeToVectorNetwork, tidyUpShapes } from '../src/sketch/sketchVectorWaveB';
import { applyVertexCornerRadius, evaluateSketchBoolean2D } from '../src/sketch/vectorNetworkSketch';

const STUDIO_SRC = resolve(import.meta.dirname ?? process.cwd(), '../src');

const TARGET_SKETCH_MODULES = [
  'vectorNetworkSketch.ts',
  'openPathSweepBridge.ts',
  'sketchVectorWaveA.ts',
  'sketchEdgeDrag.ts',
  'sketchUxV2.ts',
  'sketchVectorWaveB.ts',
  'constraintContextBar.ts',
  'sketchNodeTopology.ts',
  'sketchEdgeExtrude.ts',
] as const;

const HANGUL_RE = /[가-힣]/;

test('#1036: sketch-reasons EN/KO shards maintain 100% key parity, placeholder parity, and < 40 KB size', () => {
  const enPath = resolve(STUDIO_SRC, 'i18n/locales/en/sketch-reasons.json');
  const koPath = resolve(STUDIO_SRC, 'i18n/locales/ko/sketch-reasons.json');

  assert.ok(statSync(enPath).size < 40 * 1024, 'en/sketch-reasons.json must stay under 40 KB');
  assert.ok(statSync(koPath).size < 40 * 1024, 'ko/sketch-reasons.json must stay under 40 KB');

  const enDict = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, string>;
  const koDict = JSON.parse(readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(enDict).sort();
  const koKeys = Object.keys(koDict).sort();
  assert.ok(enKeys.length >= 70, `expected >= 70 sketch reason keys, got ${enKeys.length}`);
  assert.deepEqual(koKeys, enKeys, 'EN/KO sketch-reasons keys must match 1:1');

  for (const key of enKeys) {
    assert.ok(enDict[key].trim().length > 0, `empty EN value for ${key}`);
    assert.ok(koDict[key].trim().length > 0, `empty KO value for ${key}`);
    assert.match(koDict[key], HANGUL_RE, `KO value for ${key} must contain Hangul`);
    const enVars = [...enDict[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
    const koVars = [...koDict[key].matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map(m => m[1]).sort();
    assert.deepEqual(koVars, enVars, `placeholder mismatch for ${key}`);
  }

  const globalParity = findMissingI18nKeys('en', 'ko');
  assert.equal(globalParity.ok, true, JSON.stringify(globalParity));
});

test('#1036: static audit proves 0 hardcoded English reason literals across all 9 sketch modules and 0 raw error leaks', () => {
  const hardcodedReasonLiteralRe = /\breason\s*:\s*(?:['"`])/;
  for (const file of TARGET_SKETCH_MODULES) {
    const src = readFileSync(resolve(STUDIO_SRC, 'sketch', file), 'utf8');
    const lines = src.split('\n');
    const hits: string[] = [];
    lines.forEach((line, idx) => {
      if (hardcodedReasonLiteralRe.test(line)) {
        hits.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    });
    assert.deepEqual(hits, [], `Hardcoded reason literal found in ${file}:\n${hits.join('\n')}`);
  }

  const sweepBridgeSrc = readFileSync(resolve(STUDIO_SRC, 'sketch/openPathSweepBridge.ts'), 'utf8');
  assert.doesNotMatch(
    sweepBridgeSrc,
    /error\s+instanceof\s+Error\s*\?\s*error\.message/,
    'openPathSweepBridge.ts must not expose raw Error.message strings in reason',
  );
});

test('#1036: runtime failure paths return Hangul under ko locale and preserve English under en locale', () => {
  const prevLocale = loadStudioLocale();
  try {
    const emptyNet = createEmptyCanvasVectorNetwork();
    const squarePoly: Polygon = {
      kind: 'polygon',
      points: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      closed: true,
      pending: false,
    };
    const openPoly: Polygon = {
      kind: 'polygon',
      points: [
        [0, 0],
        [10, 0],
      ],
      closed: false,
      pending: false,
    };
    const emptySketch: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: null,
      done: [],
      picked: [],
      editDim: null,
    };

    saveStudioLocale('ko');

    // 1. vectorNetworkSketch.ts
    const boolRes = evaluateSketchBoolean2D('union', []);
    assert.equal(boolRes.ok, false);
    if (!boolRes.ok) assert.match(boolRes.reason, HANGUL_RE);

    const filletRes = applyVertexCornerRadius(squarePoly, [0], 50);
    assert.equal(filletRes.ok, false);
    if (!filletRes.ok) {
      assert.match(filletRes.reason, HANGUL_RE);
      // sketchCornerFillet must not break or corrupt already-localized Korean strings
      assert.equal(localizeCornerFilletError(filletRes.reason, 'ko'), filletRes.reason);
    }

    // 2. openPathSweepBridge.ts
    const sweepPathRes = sketchNodeToSweepPath3D(emptyDoc(), 0);
    assert.equal(sweepPathRes.ok, false);
    if (!sweepPathRes.ok) assert.match(sweepPathRes.reason, HANGUL_RE);

    const sweepLawRes = assessSweepLawCompatibility({
      isClosedPath: true,
      profileKind: 'rectangle',
      widthMm: 8,
      heightMm: 8,
      wallMm: 0,
      twistDeg: 360,
      scaleFactor: 1,
      frameLawMode: 'auto',
    });
    assert.equal(sweepLawRes.ok, false);
    assert.match(sweepLawRes.reason ?? '', HANGUL_RE);

    // 3. sketchVectorWaveA.ts
    const weldRes = weldOpenEndpoints(emptyNet, 'v1', 'v1');
    assert.equal(weldRes.ok, false);
    if (!weldRes.ok) assert.match(weldRes.reason, HANGUL_RE);

    const rawDelRes = deleteNetworkVerticesRaw(emptyNet, []);
    assert.equal(rawDelRes.ok, false);
    if (!rawDelRes.ok) assert.match(rawDelRes.reason, HANGUL_RE);

    // 4. sketchEdgeDrag.ts
    const dragRes = dragRectangleEdge({ kind: 'rectangle', a: [0, 0], b: [10, 10] }, 1, [0.1, 5]);
    assert.equal(dragRes.ok, false);
    if (!dragRes.ok) assert.match(dragRes.reason, HANGUL_RE);

    // 5. sketchUxV2.ts
    const uxRes = applyPolygonAllCornerRadius(openPoly, 2);
    assert.equal(uxRes.ok, false);
    if (!uxRes.ok) assert.match(uxRes.reason, HANGUL_RE);

    // 6. sketchVectorWaveB.ts
    const pencilRes = fitFreehandStrokeToVectorNetwork(emptyNet, [[0, 0]]);
    assert.equal(pencilRes.ok, false);
    if (!pencilRes.ok) assert.match(pencilRes.reason, HANGUL_RE);

    const tidyRes = tidyUpShapes([], []);
    assert.equal(tidyRes.ok, false);
    if (!tidyRes.ok) assert.match(tidyRes.reason, HANGUL_RE);

    // 7. constraintContextBar.ts
    const altRes = applyConstraintConflictAlternative(emptySketch, {
      kind: 'add-driven-dimension',
      labelKey: 'sketch.constraint.altAddDrivenDim',
    });
    assert.equal(altRes.ok, false);
    if (!altRes.ok) assert.match(altRes.reason, HANGUL_RE);

    // 8. sketchNodeTopology.ts
    const topoDelRes = smartDeleteSelectedVertices(emptyNet, []);
    assert.equal(topoDelRes.ok, false);
    if (!topoDelRes.ok) assert.match(topoDelRes.reason, HANGUL_RE);

    // 9. sketchEdgeExtrude.ts
    const extRes = extractSelectedSketchEdges(null, []);
    assert.equal(extRes.ok, false);
    if (!extRes.ok) assert.match(extRes.reason, HANGUL_RE);

    // Verify interactive corner fillet under KO returns Hangul cleanly
    const filletSketch: SketchState = { ...emptySketch, shape: squarePoly };
    const interactiveRes = evaluateInteractiveCornerFillet(
      filletSketch,
      { shapeIndex: 0, vertexIndex: 0, point: [0, 0], isRectangle: false },
      50,
    );
    assert.equal(interactiveRes.ok, false);
    if (!interactiveRes.ok) assert.match(interactiveRes.reason, HANGUL_RE);

    // Verify EN backwards-compatibility
    saveStudioLocale('en');
    const enBoolRes = evaluateSketchBoolean2D('union', []);
    assert.equal(enBoolRes.ok, false);
    if (!enBoolRes.ok) {
      assert.equal(enBoolRes.reason, 'Select at least 2 closed sketch shapes for a 2D Boolean operation.');
    }
  } finally {
    saveStudioLocale(prevLocale);
  }
});
