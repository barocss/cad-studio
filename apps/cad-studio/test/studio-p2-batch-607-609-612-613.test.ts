import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { clampFloatingInputPosition } from '../src/viewport/floatingInputClamp';
import {
  isSketchNumberBoxTarget,
  shouldConfirmSketchExit,
  validateSketchPositiveDimension,
} from '../src/sketch/sketchInputGuards';
import { resolveSketchPhysicalKeyAction } from '../src/sketch/sketchErgonomics';
import { findMissingI18nKeys } from '../src/i18n/studioI18n';

const STUDIO_ROOT = process.cwd();

test('#607: floating chamfer Distance input clears top-left viewport layout toolbar even on oversize projection', () => {
  const toolbar = { x: 8, y: 8, width: 220, height: 36 };
  const clamped = clampFloatingInputPosition({
    preferredX: -120,
    preferredY: -40,
    inputWidth: 224,
    inputHeight: 58,
    viewportWidth: 1280,
    viewportHeight: 800,
    topLeftToolbarRect: toolbar,
    marginPx: 12,
  });
  assert.ok(
    clamped.y >= toolbar.y + toolbar.height + 12,
    `Expected floating input y (${clamped.y}) to clear top-left toolbar bottom (${toolbar.y + toolbar.height + 12})`,
  );

  const handleBoxSrc = fs.readFileSync(path.join(STUDIO_ROOT, 'src/viewport/HandleValueBox.tsx'), 'utf8');
  assert.match(handleBoxSrc, /data-quad-viewport-toolbar/);
  assert.match(handleBoxSrc, /effectiveTopLeftRect/);

  const noticeSrc = fs.readFileSync(path.join(STUDIO_ROOT, 'src/ui/FeatureFailureNotice.tsx'), 'utf8');
  assert.match(noticeSrc, /isRadiusExceedsFace/);
  assert.match(noticeSrc, /t\('diagnostic\.metric\.measured'\)/);
  assert.match(noticeSrc, /t\('diagnostic\.metric\.safeMax'\)/);
});

test('#609: positive sketch dimensions reject 0 and negative values without silent 0.5 clamp', () => {
  assert.deepEqual(validateSketchPositiveDimension(0, 0.5), {
    ok: false,
    reasonKey: 'sketch.validation.positiveMin',
    minValue: 0.5,
  });
  assert.deepEqual(validateSketchPositiveDimension(-5, 0.5), {
    ok: false,
    reasonKey: 'sketch.validation.positiveMin',
    minValue: 0.5,
  });
  assert.deepEqual(validateSketchPositiveDimension(0.2, 0.5), {
    ok: false,
    reasonKey: 'sketch.validation.positiveMin',
    minValue: 0.5,
  });
  assert.deepEqual(validateSketchPositiveDimension(14, 0.5), {
    ok: true,
    minValue: 0.5,
  });

  const guardSrc = fs.readFileSync(path.join(STUDIO_ROOT, 'src/sketch/sketchInputGuards.ts'), 'utf8');
  assert.match(guardSrc, /validateSketchPositiveDimension/);
});

test('#612: exiting sketch with authored elements requires confirmation with Save/Discard/Keep options', () => {
  assert.equal(shouldConfirmSketchExit(0), false);
  assert.equal(shouldConfirmSketchExit(null), false);
  assert.equal(shouldConfirmSketchExit(1), true);
  assert.equal(shouldConfirmSketchExit(3), true);

  // #1615: SketchState stores committed shapes in `.done`, not `.shapes`
  assert.equal(
    shouldConfirmSketchExit({
      tool: 'select',
      shape: null,
      done: [{ kind: 'rectangle', a: [0, 0], b: [10, 10] }],
    } as unknown as Parameters<typeof shouldConfirmSketchExit>[0]),
    true,
  );
  assert.equal(
    shouldConfirmSketchExit({
      tool: 'select',
      shape: null,
      done: [],
    } as unknown as Parameters<typeof shouldConfirmSketchExit>[0]),
    false,
  );
  assert.equal(
    shouldConfirmSketchExit({
      tool: 'select',
      shape: { kind: 'circle', c: [0, 0], r: 5 },
      done: [],
    } as unknown as Parameters<typeof shouldConfirmSketchExit>[0]),
    true,
  );

  const topBarSrc = fs.readFileSync(path.join(STUDIO_ROOT, 'src/ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topBarSrc, /shouldConfirmSketchExit/);
  assert.match(topBarSrc, /data-sketch-exit-confirm="true"/);
  assert.match(topBarSrc, /data-sketch-exit-save="true"/);
  assert.match(topBarSrc, /data-sketch-exit-discard="true"/);
});

test('#613: unmodified O/M/D/A sketch shortcuts dispatch from plain sketch number inputs while blocking text/expr inputs', () => {
  const plainNumberInput = {
    tagName: 'INPUT',
    type: 'number',
    isContentEditable: false,
    classList: { contains: () => false },
    getAttribute: () => null,
    closest: () => null,
  } as unknown as EventTarget;

  const exprTextInput = {
    tagName: 'INPUT',
    type: 'text',
    isContentEditable: false,
    classList: { contains: () => false },
    getAttribute: (name: string) => (name === 'data-expression-input' ? 'true' : null),
    closest: () => null,
  } as unknown as EventTarget;

  assert.equal(isSketchNumberBoxTarget(plainNumberInput), true);
  assert.equal(isSketchNumberBoxTarget(exprTextInput), false);

  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'o', code: 'KeyO', target: plainNumberInput }),
    { kind: 'modify', action: 'offset' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'm', code: 'KeyM', target: plainNumberInput }),
    { kind: 'modify', action: 'mirror' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'd', code: 'KeyD', target: plainNumberInput }),
    { kind: 'tool', tool: 'dimension' },
  );
  assert.deepEqual(
    resolveSketchPhysicalKeyAction({ key: 'a', code: 'KeyA', target: plainNumberInput }),
    { kind: 'tool', tool: 'arc' },
  );
  assert.equal(
    resolveSketchPhysicalKeyAction({ key: 'o', code: 'KeyO', target: exprTextInput }),
    null,
  );

  const ergoSrc = fs.readFileSync(path.join(STUDIO_ROOT, 'src/sketch/sketchErgonomics.ts'), 'utf8');
  assert.match(ergoSrc, /isSketchNumberBoxTarget/);
});

test('EN/KO studio-qa.json parity and <40 KB size limit hold after #607/#609/#612/#613 additions', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity mismatch: ${JSON.stringify(parity)}`);
  const enSize = fs.statSync(path.join(STUDIO_ROOT, 'src/i18n/locales/en/studio-qa.json')).size;
  const koSize = fs.statSync(path.join(STUDIO_ROOT, 'src/i18n/locales/ko/studio-qa.json')).size;
  assert.ok(enSize < 40_000, `en/studio-qa.json too large: ${enSize}`);
  assert.ok(koSize < 40_000, `ko/studio-qa.json too large: ${koSize}`);
});
