import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveInitialDeveloperLabsPreference } from '../src/app/useStudioPreferences';
import { QUICKSTART_CARDS } from '../src/app/quickstartTemplates';
import { hasRecoverableContent } from '../src/app/recovery';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';

test('Developer Labs defaults off for end users and honors stored preference or ?labs=1 URL override', () => {
  assert.equal(resolveInitialDeveloperLabsPreference(null, ''), false);
  assert.equal(resolveInitialDeveloperLabsPreference('false', ''), false);
  assert.equal(resolveInitialDeveloperLabsPreference('true', ''), true);
  assert.equal(resolveInitialDeveloperLabsPreference(null, '?labs=1'), true);
  assert.equal(resolveInitialDeveloperLabsPreference('false', '?labs=true'), true);
  assert.equal(resolveInitialDeveloperLabsPreference('true', '?labs=0'), false);
});

test('Quickstart surfaces STEP/DXF/IGES import and gates offline AI prompt bar behind enabled runtime', () => {
  const importCard = QUICKSTART_CARDS.find(card => card.id === 'import');
  assert.ok(importCard);
  assert.match(importCard.title, /STEP.*DXF.*IGES/);

  const overlay = readFileSync(resolve('src/ui/QuickstartOverlay.tsx'), 'utf8');
  assert.match(overlay, /\{resolvedRuntime\.enabled && \(/);
  assert.match(overlay, /Don&apos;t show again/);

  const app = readFileSync(resolve('src/App.tsx'), 'utf8');
  assert.match(app, /workspace === 'Design' && c\.showDeveloperLabs/);
});

test('Empty untitled documents do not trigger false crash-recovery offers', () => {
  const empty = emptyDoc();
  assert.equal(hasRecoverableContent(empty), false);

  const withParam = emptyDoc();
  withParam.parameters = { width: 40 };
  assert.equal(hasRecoverableContent(withParam), true);

  assert.equal(hasRecoverableContent(starterDoc()), true);
});
