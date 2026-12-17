import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { DrawingViews } from '@barocss/cad-model/drawing/types';
import type { ModelNode } from '@barocss/cad-model/engine/doc';
import { shouldShowStaticDrawingPreview } from '../src/ui/drawing/projectionSheetBridge';
import { defaultSectionCutAt, sectionBoundsFromBodies } from '../src/ui/drawing/sectionDefaults';
import { arbitrateStudioKeyEvent, type InputArbitrationContext } from '../src/app/commands/inputArbitrator';
import {
  applyDiagnosticSafeRepairToNodes,
  resolveDiagnosticRepairTargetIndex,
  type SafeLimitRepair,
} from '../src/app/featureDiagnostic';
import type { FeatureFailure } from '../src/app/failedFeature';

function makeBody(min: [number, number, number], max: [number, number, number]): BodyResult {
  return {
    mesh: {
      bounds: { min, max },
    },
  } as unknown as BodyResult;
}

function makeTarget(opts: {
  tagName: string;
  role?: string;
  type?: string;
  closestMatches?: readonly string[];
}): EventTarget {
  const matches = new Set(opts.closestMatches ?? []);
  return {
    tagName: opts.tagName.toUpperCase(),
    getAttribute: (name: string) => {
      if (name === 'role') return opts.role ?? null;
      if (name === 'type') return opts.type ?? null;
      return null;
    },
    closest: (sel: string) => {
      for (const token of matches) {
        if (sel.includes(token)) return {};
      }
      return null;
    },
    isContentEditable: false,
  } as unknown as EventTarget;
}

type TestKeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'target'>;

function makeKeyEvent(key: string, target: EventTarget, extra: Partial<TestKeyEvent> = {}): TestKeyEvent {
  return {
    key,
    code: key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target,
    ...extra,
  };
}

describe('Issue #734: Drawing linear dimension tool keeps live interactive canvas mounted', () => {
  it('shows static preview only in idle select mode', () => {
    assert.equal(shouldShowStaticDrawingPreview('select', false), true);
    assert.equal(shouldShowStaticDrawingPreview('select', true), false);
    assert.equal(shouldShowStaticDrawingPreview('linear', false), false);
    assert.equal(shouldShowStaticDrawingPreview('radius', false), false);
    assert.equal(shouldShowStaticDrawingPreview('diameter', false), false);
    assert.equal(shouldShowStaticDrawingPreview('angle', false), false);
    assert.equal(shouldShowStaticDrawingPreview('note', false), false);
  });
});

describe('Issue #736: Section view default cut position stays inside 3D solid bounds', () => {
  it('computes strict interior midpoint for offset solid across y- and y+ orientations', () => {
    const body = makeBody([0, 10, 0], [40, 30, 12]);
    const boundsYMinus = sectionBoundsFromBodies([body], 'front', 'y-');
    assert.ok(boundsYMinus);
    assert.equal(boundsYMinus.axis, 1);
    assert.equal(boundsYMinus.sign, 1);
    assert.equal(boundsYMinus.atMin, 10);
    assert.equal(boundsYMinus.atMax, 30);
    assert.equal(defaultSectionCutAt(null, [body], 'front', 'y-'), 20);

    const boundsYPlus = sectionBoundsFromBodies([body], 'front', 'y+');
    assert.ok(boundsYPlus);
    assert.equal(boundsYPlus.axis, 1);
    assert.equal(boundsYPlus.sign, -1);
    assert.equal(defaultSectionCutAt(null, [body], 'front', 'y+'), -20);
  });

  it('avoids empty gap between disjoint bodies by picking the largest body midpoint', () => {
    const bodyA = makeBody([0, 0, 0], [20, 4, 10]);
    const bodyB = makeBody([0, 20, 0], [20, 32, 10]);
    const cutAt = defaultSectionCutAt(null, [bodyA, bodyB], 'front', 'y-');
    assert.equal(cutAt, 26);
  });

  it('falls back to sectionMiddle when 3D body bounds are unavailable', () => {
    const views: DrawingViews = {
      front: { up: [0, 0, 1], right: [1, 0, 0], min: [0, 0], max: [40, 12] },
      top: { up: [0, 1, 0], right: [1, 0, 0], min: [0, 10], max: [40, 30] },
      right: { up: [0, 0, 1], right: [0, 1, 0], min: [10, 0], max: [30, 12] },
      iso: { up: [0, 0, 1], right: [1, 0, 0], min: [0, 0], max: [40, 20] },
    } as unknown as DrawingViews;
    const fallback = defaultSectionCutAt(views, [], 'front', 'y-');
    assert.equal(fallback, 20);
  });
});

describe('Issue #709: Delete / Backspace deletes selected drawing dimension even with button focus', () => {
  const drawingCtx: InputArbitrationContext = { mode: 'drawing', dialogBlocked: false, paletteOpen: false };

  it('dispatches Delete and Backspace to viewport from focused Drawing inspector row button', () => {
    const inspectorBtn = makeTarget({ tagName: 'BUTTON', closestMatches: ['[data-focus-scope]'] });
    // Simulate inspector focus scope via getAttribute on closest('[data-focus-scope]')
    const scopedBtn = {
      ...inspectorBtn,
      closest: (sel: string) => (sel.includes('[data-focus-scope]') ? { getAttribute: () => 'inspector' } : null),
    } as unknown as EventTarget;
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Delete', scopedBtn), drawingCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', scopedBtn), drawingCtx).action, 'dispatch-viewport');
  });

  it('dispatches Delete and Backspace to viewport from focused plain toolbar button', () => {
    const toolbarBtn = makeTarget({ tagName: 'BUTTON' });
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Delete', toolbarBtn), drawingCtx).action, 'dispatch-viewport');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', toolbarBtn), drawingCtx).action, 'dispatch-viewport');
  });

  it('keeps Delete and Backspace isolated inside text/number inputs in Drawing inspector', () => {
    const numInput = {
      ...makeTarget({ tagName: 'INPUT', type: 'number' }),
      closest: (sel: string) => (sel.includes('[data-focus-scope]') ? { getAttribute: () => 'inspector' } : null),
    } as unknown as EventTarget;
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Delete', numInput), drawingCtx).action, 'block-native');
    assert.equal(arbitrateStudioKeyEvent(makeKeyEvent('Backspace', numInput), drawingCtx).action, 'block-native');
  });
});

describe('Issue #735: Safe-value repair applies to downstream failing feature on upstream edit', () => {
  const baseNodes = [
    { kind: 'sketch', id: 's1' },
    { kind: 'extrude', id: 'e1', name: 'Extrude 1', height: 4 },
    { kind: 'fillet', id: 'f1', name: 'Fillet 1', radius: 3, edges: [0, 1] },
  ] as unknown as ModelNode[];

  const repair: SafeLimitRepair = {
    fieldKey: 'r',
    label: 'Apply safe value (2 mm)',
    value: 2,
    unit: 'mm',
    measured: 3,
    limit: 2,
    source: 'kernel-diagnostic',
  };

  it('resolves downstream fillet by failedFeature label when editing upstream extrude', () => {
    const err = {
      title: 'Fillet failed',
      detail: 'Fillet radius 3mm exceeds safe limit 2mm',
      hint: '',
      failedFeature: 'Fillet 1',
    } as FeatureFailure;
    const idx = resolveDiagnosticRepairTargetIndex(baseNodes, 1, err, repair);
    assert.equal(idx, 2);

    const applied = applyDiagnosticSafeRepairToNodes(baseNodes, 1, err, repair);
    assert.ok(applied);
    assert.equal(applied.targetIndex, 2);
    assert.equal((applied.nodes[2] as { radius?: number }).radius, 2);
    assert.equal((applied.nodes[1] as { height?: number }).height, 4);
  });

  it('resolves downstream fillet by n<step> token and by measured value fallback', () => {
    const errStep = { title: 'Fillet failed', detail: '', hint: '', failedFeature: 'n3' } as FeatureFailure;
    assert.equal(resolveDiagnosticRepairTargetIndex(baseNodes, 1, errStep, repair), 2);

    const errGeneric = { title: 'Fillet radius too large', detail: '', hint: '' } as FeatureFailure;
    assert.equal(resolveDiagnosticRepairTargetIndex(baseNodes, 1, errGeneric, repair), 2);
  });

  it('still patches the edited node directly when editing the failing fillet itself', () => {
    const err = { title: 'Fillet radius too large', detail: '', hint: '' } as FeatureFailure;
    const applied = applyDiagnosticSafeRepairToNodes(baseNodes, 2, err, repair);
    assert.ok(applied);
    assert.equal(applied.targetIndex, 2);
    assert.equal((applied.nodes[2] as { radius?: number }).radius, 2);
  });
});
