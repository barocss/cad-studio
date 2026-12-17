import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWeldSymbolFromEdgeWeld,
  computeTotalWeldLengthMm,
  getWeldKindLabel,
  validateWeldSymbol,
} from '../src/drawing/weldSymbolModel.ts';
import {
  breakLinkPreserveMetadata,
  convertMotionTraceToPolyline,
  createContactSet,
  exportMotionTraceCsv,
  isLinkedComponentOutOfDate,
  isPartPairInContactSet,
  updateLinkedComponent,
} from '../src/assembly/contactMotionLinkedDesign.ts';
import {
  MAX_SECTION_PLANES,
  addSectionPlane,
  buildSurfaceTypeLegend,
  deserializeSavedSectionSets,
  flipSectionPlane,
  getSurfaceTypeColor,
  serializeSavedSectionSets,
} from '../src/viewport/surfaceTypesAndSavedSections.ts';
import {
  canOpenLocalMcpPort,
  isTrustedLinuxPolicyFile,
  normalizeManagedPolicy,
  resolveLockedPreference,
} from '../src/security/managedPolicyProfile.ts';
import {
  buildCasualTrialEntry,
  formatFeedbackIssueBody,
  recordHypothesisMetric,
} from '../src/growth/publicFeedbackAndMetrics.ts';

test('weldSymbolModel validates ISO 2553 / AWS A2.4 symbols and aggregates weld length', () => {
  const symbol = buildWeldSymbolFromEdgeWeld('w-1', 'ISO_2553_A', {
    id: 'edge-1',
    kind: 'fillet',
    legSizeMm: 6,
    lengthMm: 120,
    closedLoop: true,
  });
  assert.equal(validateWeldSymbol(symbol).valid, true);
  assert.equal(symbol.allAround, true);
  assert.equal(getWeldKindLabel('ko', 'fillet'), '필렛');
  assert.equal(computeTotalWeldLengthMm([symbol]), 120);

  const invalid = validateWeldSymbol({
    id: 'w-2',
    standard: 'AWS_A2_4',
    arrowSide: { kind: 'fillet', lengthMm: -5 },
    tailNote: '   ',
    allAround: false,
    fieldWeld: true,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 2);
});

test('contactMotionLinkedDesign supports contact sets, trace CSV export, and Break Link preservation', () => {
  const set = createContactSet('cs-1', ['cam', 'follower']);
  assert.equal(isPartPairInContactSet(set, 'cam', 'follower'), true);
  assert.equal(isPartPairInContactSet(set, 'cam', 'frame'), false);

  const samples = [{ timeSec: 0, x: 1, y: 2, z: 3, speedMmPerSec: 10 }];
  assert.equal(exportMotionTraceCsv(samples), 'timeSec,x,y,z,speedMmPerSec\n0,1,2,3,10');
  assert.deepEqual(convertMotionTraceToPolyline(samples), [[1, 2, 3]]);

  const ref = {
    instanceId: 'inst-1',
    sourceDocId: 'doc-lib',
    linkedVersion: 1,
    latestVersion: 2,
    linked: true,
    bomPartNumber: 'PN-100',
    displayName: 'Bracket',
    jointRefIds: ['j-1'],
  };
  assert.equal(isLinkedComponentOutOfDate(ref), true);
  const updated = updateLinkedComponent(ref);
  assert.equal(isLinkedComponentOutOfDate(updated), false);

  const broken = breakLinkPreserveMetadata(updated);
  assert.equal(broken.linked, false);
  assert.equal(broken.bomPartNumber, 'PN-100');
  assert.deepEqual(broken.jointRefIds, ['j-1']);
});

test('surfaceTypesAndSavedSections builds legend and enforces 6-plane saved section persistence', () => {
  const legend = buildSurfaceTypeLegend(['Plane', 'Cylinder', 'Plane']);
  assert.equal(legend.length, 2);
  assert.equal(getSurfaceTypeColor('Plane'), '#9ca3af');

  let planes = [] as ReturnType<typeof addSectionPlane>['planes'];
  for (let i = 0; i < MAX_SECTION_PLANES; i += 1) {
    const res = addSectionPlane(planes, { id: `p-${i}`, normal: [0, 0, 1], offsetMm: i * 5 });
    assert.equal(res.added, true);
    assert.equal(res.recordsGeometryUndo, false);
    planes = res.planes;
  }
  assert.equal(addSectionPlane(planes, { id: 'p-extra', normal: [1, 0, 0], offsetMm: 0 }).added, false);

  const flipped = flipSectionPlane(planes, 'p-0');
  assert.deepEqual(flipped[0].normal, [-0, -0, -1]);

  const raw = serializeSavedSectionSets([{ id: 'set-1', name: 'Cutaway', planes }]);
  const restored = deserializeSavedSectionSets(raw);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].planes.length, MAX_SECTION_PLANES);
});

test('managedPolicyProfile enforces Linux file safety, HTTPS feed URL, MCP block, and preference restoration', () => {
  assert.equal(isTrustedLinuxPolicyFile({ ownerUid: 0, modeOctal: 0o644 }), true);
  assert.equal(isTrustedLinuxPolicyFile({ ownerUid: 0, modeOctal: 0o666 }), false);
  assert.equal(isTrustedLinuxPolicyFile({ ownerUid: 1000, modeOctal: 0o644 }), false);

  const normalized = normalizeManagedPolicy({
    organizationName: 'Acme Corp\nInjected',
    aiFeatures: 0,
    aiPermissions: 'ask',
    agentTurnLimit: 999,
    agentControl: 0,
    updateFeedUrl: 'http://insecure.example.com/feed',
  });
  assert.equal(normalized.badgeText, 'Managed by Acme Corp Injected');
  assert.equal(normalized.policy.agentTurnLimit, 200);
  assert.equal(normalized.policy.updateFeedUrl, undefined);
  assert.equal(normalized.errors.length, 1);
  assert.equal(canOpenLocalMcpPort(normalized.policy, true), false);

  const locked = resolveLockedPreference('all', normalized.policy.aiPermissions);
  assert.equal(locked.locked, true);
  assert.equal(locked.effectiveValue, 'ask');
  assert.equal(locked.preservedLocalValue, 'all');
});

test('publicFeedbackAndMetrics builds trial link, formats issue body, and requires consent for metrics', () => {
  const entry = buildCasualTrialEntry('https://studio.example.com/', 'gear-box');
  assert.equal(entry.url, 'https://studio.example.com/?trial=1&example=gear-box');
  assert.equal(entry.requiresSignup, false);

  const body = formatFeedbackIssueBody({
    category: 'ux-blocker',
    summary: 'Profile not closed warning unclear',
    includeScreenshot: true,
    includeDocState: false,
    examplePartId: 'gear-box',
  });
  assert.ok(body.includes('Category: ux-blocker'));
  assert.ok(body.includes('Screenshot attached: yes'));

  const denied = recordHypothesisMetric([], false, {
    metric: 'time_to_first_extrude_ms',
    value: 12000,
    recordedAt: '2026-12-17T22:45:00Z',
  });
  assert.equal(denied.recorded, false);
  assert.equal(denied.events.length, 0);

  const allowed = recordHypothesisMetric([], true, {
    metric: 'time_to_first_extrude_ms',
    value: 12000,
    recordedAt: '2026-12-17T22:45:00Z',
  });
  assert.equal(allowed.recorded, true);
  assert.equal(allowed.events.length, 1);
});
