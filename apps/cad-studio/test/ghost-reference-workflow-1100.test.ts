import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, rectanglePart, type PartInstance } from '@barocss/cad-model/doc';
import {
  DEFAULT_TARGET_CLEARANCE_MM,
  evaluateReferenceClearance,
  filterDesignBodiesForBomAndExport,
  guardGhostReferenceMutation,
  isLockedGhostReference,
  listLockedGhostReferences,
  pinImportedAsGhostReference,
  stripGhostReferencesFromDoc,
  unpinGhostReference,
  type Aabb3,
} from '../src/assembly/ghostReferenceWorkflow';
import { translateSelection } from '../src/assembly/translateSelection';
import { GhostReferenceClearanceCard } from '../src/ui/GhostReferenceClearanceCard';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';

test('Wave 79B #1100: end-to-end replacement-part flow — pin ghost reference, protect edits, evaluate clearance, exclude from BOM/export', () => {
  const baseDoc = rectanglePart(30, 20, 10);
  const importedEnvelopeDoc = rectanglePart(80, 60, 40);

  // 1. Pin imported envelope as locked ghost reference
  const { doc: withGhost, instance: ghostInst } = pinImportedAsGhostReference(
    baseDoc,
    importedEnvelopeDoc,
    'OEM Housing STEP',
  );

  assert.equal(ghostInst.id, 'ghost-ref-1');
  assert.equal(ghostInst.name, 'OEM Housing STEP');
  assert.equal(ghostInst.ghost, true);
  assert.equal(ghostInst.locked, true);
  assert.equal(ghostInst.grounded, true);
  assert.equal(ghostInst.role, 'ghost-reference');
  assert.equal(ghostInst.excludeFromBom, true);
  assert.equal(ghostInst.excludeFromExport, true);
  assert.equal(isLockedGhostReference(ghostInst), true);
  assert.equal(listLockedGhostReferences(withGhost).length, 1);

  // 2. Accidental move/delete/mate mutations are blocked while locked
  const moveGuard = guardGhostReferenceMutation(ghostInst, 'move');
  const deleteGuard = guardGhostReferenceMutation(ghostInst, 'delete');
  const mateGuard = guardGhostReferenceMutation(ghostInst, 'mate');
  assert.deepEqual(moveGuard, { allowed: false, reasonKey: 'ghostRef.guard.moveBlocked' });
  assert.deepEqual(deleteGuard, { allowed: false, reasonKey: 'ghostRef.guard.deleteBlocked' });
  assert.deepEqual(mateGuard, { allowed: false, reasonKey: 'ghostRef.guard.mateBlocked' });

  // Also add a regular replacement part instance and verify translateSelection blocks moving the ghost ref
  const replacementInst: PartInstance = {
    id: 'replacement-clip-1',
    name: 'Replacement Clip',
    doc: rectanglePart(15, 10, 8),
    position: [100, 0, 0],
    rotation: [0, 0, 0],
  };
  const assemblyDoc = {
    ...withGhost,
    instances: [...(withGhost.instances ?? []), replacementInst],
  };
  const translateAttempt = translateSelection(
    assemblyDoc,
    [ghostInst.id, replacementInst.id],
    [10, 0, 0],
  );
  assert.ok('error' in translateAttempt && typeof translateAttempt.error === 'string');
  assert.match(translateAttempt.error!, /locked ghost reference/i);

  // 3. Live clearance readout across ok / below-target / interference
  const refEnvelope: Aabb3 = { min: [0, 0, 0], max: [40, 40, 20] };

  // Safe clearance: 2.5 mm >= 1.0 mm target -> ok
  const okDesign: Aabb3 = { min: [42.5, 5, 2], max: [55, 25, 18] };
  const okRes = evaluateReferenceClearance(okDesign, refEnvelope, 1.0);
  assert.equal(okRes.status, 'ok');
  assert.ok(Math.abs(okRes.minClearanceMm - 2.5) < 1e-9);
  assert.equal(okRes.interferenceMm, 0);

  // Below target: 0.3 mm < 1.0 mm target -> below-target
  const tightDesign: Aabb3 = { min: [40.3, 5, 2], max: [55, 25, 18] };
  const tightRes = evaluateReferenceClearance(tightDesign, refEnvelope, 1.0);
  assert.equal(tightRes.status, 'below-target');
  assert.ok(Math.abs(tightRes.minClearanceMm - 0.3) < 1e-9);
  assert.equal(tightRes.interferenceMm, 0);

  // Interference: overlaps by 1.25 mm along X -> interference
  const clashDesign: Aabb3 = { min: [38.75, 5, 2], max: [55, 25, 18] };
  const clashRes = evaluateReferenceClearance(clashDesign, refEnvelope, 1.0);
  assert.equal(clashRes.status, 'interference');
  assert.ok(Math.abs(clashRes.interferenceMm - 1.25) < 1e-9);
  assert.ok(Math.abs(clashRes.minClearanceMm + 1.25) < 1e-9);

  // Mesh positions buffer input also works
  const meshDesign = { positions: new Float32Array([41, 0, 0, 50, 10, 10]) };
  const meshRes = evaluateReferenceClearance(meshDesign, refEnvelope, DEFAULT_TARGET_CLEARANCE_MM);
  assert.equal(meshRes.status, 'ok');
  assert.ok(Math.abs(meshRes.minClearanceMm - 1.0) < 1e-9);

  // 4. BOM & export filtering strictly excludes the locked ghost reference
  const bomEligible = filterDesignBodiesForBomAndExport(assemblyDoc.instances);
  assert.equal(bomEligible.length, 1);
  assert.equal(bomEligible[0].id, 'replacement-clip-1');

  const exportDoc = stripGhostReferencesFromDoc(assemblyDoc);
  assert.equal(exportDoc.instances?.length, 1);
  assert.equal(exportDoc.instances?.[0].id, 'replacement-clip-1');

  // 5. Explicit user unpin unlocks mutations and restores eligibility
  const unpinnedDoc = unpinGhostReference(assemblyDoc, ghostInst.id);
  assert.equal(listLockedGhostReferences(unpinnedDoc).length, 0);
  const unpinnedInst = unpinnedDoc.instances!.find(i => i.id === ghostInst.id)!;
  assert.equal(isLockedGhostReference(unpinnedInst), false);
  assert.equal(guardGhostReferenceMutation(unpinnedInst, 'move').allowed, true);
  assert.equal(guardGhostReferenceMutation(unpinnedInst, 'delete').allowed, true);
  assert.equal(filterDesignBodiesForBomAndExport(unpinnedDoc.instances).length, 2);
});

test('Wave 79B #1100: GhostReferenceClearanceCard SSR renders EN and KO with status, exclusion badge, and actions', () => {
  const { instance: ghostInst } = pinImportedAsGhostReference(
    emptyDoc(),
    rectanglePart(50, 30, 20),
    'Motor Housing Reference',
  );
  const clearance = evaluateReferenceClearance(
    { min: [49.2, 0, 0], max: [70, 20, 15] },
    { min: [0, 0, 0], max: [50, 30, 20] },
    0.5,
  );
  assert.equal(clearance.status, 'interference');

  const renderCard = (locale: 'en' | 'ko') =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        createElement(GhostReferenceClearanceCard, {
          ghostReferences: [ghostInst],
          clearance,
          targetClearanceMm: 0.5,
          onTargetClearanceChange: () => {},
          onSketchOnReferencePlane: () => {},
          onExportReplacementPartOnly: () => {},
          onUnpinReference: () => {},
        }),
      ),
    );

  const enHtml = renderCard('en');
  assert.match(enHtml, /data-ghost-clearance-status="interference"/);
  assert.match(enHtml, /Ghost Reference Clearance/);
  assert.match(enHtml, /Excluded from BOM · Mass · Export/);
  assert.match(enHtml, /Sketch on Reference Plane/);
  assert.match(enHtml, /Export Replacement Part Only/);
  assert.match(enHtml, /-0\.80 mm/);

  const koHtml = renderCard('ko');
  assert.match(koHtml, /data-ghost-clearance-status="interference"/);
  assert.match(koHtml, /참조 형상 간극/);
  assert.match(koHtml, /BOM · 질량 · 내보내기 제외/);
  assert.match(koHtml, /참조 평면에 스케치/);
  assert.match(koHtml, /교체 부품만 내보내기/);
  assert.match(koHtml, /-0\.80 mm/);
});

test('Wave 79B #1100: en/ko core.json shards maintain 100% key parity and stay under 40 KB', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/core.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/core.json');
  const enRaw = fs.readFileSync(enPath, 'utf8');
  const koRaw = fs.readFileSync(koPath, 'utf8');

  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024, 'en/core.json must be < 40 KB');
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40 * 1024, 'ko/core.json must be < 40 KB');

  const enJson = JSON.parse(enRaw) as Record<string, string>;
  const koJson = JSON.parse(koRaw) as Record<string, string>;
  const enGhostKeys = Object.keys(enJson).filter(k => k.startsWith('ghostRef.')).sort();
  const koGhostKeys = Object.keys(koJson).filter(k => k.startsWith('ghostRef.')).sort();

  assert.ok(enGhostKeys.length >= 15, 'expected ghostRef.* i18n keys');
  assert.deepEqual(enGhostKeys, koGhostKeys);
  for (const key of enGhostKeys) {
    const enPlaceholders = [...enJson[key].matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m => m[0]).sort();
    const koPlaceholders = [...koJson[key].matchAll(/\{[a-zA-Z0-9_]+\}/g)].map(m => m[0]).sort();
    assert.deepEqual(enPlaceholders, koPlaceholders, `placeholder mismatch on ${key}`);
  }
});
