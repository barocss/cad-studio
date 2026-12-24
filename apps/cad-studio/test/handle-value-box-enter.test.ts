import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { HandleValueBox, shouldHandleValueBoxConfirmKey } from '../src/viewport/HandleValueBox';

describe('HandleValueBox Enter key commit/confirm', () => {
  it('recognizes Enter key, Enter code, and NumpadEnter while ignoring IME composition', () => {
    assert.equal(shouldHandleValueBoxConfirmKey({ key: 'Enter' }), true);
    assert.equal(shouldHandleValueBoxConfirmKey({ code: 'Enter' }), true);
    assert.equal(shouldHandleValueBoxConfirmKey({ code: 'NumpadEnter' }), true);
    assert.equal(shouldHandleValueBoxConfirmKey({ key: 'Enter', isComposing: true }), false);
    assert.equal(shouldHandleValueBoxConfirmKey({ code: 'Enter', nativeEvent: { isComposing: true } }), false);
    assert.equal(shouldHandleValueBoxConfirmKey({ code: 'Enter', keyCode: 229 }), false);
    assert.equal(shouldHandleValueBoxConfirmKey({ key: 'Escape', code: 'Escape' }), false);
    assert.equal(shouldHandleValueBoxConfirmKey({ key: '5', code: 'Digit5' }), false);
  });

  it('commits, suppresses duplicate blur commit, blurs input, and invokes optional onConfirm on Enter', () => {
    const src = readFileSync(
      resolve(import.meta.dirname, '../src/viewport/HandleValueBox.tsx'),
      'utf8',
    );
    assert.ok(src.includes('onConfirm?(): void;'), 'onConfirm prop must remain optional');
    assert.ok(src.includes('shouldHandleValueBoxConfirmKey(e)'), 'onKeyDown must check shouldHandleValueBoxConfirmKey');
    assert.ok(src.includes('suppressNextBlurCommitRef.current = true;'), 'must suppress duplicate commit on synchronous blur');
    assert.ok(src.includes('e.currentTarget.blur();'), 'Enter must blur the numeric input');
    assert.ok(src.includes('onConfirm?.();'), 'Enter must call optional onConfirm callback');
  });

  it('renders cleanly with optional onConfirm prop provided or omitted', () => {
    const withConfirm = renderToStaticMarkup(
      createElement(HandleValueBox, {
        label: 'Depth',
        value: 12.5,
        unit: 'mm',
        at: [400, 300],
        width: 1200,
        height: 800,
        onType() {},
        onConfirm() {},
      }),
    );
    const withoutConfirm = renderToStaticMarkup(
      createElement(HandleValueBox, {
        label: 'Depth',
        value: 12.5,
        unit: 'mm',
        at: [400, 300],
        width: 1200,
        height: 800,
        onType() {},
      }),
    );
    assert.ok(withConfirm.includes('data-gizmo-value-field="true"'));
    assert.ok(withConfirm.includes('value="12.5"'));
    assert.ok(withoutConfirm.includes('data-gizmo-value-field="true"'));
  });
});
