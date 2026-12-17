import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PartInstance } from '@barocss/cad-model/engine/doc';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import {
  applyAdaptiveConstraintWithConflictCheck,
  resolveFallbackConstraintPicks,
} from '../src/sketch/constraintContextBar';
import {
  formatConstraintFailedHint,
  formatLocalizedMateTriadTooltip,
  formatNodeEditorApplyDisabledReason,
  formatNonOverlappingInsertNotice,
  localizeConstraintRefusalReason,
  translateNodeEditorFieldLabel,
} from '../src/i18n/sketchFeatureUxI18n';
import { resolveNodeEditorApplyDisabledReason } from '../src/ui/NodeEditor';
import { resolveBodyGizmoOrigin, resolveBodyPivotOrigin } from '../src/viewport/useCommandGizmos';
import { resolveInstanceGizmoOrigin } from '../src/assembly/useInstanceGizmo';
import { formatMateConnectorTriadTooltip } from '../src/assembly/mateConnectorTriad';
import { computeNonOverlappingInsertPosition } from '../src/app/studioPartInsertion';

function readStudioSource(relPath: string): string {
  const candidates = [
    resolve(process.cwd(), relPath),
    resolve(process.cwd(), 'apps/cad-studio', relPath),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  throw new Error(`Could not locate source file: ${relPath}`);
}

function makeBody(min: [number, number, number], max: [number, number, number]): BodyResult {
  return {
    mesh: {
      bounds: { min, max },
    },
  } as unknown as BodyResult;
}

function makeInstance(id: string, position: [number, number, number]): PartInstance {
  return {
    id,
    name: id,
    position,
    rotation: [0, 0, 0],
  } as unknown as PartInstance;
}

function makeRectangleSketch(picked: SketchState['picked'] = []): SketchState {
  const shape: Polygon = {
    kind: 'polygon',
    closed: true,
    points: [
      [0, 0],
      [40, 0],
      [40, 30],
      [0, 30],
    ],
  };
  return {
    tool: 'select',
    shape,
    picked,
    done: [],
  } as unknown as SketchState;
}

// 1. Constraint refusal localization, fallback pick for fix, and failure hint bar (#872)
{
  const poly = makeRectangleSketch().shape as Polygon;
  assert.deepEqual(resolveFallbackConstraintPicks(poly, 'fix'), [{ kind: 'point', i: 1 }]);
  assert.deepEqual(resolveFallbackConstraintPicks(poly, 'horizontal'), [{ kind: 'edge', i: 0 }]);
  assert.deepEqual(resolveFallbackConstraintPicks(null, 'fix'), []);

  // Applying fix on a constrained rectangle uses the non-anchor fallback pick (point 1) and returns a clean non-duplicated refusal
  const fixResult = applyAdaptiveConstraintWithConflictCheck(makeRectangleSketch([]), 'fix');
  assert.equal(fixResult.ok, false, JSON.stringify(fixResult));
  if (!fixResult.ok) {
    assert.deepEqual(fixResult.conflictIds, []);
    assert.deepEqual(fixResult.conflictLabels, []);
    assert.ok(fixResult.reason.length > 0);
    assert.ok(!/point 1 is the sketch anchor/i.test(fixResult.reason), fixResult.reason);
  }

  // Anchor point 0 explicitly produces the anchor-already-fixed refusal without duplicating reason into conflictLabels
  const anchorFixResult = applyAdaptiveConstraintWithConflictCheck(
    makeRectangleSketch([{ kind: 'point', i: 0 }]),
    'fix',
  );
  assert.equal(anchorFixResult.ok, false, JSON.stringify(anchorFixResult));
  if (!anchorFixResult.ok) {
    assert.deepEqual(anchorFixResult.conflictIds, []);
    assert.deepEqual(anchorFixResult.conflictLabels, []);
    assert.match(anchorFixResult.reason, /anchor/i);
  }

  // Explicit edge pick still gets rejected by the solver, without duplicating reason into conflictLabels
  const edgeFixResult = applyAdaptiveConstraintWithConflictCheck(
    makeRectangleSketch([{ kind: 'edge', i: 0 }]),
    'fix',
  );
  assert.equal(edgeFixResult.ok, false);
  if (!edgeFixResult.ok) {
    assert.deepEqual(edgeFixResult.conflictIds, []);
    assert.deepEqual(edgeFixResult.conflictLabels, []);
    assert.ok(edgeFixResult.reason.length > 0);
  }

  assert.equal(
    localizeConstraintRefusalReason('Select one or more points', 'ko'),
    '점(꼭짓점)을 하나 이상 선택하세요.',
  );
  assert.equal(
    localizeConstraintRefusalReason('Point 1 is the sketch anchor: it is already fixed', 'ko'),
    '점 1은 스케치 기준점(앵커)이므로 이미 고정되어 있습니다.',
  );
  assert.equal(
    localizeConstraintRefusalReason('Select one or more points', 'en'),
    'Select one or more points',
  );
  assert.equal(
    formatConstraintFailedHint('⚓ 고정', 'Select one or more points', 'ko'),
    '⚓ 고정 · 구속 적용 실패: 점(꼭짓점)을 하나 이상 선택하세요.',
  );

  const dockSrc = readStudioSource('src/ui/SketchToolDock.tsx');
  assert.ok(dockSrc.includes("data-sketch-constraint-failed={constraintConflict ? 'true' : undefined}"));
  assert.ok(dockSrc.includes('formatConstraintFailedHint('));
}

// 2. NodeEditor reentry context badge, field label consistency, and disabled Apply reason (#873)
{
  assert.equal(translateNodeEditorFieldLabel('Start Z', 'ko'), '시작 오프셋');
  assert.equal(translateNodeEditorFieldLabel('Distance', 'ko'), '거리');
  assert.equal(translateNodeEditorFieldLabel('Draft', 'ko'), '구배');
  assert.equal(translateNodeEditorFieldLabel('Start Z', 'en'), null);

  assert.equal(
    resolveNodeEditorApplyDisabledReason({
      changed: false,
      ordinaryLocked: false,
      blockOppositeRadiusApply: false,
      incompleteInset: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasActiveEvaluationPending: false,
      hasExtrudeDraftError: false,
    }),
    'unchanged',
  );
  assert.equal(
    resolveNodeEditorApplyDisabledReason({
      changed: true,
      ordinaryLocked: true,
      blockOppositeRadiusApply: false,
      incompleteInset: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasActiveEvaluationPending: false,
      hasExtrudeDraftError: false,
    }),
    'locked',
  );
  assert.equal(
    resolveNodeEditorApplyDisabledReason({
      changed: true,
      ordinaryLocked: false,
      blockOppositeRadiusApply: false,
      incompleteInset: false,
      hasInvalidNumber: true,
      hasLengthProblem: false,
      hasActiveEvaluationPending: false,
      hasExtrudeDraftError: false,
    }),
    'invalid',
  );
  assert.equal(
    resolveNodeEditorApplyDisabledReason({
      changed: true,
      ordinaryLocked: false,
      blockOppositeRadiusApply: false,
      incompleteInset: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasActiveEvaluationPending: false,
      hasExtrudeDraftError: false,
    }),
    null,
  );
  assert.ok(formatNodeEditorApplyDisabledReason('unchanged', 'ko').includes('변경된 값이 없어'));
  assert.ok(formatNodeEditorApplyDisabledReason('invalid', 'en').includes('invalid values'));

  const nodeEditorSrc = readStudioSource('src/ui/NodeEditor.tsx');
  assert.ok(nodeEditorSrc.includes('data-node-editor-target-name={activeFeatureTitle}'));
  assert.ok(nodeEditorSrc.includes('data-node-editor-apply-reason={applyDisabledReason}'));
}

// 3. Body & instance gizmo origin anchoring and localized mate triad tooltip (#840)
{
  const bodyBounds = { min: [20, 10, 0] as const, max: [60, 50, 40] as const };
  assert.deepEqual(resolveBodyGizmoOrigin(bodyBounds, [0, 0, 0]), [40, 30, 20]);
  assert.deepEqual(resolveBodyGizmoOrigin(bodyBounds, [5, Number.NaN, -10]), [45, 30, 10]);
  assert.deepEqual(resolveBodyGizmoOrigin(bodyBounds, [1, 2, 3], [100, 200, 300]), [101, 202, 303]);
  assert.deepEqual(resolveBodyPivotOrigin(bodyBounds, [Number.NaN, 0, 0]), [40, 30, 20]);
  assert.deepEqual(resolveBodyPivotOrigin(bodyBounds, [12, 24, 36]), [12, 24, 36]);

  const instBodies = [
    makeBody([100, 20, 0], [140, 60, 20]),
    makeBody([120, 20, 20], [160, 60, 40]),
  ];
  assert.deepEqual(resolveInstanceGizmoOrigin(instBodies, [100, 20, 0]), [130, 40, 20]);
  assert.deepEqual(resolveInstanceGizmoOrigin(instBodies, [100, 20, 0], [10, -5, 2]), [140, 35, 22]);
  assert.deepEqual(resolveInstanceGizmoOrigin([], [75, -15, 30]), [75, -15, 30]);

  assert.equal(formatMateConnectorTriadTooltip({ faceName: 'Top Face' }, 'ko'), '메이트 · 윗면 · F Z반전 · Q 90°');
  assert.equal(formatMateConnectorTriadTooltip({ faceName: 'Top Face' }, 'en'), 'Mate · Top Face · F Flip Z · Q 90°');
  assert.equal(formatLocalizedMateTriadTooltip('Cylindrical face', 'ko'), '메이트 · 원통면 · F Z반전 · Q 90°');
}

// 4. Non-overlapping assembly part insertion placement & notice (#825)
{
  // Empty scene places first part at origin
  assert.deepEqual(
    computeNonOverlappingInsertPosition({
      rootBodies: [],
      instanceBodies: new Map(),
      existingInstances: [],
    }),
    [0, 0, 0],
  );

  // Clears root body, evaluated instance bounds, and unevaluated queued instance
  const placement = computeNonOverlappingInsertPosition({
    rootBodies: [makeBody([0, 0, 0], [40, 30, 20])],
    instanceBodies: new Map([
      ['inst-1', { bodies: [makeBody([60, 0, 0], [110, 30, 20])] }],
    ]),
    existingInstances: [
      makeInstance('inst-1', [60, 0, 0]),
      makeInstance('inst-2', [130, 0, 0]),
    ],
    clearanceMm: 20,
    defaultUnevaluatedSpanMm: 40,
  });
  assert.deepEqual(placement, [190, 0, 0]);

  // Shifts further right when the inserted part has negative min X
  const shifted = computeNonOverlappingInsertPosition({
    rootBodies: [makeBody([0, 0, 0], [50, 20, 20])],
    instanceBodies: new Map(),
    insertedBounds: { min: [-25, -10, 0], max: [25, 10, 20] },
    clearanceMm: 20,
  });
  assert.deepEqual(shifted, [95, 0, 0]);

  const koNotice = formatNonOverlappingInsertNotice('Bracket', [190, 0, 0], 'ko');
  assert.equal(koNotice.title, '겹침 없이 부품 배치됨');
  assert.ok(koNotice.hint.includes('(190, 0, 0) mm'));
  const enNotice = formatNonOverlappingInsertNotice('Bracket', [190, 0, 0], 'en');
  assert.equal(enNotice.title, 'Part placed without overlap');
}
