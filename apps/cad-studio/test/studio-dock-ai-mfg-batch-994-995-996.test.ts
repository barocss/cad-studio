import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  RIGHT_DOCK_LABELS,
  filterVisiblePropertySections,
  getVisibleRightDockTabs,
  resolveQuickActionsHost,
  shouldAutoExpandPropertiesDock,
} from '../src/utils/rightDockContextPolicy.ts';
import {
  MIN_AI_CLOSE_BUTTON_PX,
  getAiStarterParts,
  isAiDeveloperOptionVisible,
  resolveRightSlotPolicy,
} from '../src/utils/aiCopilotSingleSlotPolicy.ts';
import {
  planAssemblyToManufactureEntry,
} from '../src/utils/assemblyManufactureTransitionGuard.ts';

describe('rightDockContextPolicy', () => {
  it('auto-collapses empty properties dock and isolates Labs/diagnostic sections', () => {
    assert.equal(shouldAutoExpandPropertiesDock(0), false);
    assert.equal(shouldAutoExpandPropertiesDock(1), true);
    assert.deepEqual(getVisibleRightDockTabs(false), ['properties']);
    assert.deepEqual(getVisibleRightDockTabs(true), ['properties', 'labs']);

    const filtered = filterVisiblePropertySections(
      ['overview', 'dimensions', 'diagnostic-info', 'inertia-detail', 'test-point'],
      false,
    );
    assert.deepEqual(filtered, ['overview', 'dimensions']);
    assert.equal(resolveQuickActionsHost(0), 'context-chips');
    assert.equal(resolveQuickActionsHost(2), 'properties-panel');
    assert.equal(RIGHT_DOCK_LABELS.ko.loadingLabs, '도구 불러오는 중...');
  });
});

describe('aiCopilotSingleSlotPolicy', () => {
  it('swaps single right slot instead of stacking parallel to dock', () => {
    const slot = resolveRightSlotPolicy(1280, 38, true, true);
    assert.equal(slot.activeSlot, 'ai-copilot');
    assert.equal(slot.dockWidthPx, 0);
    assert.equal(slot.stackedInParallel, false);
    assert.ok(slot.canvasWidthPx >= 880);
    assert.ok(slot.closeButtonMinPx >= MIN_AI_CLOSE_BUTTON_PX);

    assert.equal(isAiDeveloperOptionVisible('mcp', false), false);
    assert.equal(isAiDeveloperOptionVisible('byok', false), false);
    assert.equal(isAiDeveloperOptionVisible('mcp', true), true);
    assert.equal(getAiStarterParts('ko')[0].title, 'L형 브래킷');
  });
});

describe('assemblyManufactureTransitionGuard', () => {
  it('selects visible solid body or stays safely in assemble without black screen', () => {
    const fallbackPlan = planAssemblyToManufactureEntry(
      [
        { id: 'inst-1', isSolid: true },
        { id: 'inst-2', isSolid: true },
      ],
      null,
      'ko',
    );
    assert.equal(fallbackPlan.canEnter, true);
    assert.equal(fallbackPlan.targetBodyId, 'inst-1');
    assert.equal(fallbackPlan.preserveActiveDocument, true);
    assert.ok(fallbackPlan.notice);

    const blockedPlan = planAssemblyToManufactureEntry(
      [{ id: 'sketch-only', isSolid: false }],
      null,
      'ko',
    );
    assert.equal(blockedPlan.canEnter, false);
    assert.equal(blockedPlan.fallbackWorkspace, 'assemble');
    assert.equal(blockedPlan.preserveActiveDocument, true);
  });
});
