import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Issue #714: 1280px desktop document tab strip and left-nav overflow protection', () => {
  it('constrains the document tab list with flex-1 min-w-0 and keeps right controls shrink-0', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/ui/DocumentTabStrip.tsx'), 'utf8');
    assert.match(src, /className="document-tab-strip overflow-hidden min-w-0"/);
    assert.match(src, /<div className="relative shrink-0">/);
    assert.match(src, /<div className="flex flex-1 min-w-0 items-center gap-0\.5 overflow-x-auto">/);
    assert.match(src, /<div className="flex shrink-0 items-center gap-0\.5 border-l border-border\/70 pl-1">/);
    assert.match(src, /<div className="flex shrink-0 items-center border-l border-border\/70 pl-1">/);
  });

  it('prevents horizontal overflow on aside.left-nav', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../src/ui/LeftNavigationPanel.tsx'), 'utf8');
    assert.match(src, /className="left-nav overflow-x-hidden min-w-0"/);
  });
});
