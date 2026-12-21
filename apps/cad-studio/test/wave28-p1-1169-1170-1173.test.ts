import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  isMultiTargetPickCommand,
  toggleShellOpenFaceSelection,
} from '../src/app/commandFirstProfile';
import { applyModelPickSelection } from '../src/viewport/useViewportPicking';
import {
  applyPrecisionCommitToSlot,
  applyPrecisionKey,
  buildPrecisionOverlayState,
  constrainSlotLengthByPrecision,
  constrainSlotWidthByPrecision,
  createPrecisionDrawState,
  resolvePrecisionClickCommit,
} from '../src/sketch/precisionDrawInput';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import {
  listAssociativeConstructionPlanes,
  resolveHolePlaneFrame,
} from '../src/app/mcadAxisUnconstrainedCommands';

const APP_ROOT = resolve(import.meta.dirname, '..');

function makeBoxDoc(w = 40, h = 40, z = 40): StudioDoc {
  return {
    version: 2,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-w / 2, -h / 2], max: [w / 2, h / 2] },
      { kind: 'extrude', sketch: 0, height: z },
    ],
  };
}

function makeCtx(doc: StudioDoc, selection: Selection): Ctx {
  const evaluated = evaluateDoc(doc, 0);
  assert.equal(evaluated.ok, true, 'Base test doc must evaluate');
  return {
    doc,
    bodies: evaluated.bodies,
    selection,
  };
}

describe('Wave 28B — #1169 Multi-Target Command-First Picking & Shell Open-Face Toggle Without Shift', () => {
  it('classifies multi-target commands and prerequisite kinds as additive without Shift', () => {
    for (const id of ['union', 'difference', 'subtract', 'intersect', 'sew', 'surface-patch', 'align', 'midplane', 'three-point-plane', 'loft']) {
      assert.equal(isMultiTargetPickCommand(id), true, `Expected ${id} to be multi-target`);
    }
    assert.equal(isMultiTargetPickCommand('custom-cmd', 'bodies'), true);
    assert.equal(isMultiTargetPickCommand('custom-cmd', 'multi'), true);
    assert.equal(isMultiTargetPickCommand('custom-cmd', 'loop'), true);
    assert.equal(isMultiTargetPickCommand('extrude', 'sketch'), false);
    assert.equal(isMultiTargetPickCommand('hole', 'flat-face'), false);
  });

  it('accumulates multiple bodies/faces/edges on plain clicks when armed for multi-target commands', () => {
    const empty: Selection = { faces: [], edges: [], bodies: [] };
    const effectiveAdditive = isMultiTargetPickCommand('union');
    assert.equal(effectiveAdditive, true);

    const s1 = applyModelPickSelection(empty, { face: { body: 0, face: 0 }, edge: null }, effectiveAdditive, 'body');
    assert.deepEqual(s1.bodies, [0]);

    const s2 = applyModelPickSelection(s1, { face: { body: 1, face: 0 }, edge: null }, effectiveAdditive, 'body');
    assert.deepEqual(s2.bodies, [0, 1]);

    // Clicking Body 0 again toggles it off cleanly
    const s3 = applyModelPickSelection(s2, { face: { body: 0, face: 0 }, edge: null }, effectiveAdditive, 'body');
    assert.deepEqual(s3.bodies, [1]);

    // Surface patch edge loop accumulation without Shift
    const edgeAdditive = isMultiTargetPickCommand('surface-patch', 'loop');
    const e1 = applyModelPickSelection(empty, { face: null, edge: { body: 0, edge: 2 } }, edgeAdditive, 'edge');
    const e2 = applyModelPickSelection(e1, { face: null, edge: { body: 0, edge: 5 } }, edgeAdditive, 'edge');
    assert.equal(e2.edges.length, 2);
  });

  it('toggles multiple Shell open faces on the same body without requiring Shift', () => {
    const initial: Selection = { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] };
    const added = toggleShellOpenFaceSelection(initial, 0, { body: 0, face: 3 });
    assert.ok(added);
    assert.deepEqual(added.faces, [{ body: 0, face: 0 }, { body: 0, face: 3 }]);
    assert.deepEqual(added.bodies, []);

    const removedFirst = toggleShellOpenFaceSelection(added, 0, { body: 0, face: 0 });
    assert.ok(removedFirst);
    assert.deepEqual(removedFirst.faces, [{ body: 0, face: 3 }]);

    const closedHollow = toggleShellOpenFaceSelection(removedFirst, 0, { body: 0, face: 3 });
    assert.ok(closedHollow);
    assert.deepEqual(closedHollow.faces, []);
    assert.deepEqual(closedHollow.bodies, [0]);

    // Different body face is ignored
    assert.equal(toggleShellOpenFaceSelection(initial, 0, { body: 1, face: 0 }), null);
  });

  it('wires pendingInputPickMultiRef and toggleShellOpenFaceSelection in useViewportPicking.ts', () => {
    const src = readFileSync(resolve(APP_ROOT, 'src/viewport/useViewportPicking.ts'), 'utf8');
    assert.ok(src.includes('toggleShellOpenFaceSelection(cur.ctx.selection, targetBody, hit.face)'));
    assert.ok(src.includes('pendingInputPickMultiRef?.current || isMultiTargetPickCommand(pendingInputPickIdRef?.current)'));
  });
});

describe('Wave 28B — #1170 2D Sketch Head-Up Precision Input Runtime Wiring', () => {
  it('supports Slot stage 1 (length + Tab + angle + Enter) and stage 2 (width + Enter) precision input', () => {
    let state = createPrecisionDrawState('slot-length');
    for (const ch of '60') {
      state = applyPrecisionKey(state, ch, `Digit${ch}`).state;
    }
    state = applyPrecisionKey(state, 'Tab', 'Tab').state;
    for (const ch of '30') {
      state = applyPrecisionKey(state, ch, `Digit${ch}`).state;
    }
    const commit1 = applyPrecisionKey(state, 'Enter', 'Enter');
    assert.equal(commit1.action, 'commit');

    const slot0 = { kind: 'slot' as const, a: [0, 0] as [number, number], b: [10, 0] as [number, number], r: 0 };
    const constrained1 = constrainSlotLengthByPrecision(slot0.a, [10, 0], commit1.state);
    assert.ok(Math.abs(constrained1.length - 60) < 1e-4);
    assert.ok(Math.abs(constrained1.angleDeg - 30) < 1e-4);

    const slot1 = applyPrecisionCommitToSlot(slot0, 1, [10, 0], commit1.state);
    assert.ok(Math.abs(Math.hypot(slot1.b[0] - slot1.a[0], slot1.b[1] - slot1.a[1]) - 60) < 1e-4);

    let widthState = createPrecisionDrawState('slot-width');
    for (const ch of '2*w+4') {
      widthState = applyPrecisionKey(widthState, ch, ch, { w: 6 }).state;
    }
    const commit2 = applyPrecisionKey(widthState, 'Enter', 'Enter', { w: 6 });
    assert.equal(commit2.action, 'commit');
    const constrained2 = constrainSlotWidthByPrecision(slot1.a, slot1.b, [0, 20], commit2.state);
    assert.equal(constrained2.width, 16);
    assert.equal(constrained2.r, 8);

    const slot2 = applyPrecisionCommitToSlot(slot1, 2, [0, 20], commit2.state);
    assert.equal(slot2.r, 8);
    assert.equal(slot2.expressions?.width, '2*w+4');

    const clickCommit = resolvePrecisionClickCommit({
      mode: 'slot-width',
      state: widthState,
      rawCursor: [0, 20],
      shape: slot1,
      parameters: { w: 6 },
    });
    assert.ok(clickCommit && clickCommit.kind === 'slot-width');
    assert.equal(clickCommit.shape.r, 8);
  });

  it('builds live Head-Up Precision overlay state and wires runtime in viewportPointerInput & sketchOverlay', () => {
    const liveOverlay = buildPrecisionOverlayState(createPrecisionDrawState('line'), { length: 42.5, angle: 15 });
    assert.ok(liveOverlay);
    assert.equal(liveOverlay.hasTypingOrLock, false);
    assert.equal(liveOverlay.fields[0].value, 42.5);
    assert.equal(liveOverlay.fields[1].value, 15);

    const vpSrc = readFileSync(resolve(APP_ROOT, 'src/viewport/viewportPointerInput.ts'), 'utf8');
    assert.ok(vpSrc.includes("return slotStage.current === 2 ? 'slot-width' : 'slot-length'"));
    assert.ok(vpSrc.includes('event.stopImmediatePropagation()'));
    assert.ok(vpSrc.includes('applyPrecisionCommitToSlot'));

    const overlaySrc = readFileSync(resolve(APP_ROOT, 'src/viewport/sketchOverlay.tsx'), 'utf8');
    assert.ok(overlaySrc.includes('data-sketch-precision-hud="true"'));
    assert.ok(overlaySrc.includes('data-sketch-precision-active='));

    const enCore = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/en/sketch-core.json'), 'utf8'));
    const koCore = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/ko/sketch-core.json'), 'utf8'));
    assert.ok(enCore['sketchPrecision.hintTypeValue']);
    assert.ok(koCore['sketchPrecision.hintTypeValue']);
  });
});

describe('Wave 28B — #1173 Commercial MCAD Axis-Alignment Constraints (Hole, Pattern, Mirror)', () => {
  it('supports Hole on oblique/tilted planar face, drill point on any face, and concentric snap', () => {
    // Rotate a 40x40x40 box by 35° around Y so its faces are oblique/tilted!
    const baseDoc = makeBoxDoc(40, 40, 40);
    const tiltedDoc: StudioDoc = {
      ...baseDoc,
      nodes: [
        ...baseDoc.nodes,
        { kind: 'rotate', parent: { node: 1, side: 'solid' }, axis: 'y', angle: 35 },
      ],
    };
    const ev = evaluateDoc(tiltedDoc, 0);
    assert.equal(ev.ok, true);
    const body = ev.bodies[0];
    const obliqueFaceIdx = body.mesh.faces.findIndex(f => {
      if (f.kind !== 'plane') return false;
      const frame = resolveHolePlaneFrame(f);
      return Boolean(frame && !frame.cardinal);
    });
    assert.ok(obliqueFaceIdx >= 0, 'Rotated box must have an oblique planar face');

    const baseHole = commands.find(c => c.id === 'hole');
    assert.ok(baseHole);
    const studioHole = resolveStudioCommand(baseHole);
    const ctx = makeCtx(tiltedDoc, { faces: [{ body: 0, face: obliqueFaceIdx }], edges: [], bodies: [] });

    assert.equal(studioHole.available(ctx).ok, true, 'Oblique planar face must be accepted by Studio Hole');
    const fields = studioHole.fields!(ctx, studioHole.defaults!(ctx));
    const typeField = fields.find(f => f.key === 'type');
    assert.ok(typeField?.options?.some(o => o.value === 'blind-drill'), 'Blind with drill point must be exposed on oblique faces');

    const builtDoc = studioHole.build!(ctx, { ...studioHole.defaults!(ctx), type: 'blind', d: 8, depth: 12, x: 0, y: 0 });
    const builtEv = evaluateDoc(builtDoc, 0);
    assert.equal(builtEv.ok, true, 'Oblique plane hole must evaluate cleanly in @barocss/cad');
    assert.ok((builtEv.bodies[0].volume ?? 0) < (body.volume ?? 0) - 100, 'Oblique hole must remove solid volume');

    // Concentric snap via onPick on a synthetic circular edge
    const targetFace = body.mesh.faces[obliqueFaceIdx];
    const frame = resolveHolePlaneFrame(targetFace)!;
    const shiftedCenter: [number, number, number] = [
      frame.origin[0] + frame.xAxis[0] * 5 + frame.yAxis[0] * -3,
      frame.origin[1] + frame.xAxis[1] * 5 + frame.yAxis[1] * -3,
      frame.origin[2] + frame.xAxis[2] * 5 + frame.yAxis[2] * -3,
    ];
    const mockCtx: Ctx = {
      ...ctx,
      bodies: [
        {
          ...body,
          mesh: {
            ...body.mesh,
            edges: [
              ...body.mesh.edges,
              {
                index: body.mesh.edges.length,
                faces: [obliqueFaceIdx, obliqueFaceIdx],
                a: shiftedCenter,
                b: shiftedCenter,
                straight: false,
                axis: null,
                names: ['boss-rim'],
                nativeCircle: { centre: shiftedCenter, normal: frame.normal, radius: 6 },
              },
            ],
          },
        },
      ],
    };
    const snapped = studioHole.onPick!(mockCtx, studioHole.defaults!(ctx), {
      face: null,
      edge: { body: 0, edge: body.mesh.edges.length },
      additive: false,
    });
    assert.ok(snapped && !('error' in snapped));
    assert.ok(Math.abs(Number(snapped.x) - 5) < 0.05);
    assert.ok(Math.abs(Number(snapped.y) - (-3)) < 0.05);
  });

  it('unlocks X/Y arbitrary-count Circular Pattern and arbitrary 3D edge axis picking', () => {
    const doc: StudioDoc = {
      version: 2,
      parameters: {},
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [-5, -5], max: [5, 5] },
        { kind: 'extrude', sketch: 0, height: 10 },
        { kind: 'translate', parent: { node: 1, side: 'solid' }, offset: [0, 20, 0] },
      ],
    };
    const baseCirc = commands.find(c => c.id === 'circular-pattern')!;
    const studioCirc = resolveStudioCommand(baseCirc);
    const ctx = makeCtx(doc, { faces: [], edges: [], bodies: [0] });

    // X-axis 6-count 360° circular pattern (previously blocked by X/Y 90° step limit!)
    const builtX = studioCirc.build!(ctx, { axis: 'x', count: 6, span: 360, px: 0, py: 0, pz: 0, result: 'separate' });
    const evX = evaluateDoc(builtX, 0);
    assert.equal(evX.ok, true);
    assert.equal(evX.bodies.length, 6, 'X-axis circular pattern with count=6 must produce 6 bodies');

    // Pick a straight edge as custom rotation axis
    const straightEdgeIdx = ctx.bodies[0].mesh.edges.findIndex(e => e.straight);
    assert.ok(straightEdgeIdx >= 0);
    const picked = studioCirc.onPick!(ctx, studioCirc.defaults!(ctx), {
      face: null,
      edge: { body: 0, edge: straightEdgeIdx },
      additive: false,
    });
    assert.ok(picked && !('error' in picked));
    assert.equal(picked.axis, 'picked');

    const builtCustom = studioCirc.build!(ctx, { ...picked, count: 3, span: 180, result: 'separate' });
    const evCustom = evaluateDoc(builtCustom, 0);
    assert.equal(evCustom.ok, true);
    assert.equal(evCustom.bodies.length, 3);
  });

  it('supports arbitrary 3D straight-edge Linear Pattern direction picking alongside 2D grid', () => {
    const baseDoc = makeBoxDoc(10, 10, 10);
    const tiltedDoc: StudioDoc = {
      ...baseDoc,
      nodes: [
        ...baseDoc.nodes,
        { kind: 'rotate', parent: { node: 1, side: 'solid' }, axis: 'z', angle: 30 },
      ],
    };
    const baseLin = commands.find(c => c.id === 'linear-pattern')!;
    const studioLin = resolveStudioCommand(baseLin);
    const ctx = makeCtx(tiltedDoc, { faces: [], edges: [], bodies: [0] });

    const tiltedEdgeIdx = ctx.bodies[0].mesh.edges.findIndex(e => e.straight && e.axis === null);
    assert.ok(tiltedEdgeIdx >= 0, 'Rotated box must have a non-cardinal straight edge');

    const picked = studioLin.onPick!(ctx, studioLin.defaults!(ctx), {
      face: null,
      edge: { body: 0, edge: tiltedEdgeIdx },
      additive: false,
    });
    assert.ok(picked && !('error' in picked));
    assert.equal(picked.axis, 'picked');

    const built = studioLin.build!(ctx, { ...picked, spacing: 20, count: 3, result: 'separate' });
    const ev = evaluateDoc(built, 0);
    assert.equal(ev.ok, true);
    assert.equal(ev.bodies.length, 3, 'Arbitrary-edge linear pattern must create 3 bodies');
  });

  it('supports associative Construction Plane and oblique planar face Mirror', () => {
    const doc: StudioDoc = {
      version: 2,
      unit: 'mm',
      parameters: {},
      nodes: [
        { kind: 'sketch', profile: 'rectangle', min: [15, -5], max: [25, 5] },
        { kind: 'extrude', sketch: 0, height: 10 },
        { kind: 'plane-at-angle', axis: { kind: 'datum', axis: 'y' }, angleDeg: 45 },
      ],
    };
    const planes = listAssociativeConstructionPlanes(doc);
    assert.equal(planes.length, 1);
    assert.equal(planes[0].value, 'planeRef:2');

    const baseMirror = commands.find(c => c.id === 'mirror')!;
    const studioMirror = resolveStudioCommand(baseMirror);
    const ctx = makeCtx(doc, { faces: [], edges: [], bodies: [0] });

    const fields = studioMirror.fields!(ctx, studioMirror.defaults!(ctx));
    const planeField = fields.find(f => f.key === 'plane');
    assert.ok(planeField?.options?.some(o => o.value === 'planeRef:2'), 'Construction plane must appear in Mirror plane options');

    const steps = studioMirror.steps!(ctx, { plane: 'planeRef:2', result: 'separate' });
    assert.ok(steps.some(s => s.label === 'Associative plane'));

    const built = studioMirror.build!(ctx, { plane: 'planeRef:2', result: 'separate' });
    const ev = evaluateDoc(built, 0);
    assert.equal(ev.ok, true, 'Oblique Construction Plane Mirror must evaluate cleanly');
    assert.equal(ev.bodies.length, 2, 'Separate mirror across 45° plane must yield 2 bodies');
  });
});
