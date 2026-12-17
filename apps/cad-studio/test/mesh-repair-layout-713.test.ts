import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Issue #713: MeshRepairPanel dialog layering and centering', () => {
  it('elevates the repair dialog above viewport toolbars and centers it with bounded height', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/ui/MeshRepairPanel.tsx'), 'utf8');
    assert.match(src, /role="dialog"/);
    assert.match(src, /data-mesh-repair-dialog="true"/);
    assert.match(src, /fixed!/);
    assert.match(src, /left-1\/2!/);
    assert.match(src, /top-1\/2!/);
    assert.match(src, /z-30!/);
    assert.match(src, /overflow-y-auto!/);
    assert.doesNotMatch(src, /locale\s*===\s*'ko'/);
    assert.doesNotMatch(src, /\b(text|stroke|fill|border)-accent\b/);
  });
});
