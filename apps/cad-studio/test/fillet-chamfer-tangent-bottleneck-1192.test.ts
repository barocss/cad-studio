import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type LoopSegment, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { applyVertexCornerRadius, arcOf, xyPlane } from '@barocss/cad-model/sketch';
import { newFilletActive, pickedFilletSelection } from '../src/app/filletFamily';
import { prepareStudioFeatureCommand } from '../src/app/useStudioCommandEntry';
import { createStudioFilletPicking } from '../src/app/studioFilletPicking';
import { createCommandHudActions } from '../src/app/commandHudActions';
import { createValueStore } from '../src/state/valueStore';
import type { Active } from '../src/app/commandState';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { FilletPickedEdges } from '../src/ui/FilletPickedEdges';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

function evalBodies(doc: StudioDoc): BodyResult[] {
  const res = evaluateDoc(doc, 0);
  assert.equal(res.ok, true, res.ok ? '' : `${res.error.title}: ${res.error.detail}`);
  if (!res.ok) throw new Error(res.error.detail);
  return res.bodies;
}

function buildAsymmetricRoundedHousingDoc(): StudioDoc {
  let shape = {
    kind: 'polygon' as const,
    closed: true as const,
    points: [[0, 0], [40, 0], [40, 24], [0, 24]] as [number, number][],
    bulges: [0, 0, 0, 0],
  };
  const tight = applyVertexCornerRadius(shape, [1], 1.5);
  assert.equal(tight.ok, true);
  if (!tight.ok) throw new Error(tight.reason);
  shape = { ...tight.shape, closed: true as const };

  for (const target of [[0, 0], [40, 24], [0, 24]] as const) {
    const idx = shape.points.findIndex(p => Math.hypot(p[0] - target[0], p[1] - target[1]) < 1e-6);
    assert.ok(idx >= 0);
    const rounded = applyVertexCornerRadius(shape, [idx], 6);
    assert.equal(rounded.ok, true);
    if (!rounded.ok) throw new Error(rounded.reason);
    shape = { ...rounded.shape, closed: true as const };
  }

  const segments: LoopSegment[] = shape.points.map((pt, i) => {
    const next = shape.points[(i + 1) % shape.points.length];
    const b = shape.bulges?.[i] ?? 0;
    if (b === 0) return { kind: 'line', start: pt, end: next };
    const a = arcOf(pt, next, b);
    return { kind: 'arc', start: pt, end: next, center: a.center, direction: b > 0 ? 'ccw' : 'cw' };
  });

  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'loop', segments });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  return doc;
}

test('#1192: Fillet (edge) & Chamfer expose Tangent propagation (On/Off), 1-click G1 chain viewport pick, Shift single-edge exclude, and live HUD toggle', () => {
  const doc = buildAsymmetricRoundedHousingDoc();
  const bodies = evalBodies(doc);
  const topEdges = bodies[0].mesh.edges.filter(e => e.names.some(n => /top/.test(n)));
  assert.equal(topEdges.length, 8);
  const seedStraight = topEdges.find(e => e.straight)!;
  const otherInChain = topEdges.find(e => !e.straight)!;

  const emptyCtx: Ctx = { doc, bodies, selection: { faces: [], edges: [], bodies: [] }, plane: xyPlane };
  const active0 = newFilletActive('edge', emptyCtx);
  assert.equal(active0.values.tangentPropagation, 'yes');
  const fields = active0.cmd.fields!(active0.ctx, active0.values);
  assert.equal(fields.filter(f => f.key === 'tangentPropagation').length, 1);

  // 1) Plain viewport click with Tangent propagation On selects all 8 G1-tangent edges
  const picked8 = pickedFilletSelection(active0, { face: null, edge: { body: 0, edge: seedStraight.index } }, false)!;
  assert.equal(picked8.edges.length, 8);

  // 2) Shift-click (additive=true) on 1 edge in the propagated chain removes ONLY that 1 edge (8 -> 7)
  const active8: Active = {
    ...active0,
    ctx: { ...emptyCtx, selection: picked8 },
    tangentSeedEdges: [{ body: 0, edge: seedStraight.index }],
  };
  const afterShiftExclude = pickedFilletSelection(active8, { face: null, edge: { body: 0, edge: otherInChain.index } }, true)!;
  assert.equal(afterShiftExclude.edges.length, 7);
  assert.equal(afterShiftExclude.edges.some(e => e.edge === otherInChain.index), false);

  // 3) Plain click on an already-selected edge while Tangent propagation is On toggles off the chain (8 -> 0)
  const toggledOffChain = pickedFilletSelection(active8, { face: null, edge: { body: 0, edge: seedStraight.index } }, false)!;
  assert.equal(toggledOffChain.edges.length, 0);

  // 4) Live HUD toggle On -> Off -> On collapses to seed edge and re-expands to full 8-edge chain
  const store = createValueStore<Active | null>(active8);
  let syncedSelection: Selection = picked8;
  const hudActions = createCommandHudActions({
    commandDoc: doc,
    activeStore: store,
    preview: { retire() {}, typed() {}, publishValues() {} },
    pending: { clearApply() {}, clearRepeat() {} },
    canChangeDocument: () => true,
    apply() {},
    onNotice() {},
    onSelect: sel => { syncedSelection = sel; },
  });

  hudActions.changeHudValue('tangentPropagation', 'no', active8);
  assert.equal(store.get()!.values.tangentPropagation, 'no');
  assert.deepEqual(store.get()!.ctx.selection.edges, [{ body: 0, edge: seedStraight.index }]);
  assert.deepEqual(syncedSelection.edges, [{ body: 0, edge: seedStraight.index }]);

  hudActions.changeHudValue('tangentPropagation', 'yes', store.get()!);
  assert.equal(store.get()!.values.tangentPropagation, 'yes');
  assert.equal(store.get()!.ctx.selection.edges.length, 8);
  assert.equal(syncedSelection.edges.length, 8);
});

test('#1192: Chamfer launch auto-propagates pre-selected seed edge across G1 chain and supports single-edge removal in FilletPickedEdges', () => {
  const doc = buildAsymmetricRoundedHousingDoc();
  const bodies = evalBodies(doc);
  const topEdges = bodies[0].mesh.edges.filter(e => e.names.some(n => /top/.test(n)));
  const seedStraight = topEdges.find(e => e.straight)!;
  const chamferCmd = commands.find(c => c.id === 'chamfer')!;
  const seedSel: Selection = { faces: [], edges: [{ body: 0, edge: seedStraight.index }], bodies: [] };
  const ctx: Ctx = { doc, bodies, selection: seedSel, plane: xyPlane };

  const activeChamfer = prepareStudioFeatureCommand({
    launch: {
      command: chamferCmd,
      ctx,
      doc,
      shownDoc: doc,
      selection: seedSel,
      cutSource: null,
      hasDirectSelection: false,
      nativePlaneReady: false,
      snapStep: 1,
    },
    evaluated: doc,
    viewport: { current: null },
    rememberOpener() {},
    family: null,
    prepareFillet() {},
    join: { available: false, captureOwner: () => () => true, readScope: () => null },
  });

  assert.equal(activeChamfer.values.tangentPropagation, 'yes');
  assert.equal(activeChamfer.ctx.selection.edges.length, 8);
  assert.deepEqual(activeChamfer.tangentSeedEdges, [{ body: 0, edge: seedStraight.index }]);

  // Verify removeFilletEdge works for Chamfer too (8 -> 7)
  let current: Active | null = activeChamfer;
  const picking = createStudioFilletPicking({
    doc,
    evaluated: doc,
    context: ctx,
    sourceIsCurrent: () => true,
    ownsEvaluatedSource: () => true,
    shownBodies: () => bodies,
    current: () => current,
    retire() {},
    clearApply() {},
    set: next => { current = next; },
    select() {},
    notice() {},
    setRequest() {},
  });
  picking.removeFilletEdge(activeChamfer, { body: 0, edge: topEdges[1].index });
  assert.equal(current!.ctx.selection.edges.length, 7);
});

test('#1192: resolveFeatureDiagnostic isolates the single tight R=1.5 corner arc bottleneck with curved 3D polyline and marks its HUD chip', () => {
  const doc = buildAsymmetricRoundedHousingDoc();
  const bodies = evalBodies(doc);
  const topEdges = bodies[0].mesh.edges.filter(e => e.names.some(n => /top/.test(n)));
  const tightArc = topEdges.find(e => !e.straight && e.nativeCircle && Math.abs(e.nativeCircle.radius - 1.5) < 0.05)!;
  assert.ok(tightArc);

  const selection: Selection = {
    faces: [],
    edges: topEdges.map(e => ({ body: 0, edge: e.index })),
    bodies: [],
  };

  const resolved = resolveFeatureDiagnostic({
    error: {
      title: 'The kernel could not build this',
      hint: 'Use a smaller fillet radius.',
      detail: 'rolling-ball self-intersection on chain',
      code: 'GEOMETRY',
    },
    bodies,
    doc,
    selection,
    commandId: 'fillet',
    values: { radius: 3.5, tangentPropagation: 'yes' },
  });

  // Strictly the 1 tight R=1.5 arc is isolated (not all 8 selected edges)
  assert.equal(resolved.entities.length, 1);
  assert.equal(resolved.entities[0].id, tightArc.names[0]);
  assert.ok((resolved.entities[0].segments?.length ?? 0) >= 4, 'expected multi-segment curved polyline for bottleneck arc');
  assert.ok(resolved.safeRepair);
  assert.equal(resolved.safeRepair.fieldKey, 'radius');
  assert.ok(resolved.safeRepair.value > 0.5 && resolved.safeRepair.value <= 1.36);

  // Closed 360-deg cylinder rim also extracts full multi-segment circular polyline instead of zero-length [a, b]
  let cylDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 6 });
  cylDoc = withNode(cylDoc, { kind: 'extrude', sketch: 0, height: 10 });
  const cylBodies = evalBodies(cylDoc);
  const closedRim = cylBodies[0].mesh.edges.find(
    e => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1], e.b[2] - e.a[2]) < 1e-5,
  )!;
  const cylDiag = resolveFeatureDiagnostic({
    error: { title: 'Too large', hint: 'Smaller', detail: 'overflow', code: 'RADIUS_EXCEEDS_FACE' },
    bodies: cylBodies,
    doc: cylDoc,
    selection: { faces: [], edges: [{ body: 0, edge: closedRim.index }], bodies: [] },
    commandId: 'fillet',
    values: { radius: 9 },
  });
  assert.equal(cylDiag.entities.length, 1);
  assert.ok((cylDiag.entities[0].segments?.length ?? 0) >= 12);

  // Verify FilletPickedEdges auto-expands and badges ONLY the bottleneck edge in EN and KO
  const erroredActive: Active = {
    ...newFilletActive('edge', { doc, bodies, selection, plane: xyPlane }, { radius: 3.5 }),
    preview: 'error',
  };
  const bottleneckSet = new Set(resolved.entities.map(e => e.id));
  for (const [locale, badge] of [['en', 'Bottleneck'], ['ko', '병목']] as const) {
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        createElement(FilletPickedEdges, {
          active: erroredActive,
          onRemove() {},
          bottleneckEdgeIds: bottleneckSet,
        }),
      ),
    );
    const matches = html.match(/data-bottleneck-edge="true"/g) ?? [];
    assert.equal(matches.length, 1);
    assert.ok(html.includes(badge), `expected ${badge} badge in ${locale} markup`);
  }
});
