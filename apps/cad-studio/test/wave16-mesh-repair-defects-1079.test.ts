import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { DEFAULT_REPAIR, type MeshDiagnosis, type MeshRepairReport, type MeshRepairSteps } from '@barocss/cad';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  estimateRemainingMeshDefects,
  extractMeshDefectMarkers,
} from '../src/ui/meshRepairDefectModel';
import { MeshRepairPanel } from '../src/ui/MeshRepairPanel';
import { MeshDefectOverlay } from '../src/viewport/MeshDefectOverlay';

function makeDiagnosis(overrides: Partial<MeshDiagnosis> = {}): MeshDiagnosis {
  return {
    triangles: 4200,
    vertices: 2150,
    welded: 12,
    degenerate: 3,
    duplicates: 2,
    nonManifoldEdges: 4,
    inconsistentEdges: 6,
    holes: [
      { index: 0, edges: 14, perimeter: 42.5, centre: [10, 20, 30] },
      { index: 1, edges: 8, perimeter: 18.2, centre: [-5, 12, 4] },
      { index: 2, edges: 6, perimeter: 9.4, centre: [0, -15, 8] },
    ],
    pieces: 3,
    pieceVolumes: [12000, 12, 5],
    floaters: 2,
    selfIntersections: 2,
    selfIntersectionAt: [
      [1.5, 2.5, 3.5],
      [8.0, -4.0, 12.0],
    ],
    closed: false,
    ...overrides,
  };
}

function makeReport(overrides: Partial<MeshRepairReport> = {}): MeshRepairReport {
  return {
    welded: 12,
    degenerateRemoved: 3,
    duplicatesRemoved: 2,
    finsRemoved: 4,
    finTriangles: 8,
    flipped: 6,
    holesFilled: 2,
    fillTriangles: 28,
    largestFilledPerimeter: 42.5,
    filledArea: 112.4,
    holesLeft: 1,
    floatersRemoved: 2,
    floaterVolume: 17,
    nonManifoldEdgesLeft: 0,
    selfIntersections: 2,
    closed: false,
    ...overrides,
  };
}

test('estimateRemainingMeshDefects updates instantaneously when toggling repair steps (#1079)', () => {
  const d = makeDiagnosis();

  const allOn = estimateRemainingMeshDefects(d, DEFAULT_REPAIR);
  assert.equal(allOn.holes, 0);
  assert.equal(allOn.degenerate, 0);
  assert.equal(allOn.nonManifold, 0);
  assert.equal(allOn.inconsistent, 0);
  assert.equal(allOn.floaters, 0);
  assert.equal(allOn.selfIntersections, 2);
  assert.equal(allOn.totalRemaining, 2);
  assert.equal(allOn.totalDetected, 3 + 2 + 4 + 6 + 2 + 5); // holes(3)+self(2)+nonManifold(4)+inconsistent(6)+floaters(2)+deg+dup(5) = 22

  const fillOff = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, fill: false });
  assert.equal(fillOff.holes, 3);
  assert.equal(fillOff.totalRemaining, 5);

  const fillSkipOne = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, fill: { skip: [0] } });
  assert.equal(fillSkipOne.holes, 1);
  assert.equal(fillSkipOne.totalRemaining, 3);

  const degOff = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, degenerate: false });
  assert.equal(degOff.degenerate, 5);
  assert.equal(degOff.totalRemaining, 7);

  const finsOff = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, fins: false });
  assert.equal(finsOff.nonManifold, 4);
  assert.equal(finsOff.totalRemaining, 6);

  const orientOff = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, orient: false });
  assert.equal(orientOff.inconsistent, 6);
  assert.equal(orientOff.totalRemaining, 8);

  const floatersOff = estimateRemainingMeshDefects(d, { ...DEFAULT_REPAIR, floaters: false });
  assert.equal(floatersOff.floaters, 2);
  assert.equal(floatersOff.totalRemaining, 4);

  const withReport = estimateRemainingMeshDefects(d, DEFAULT_REPAIR, makeReport({ holesLeft: 1, nonManifoldEdgesLeft: 2, selfIntersections: 2 }));
  assert.equal(withReport.holes, 1);
  assert.equal(withReport.nonManifold, 2);
  assert.equal(withReport.selfIntersections, 2);
  assert.equal(withReport.totalRemaining, 5);
});

test('extractMeshDefectMarkers returns hole centroids and self-intersection points pre- and post-repair (#1079)', () => {
  const d = makeDiagnosis();

  assert.deepEqual(extractMeshDefectMarkers(d, null, DEFAULT_REPAIR), []);

  const allHoles = extractMeshDefectMarkers(d, 'holes', { ...DEFAULT_REPAIR, fill: { skip: [1] } });
  assert.equal(allHoles.length, 3);
  assert.deepEqual(allHoles[0]?.point, [10, 20, 30]);
  assert.equal(allHoles[0]?.repaired, true);
  assert.deepEqual(allHoles[1]?.point, [-5, 12, 4]);
  assert.equal(allHoles[1]?.repaired, false);
  assert.equal(allHoles[1]?.holeIndex, 1);

  const singleHole = extractMeshDefectMarkers(d, 'holes', { ...DEFAULT_REPAIR, fill: false }, null, { holeIndex: 1 });
  assert.equal(singleHole.length, 1);
  assert.deepEqual(singleHole[0]?.point, [-5, 12, 4]);
  assert.equal(singleHole[0]?.repaired, false);

  const selfPre = extractMeshDefectMarkers(d, 'selfIntersections', DEFAULT_REPAIR);
  assert.equal(selfPre.length, 2);
  assert.deepEqual(selfPre[0]?.point, [1.5, 2.5, 3.5]);
  assert.equal(selfPre[0]?.repaired, false);

  const selfPost = extractMeshDefectMarkers(d, 'selfIntersections', DEFAULT_REPAIR, makeReport());
  assert.equal(selfPost.length, 2);
  assert.equal(selfPost[1]?.repaired, false);
  assert.deepEqual(selfPost[1]?.point, [8, -4, 12]);

  // Categories without 3D location arrays gracefully return empty markers
  assert.deepEqual(extractMeshDefectMarkers(d, 'degenerate', DEFAULT_REPAIR), []);
});

test('MeshDefectOverlay renders projected SVG markers with category attributes (#1079)', () => {
  const d = makeDiagnosis();
  const markers = extractMeshDefectMarkers(d, 'holes', { ...DEFAULT_REPAIR, fill: false });
  const svgHtml = renderToStaticMarkup(
    createElement(
      'svg',
      null,
      createElement(MeshDefectOverlay, {
        markers,
        projectPoint: ([x, y]) => [x * 10 + 200, y * 10 + 150],
      }),
    ),
  );
  assert.match(svgHtml, /data-mesh-defect-overlay="true"/);
  assert.match(svgHtml, /data-mesh-defect-marker="true"/);
  assert.match(svgHtml, /data-mesh-defect-category="holes"/);
  assert.match(svgHtml, /#1/);
  assert.match(svgHtml, /#2/);
  assert.match(svgHtml, /#3/);
});

test('MeshRepairPanel SSR renders real-time remaining counts and clickable defect categories in ko and en (#1079)', () => {
  const d = makeDiagnosis();
  const baseProps = {
    title: 'Bracket.stl',
    diagnosis: d,
    steps: DEFAULT_REPAIR as MeshRepairSteps,
    onSteps: () => {},
    report: null as MeshRepairReport | null,
    busy: false,
    onCheck: () => {},
    onApply: () => {},
    asIsLabel: 'Open as it is',
    onCancel: () => {},
  };

  const koHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(MeshRepairPanel, { ...baseProps, highlightedCategory: 'holes' }),
    ),
  );
  assert.match(koHtml, /data-mesh-repair-remaining="true"/);
  assert.match(koHtml, /data-mesh-repair-remaining-count="2"/);
  assert.match(koHtml, /예상 남은 결함 2건/);
  assert.match(koHtml, /data-mesh-defect-category="holes"/);
  assert.match(koHtml, /data-mesh-defect-category="selfIntersections"/);
  assert.match(koHtml, /data-mesh-defect-hole="0"/);
  assert.match(koHtml, /캔버스에 3개 위치 강조 중/);

  // Toggling fill: false updates remaining count in real time (2 -> 5)
  const enFillOffHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      createElement(MeshRepairPanel, {
        ...baseProps,
        steps: { ...DEFAULT_REPAIR, fill: false },
        highlightedCategory: 'degenerate',
      }),
    ),
  );
  assert.match(enFillOffHtml, /data-mesh-repair-remaining-count="5"/);
  assert.match(enFillOffHtml, /Estimated remaining: 5/);
  assert.match(enFillOffHtml, /No 3D location data/);

  // Post-check report shows remaining defect highlight buttons
  const postCheckHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(MeshRepairPanel, {
        ...baseProps,
        report: makeReport({ holesLeft: 1, selfIntersections: 2 }),
      }),
    ),
  );
  assert.match(postCheckHtml, /검사 후 남은 결함 3건/);
  assert.match(postCheckHtml, /data-mesh-repair-post-remaining="true"/);
  assert.match(postCheckHtml, /data-mesh-defect-remaining-category="holes"/);
  assert.match(postCheckHtml, /data-mesh-defect-remaining-category="selfIntersections"/);
});

test('mesh-overlay.json maintains 100% EN/KO key parity and stays under 40 KB (#1079)', () => {
  const localesRoot = path.resolve(process.cwd(), 'src/i18n/locales');
  const enPath = path.join(localesRoot, 'en', 'mesh-overlay.json');
  const koPath = path.join(localesRoot, 'ko', 'mesh-overlay.json');
  const enSize = fs.statSync(enPath).size;
  const koSize = fs.statSync(koPath).size;
  assert.ok(enSize < 40 * 1024, `en/mesh-overlay.json exceeds 40 KB (${enSize})`);
  assert.ok(koSize < 40 * 1024, `ko/mesh-overlay.json exceeds 40 KB (${koSize})`);

  const enKeys = Object.keys(JSON.parse(fs.readFileSync(enPath, 'utf8'))).sort();
  const koKeys = Object.keys(JSON.parse(fs.readFileSync(koPath, 'utf8'))).sort();
  assert.deepEqual(enKeys, koKeys, 'mesh-overlay.json EN/KO key parity mismatch');
  assert.ok(enKeys.length >= 40, `expected expanded mesh-overlay.json keys, got ${enKeys.length}`);

  const panelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/MeshRepairPanel.tsx'), 'utf8');
  const overlaySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewport/MeshDefectOverlay.tsx'), 'utf8');
  assert.doesNotMatch(panelSrc, /locale\s*===\s*'ko'/);
  assert.doesNotMatch(panelSrc, /\b(text|stroke|fill|border)-accent\b/);
  assert.doesNotMatch(overlaySrc, /\b(text|stroke|fill|border)-accent\b/);
});
