import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('viewportPointerInput hover auto-snap removal', () => {
  const src = readFileSync(
    resolve(process.cwd(), 'src/viewport/viewportPointerInput.ts'),
    'utf8',
  );

  it('does not call tryAutoSnapSketchFacePlane on passive hover inside onPointerMove', () => {
    const moveStart = src.indexOf('const onPointerMove =');
    const moveEnd = src.indexOf('const onPointerLeave =');
    assert.ok(moveStart > 0 && moveEnd > moveStart);
    const moveBody = src.slice(moveStart, moveEnd);
    assert.equal(moveBody.includes('tryAutoSnapSketchFacePlane('), false);
  });

  it('preserves explicit click-to-snap and canAutoSnapSketchFacePlane guard', () => {
    assert.match(src, /tryAutoSnapSketchFacePlane\(sk1,\s*x,\s*y,\s*0\)/);
    assert.match(src, /canAutoSnapSketchFacePlane\(sk\)/);
  });
});
