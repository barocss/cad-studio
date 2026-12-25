import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { CAD_ICONS } from '../src/ui/cadIcons';
import { TOOLS } from '../src/app/sketchControls';
import { parameterUnit, QuickParameterSliders } from '../src/ui/QuickParameterSliders';
import { gizmoMarks } from '../src/viewport/GizmoMarks';
import type { FeatureHandle, Projector, TransformGizmo } from '../src/viewport/gizmo';
import { resolveInspectorSurface, type InspectorSurfaceInput } from '../src/app/workspaceIa';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { createPatternHistoryEditCommand } from '../src/app/mcadCommands/patternHistoryEditCommand';
import { resolveFilletEndRadiusHandleSpec } from '../src/viewport/gizmos/filletChamferGizmo';
import {
  withAngledPlaneEditHandles,
  withCircularFeaturePatternEditHandles,
  withOffsetSurfaceEditHandles,
} from '../src/viewport/gizmos/historyEditGizmo';

const studioRoot = resolve(import.meta.dirname, '..');

test('P0: measurement readouts only claim the inspector surface when an active measurement tool is running', () => {
  const hookSrc = readFileSync(resolve(studioRoot, 'src/app/useStudioMeasurementReadouts.tsx'), 'utf8');
  const colSrc = readFileSync(resolve(studioRoot, 'src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');

  // Must not coerce a non-null React Fragment to boolean hasMeasurement.
  assert.match(hookSrc, /const hasActiveMeasurement = Boolean\(view\.showActive && measure\)/);
  assert.match(colSrc, /hasMeasurement:\s*measurementReadouts\.hasActiveMeasurement/);
  assert.doesNotMatch(colSrc, /hasMeasurement:\s*!!measurementReadouts\.panel/);
  assert.match(colSrc, /\{measurementReadouts\.pinnedPanel\}/);

  const idleBase: InspectorSurfaceInput = {
    workspace: 'Design',
    hasActiveCommand: false,
    stepAsk: false,
    routePanelOpen: false,
    hasInsetReview: false,
    hasMidpointReview: false,
    sketching: false,
    bomOpen: false,
    rebuildOpen: false,
    variantsOpen: false,
    libraryOpen: false,
    hasMeasurement: false,
    hasCutDraft: false,
    cageActive: false,
    skeletonActive: false,
    hasBridgeActive: false,
    hasDirectFillActive: false,
    hasDirectSelection: false,
    hasInterference: false,
    stepsShown: false,
    hasNestedPart: false,
    instanceSelectionCount: 0,
    hasAssemblyDraft: false,
    roboticsPackActive: false,
    hasJointTree: false,
    clearanceActive: false,
  };
  assert.equal(resolveInspectorSurface(idleBase), 'selection');
  assert.equal(resolveInspectorSurface({ ...idleBase, hasDirectSelection: true }), 'direct');
  assert.equal(resolveInspectorSurface({ ...idleBase, hasMeasurement: true }), 'measurement');
});

test('P1 icons: sketch tools have unique, registered CAD icons including distinct Spline vs Bézier', () => {
  const seen = new Map<string, string>();
  for (const t of TOOLS) {
    assert.ok(Object.hasOwn(CAD_ICONS, t.icon), `Missing CAD icon ${t.icon} for sketch tool ${t.tool}`);
    assert.ok(!seen.has(t.icon), `Duplicate sketch tool icon ${t.icon} shared by ${seen.get(t.icon)} and ${t.tool}`);
    seen.set(t.icon, t.tool);
  }
  const spline = TOOLS.find(t => t.tool === 'spline');
  const bezier = TOOLS.find(t => t.tool === 'bezier');
  assert.equal(spline?.icon, 'cad-sk-spline');
  assert.equal(bezier?.icon, 'cad-sk-bezier');

  const viewControlsSrc = readFileSync(resolve(studioRoot, 'src/ui/ViewDisplayControls.tsx'), 'utf8');
  const normalFitLine = viewControlsSrc.split('\n').find(l => l.includes('aria-label="Normal and fit sketch"') || l.includes('fitActiveSketch)}><Icon'));
  assert.ok(normalFitLine, 'Normal and fit sketch button should exist');
  assert.match(viewControlsSrc, /fitActiveSketch\)}><Icon name="my_location"/);
});

test('P1 toolbar: Boolean rail button reflects disabled state when fewer than 2 bodies exist', () => {
  const railSrc = readFileSync(resolve(studioRoot, 'src/ui/ModelTools.tsx'), 'utf8');
  assert.match(railSrc, /state=\{isBoolActive \|\| booleanOpen \? 'on' : booleanAvail\.ok \? 'idle' : 'off'\}/);
});

test('P1 inputs: QuickParameterSliders formats counts, angles, ratios, and lengths with proper units', () => {
  assert.equal(parameterUnit('width'), 'mm');
  assert.equal(parameterUnit('hole_count'), '');
  assert.equal(parameterUnit('teeth'), '');
  assert.equal(parameterUnit('draft_angle'), '°');
  assert.equal(parameterUnit('scale_factor'), '×');

  const html = renderToStaticMarkup(createElement(QuickParameterSliders, {
    parameters: { width: 50, hole_count: 6, draft_angle: 3, scale_factor: 1.5 },
    surfacedNames: ['width', 'hole_count', 'draft_angle', 'scale_factor'],
    onChangeParameter: () => {},
    onOpenAllParameters: () => {},
    onDismiss: () => {},
  }));
  assert.match(html, />50 mm</);
  assert.match(html, />6</);
  assert.doesNotMatch(html, />6 mm</);
  assert.match(html, />3 °</);
  assert.match(html, />1\.5 ×</);
});

test('P1 inputs & CSS: native number spinners hidden globally on .field .num and light-mode gizmo overrides preserved', () => {
  const css = readFileSync(resolve(studioRoot, 'src/styles.css'), 'utf8');
  assert.match(css, /\.field \.num input[\s\S]*?-webkit-inner-spin-button[\s\S]*?-webkit-appearance:\s*none/);
  assert.match(css, /\.node-editor \.num-box/);
  assert.match(css, /:root\[data-theme='light'\]\s*\{\s*--gizmo-neutral:/);
  assert.match(css, /:root\[data-theme='light'\] \.vp-overlay \.gizmo-handle line \+ line,\s*:root\[data-theme='light'\] \.vp-overlay \.gizmo-handle \.arc/);
  assert.match(css, /\.tool\.on \.cad-icon \{[^}]*--icon-ac:/);

  // Light-mode gizmo-origin rule must appear AFTER the base gizmo-origin rule so it is not clobbered.
  const baseOriginIdx = css.indexOf('.vp-overlay .gizmo-origin {');
  const lightOriginIdx = css.indexOf(":root[data-theme='light'] .vp-overlay .gizmo-origin {");
  assert.ok(baseOriginIdx >= 0 && lightOriginIdx > baseOriginIdx, 'light-mode .gizmo-origin must come after base .gizmo-origin');

  const sketchPanelSrc = readFileSync(resolve(studioRoot, 'src/ui/SketchPanel.tsx'), 'utf8');
  assert.match(sketchPanelSrc, /liveNumber\('plane-offset'/);
});

test('P1 gizmos: hovering an idle feature handle renders a label readout chip and center scale cube uses theme-aware neutral', () => {
  const P: Projector = {
    project: ([x, y, z]) => [400 + x * 4 - y * 2, 300 - z * 4 + y * 2],
    forward: [0, 1, -0.5],
    size: 20,
  };
  const handle: FeatureHandle = {
    id: 'h',
    at: [0, 0, 10],
    dir: [0, 0, 1],
    label: 'Distance',
    value: 20,
    toValue: (s, mm) => s + mm,
    format: v => `${v} mm`,
    onDrag: () => {},
  };
  const hoverSvg = renderToStaticMarkup(createElement('svg', null, ...gizmoMarks(null, [handle], P, { kind: 'handle', index: 0 }, null)));
  assert.match(hoverSvg, /gizmo-readout/);
  assert.match(hoverSvg, /Distance 20 mm/);

  const scaleGizmo: TransformGizmo = { origin: [0, 0, 0], scale: true };
  const scaleSvg = renderToStaticMarkup(createElement('svg', null, ...gizmoMarks(scaleGizmo, [], P, null, null)));
  assert.match(scaleSvg, /var\(--gizmo-neutral, #e8e9eb\)/);
});

test('Wave 25A (#1587, #1586): circular pattern edit fields use count/deg(1..360), variable fillet mounts endRadius handle, and re-edit gizmos mount for angled-plane / offset-surface / circular-feature-pattern', () => {
  const doc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10], plane: 'xy' },
      { kind: 'extrude', sketch: 0, height: 10 },
      { kind: 'circular-pattern', parent: { node: 1, side: 'solid' }, axis: 'z', count: 4, span: 360 } as never,
    ],
  };
  const circCmd = createPatternHistoryEditCommand(2, doc);
  assert.ok(circCmd, 'circular-pattern history edit command created');
  const fields = circCmd.fields?.({ doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, {}) ?? [];
  const countField = fields.find(f => f.key === 'count');
  const spanField = fields.find(f => f.key === 'span');
  assert.equal(countField?.kind, 'count');
  assert.equal(spanField?.kind, 'deg');
  assert.equal(spanField?.min, 1);
  assert.equal(spanField?.max, 360);

  const mockBody = {
    key: 'b0',
    ref: { node: 1, side: 'solid' },
    mesh: {
      bounds: { min: [0, 0, 0], max: [20, 20, 20] },
      faces: [{ index: 0, name: 'top', kind: 'plane', centroid: [10, 10, 20], normal: [0, 0, 1], area: 400 }],
      edges: [{ index: 0, a: [0, 0, 20], b: [20, 0, 20], faces: [0, 1], boundary: false, names: ['e0'] }],
    },
  } as never;

  const endHandle = resolveFilletEndRadiusHandleSpec(
    {
      cmd: { id: 'fillet' } as never,
      values: { radius: 2, endRadius: 8, radiusMode: 'variable' },
      ctx: { doc, bodies: [mockBody], selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } } as never,
    },
    [mockBody],
    { at: [0, 0, 20], dir: [0, 0, 1] },
  );
  assert.ok(endHandle, 'variable fillet creation mounts endRadius handle');
  assert.equal(endHandle.key, 'endRadius');

  const dummyBase = {
    id: 'edit',
    label: 'Edit',
    icon: 'edit',
    group: 'modify',
    available: () => ({ ok: true as const }),
    fields: () => [
      { key: 'angle', label: 'Angle', kind: 'deg' as const },
      { key: 'distance', label: 'Distance', kind: 'mm' as const },
      { key: 'span', label: 'Spread over', kind: 'deg' as const },
      { key: 'count', label: 'Count', kind: 'count' as const },
    ],
  } as never;
  const mockCtx = { doc, bodies: [mockBody], selection: { faces: [], edges: [], bodies: [] } } as never;

  const angledCmd = withAngledPlaneEditHandles(dummyBase, 0, [{ kind: 'plane-at-angle', axis: 'x', angle: 45 } as never]);
  assert.ok((angledCmd.handles?.(mockCtx, { angle: 45 }) ?? []).length >= 1);

  const offsetSurfCmd = withOffsetSurfaceEditHandles(dummyBase, 0, [{ kind: 'offset-surface', parent: { node: 1, side: 'solid' }, distance: 5 } as never]);
  assert.ok((offsetSurfCmd.handles?.(mockCtx, { distance: 5 }) ?? []).length >= 1);

  const circFeatCmd = withCircularFeaturePatternEditHandles(dummyBase, 0, [{ kind: 'circular-feature-pattern', parent: { node: 1, side: 'solid' }, axis: 'z', count: 4, span: 360 } as never]);
  assert.ok((circFeatCmd.handles?.(mockCtx, { count: 4, span: 360 }) ?? []).length >= 2);
});
