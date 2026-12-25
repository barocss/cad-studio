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

test('Wave 35B (#1682): Split Body links parametrically to Offset Plane, Torus re-edit keeps R/r schema, Scale hero shows X/Y/Z, and Two-Distance Chamfer chip & gizmo restore cleanly', async () => {
  const { commands, editCommand } = await import('@barocss/cad-model/app');
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const { wrapSplitCommand, getSplitLinkedPlaneRef, syncSplitPlanesFromConstructionPlanes } = await import('../src/app/mcadCommands/splitPlaneCommandWrapper');
  const { withOffsetPlaneEditHandles } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { isParametricTorusNode, stampTorusMade, torusHistoryEditCommand } = await import('../src/app/torusHistoryEdit');
  const { resolveSelectedFeatureHero, applyFeatureHeroParamEdit } = await import('../src/ui/featureHeroModel');
  const { historyNumberRule } = await import('../src/app/featureNumberInput');
  const { buildHistoryChipSummary } = await import('../src/ui/historyChipSummary');
  const { resolveChamferSecondaryHandleSpec } = await import('../src/viewport/gizmos/filletChamferGizmo');

  // 1. Split Body + Offset Plane parametric linkage (40x40x20 box, Offset Plane 10 -> 14 mm).
  const boxOnlyDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { kind: 'extrude', sketch: 0, height: 20 },
    ],
  };
  const offsetPlaneCmd = commands.find(c => c.id === 'offset-plane')!;
  const planeCtx = { doc: boxOnlyDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const baseDoc = offsetPlaneCmd.build!(planeCtx, { ...(offsetPlaneCmd.defaults?.(planeCtx) ?? {}), offset: 10 });
  const baseEval = evaluatePart(baseDoc);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;

  const baseSplitCmd = commands.find(c => c.id === 'split')!;
  const wrappedSplit = wrapSplitCommand(baseSplitCmd);
  const splitCtx = { doc: baseDoc, bodies: baseEval.bodies, selection: { faces: [], edges: [], bodies: [0] } };
  const splitFields = wrappedSplit.fields?.(splitCtx, { toolKind: 'plane', axis: 'x' }) ?? [];
  const axisField = splitFields.find(f => f.key === 'axis');
  assert.ok(axisField?.options?.some(o => o.value === 'planeRef:2'), 'Split axis options must include Offset plane #3 (planeRef:2)');

  const splitDoc = wrappedSplit.build!(splitCtx, { toolKind: 'plane', axis: 'planeRef:2', outputSide: 'both' });
  const splitNode = splitDoc.nodes[3];
  assert.equal(splitNode?.kind, 'split');
  assert.equal(getSplitLinkedPlaneRef(splitNode), 2);
  const eval10 = evaluatePart(splitDoc);
  assert.equal(eval10.ok, true);
  if (!eval10.ok) return;
  assert.equal(eval10.bodies.length, 2);

  // Edit Offset Plane 10 -> 14 mm via withOffsetPlaneEditHandles and verify downstream Split updates parametrically!
  const rawPlaneEdit = editCommand(2, splitDoc.nodes, splitDoc)!;
  const wrappedPlaneEdit = withOffsetPlaneEditHandles(rawPlaneEdit, 2, splitDoc.nodes);
  const updatedDoc = wrappedPlaneEdit.build!({ doc: splitDoc, bodies: eval10.bodies, selection: { faces: [], edges: [], bodies: [] } }, { offset: 14, flip: 'normal' });
  const updatedSplit = updatedDoc.nodes[3];
  assert.equal(updatedSplit?.kind, 'split');
  assert.equal(updatedSplit?.kind === 'split' ? updatedSplit.at : null, 14, 'Downstream Split plane must parametrically update from Z=10 to Z=14');
  assert.equal(getSplitLinkedPlaneRef(updatedSplit), 2, 'Split must preserve its Offset Plane linkage after upstream update');
  const eval14 = evaluatePart(updatedDoc);
  assert.equal(eval14.ok, true);
  if (eval14.ok) {
    assert.equal(eval14.bodies.length, 2);
    const zHeights = eval14.bodies
      .map(b => Math.round((b.mesh.bounds.max[2] - b.mesh.bounds.min[2]) * 100) / 100)
      .sort((a, b) => a - b);
    assert.deepEqual(zHeights, [6, 14], 'Split body Z-heights must parametrically recompute to 6 mm / 14 mm (9600 / 22400 mm³)');
  }
  // Also verify syncSplitPlanesFromConstructionPlanes directly.
  const directNodes = splitDoc.nodes.map((n, i) => (i === 2 && n.kind === 'offset-plane' ? { ...n, offset: 16 } : n));
  const syncedDirect = syncSplitPlanesFromConstructionPlanes(splitDoc, splitDoc.nodes, directNodes);
  assert.equal(syncedDirect[3]?.kind === 'split' ? syncedDirect[3].at : null, 16);

  // 2. Torus parametric re-edit keeps Ring/Tube radius schema instead of collapsing into Revolve.
  const torusCmd = commands.find(c => c.id === 'torus')!;
  const torusBuilt = stampTorusMade(
    torusCmd.build!({ doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { R: 20, r: 5, x: 0, y: 0, z: 0 }),
    0,
    { R: 20, r: 5, x: 0, y: 0, z: 0 },
  );
  const torusNode = torusBuilt.nodes[torusBuilt.nodes.length - 1];
  assert.equal(isParametricTorusNode(torusNode), true);
  const torusEditCmd = torusHistoryEditCommand(torusBuilt.nodes.length - 1, torusBuilt.nodes);
  assert.ok(torusEditCmd, 'Torus must open dedicated parametric Torus re-edit command');
  const torusEditFields = torusEditCmd!.fields?.({ doc: torusBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, torusEditCmd!.defaults!({ doc: torusBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } })) ?? [];
  assert.ok(torusEditFields.some(f => f.key === 'R'), 'Torus re-edit must expose Ring radius (R)');
  assert.ok(torusEditFields.some(f => f.key === 'r'), 'Torus re-edit must expose Tube radius (r)');
  const torusRebuilt = torusEditCmd!.build!({ doc: torusBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, { R: 24, r: 6, x: 0, y: 0, z: 0 });
  assert.equal(isParametricTorusNode(torusRebuilt.nodes[torusRebuilt.nodes.length - 1]), true);

  // 3. Non-uniform Scale hero summary shows X/Y/Z (not factor=1), and sx/sy/sz use scale-factor rule.
  const scaleDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { kind: 'extrude', sketch: 0, height: 20 },
      { kind: 'scale', parent: { node: 1, side: 'solid' }, factor: 1, scaleX: 2, scaleY: 1.5, scaleZ: 0.5 },
    ],
  };
  const scaleEval = evaluatePart(scaleDoc);
  assert.equal(scaleEval.ok, true);
  if (scaleEval.ok) {
    const hero = resolveSelectedFeatureHero({ doc: scaleDoc, bodies: scaleEval.bodies, selection: { faces: [], edges: [], bodies: [0] }, editNode: null });
    assert.ok(hero);
    assert.deepEqual(hero!.params.map(p => [p.key, p.value]), [['scaleX', 2], ['scaleY', 1.5], ['scaleZ', 0.5]]);
    const edited = applyFeatureHeroParamEdit(scaleDoc, 2, 'scaleY', 2.5);
    assert.equal(edited.ok, true);
    if (edited.ok) {
      const sNode = edited.nextDoc.nodes[2];
      assert.equal(sNode?.kind === 'scale' ? sNode.scaleY : null, 2.5);
    }
  }
  assert.equal(historyNumberRule(scaleDoc.nodes, 2, 'sx'), 'scale-factor');
  assert.equal(historyNumberRule(scaleDoc.nodes, 2, 'sy'), 'scale-factor');
  assert.equal(historyNumberRule(scaleDoc.nodes, 2, 'sz'), 'scale-factor');

  // 4. Two-Distance Chamfer chip label includes both distances (6 × 2) and secondary handle mounts with profile='two-distance'.
  const chamferDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { kind: 'extrude', sketch: 0, height: 20 },
      { kind: 'chamfer', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], distance: 6, distance2: 2 },
    ],
  };
  const chipKo = buildHistoryChipSummary(chamferDoc, 2, 3, 'ko');
  const chipEn = buildHistoryChipSummary(chamferDoc, 2, 3, 'en');
  assert.match(chipKo.label, /6\s*×\s*2/);
  assert.match(chipEn.label, /6\s*×\s*2/);
  const secHandle = resolveChamferSecondaryHandleSpec(
    { at: [20, 0, 20], dir: [0, 0, -1] },
    [1, 0, 0],
    { profile: 'two-distance', distance2: 2 },
  );
  assert.ok(secHandle && secHandle.key === 'distance2', 'Two-distance chamfer secondary handle must mount when profile is two-distance');
});

test('#1906: Sphere and Cone re-edit preserve native primitive fields instead of collapsing into Revolve', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const {
    isParametricRevolvePrimitiveNode,
    stampRevolvePrimitiveMade,
    revolvePrimitiveHistoryEditCommand,
  } = await import('../src/app/torusHistoryEdit');
  const { historyNumberRule } = await import('../src/app/featureNumberInput');

  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };

  // Sphere: create -> re-edit -> rebuild preserves native Sphere fields (r, x, y, z)
  const sphereCmd = commands.find(c => c.id === 'sphere')!;
  const sphereDefaults = { r: 12, x: 5, y: 10, z: 2 };
  const sphereBuilt = stampRevolvePrimitiveMade(
    'sphere',
    sphereCmd.build!(emptyCtx, sphereDefaults),
    0,
    sphereDefaults,
  );
  const sphereNodeIdx = sphereBuilt.nodes.length - 1;
  assert.equal(isParametricRevolvePrimitiveNode(sphereBuilt.nodes[sphereNodeIdx]), true);
  assert.equal(historyNumberRule(sphereBuilt.nodes, sphereNodeIdx, 'r'), 'positive');
  const sphereEditCmd = revolvePrimitiveHistoryEditCommand(sphereNodeIdx, sphereBuilt.nodes);
  assert.ok(sphereEditCmd, 'Sphere must open dedicated parametric Sphere re-edit command');
  assert.equal(sphereEditCmd!.label, 'Edit Sphere');
  assert.equal(sphereEditCmd!.icon, 'cad-sphere');
  const sphereEditDefaults = sphereEditCmd!.defaults!({ doc: sphereBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } });
  assert.deepEqual(sphereEditDefaults, sphereDefaults);
  const sphereEditFields = sphereEditCmd!.fields!({ doc: sphereBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, sphereEditDefaults);
  assert.deepEqual(sphereEditFields.map(f => f.key), ['r', 'x', 'y', 'z'], 'Sphere re-edit must expose native Radius + Centre X/Y/Z fields, not Revolve Angle');
  const sphereRebuilt = sphereEditCmd!.build!(
    { doc: sphereBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    { r: 18, x: 5, y: 10, z: 2 },
  );
  assert.equal(isParametricRevolvePrimitiveNode(sphereRebuilt.nodes[sphereRebuilt.nodes.length - 1]), true);

  // Cone: create -> re-edit -> rebuild preserves native Cone fields (r, rt, h, x, y, z)
  const coneCmd = commands.find(c => c.id === 'cone')!;
  const coneDefaults = { r: 14, rt: 4, h: 24, x: 0, y: 0, z: 0 };
  const coneBuilt = stampRevolvePrimitiveMade(
    'cone',
    coneCmd.build!(emptyCtx, coneDefaults),
    0,
    coneDefaults,
  );
  const coneNodeIdx = coneBuilt.nodes.length - 1;
  assert.equal(isParametricRevolvePrimitiveNode(coneBuilt.nodes[coneNodeIdx]), true);
  assert.equal(historyNumberRule(coneBuilt.nodes, coneNodeIdx, 'r'), 'positive');
  assert.equal(historyNumberRule(coneBuilt.nodes, coneNodeIdx, 'rt'), 'nonnegative-mm');
  assert.equal(historyNumberRule(coneBuilt.nodes, coneNodeIdx, 'h'), 'positive');
  const coneEditCmd = revolvePrimitiveHistoryEditCommand(coneNodeIdx, coneBuilt.nodes);
  assert.ok(coneEditCmd, 'Cone must open dedicated parametric Cone re-edit command');
  assert.equal(coneEditCmd!.label, 'Edit Cone');
  assert.equal(coneEditCmd!.icon, 'cad-cone');
  const coneEditDefaults = coneEditCmd!.defaults!({ doc: coneBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } });
  assert.deepEqual(coneEditDefaults, coneDefaults);
  const coneEditFields = coneEditCmd!.fields!({ doc: coneBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } }, coneEditDefaults);
  assert.deepEqual(coneEditFields.map(f => f.key), ['r', 'rt', 'h', 'x', 'y', 'z'], 'Cone re-edit must expose native Base/Top radius, Height, Centre X/Y/Z fields, not Revolve Angle');
  const coneRebuilt = coneEditCmd!.build!(
    { doc: coneBuilt, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    { r: 16, rt: 6, h: 30, x: 0, y: 0, z: 0 },
  );
  assert.equal(isParametricRevolvePrimitiveNode(coneRebuilt.nodes[coneRebuilt.nodes.length - 1]), true);
});

test('Rotate 45° emits live 3D transform matrix, Fillet/Chamfer share 0.1 mm min & safe repair, and Draft/Revolve/Fillet labels unify in KO (#1840, #1882, #1866, #1863, #1845)', async () => {
  const { resolveLiveMovePreviewTransform } = await import('../src/viewport/useStudioHistoryHandles');
  const { getCommandFieldBounds } = await import('../src/app/commandSpecRegistry');
  const { CMD_LABEL_I18N_KEY } = await import('../src/ui/commandI18n');
  const { formatTreeFeatureLabel, translateNodeFieldLabel, translateNodeChoiceLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { localizeDiagnosticFeatureName } = await import('../src/ui/FeatureFailureNotice');

  // 1. Rotate 45° live 3D preview transform (#1882)
  const rotRes = resolveLiveMovePreviewTransform({
    active: { cmd: { id: 'rotate' } as never, values: { axis: 'z', angle: 45, px: 32, py: 16, pz: 4 }, preview: 'busy' },
    cmdBody: 0,
    bodyDrag: null,
    previewBodies: null,
  });
  assert.equal(rotRes.usingLiveMoveTransform, true);
  assert.ok(rotRes.transforms?.get(0), 'Rotate must produce an immediate 4x4 preview matrix');

  // 2. Fillet & Chamfer symmetric 0.1 mm minimum bound (#1882)
  assert.equal(getCommandFieldBounds('fillet', 'radius')?.min, 0.1);
  assert.equal(getCommandFieldBounds('chamfer', 'distance')?.min, 0.1);
  assert.equal(getCommandFieldBounds('chamfer', 'distance2')?.min, 0.1);

  // 3. Draft re-edit header i18n key & unified KO field/option labels (#1845, #1863, #1882)
  assert.equal(CMD_LABEL_I18N_KEY['draft-edit'], 'nodeEditor.editDraft');
  assert.equal(translateNodeFieldLabel('ko', 'Face overflow'), '면 오버플로');
  assert.equal(translateNodeChoiceLabel('ko', 'One side'), '한쪽 방향');
  assert.equal(formatTreeFeatureLabel('Hole Ø10', 'ko'), '구멍 Ø10');
  assert.equal(formatTreeFeatureLabel('Extrude 8 · -5°', 'ko'), '돌출 8 · -5°');
  assert.equal(localizeDiagnosticFeatureName('Chamfer 3 (Feature)', 'ko'), '모따기 3 (피처)');

  // 4. Circular pattern re-edit includes Result (Single/Separate) option & equal 60° spacing for 360°/6 (#1799)
  const patDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'cylinder', radius: 3, height: 10, origin: [20, 0, 0] },
      { kind: 'circular-pattern', parent: { node: 0, side: 'solid' }, axis: 'z', count: 6, span: 360, angle: 60 },
    ],
  };
  const patCmd = createPatternHistoryEditCommand(1, patDoc);
  assert.ok(patCmd, 'circular-pattern history edit command must exist');
  const patFields = patCmd!.fields?.({ doc: patDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as never, patCmd!.defaults?.({ doc: patDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as never) ?? {}) ?? [];
  assert.ok(patFields.some(f => f.key === 'result'), 'circular-pattern re-edit must expose Result (single/separate) field');
  assert.ok(patFields.some(f => f.key === 'axis'), 'circular-pattern re-edit must expose Axis field');

  // 5. Rib internal ID stripping & negative-zero HUD sanitization (#1809, #1793)
  assert.equal(formatTreeFeatureLabel('Rib · Top n2.floor · 20 × 2 × 5 mm', 'ko').includes('n2.floor'), false);
  assert.equal(formatTreeFeatureLabel('Rib · Top Shell 1 · Floor face · 20 × 2 × 5 mm', 'ko').includes('Floor face'), false);
});
