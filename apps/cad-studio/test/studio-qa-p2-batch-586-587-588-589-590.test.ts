import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSurfaceHintOnKey } from '../src/surface/surfaceHintDismiss.ts';
import { applyRectangleQuickDimensions } from '../src/sketch/rectangleQuickDimension.ts';
import {
  GUSSET_GUIDANCE_I18N,
  resolveGussetGuidance,
} from '../src/frames/gussetSelectionGuidance.ts';
import { resolveVariablesBomTabPanels } from '../src/app/variablesBomTabState.ts';
import { toggleExclusiveStatusPopover } from '../src/viewport/popoverMutex.ts';

describe('QA P2 batch (#586, #587, #588, #589, #590)', () => {
  it('dismisses sew, patch, and offset surface guidance popovers on Escape (#586)', () => {
    assert.equal(resolveSurfaceHintOnKey('sew', 'Escape'), null);
    assert.equal(resolveSurfaceHintOnKey('patch', 'Escape'), null);
    assert.equal(resolveSurfaceHintOnKey('offset', 'Escape'), null);
    assert.equal(resolveSurfaceHintOnKey('sew', 'Enter'), 'sew');
  });

  it('applies typed width and height immediately after rectangle drag (#587)', () => {
    assert.deepEqual(applyRectangleQuickDimensions(22, 22, '80', '40'), {
      widthMm: 80,
      heightMm: 40,
      areaMm2: 3200,
    });
  });

  it('asks for second member instead of Create Frame first when frame already exists (#588)', () => {
    const code = resolveGussetGuidance(true, 1);
    assert.equal(code, 'select-second-member');
    if (code !== 'ready') {
      assert.ok(GUSSET_GUIDANCE_I18N.ko[code].length > 0);
      assert.ok(GUSSET_GUIDANCE_I18N.en[code].length > 0);
    }
    assert.equal(resolveGussetGuidance(false, 0), 'create-frame-first');
  });

  it('opens both parameters and BOM panels for the Variables · BOM tab (#589)', () => {
    assert.deepEqual(resolveVariablesBomTabPanels('variables-bom'), {
      activeTab: 'variables-bom',
      showParametersPanel: true,
      showBomPanel: true,
    });
  });

  it('closes Display popover when activating Section View popover (#590)', () => {
    assert.equal(toggleExclusiveStatusPopover('display', 'section'), 'section');
    assert.equal(toggleExclusiveStatusPopover('section', 'section'), null);
  });
});
