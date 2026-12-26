import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { isZeroDeltaCommandNeutral } from '../src/app/commandZeroNeutral';
import { PALETTE_EXTRA, TOGGLE_SECTION_VIEW_COMMAND } from '../src/app/studioConstants';
import { encodeBodiesToObj } from '../src/files/exportRuntime';
import {
  formatTreeFeatureLabel,
  translateNodeChoiceLabel,
  translateNodeFieldLabel,
  translateNoticeText,
} from '../src/i18n/fieldsRibbonI18n';
import { LEFT_PANEL_WIDTH, LEFT_PANEL_WIDTH_STORAGE_KEY } from '../src/layout/useLayout';
import { exportDocumentOrBodiesDxf } from '../src/sketch/cleanSketchDxf';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { buildExportMenuItems } from '../src/ui/ExportMenu';
import { CpuRenderer } from '../src/viewport/cpuRenderer';

const STUDIO_ROOT = process.cwd();

function makeCanvas2dStub() {
  const ctx = {
    save() {},
    restore() {},
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    clip() {},
    rect() {},
    setLineDash() {},
    fillText() {},
    strokeText() {},
    measureText: (s: string) => ({ width: s.length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
  };
  return {
    width: 640,
    height: 480,
    clientWidth: 640,
    clientHeight: 480,
    style: {},
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 480, right: 640, bottom: 480 }),
  } as unknown as HTMLCanvasElement;
}

test('#1130 P0-1 & #1086: CPU renderer supports native Draft and Curvature surface analysis and 8-corner rotated instance bounds', () => {
  const doc: StudioDoc = {
    format: 'barocss-cad-v1',
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [-20, -15], max: [20, 15], made: { command: 'box', nodes: 2 } },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 24, made: { command: 'box', nodes: 2 } },
    ],
  };
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const renderer = new CpuRenderer(makeCanvas2dStub());
  renderer.setBodies(ev.bodies);

  // Draft & Curvature surface analysis must not mark 'surface analysis' unsupported on CPU
  renderer.setAnalysis('draft');
  assert.equal(renderer.unsupportedFeatures.has('surface analysis'), false);
  renderer.setAnalysis('curvature');
  assert.equal(renderer.unsupportedFeatures.has('surface analysis'), false);
  renderer.setAnalysis(null);

  // Rotated placed instance (180 deg around Z -> negative X/Y diagonal) must never produce inverted min > max bounds
  renderer.setInstances([{ id: 'arm_link_1', bodies: ev.bodies }]);
  renderer.setInstanceTransforms(
    new Map([
      [
        'arm_link_1',
        // Column-major 180 deg Z rotation + translation [100, 50, 20]
        new Float64Array([-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 100, 50, 20, 1]),
      ],
    ]),
  );
  const b = renderer.bounds();
  assert.ok(b, 'bounds() must return non-null AABB before first render');
  assert.ok(b.min[0] <= b.max[0] && b.min[1] <= b.max[1] && b.min[2] <= b.max[2], `AABB min must be <= max, got ${JSON.stringify(b)}`);
  assert.ok(b.max[0] >= 115, `expected rotated instance max X >= 115, got ${b.max[0]}`);
});

test('#1130 P0-2: boot-guard.js CSP-safe external startup watchdog and v4 service worker cache are wired', () => {
  const indexHtml = fs.readFileSync(path.join(STUDIO_ROOT, 'index.html'), 'utf8');
  assert.match(indexHtml, /<script src="\/boot-guard\.js"(?:\s+defer)?><\/script>/);
  const bootGuard = fs.readFileSync(path.join(STUDIO_ROOT, 'public/boot-guard.js'), 'utf8');
  assert.match(bootGuard, /barocss-cad-studio-offline-/);
  const swJs = fs.readFileSync(path.join(STUDIO_ROOT, 'public/sw.js'), 'utf8');
  assert.match(swJs, /barocss-cad-studio-offline-v4-/);
  assert.match(swJs, /'\.\/boot-guard\.js'/);
});

test('#1130 P1-2: offset-surface 0 mm Copy Surface is never short-circuited as zero-delta neutral', () => {
  assert.equal(
    isZeroDeltaCommandNeutral({ cmd: { id: 'offset-surface' }, values: { offset: 0 } } as never),
    false,
  );
  assert.equal(
    isZeroDeltaCommandNeutral({ cmd: { id: 'offset-face' }, values: { d: 0 } } as never),
    true,
  );
});

test('#1130 P1-3 & #1110: 2D Sketch dropdown escapes viewport stacking context and Left Panel storage key bumps to v2 (240px)', () => {
  assert.equal(LEFT_PANEL_WIDTH, 240);
  assert.equal(LEFT_PANEL_WIDTH_STORAGE_KEY, 'studio.leftPanelWidth.v2');
  const css = fs.readFileSync(path.join(STUDIO_ROOT, 'src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(css, /\.studio\.ia-3panel\s+\.stage\s*>\s*\.viewport\s*\{\s*z-index:\s*auto;/);
  assert.match(css, /\.sketch-tool-dock-wrap\[data-sketch-tool-dock-wrap='true'\]:has\(\[aria-expanded='true'\]\)\s*\{\s*z-index:\s*var\(--z-popover\);/);
  assert.match(css, /\.studio\.ia-3panel\s+\.history\s*\{[\s\S]*?height:\s*44px;/);
});

test('#1130 P1-5: Undo/Redo history label classifies upstream Box dimension edit as Box edit rather than Sketch rectangle edit', () => {
  const before: StudioDoc = {
    format: 'barocss-cad-v1',
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [-30, -20], max: [30, 20], made: { command: 'box', nodes: 2 } },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 12, made: { command: 'box', nodes: 2 } },
    ],
  };
  const after: StudioDoc = {
    ...before,
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [-40, -20], max: [40, 20], made: { command: 'box', nodes: 2 } },
      before.nodes[1],
    ],
  };
  assert.equal(describeHistoryAction(before, after, 'ko'), '박스 편집');
  assert.equal(describeHistoryAction(before, after, 'en'), 'edit Box');
});

test('#1130 P1-7 & P1-8: Standalone Section View is in PALETTE_EXTRA and Export menu encodes valid Wavefront OBJ & R2000 DXF', () => {
  assert.ok(PALETTE_EXTRA.some(c => c.id === TOGGLE_SECTION_VIEW_COMMAND.id));
  assert.match(TOGGLE_SECTION_VIEW_COMMAND.keywords ?? '', /단면/);

  const items = buildExportMenuItems({
    stl() {},
    obj() {},
    glb() {},
    threeMf() {},
    step() {},
    dxf() {},
  });
  assert.ok(items.some(i => i.id === 'obj' && i.label === 'Export OBJ'));
  assert.ok(items.some(i => i.id === 'dxf' && i.label === 'Export DXF'));

  const doc: StudioDoc = {
    format: 'barocss-cad-v1',
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [30, 20], made: { command: 'box', nodes: 2 } },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 10, made: { command: 'box', nodes: 2 } },
    ],
  };
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const obj = encodeBodiesToObj(ev.bodies);
  assert.equal(obj.bodyCount, 1);
  assert.ok(obj.triangles >= 12);
  const objText = new TextDecoder().decode(obj.bytes);
  assert.match(objText, /^o\s+/m);
  assert.match(objText, /^v\s+/m);
  assert.match(objText, /^vn\s+/m);
  assert.match(objText, /^f\s+\d+\/\/\d+/m);

  const dxfFromSketch = exportDocumentOrBodiesDxf(doc.nodes, {}, []);
  assert.equal(dxfFromSketch.ok, true);
  if (dxfFromSketch.ok) {
    assert.match(dxfFromSketch.dxf, /AC1015/);
    assert.match(dxfFromSketch.dxf, /LWPOLYLINE/);
  }

  // Edge-projection fallback when doc has no sketch nodes (4 box edges chain into >=1 closed LWPOLYLINE)
  const dxfFromEdges = exportDocumentOrBodiesDxf([], {}, [ev.bodies[0].mesh.edgeLines]);
  assert.equal(dxfFromEdges.ok, true);
  if (dxfFromEdges.ok) {
    assert.ok(dxfFromEdges.entityCount >= 1);
    assert.match(dxfFromEdges.dxf, /LWPOLYLINE/);
  }
});

test('#1130 studio-ui Select compliance & P2 KO localization coverage', () => {
  const migratedFiles = [
    'src/ui/BodySelectionQuery.tsx',
    'src/ui/SelectionSingleBodyCard.tsx',
    'src/ui/ViewDisplayControls.tsx',
    'src/ui/MeasurementInspector.tsx',
    'src/ui/NodeEditor.tsx',
    'src/ui/TierAKernelControls.tsx',
    'src/ui/HolePresets.tsx',
    'src/ui/BoxPresets.tsx',
    'src/ui/LibraryPanel.tsx',
  ];
  for (const rel of migratedFiles) {
    const src = fs.readFileSync(path.join(STUDIO_ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /NativeSelect|<select\b/, `${rel} must use @barocss/studio-ui Select instead of NativeSelect`);
  }

  assert.equal(translateNodeFieldLabel('ko', 'Step roll-over'), '단차 롤오버');
  assert.equal(translateNodeFieldLabel('ko', 'Keep top edge'), '상단 모서리 유지');
  assert.equal(translateNodeFieldLabel('ko', 'Face overflow'), '면 오버플로');
  assert.equal(translateNodeChoiceLabel('ko', 'Strict'), '엄격');
  assert.equal(translateNodeChoiceLabel('ko', 'Aluminium 6061'), '알루미늄 6061');
  assert.equal(formatTreeFeatureLabel('Smooth Screw 20', 'ko'), '매끈한 나사 20');
  assert.match(
    translateNoticeText('ko', 'Contains 3 separate solid pieces grouped as one body.'),
    /3개의 분리된 솔리드 조각/,
  );
});
